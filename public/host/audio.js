// Synthesised sounds. Silent until the first key or click on the Mac (browser rule).
let ctx = null, out = null, muted = false, motor = null, noiseBuf = null;
export function unlock() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      out = ctx.createGain(); out.gain.value = muted ? 0 : 0.5;
      const comp = ctx.createDynamicsCompressor(); out.connect(comp); comp.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
}
export function setMuted(m) { muted = m; if (ctx) out.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.02); }
export const isMuted = () => muted;
const on = () => ctx && ctx.state === 'running' && !muted;
function tone(f, len, { type = 'triangle', vol = 0.25, to = f, at = 0 } = {}) {
  if (!on()) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
}
function noise(len, f, vol, { to = f, at = 0, q = 0.8 } = {}) {
  if (!on()) return;
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 0.3, len);
}
const tune = (beat, ...ns) => { let at = 0; for (const [f, n] of ns) { if (f) tone(f, beat * n * 1.5, { at, vol: 0.24 }); at += beat * n; } };   // [Hz, beats], 0 = rest
const run = (fs, step, len, vol) => fs.forEach((f, i) => tone(f, len, { at: i * step, vol }));
export const sfx = {
  beep: () => tone(440, 0.22, { vol: 0.4 }),
  go: () => { tone(880, 0.6, { vol: 0.45 }); tone(1320, 0.6, { vol: 0.2 }); },
  bump: ({ power = 0.4 } = {}) => { noise(0.12, 420, 0.25 + power * 0.5, { to: 160 }); tone(150, 0.12, { to: 70, vol: 0.2 + power * 0.25 }); },
  star: () => run([988, 1319, 1760], 0.06, 0.16, 0.18),
  boost: () => { noise(0.6, 500, 0.35, { to: 2600 }); tone(180, 0.5, { type: 'sawtooth', to: 520, vol: 0.08 }); },
  lap: () => run([659, 784, 1047], 0.1, 0.22, 0.25),
  finish: () => run([523, 659, 784, 1047, 1319], 0.11, 0.4, 0.28),
  respawn: () => tone(300, 0.35, { to: 700, vol: 0.18, type: 'sine' }),
  join: () => run([523, 784], 0.09, 0.18, 0.2),
  coin: () => run([1319, 1976], 0.07, 0.2, 0.14),
  upgrade: () => { noise(0.08, 2400, 0.25, { q: 4 }); run([523, 698, 1047], 0.07, 0.2, 0.2); },
  tireLow: () => { tone(392, 0.16, { vol: 0.2 }); tone(294, 0.26, { at: 0.17, vol: 0.2 }); },
  pitStop: () => { noise(0.5, 1800, 0.22, { to: 500 }); tone(110, 0.16, { at: 0.4, to: 80, vol: 0.35 }); },          // air jack, then a thud
  pitWork: () => { for (let i = 0; i < 5; i++) noise(0.045, 3000, 0.22, { at: i * 0.07, q: 6 }); },                   // ratchet
  tick: () => tone(1200, 0.05, { vol: 0.09 }), move: () => noise(0.18, 900, 0.18, { to: 1600 }),
  plates: () => [0, 0.11, 0.2, 0.34].forEach((t, i) => tone(1900 + i * 260, 0.16, { at: t, vol: 0.13, to: 1700 + i * 260 })),
  dishes: () => { run([392, 370, 349], 0.22, 0.24, 0.26); tone(330, 0.8, { at: 0.66, to: 262, vol: 0.28 }); for (let i = 0; i < 3; i++) tone(2100 - i * 200, 0.2, { at: 1.1 + i * 0.1, vol: 0.12 }); },
  // One sound per stake theme (shared/stakes.js). The bin lorry plays Für Elise as in Taiwan, the gifts Jingle Bells: both out of copyright.
  trash: () => tune(0.17, [1319, 1], [1245, 1], [1319, 1], [1245, 1], [1319, 1], [988, 1], [1175, 1], [1047, 1], [880, 3], [523, 1], [659, 1], [880, 1], [988, 3]),
  gift: () => tune(0.19, [659, 1], [659, 1], [659, 2], [659, 1], [659, 1], [659, 2], [659, 1], [784, 1], [523, 1.5], [587, 0.5], [659, 4]),
  king: () => tune(0.13, [523, 1], [523, 1], [523, 1], [698, 3], [659, 1], [698, 1], [784, 1], [1047, 5]),
  song: () => { noise(0.5, 2600, 0.12, { to: 3400, q: 9 }); run([523, 587, 659, 698, 784], 0.16, 0.2, 0.2); tone(740, 0.9, { at: 0.85, to: 600, vol: 0.26 }); },   // mic squeal, a scale, a wrong last note
  bill: () => { for (let i = 0; i < 18; i++) noise(0.05, 2200 + (i % 3) * 300, 0.13, { at: i * 0.12, q: 5 }); run([1760, 2349], 0.08, 0.5, 0.16); },
  drive: () => { tone(415, 0.16, { type: 'square', vol: 0.1 }); tone(415, 0.42, { type: 'square', vol: 0.1, at: 0.26 }); for (let i = 0; i < 3; i++) noise(0.7, 180, 0.3, { at: 1.1 + i * 1.1, to: 320, q: 4 }); },   // horn, then snoring
  drink: () => { for (let i = 0; i < 7; i++) tone(300 + i * 45, 0.09, { at: i * 0.12, to: 520 + i * 50, vol: 0.2, type: 'sine' }); noise(0.5, 700, 0.3, { at: 0.9, to: 1500, q: 5 }); },
  itemGet: () => run([587, 880, 1175], 0.05, 0.12, 0.16),
  banana: () => tone(500, 0.4, { to: 190, vol: 0.25, type: 'sine' }), band: () => { tone(220, 0.22, { to: 880, vol: 0.25 }); noise(0.15, 1500, 0.2); }, glue: () => { noise(0.35, 260, 0.4, { to: 90, q: 3 }); tone(120, 0.3, { to: 60, vol: 0.25, type: 'sine' }); },
  itemHit: () => { tone(660, 0.5, { to: 110, vol: 0.3, type: 'square' }); noise(0.2, 600, 0.45, { to: 150 }); },
  pitDone: () => { noise(0.3, 700, 0.25, { to: 2400 }); run([784, 1175], 0.09, 0.2, 0.22); },
};
// One soft toy-motor hum for the whole field. level 0..1.
export function hum(level) {
  if (!ctx || ctx.state !== 'running') return;
  if (!motor) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 700; g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g).connect(out); o.start(); o2.start(); motor = { o, o2, g };
  }
  const t = ctx.currentTime;
  motor.o.frequency.setTargetAtTime(70 + level * 120, t, 0.1); motor.o2.frequency.setTargetAtTime(71.5 + level * 181, t, 0.1);
  motor.g.gain.setTargetAtTime(level > 0.01 ? 0.02 + level * 0.035 : 0, t, 0.12);
}
