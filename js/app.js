{
  const $ = (id) => document.getElementById(id);
  let song = null;
  let parsed = null;

  const state = {
    bpm: 80,
    loop: true,
    metro: false,
    sel: null, // {a, b} 칸 단위
    pos: 0, // 정지 상태의 위치
    playing: false,
  };
  let layout = null;
  let timer = null;
  let nextUnit = 0;
  let nextTime = 0;
  let marks = []; // [{t, u}] 예약된 칸과 시각 (커서용)
  let raf = 0;

  const stepSec = () => 60 / state.bpm / 8; // 32분음표 길이(초)
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // ---------- 악보 ----------
  const scoreEl = $("score");
  const overlay = $("overlay");
  function draw() {
    if (!parsed) return;
    layout = Score.render(scoreEl, parsed, song);
    drawSel();
    drawCursor(state.playing ? currentUnit() : state.pos);
  }
  const ro = new ResizeObserver(() => {
    if (layout && Math.abs(layout.width - scoreEl.clientWidth) < 2) return;
    draw();
  });
  ro.observe(scoreEl);

  function boxesFor(a, b) {
    // 구간 [a,b)를 줄별 사각형으로
    const out = [];
    const p = Score.xAt(layout, a);
    const q = Score.xAt(layout, b);
    for (let r = p.row; r <= q.row; r++) {
      const rowAnchors = layout.anchors.filter((k) => k.row === r);
      const left = r === p.row ? p.x : rowAnchors[0].x;
      let right = r === q.row ? q.x : rowAnchors[rowAnchors.length - 1].x;
      if (r === q.row && b === parsed.total) right = rowAnchors[rowAnchors.length - 1].x;
      if (right > left) out.push({ row: r, left: left - 8, w: right - left });
    }
    return out;
  }

  function drawSel() {
    overlay.querySelectorAll(".sel").forEach((e) => e.remove());
    const { sel } = state;
    $("clear").hidden = !sel;
    $("selinfo").textContent = sel ? selText(sel) : "전체 곡";
    if (!sel || !layout) return drawTimeline();
    for (const bx of boxesFor(sel.a, sel.b)) {
      const d = document.createElement("div");
      d.className = "sel";
      d.style.cssText = `left:${bx.left}px;width:${bx.w}px;top:${bx.row * layout.rowH}px;height:${layout.rowH - 10}px`;
      overlay.appendChild(d);
    }
    drawTimeline();
  }

  function beatName(u) {
    const bu = parsed.barUnits;
    const bar = Math.floor(u / bu) + 1;
    const beat = (u % bu) / (32 / song.time[1]) + 1;
    const whole = Math.floor(beat);
    const frac = { 0: "", 0.25: "¼", 0.5: "½", 0.75: "¾" }[beat - whole];
    return `${bar}마디 ${frac === undefined ? beat.toFixed(3).replace(/0+$/, "") : whole + frac}박`;
  }
  function selText(s) {
    return `${beatName(s.a)} ~ ${s.b >= parsed.total ? "끝" : beatName(s.b)}`;
  }

  const cursor = $("cursor");
  function drawCursor(u) {
    if (!layout) return;
    const p = Score.xAt(layout, u);
    cursor.style.transform = `translate(${p.x - 2}px, ${p.row * layout.rowH}px)`;
    cursor.style.height = `${layout.rowH - 10}px`;
    const s = stepSec();
    $("now").textContent = fmt(u * s);
    $("total").textContent = fmt(parsed.total * s);
    $("progress").style.width = `${(u / parsed.total) * 100}%`;
  }

  function drawTimeline() {
    const sr = $("tlsel");
    if (!state.sel) return (sr.hidden = true);
    sr.hidden = false;
    sr.style.left = `${(state.sel.a / parsed.total) * 100}%`;
    sr.style.width = `${((state.sel.b - state.sel.a) / parsed.total) * 100}%`;
  }

  // 드래그로 구간 고르기, 탭하면 그 박만 선택
  let drag = null;
  function hit(e) {
    const r = overlay.getBoundingClientRect();
    const x = e.clientX - r.left;
    const row = Math.max(0, Math.min(layout.rows.length - 1, Math.floor((e.clientY - r.top) / layout.rowH)));
    return { x, row, u: Score.nearestUnit(layout, x, row) };
  }
  overlay.addEventListener("pointerdown", (e) => {
    if (!layout) return;
    overlay.setPointerCapture(e.pointerId);
    drag = { start: hit(e), moved: false, x0: e.clientX, y0: e.clientY };
  });
  overlay.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8 && !drag.moved) return;
    drag.moved = true;
    const h = hit(e);
    let a = Math.min(drag.start.u, h.u);
    let b = Math.max(drag.start.u, h.u);
    // 끝점은 그 음표를 포함하도록 다음 음표 시작까지
    b = nextAnchor(b);
    if (b > a) setSel({ a, b }, false);
  });
  overlay.addEventListener("pointerup", (e) => {
    if (!drag) return;
    if (!drag.moved) {
      const beat = 32 / song.time[1];
      const u = drag.start.u;
      const a = Math.floor(u / beat) * beat;
      setSel({ a, b: a + beat }, true);
    } else setSel(state.sel, true);
    drag = null;
  });
  overlay.addEventListener("pointercancel", () => (drag = null));

  function nextAnchor(u) {
    const n = layout.anchors.find((k) => k.u > u);
    return n ? n.u : parsed.total;
  }

  function setSel(sel, commit) {
    state.sel = sel;
    drawSel();
    if (commit && sel) {
      if (!state.playing) {
        state.pos = sel.a;
        drawCursor(state.pos);
      } else if (currentUnit() < sel.a || currentUnit() >= sel.b) jumpTo(sel.a);
    }
    save();
  }

  // 타임라인 탭 = 그 위치로 이동
  $("timeline").addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const u = Math.round(((e.clientX - r.left) / r.width) * parsed.total);
    if (state.playing) jumpTo(u);
    else {
      state.pos = Math.max(0, Math.min(parsed.total - 1, u));
      drawCursor(state.pos);
    }
  });

  // ---------- 재생 ----------
  function range() {
    return state.sel && state.loop ? state.sel : { a: 0, b: parsed.total };
  }

  function tick() {
    const ctx = DrumAudio.ctx;
    const ahead = ctx.currentTime + 0.12;
    while (nextTime < ahead) {
      const { a, b } = range();
      if (nextUnit >= b) {
        if (state.loop) nextUnit = a;
        else {
          stopAt(nextTime);
          return;
        }
      }
      const hits = parsed.events.get(nextUnit);
      if (hits) for (const h of hits) DrumAudio.play(h.id, nextTime, h.accent);
      if (state.metro && nextUnit % (32 / song.time[1]) === 0) {
        DrumAudio.play("click", nextTime, nextUnit % parsed.barUnits === 0);
      }
      marks.push({ t: nextTime, u: nextUnit });
      nextUnit += 1;
      nextTime += stepSec();
    }
    const now = ctx.currentTime;
    while (marks.length > 2 && marks[1].t <= now) marks.shift();
  }

  function currentUnit() {
    const ctx = DrumAudio.ctx;
    if (!ctx || !marks.length) return state.pos;
    const now = ctx.currentTime;
    let m = marks[0];
    for (const k of marks) if (k.t <= now) m = k;
    return Math.min(parsed.total, m.u + Math.max(0, Math.min(1, (now - m.t) / stepSec())));
  }

  function loopFrame() {
    drawCursor(currentUnit());
    raf = requestAnimationFrame(loopFrame);
  }

  function jumpTo(u) {
    nextUnit = Math.max(0, Math.min(parsed.total - 1, Math.round(u)));
    nextTime = DrumAudio.ctx.currentTime + 0.05;
    marks = [];
  }

  async function play() {
    const ctx = DrumAudio.init();
    if (ctx.state !== "running") await ctx.resume();
    await DrumAudio.load();
    const { a, b } = range();
    let start = state.pos;
    if (start < a || start >= b) start = a;
    nextUnit = start;
    nextTime = ctx.currentTime + 0.08;
    marks = [];
    state.playing = true;
    timer = setInterval(tick, 25);
    tick();
    raf = requestAnimationFrame(loopFrame);
    $("play").classList.add("on");
    $("play").setAttribute("aria-label", "정지");
  }

  function stop() {
    state.pos = state.playing ? Math.floor(currentUnit()) : state.pos;
    if (state.pos >= parsed.total) state.pos = 0;
    halt();
  }
  function stopAt() {
    state.pos = 0;
    halt();
  }
  function halt() {
    clearInterval(timer);
    cancelAnimationFrame(raf);
    state.playing = false;
    marks = [];
    $("play").classList.remove("on");
    $("play").setAttribute("aria-label", "재생");
    drawCursor(state.pos);
  }

  $("play").addEventListener("click", () => (state.playing ? stop() : play()));
  $("rewind").addEventListener("click", () => {
    const u = state.sel ? state.sel.a : 0;
    if (state.playing) jumpTo(u);
    else {
      state.pos = u;
      drawCursor(u);
    }
  });
  $("clear").addEventListener("click", () => setSel(null, true));
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !/INPUT|BUTTON/.test(e.target.tagName)) {
      e.preventDefault();
      state.playing ? stop() : play();
    }
  });

  // ---------- 속도·반복·메트로놈 ----------
  const bpmIn = $("bpm");
  function setBpm(v) {
    state.bpm = Math.max(30, Math.min(240, Math.round(v)));
    bpmIn.value = state.bpm;
    $("bpmval").textContent = state.bpm;
    $("pct").textContent = `${Math.round((state.bpm / song.bpm) * 100)}%`;
    document.querySelectorAll("[data-pct]").forEach((b) =>
      b.classList.toggle("on", Math.round((song.bpm * b.dataset.pct) / 100) === state.bpm)
    );
    if (!state.playing) drawCursor(state.pos);
    save();
  }
  bpmIn.addEventListener("input", () => setBpm(+bpmIn.value));
  $("slower").addEventListener("click", () => setBpm(state.bpm - 5));
  $("faster").addEventListener("click", () => setBpm(state.bpm + 5));
  document.querySelectorAll("[data-pct]").forEach((b) =>
    b.addEventListener("click", () => setBpm((song.bpm * b.dataset.pct) / 100))
  );

  function toggle(id, key) {
    const el = $(id);
    const sync = () => el.setAttribute("aria-pressed", String(state[key]));
    el.addEventListener("click", () => {
      state[key] = !state[key];
      sync();
      save();
    });
    return sync;
  }
  const syncLoop = toggle("loop", "loop");
  const syncMetro = toggle("metro", "metro");

  // ---------- 곡 불러오기·저장 (새로고침해도 유지) ----------
  const stateKey = () => "drum-player:state:" + song.id;
  function save() {
    if (!song) return;
    try {
      localStorage.setItem(stateKey(), JSON.stringify({ bpm: state.bpm, loop: state.loop, metro: state.metro, sel: state.sel }));
      localStorage.setItem("drum-player:last", song.id);
    } catch {}
  }

  function loadSong(s, restore) {
    if (state.playing) halt();
    song = s;
    parsed = Notation.parseSong(song);
    let saved = restore && restore.bpm ? restore : null;
    if (!saved) {
      try {
        saved = JSON.parse(localStorage.getItem(stateKey()) || "null");
      } catch {}
    }
    Object.assign(state, { bpm: song.bpm, sel: null, pos: 0 });
    if (saved) Object.assign(state, { bpm: saved.bpm || song.bpm, loop: saved.loop ?? true, metro: !!saved.metro, sel: saved.sel || null });
    if (state.sel && (state.sel.b > parsed.total || state.sel.a >= state.sel.b)) state.sel = null;
    $("title").textContent = song.title;
    $("meta").textContent = `${song.bars.length}마디 · ${song.time.join("/")} · 원곡 ${song.bpm} BPM`;
    $("origbpm").textContent = song.bpm;
    $("delsong").hidden = !!song.builtin;
    syncLoop();
    syncMetro();
    setBpm(state.bpm);
    if (state.sel) state.pos = state.sel.a;
    layout = null;
    draw();
    fillSongList();
    closeEditor();
  }

  function fillSongList() {
    const sel = $("songs");
    sel.innerHTML = "";
    for (const s of Library.list()) {
      const o = document.createElement("option");
      o.value = s.id;
      o.textContent = s.title;
      if (song && s.id === song.id) o.selected = true;
      sel.appendChild(o);
    }
  }
  $("songs").addEventListener("change", (e) => {
    const s = Library.list().find((x) => x.id === e.target.value);
    if (s) loadSong(s);
  });
  $("delsong").addEventListener("click", () => {
    if (song.builtin) return;
    const box = $("confirmdel");
    box.hidden = false;
  });
  $("delno").addEventListener("click", () => ($("confirmdel").hidden = true));
  $("delyes").addEventListener("click", () => {
    $("confirmdel").hidden = true;
    Library.remove(song.id);
    loadSong(Library.list()[0]);
  });

  // ---------- 악보 고치기 ----------
  function openEditor() {
    $("editor").hidden = false;
    $("edittext").value = Library.toText(song);
    $("editmsg").textContent = "";
    $("edit").setAttribute("aria-expanded", "true");
  }
  function closeEditor() {
    $("editor").hidden = true;
    $("edit").setAttribute("aria-expanded", "false");
  }
  $("edit").addEventListener("click", () => ($("editor").hidden ? openEditor() : closeEditor()));
  $("editcancel").addEventListener("click", closeEditor);
  $("editapply").addEventListener("click", () => {
    const next = Library.fromText($("edittext").value, song);
    const msg = $("editmsg");
    if (!next.bars.length) return (msg.textContent = "마디가 하나도 없어요.");
    const problems = Library.check(next);
    const hard = problems.filter((p) => !/길이가/.test(p.msg));
    if (hard.length) {
      msg.textContent = hard.map((p) => p.msg).join("\n");
      return;
    }
    next.bars = next.bars.map(({ up, down, note }) => ({ up, down, note }));
    try {
      loadSong(Library.save(next));
    } catch (e) {
      msg.textContent = e.message;
      return;
    }
    showWarnings(problems.map((p) => p.msg));
  });

  function showWarnings(list) {
    const box = $("warnings");
    box.hidden = !list.length;
    const ul = $("warnlist");
    ul.innerHTML = "";
    list.slice(0, 30).forEach((w) => {
      const li = document.createElement("li");
      li.textContent = w;
      ul.appendChild(li);
    });
  }

  // ---------- 화면 전환 ----------
  function show(view) {
    $("practice").hidden = view !== "practice";
    $("import").hidden = view !== "import";
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.view === view)));
    if (view === "practice" && song) draw();
  }
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => show(b.dataset.view)));

  Importer.init((converted) => {
    const s = Library.save({
      title: converted.title,
      bpm: converted.bpm,
      time: converted.time,
      bars: converted.bars,
    });
    loadSong(s);
    show("practice");
    const lens = Library.check(s).map((p) => p.msg);
    showWarnings([...converted.warnings, ...lens]);
  });

  function boot(d) {
    let last = null;
    try {
      last = localStorage.getItem("drum-player:last");
    } catch {}
    const list = Library.list();
    loadSong(list.find((s) => s.id === last) || list[0], d);
    DrumAudio.load((n, all) => {
      $("loadinfo").textContent = n < all ? `드럼 소리 불러오는 중 ${n}/${all}` : "";
    });
  }
  // Claude 데스크톱 앱에서 열면 '앱으로 설치' 버튼을 보여줘요
  (async () => {
    if (!window.claude || !window.claude.use) return;
    const desktop = await window.claude.use("desktop").catch(() => null);
    if (!desktop || desktop.fs || !desktop.install) return; // 이미 설치된 앱 안이거나 설치 불가
    const btn = $("install");
    const state = await desktop.install.state().catch(() => null);
    if (state === "available") {
      btn.hidden = false;
      btn.addEventListener("click", () => desktop.install.request().catch(() => {}));
    } else if (state === "installed" && desktop.install.open) {
      btn.hidden = false;
      btn.textContent = "설치한 앱으로 열기";
      btn.addEventListener("click", () => desktop.install.open().catch(() => {}));
    }
  })();

  const hot = window.claude && window.claude.hot;
  if (hot) hot.snapshot(() => ({ bpm: state.bpm, loop: state.loop, metro: state.metro, sel: state.sel }));
  hot && hot.ready ? hot.ready(boot) : boot((hot && hot.data) || {});
}
