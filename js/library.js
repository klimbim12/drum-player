// 내 악보 목록 (이 브라우저에 저장) + 고치기용 텍스트 형식.

window.Library = (() => {
  const KEY = "drum-player:songs";

  function list() {
    let mine = [];
    try {
      mine = JSON.parse(localStorage.getItem(KEY) || "[]");
    } catch {}
    return [{ ...window.SONG, id: "sample", builtin: true }, ...mine];
  }

  function save(song) {
    const mine = list().filter((s) => !s.builtin);
    if (!song.id || song.builtin) song = { ...song, id: "s" + Date.now().toString(36), builtin: false };
    const i = mine.findIndex((s) => s.id === song.id);
    if (i >= 0) mine[i] = song;
    else mine.unshift(song);
    try {
      localStorage.setItem(KEY, JSON.stringify(mine));
    } catch {
      throw new Error("저장 공간이 부족해서 저장하지 못했어요.");
    }
    return song;
  }

  function remove(id) {
    const mine = list().filter((s) => !s.builtin && s.id !== id);
    try {
      localStorage.setItem(KEY, JSON.stringify(mine));
    } catch {}
  }

  // 곡 <-> 고치기 텍스트
  // 한 줄에 한 마디: "윗성부 | 아랫성부   # 메모"
  function toText(song) {
    const head = [`제목: ${song.title}`, `템포: ${song.bpm}`, `박자: ${song.time.join("/")}`, ""];
    const bars = song.bars.map((b) => `${b.up} | ${b.down}${b.note ? `   # ${b.note}` : ""}`);
    return head.concat(bars).join("\n");
  }

  function fromText(text, base) {
    const song = { ...base, bars: [] };
    text.split("\n").forEach((raw, i) => {
      const line = raw.trim();
      if (!line) return;
      const m = line.match(/^(제목|템포|박자)\s*:\s*(.*)$/);
      if (m) {
        if (m[1] === "제목") song.title = m[2].trim() || song.title;
        if (m[1] === "템포") song.bpm = Math.max(20, Math.min(300, parseInt(m[2], 10) || song.bpm));
        if (m[1] === "박자") {
          const t = m[2].match(/(\d+)\s*\/\s*(\d+)/);
          if (t) song.time = [+t[1], +t[2]];
        }
        return;
      }
      const [body, note = ""] = line.split("#");
      const [up = "", down = ""] = body.split("|");
      song.bars.push({ up: up.trim(), down: down.trim(), note: note.trim(), line: i + 1 });
    });
    return song;
  }

  // 마디마다 길이가 맞는지 검사 -> [{bar, line, msg}]
  function check(song) {
    const problems = [];
    const want = (32 / song.time[1]) * song.time[0];
    song.bars.forEach((b, i) => {
      const where = `${i + 1}마디`;
      try {
        const one = Notation.parseSong({ ...song, bars: [b] });
        for (const [voice, name] of [["up", "윗성부"], ["down", "아랫성부"]]) {
          if (!b[voice]) continue;
          const len = one.bars[0][voice].reduce((s, n) => s + n.units, 0);
          if (len !== want) problems.push({ bar: i, line: b.line, msg: `${where} ${name} 길이가 ${len > want ? "깁니다" : "짧아요"} (${len}/${want}칸, 32분음표 기준)` });
        }
      } catch (e) {
        problems.push({ bar: i, line: b.line, msg: e.message.replace(/^1마디/, where) });
      }
    });
    return problems;
  }

  return { list, save, remove, toText, fromText, check };
})();
