// 곡 텍스트를 읽어서 음표 목록과 소리 이벤트로 바꿔요.
// 시간 단위: 32분음표 = 1칸, 4분음표 = 8칸.

window.Notation = (() => {
  const INST = {
    hh: { key: "g/5/x2", name: "하이햇" },
    oh: { key: "g/5/x2", name: "오픈하이햇", open: true },
    rd: { key: "f/5/x2", name: "라이드" },
    cr: { key: "a/5/x2", name: "크래시" },
    sn: { key: "c/5", name: "스네어" },
    ht: { key: "e/5", name: "하이탐" },
    mt: { key: "d/5", name: "미드탐" },
    ft: { key: "a/4", name: "플로어탐" },
    bd: { key: "f/4", name: "킥" },
  };
  const UNITS = { 1: 32, 2: 16, 4: 8, 8: 4, 16: 2, 32: 1 };

  function parseVoice(text, where) {
    const out = [];
    let pos = 0;
    for (const tok of text.trim().split(/\s+/).filter(Boolean)) {
      const m = tok.match(/^([a-z!+]+):(\d+)(\.?)$/);
      if (!m) throw new Error(`${where}: "${tok}"을(를) 읽을 수 없어요`);
      const [, head, durStr, dot] = m;
      const base = UNITS[durStr];
      if (!base) throw new Error(`${where}: 길이 ${durStr}은(는) 쓸 수 없어요`);
      const units = dot ? base * 1.5 : base;
      const rest = head === "r";
      const hits = rest
        ? []
        : head.split("+").map((h) => {
            const accent = h.endsWith("!");
            const id = h.replace("!", "");
            if (!INST[id]) throw new Error(`${where}: 악기 "${id}"을(를) 모르겠어요`);
            return { id, accent };
          });
      out.push({ pos, units, dur: durStr, dot: !!dot, rest, hits });
      pos += units;
    }
    return { notes: out, length: pos };
  }

  function parseSong(song) {
    const barUnits = (32 / song.time[1]) * song.time[0];
    const bars = song.bars.map((b, i) => {
      const up = parseVoice(b.up || "r:1", `${i + 1}마디 윗성부`);
      const down = parseVoice(b.down || "", `${i + 1}마디 아랫성부`);
      return { up: up.notes, down: down.notes, start: i * barUnits, note: b.note || "" };
    });
    const events = new Map(); // 절대 위치 -> [{id, accent}]
    bars.forEach((bar) => {
      for (const n of [...bar.up, ...bar.down]) {
        if (n.rest) continue;
        const at = bar.start + n.pos;
        if (!events.has(at)) events.set(at, []);
        events.get(at).push(...n.hits);
      }
    });
    return { bars, barUnits, total: bars.length * barUnits, events };
  }

  return { INST, parseSong };
})();
