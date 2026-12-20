// VexFlow로 악보를 그리고, 시간(칸) <-> 화면 x 좌표 대응표를 만들어요.

window.Score = (() => {
  const VF = Vex.Flow;
  const ROW_H = 170;
  const TOP = 40;

  function makeNote(n, stemDir) {
    const keys = n.rest
      ? [stemDir > 0 ? "c/5" : "e/4"]
      : n.hits.map((h) => Notation.INST[h.id].key);
    const note = new VF.StaveNote({
      clef: "percussion",
      keys,
      duration: n.dur + (n.dot ? "d" : "") + (n.rest ? "r" : ""),
      stem_direction: stemDir,
      auto_stem: false,
    });
    if (n.dot) VF.Dot.buildAndAttach([note], { all: true });
    if (n.hits.some((h) => h.accent)) {
      note.addModifier(
        new VF.Articulation("a>").setPosition(stemDir > 0 ? VF.Modifier.Position.ABOVE : VF.Modifier.Position.BELOW),
        0
      );
    }
    if (n.hits.some((h) => h.id === "oh")) {
      note.addModifier(new VF.Annotation("o").setVerticalJustification(VF.Annotation.VerticalJustify.TOP), 0);
    }
    return note;
  }

  // el: 악보를 넣을 div. 반환값: { rows:[{y,h}], anchors:[{u,x,row}] }
  function render(el, parsed, song) {
    el.innerHTML = "";
    const width = Math.max(280, el.clientWidth);
    const firstExtra = 70; // 음자리표 + 박자표 자리
    const zoom = width > 700 ? 1.35 : 1;
    const minW = (bar) => 60 + Math.max(bar.up.length, bar.down.length) * 21;
    // 한 줄에 들어갈 마디 수 (가장 많은 음표가 있는 마디 기준)
    const widest = Math.max(...parsed.bars.map(minW));
    const perRow = Math.max(1, Math.min(parsed.bars.length, 4, Math.floor((width / zoom - firstExtra) / widest)));
    const L = Math.max(width / zoom, firstExtra + widest * perRow + 10); // 그릴 때 쓰는 가로 크기
    const scale = width / L;
    const nRows = Math.ceil(parsed.bars.length / perRow);
    const renderer = new VF.Renderer(el, VF.Renderer.Backends.SVG);
    renderer.resize(width, Math.ceil(nRows * ROW_H * scale) + 4);
    const ctx = renderer.getContext();
    ctx.svg.setAttribute("viewBox", `0 0 ${L} ${nRows * ROW_H + 4 / scale}`);
    const anchors = [];
    const rows = [];
    const beatGroups = [new VF.Fraction(song.time[1] === 8 ? 3 : 1, song.time[1] === 8 ? 8 : 4)];

    parsed.bars.forEach((bar, i) => {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const usable = L - 10;
      const barW = (usable - firstExtra) / perRow;
      const x = 5 + (col === 0 ? 0 : firstExtra + col * barW);
      const w = col === 0 ? barW + firstExtra : barW;
      const y = row * ROW_H + TOP - 30;
      if (col === 0) rows[row] = { y: row * ROW_H, h: ROW_H };

      const stave = new VF.Stave(x, y, w);
      if (col === 0) stave.addClef("percussion");
      if (i === 0) stave.addTimeSignature(song.time.join("/"));
      if (i === parsed.bars.length - 1) stave.setEndBarType(VF.Barline.type.END);
      if (col === 0 && i > 0) stave.setMeasure(i + 1);
      if (bar.note) stave.setText(bar.note, VF.Modifier.Position.ABOVE, { shift_y: -8, justification: VF.TextNote.Justification.LEFT });
      stave.setContext(ctx).draw();

      const upNotes = bar.up.map((n) => makeNote(n, 1));
      const downNotes = bar.down.map((n) => makeNote(n, -1));
      const voices = [];
      const mk = (notes) => {
        const v = new VF.Voice({ num_beats: song.time[0], beat_value: song.time[1] }).setMode(VF.Voice.Mode.SOFT);
        v.addTickables(notes);
        voices.push(v);
        return v;
      };
      mk(upNotes);
      if (downNotes.length) mk(downNotes);
      const beams = [
        ...VF.Beam.generateBeams(upNotes, { groups: beatGroups, stem_direction: 1, beam_rests: false }),
        ...(downNotes.length
          ? VF.Beam.generateBeams(downNotes, { groups: beatGroups, stem_direction: -1, beam_rests: false })
          : []),
      ];
      const noteStart = stave.getNoteStartX();
      const fmtW = x + w - noteStart - 18;
      new VF.Formatter().joinVoices(voices).format(voices, fmtW);
      voices.forEach((v) => v.draw(ctx, stave));
      beams.forEach((b) => b.setContext(ctx).draw());

      const pts = new Map();
      const add = (notes, src) =>
        notes.forEach((vn, k) => {
          const u = bar.start + src[k].pos;
          const nx = vn.getAbsoluteX() + 6;
          if (!pts.has(u) || pts.get(u) > nx) pts.set(u, nx);
        });
      add(upNotes, bar.up);
      add(downNotes, bar.down);
      [...pts.entries()].sort((a, b) => a[0] - b[0]).forEach(([u, px]) => anchors.push({ u, x: px, row }));
      anchors.push({ u: bar.start + parsed.barUnits, x: x + w - 6, row, end: true });
    });
    anchors.forEach((a) => (a.x *= scale));
    rows.forEach((r) => { r.y *= scale; r.h *= scale; });
    return { rows, anchors, width, rowH: ROW_H * scale };
  }

  // 시간(칸) -> {x,row}
  function xAt(layout, u) {
    const a = layout.anchors;
    for (let i = 0; i < a.length - 1; i++) {
      const p = a[i];
      const q = a[i + 1];
      if (u >= p.u && u <= q.u && !p.end) {
        if (q.row !== p.row) return { x: p.x, row: p.row };
        const t = q.u === p.u ? 0 : (u - p.u) / (q.u - p.u);
        return { x: p.x + t * (q.x - p.x), row: p.row };
      }
    }
    const last = a[a.length - 1];
    return { x: last.x, row: last.row };
  }

  // 화면 좌표 -> 가장 가까운 음표 시작 칸
  function nearestUnit(layout, x, row) {
    let best = null;
    for (const p of layout.anchors) {
      if (p.row !== row) continue;
      const d = Math.abs(p.x - x);
      if (!best || d < best.d) best = { d, u: p.u };
    }
    return best ? best.u : 0;
  }

  return { render, xAt, nearestUnit, ROW_H };
})();
