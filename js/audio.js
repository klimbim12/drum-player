// Web Audio로 드럼 소리를 직접 합성해요 (녹음 파일 없이 동작).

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

  function play(id, t, accent) {
    (SOUNDS[id] || SOUNDS.sn)(t, accent ? 1 : 0.75);
  }

  return { init, play, get ctx() { return ctx; } };
})();
