// Procedural WebAudio sound: every effect is synthesised, no audio files ship with the game.
// The context only starts after the player's first click or keypress, as browsers require.

let ctx = null;
let master = null;
let muted = false;

export function ensureAudio() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export function isMuted() { return muted; }

function tone(freq, dur, type = "sine", vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, vol = 0.2, filterFreq = 1200, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = filterFreq;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const sfx = {
  select: () => tone(660, 0.07, "triangle", 0.12),
  cursor: () => tone(520, 0.04, "triangle", 0.05),
  moveStep: () => noiseBurst(0.05, 0.05, 500),
  confirm: () => { tone(523, 0.09, "triangle", 0.14); tone(784, 0.12, "triangle", 0.14, null, 0.07); },
  cancel: () => tone(330, 0.09, "triangle", 0.1, 220),
  sword: () => { noiseBurst(0.14, 0.22, 2600); tone(190, 0.12, "square", 0.08, 90); },
  bow: () => { noiseBurst(0.1, 0.14, 3400); tone(880, 0.16, "sine", 0.06, 440); },
  fire: () => { noiseBurst(0.32, 0.2, 700); tone(140, 0.3, "sawtooth", 0.07, 60); },
  tide: () => { noiseBurst(0.25, 0.12, 900); tone(392, 0.25, "sine", 0.1, 587); },
  miss: () => noiseBurst(0.16, 0.1, 1800),
  hurt: () => tone(160, 0.14, "square", 0.12, 80),
  crit: () => { tone(1180, 0.18, "square", 0.12, 590); noiseBurst(0.2, 0.2, 3000); },
  heal: () => { tone(659, 0.16, "sine", 0.12); tone(988, 0.22, "sine", 0.12, null, 0.1); },
  rally: () => { tone(440, 0.14, "triangle", 0.14); tone(554, 0.14, "triangle", 0.14, null, 0.1); tone(659, 0.2, "triangle", 0.14, null, 0.2); },
  death: () => tone(220, 0.45, "sawtooth", 0.1, 55),
  levelUp: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, "triangle", 0.13, null, i * 0.09)),
  phasePlayer: () => { tone(392, 0.14, "triangle", 0.13); tone(523, 0.18, "triangle", 0.13, null, 0.1); },
  phaseEnemy: () => { tone(233, 0.18, "sawtooth", 0.08); tone(175, 0.24, "sawtooth", 0.08, null, 0.12); },
  victory: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.24, "triangle", 0.14, null, i * 0.14)),
  defeat: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.32, "triangle", 0.13, null, i * 0.2)),
};
