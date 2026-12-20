// 악보 사진 -> 곡 데이터 변환 (AI).
// 두 가지 방법을 지원해요. 쓸 수 있는 것을 자동으로 골라요.
//   1) key    : 사용자가 직접 넣은 Anthropic API 키로 브라우저에서 바로 호출 (키는 이 브라우저에만 저장)
//   2) claude : Claude 앱 안에서 미리보기로 열었을 때 (API 키 필요 없음)

window.Convert = (() => {
  const MODEL = "claude-opus-5-5";

  const SYSTEM = `You transcribe drum sheet music images into a compact text format for a practice app.

OUTPUT FORMAT
Each bar has two voices:
- "up": stems-up voice (hands: cymbals, hi-hat, snare, toms)
- "down": stems-down voice (feet: bass drum, hi-hat pedal). Use "" if the bar has no lower voice.
A voice is a space-separated list of tokens "inst:dur".
- Simultaneous hits: join with +, e.g. "hh+sn:8"
- Dotted: add "." after the duration, e.g. "bd:8."
- Accent: add "!" after the instrument, e.g. "cr!:16"
- Rest: "r", e.g. "r:8"
- Durations: 1 whole, 2 half, 4 quarter, 8 eighth, 16 sixteenth, 32 thirty-second.
- Instruments: hh closed hi-hat, oh open hi-hat (x with "o" above), rd ride, cr crash, sn snare, ht high tom, mt mid tom, ft floor tom, bd bass drum.
- Triplets are not supported yet: approximate them with the closest straight rhythm and mention it in "warnings".

STAFF POSITIONS (5-line percussion staff, from top)
- x above the top line: hi-hat (hh). x on a ledger line above the staff, often with accent: crash (cr). x on the top line: ride (rd).
- space just under the top line: high tom (ht). 4th line: mid tom (mt). 3rd space from bottom (middle-upper space): snare (sn).
- 2nd space from bottom: floor tom (ft). bottom space: bass drum (bd). x below the staff: hi-hat pedal (treat as "hh" in the down voice).
Follow the legend printed on the sheet if it differs.

RULES
- Every voice must add up to exactly one full bar for the time signature. Count carefully; fill silent parts with rests.
- Write bars in the order printed, left to right, top to bottom. Expand bar-repeat signs (% or similar) by copying the previous bar's content.
- Put repeat signs, endings, D.S./Coda, section names (Verse, Chorus) and rehearsal numbers into the bar's "note" field instead of expanding them.
- Ignore handwritten annotations unless they change the notes.
- If a bar is unreadable, write your best guess and add a warning naming that bar.
- title: the song title printed on the sheet, or "" if none. bpm: printed tempo (e.g. ♩=72 -> 72), or 0 if none. time: printed time signature, default [4,4].`;

  const SCHEMA = {
    type: "object",
    properties: {
      title: { type: "string" },
      bpm: { type: "integer" },
      time: { type: "array", items: { type: "integer" } },
      bars: {
        type: "array",
        items: {
          type: "object",
          properties: {
            up: { type: "string" },
            down: { type: "string" },
            note: { type: "string" },
          },
          required: ["up", "down", "note"],
          additionalProperties: false,
        },
      },
      warnings: { type: "array", items: { type: "string" } },
    },
    required: ["title", "bpm", "time", "bars", "warnings"],
    additionalProperties: false,
  };

  function userText(part, total, extra) {
    return (
      `This is image ${part} of ${total} from the same drum score` +
      (extra ? `. ${extra}` : "") +
      `. Transcribe every bar in it. Reply with JSON only, matching this schema: ${JSON.stringify(SCHEMA)}`
    );
  }

  const blobToB64 = (blob) =>
    new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1]);
      r.onerror = no;
      r.readAsDataURL(blob);
    });

  // ---- 방법 1: Claude 앱 안 ----
  let samplePromise = null;
  function claudeSample() {
    if (!samplePromise) {
      samplePromise = window.claude && window.claude.use ? window.claude.use("sample").catch(() => null) : Promise.resolve(null);
    }
    return samplePromise;
  }

  async function viaClaude(sample, blob, prompt) {
    const value = await sample.json(`${SYSTEM}\n\n${prompt}`, { images: [blob], modelTier: "complex", cache: false });
    return value;
  }

  // ---- 방법 2: 내 API 키 ----
  let sdk = null;
  async function viaKey(key, blob, prompt) {
    if (!sdk) sdk = (await import("https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.18.0/+esm")).default;
    const client = new sdk({ apiKey: key, dangerouslyAllowBrowser: true });
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: blob.type || "image/jpeg", data: await blobToB64(blob) } },
            { type: "text", text: prompt },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") throw new Error("AI가 이 이미지를 처리하지 않았어요.");
    if (response.stop_reason === "max_tokens") throw new Error("악보가 너무 길어요. 페이지를 나눠서 변환해 주세요.");
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return JSON.parse(text);
  }

  const KEY_STORE = "drum-player:api-key";
  const getKey = () => {
    try {
      return localStorage.getItem(KEY_STORE) || "";
    } catch {
      return "";
    }
  };
  const setKey = (k) => {
    try {
      k ? localStorage.setItem(KEY_STORE, k) : localStorage.removeItem(KEY_STORE);
    } catch {}
  };

  // 어떤 방법을 쓸 수 있는지
  async function method() {
    const key = getKey();
    if (key) return { kind: "key", key };
    const sample = await claudeSample();
    return sample ? { kind: "claude", sample } : { kind: "none" };
  }

  // 이미지 여러 장 -> 곡 하나. onProgress(i, n)
  async function convert(blobs, hints, onProgress) {
    const m = await method();
    if (m.kind === "none") throw new Error("NEED_KEY");
    const all = { title: hints.title || "", bpm: hints.bpm || 0, time: null, bars: [], warnings: [] };
    for (let i = 0; i < blobs.length; i++) {
      onProgress && onProgress(i, blobs.length);
      const extra = all.time ? `Time signature so far: ${all.time.join("/")}.` : "";
      const prompt = userText(i + 1, blobs.length, extra);
      const r = m.kind === "claude" ? await viaClaude(m.sample, blobs[i], prompt) : await viaKey(m.key, blobs[i], prompt);
      if (!all.title && r.title) all.title = r.title;
      if (!all.bpm && r.bpm) all.bpm = r.bpm;
      if (!all.time && Array.isArray(r.time) && r.time.length === 2) all.time = r.time;
      all.bars.push(...(r.bars || []));
      (r.warnings || []).forEach((w) => all.warnings.push(blobs.length > 1 ? `${i + 1}번째 이미지: ${w}` : w));
    }
    onProgress && onProgress(blobs.length, blobs.length);
    return {
      title: all.title || "새 악보",
      bpm: all.bpm || 80,
      time: all.time || [4, 4],
      bars: all.bars.map((b) => ({ up: b.up || "", down: b.down || "", note: b.note || "" })),
      warnings: all.warnings,
    };
  }

  return { convert, method, claudeAvailable: claudeSample, getKey, setKey, SYSTEM, SCHEMA };
})();
