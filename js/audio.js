// 실제 어쿠스틱 드럼 녹음(SM Drums, 퍼블릭 도메인)을 재생해요.
// 소리 파일을 불러오기 전에는 합성한 소리로 대신 재생해요.

window.DrumAudio = (() => {
  let ctx = null;
  let noise = null;
  let master = null;

  function init() {
    if (ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function env(t, peak, decay) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    g.connect(master);
    return g;
  }

  function noiseHit(t, type, freq, peak, decay, q = 1) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(env(t, peak, decay));
    src.start(t);
    src.stop(t + decay + 0.05);
  }

  function toneHit(t, from, to, peak, decay, type = "sine") {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + decay * 0.8);
    o.connect(env(t, peak, decay));
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  const SOUNDS = {
    bd: (t, v) => { toneHit(t, 140, 45, 1.0 * v, 0.45); noiseHit(t, "lowpass", 1200, 0.15 * v, 0.02); },
    sn: (t, v) => { noiseHit(t, "highpass", 1500, 0.55 * v, 0.18); toneHit(t, 260, 180, 0.35 * v, 0.1, "triangle"); },
    hh: (t, v) => noiseHit(t, "highpass", 7500, 0.35 * v, 0.05),
    oh: (t, v) => noiseHit(t, "highpass", 7000, 0.35 * v, 0.4),
    rd: (t, v) => { noiseHit(t, "bandpass", 9000, 0.3 * v, 0.5, 2); toneHit(t, 2400, 2300, 0.05 * v, 0.4, "triangle"); },
    cr: (t, v) => noiseHit(t, "highpass", 4500, 0.6 * v, 1.4),
    ht: (t, v) => toneHit(t, 260, 190, 0.7 * v, 0.3),
    mt: (t, v) => toneHit(t, 200, 145, 0.7 * v, 0.35),
    ft: (t, v) => toneHit(t, 140, 95, 0.8 * v, 0.45),
    click: (t, v) => toneHit(t, v >= 1 ? 1600 : 1100, v >= 1 ? 1600 : 1100, 0.25, 0.04, "square"),
  };

  const KIT = ["bd", "sn", "hh", "oh", "rd", "cr", "ht", "mt", "ft"];
  const MIX = { hh: 0.55, oh: 0.6, rd: 0.6, cr: 0.7, bd: 1.0, sn: 0.9, ht: 0.85, mt: 0.85, ft: 0.9 };
  const buffers = {};
  let loading = null;

  // 소리 파일 불러오기. onProgress(받은 개수, 전체 개수)
  function load(onProgress) {
    if (loading) return loading;
    init();
    const files = KIT.flatMap((k) => [`${k}_hi`, `${k}_lo`]);
    let done = 0;
    loading = Promise.all(
      files.map(async (name) => {
        try {
          const res = await fetch(`sounds/${name}.mp3`);
          const data = await res.arrayBuffer();
          buffers[name] = await new Promise((ok, no) => ctx.decodeAudioData(data, ok, no));
        } catch (e) {
          console.warn("소리를 못 불러왔어요:", name, e);
        }
        onProgress && onProgress(++done, files.length);
      })
    );
    return loading;
  }

  function play(id, t, accent) {
    if (id === "click") return SOUNDS.click(t, accent ? 1 : 0.75);
    const buf = buffers[`${id}_${accent || id === "bd" ? "hi" : "lo"}`];
    if (!buf) return (SOUNDS[id] || SOUNDS.sn)(t, accent ? 1 : 0.75);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = MIX[id] || 0.8;
    src.connect(g).connect(master);
    // 하이햇은 이전 소리를 끊어서 실제처럼 들리게
    if (id === "hh" || id === "oh") {
      if (lastHat && lastHat.t < t) lastHat.g.gain.setTargetAtTime(0, t, 0.01);
      lastHat = { g, t };
    }
    src.start(t);
  }
  let lastHat = null;

  return { init, load, play, get ctx() { return ctx; } };
})();
