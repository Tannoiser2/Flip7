// Suoni sintetizzati (nessun file audio da scaricare).
let ctx = null;
export function sbloccaAudio() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) { /* niente audio */ }
}
function nota(f, t0, dur, tipo = 'sine', vol = 0.2, f2 = null) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(f, ctx.currentTime + t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, ctx.currentTime + t0 + dur);
  g.gain.setValueAtTime(0.0001, ctx.currentTime + t0);
  g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + t0);
  o.stop(ctx.currentTime + t0 + dur + 0.05);
}
function rumore(t0, dur, vol = 0.3, filtro = 1200) {
  if (!ctx) return;
  const n = Math.floor(ctx.sampleRate * dur), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = b; f.type = 'lowpass'; f.frequency.value = filtro; g.gain.value = vol;
  s.connect(f).connect(g).connect(ctx.destination);
  s.start(ctx.currentTime + t0);
}
const SUONI = {
  carta() { rumore(0, 0.09, 0.35, 3800); },
  numero() { rumore(0, 0.07, 0.25, 3800); nota(660, 0.05, 0.12, 'triangle', 0.1); },
  sballa() { nota(420, 0, 0.5, 'sawtooth', 0.1, 110); nota(210, 0.05, 0.55, 'square', 0.05, 70); },
  ferma() { nota(784, 0, 0.1, 'square', 0.06); nota(1175, 0.09, 0.2, 'square', 0.06); },
  azione() { nota(300, 0, 0.25, 'sawtooth', 0.07, 1200); nota(1500, 0.22, 0.18, 'triangle', 0.1); },
  mod() { nota(880, 0, 0.1, 'triangle', 0.12); nota(1320, 0.08, 0.16, 'triangle', 0.1); },
  salvo() { [523, 784, 1047].forEach((f, i) => nota(f, i * 0.07, 0.16, 'sine', 0.14)); },
  flip7() { [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => { nota(f, i * 0.09, 0.22, 'square', 0.07); nota(f / 2, i * 0.09, 0.22, 'triangle', 0.08); }); },
  round() { [392, 523, 659].forEach((f, i) => nota(f, i * 0.1, 0.18, 'triangle', 0.12)); },
  vittoria() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => nota(f, i * 0.14, 0.3, 'square', 0.07)); },
  tocca() { nota(880, 0, 0.12, 'sine', 0.25); nota(1320, 0.13, 0.25, 'sine', 0.25); },
  click() { nota(700, 0, 0.05, 'triangle', 0.1); },
};
export function suona(n) { try { sbloccaAudio(); SUONI[n]?.(); } catch (e) { /* ok */ } }
