// Bruitages synthétisés (pas de fichiers audio) : alertes, drapeaux, safety car, clics
let ctx: AudioContext | null = null;
let volume = 0.5;

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
}

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', delay = 0, gain = 0.15) {
  const a = ac();
  if (!a || volume <= 0) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t0 = a.currentTime + delay;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain * volume, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

export const sfx = {
  click: () => tone(880, 0.06, 'triangle', 0, 0.08),
  incident: () => { tone(660, 0.14, 'square', 0, 0.09); tone(520, 0.2, 'square', 0.16, 0.09); },
  flag: () => { tone(740, 0.1, 'sawtooth', 0, 0.06); tone(740, 0.1, 'sawtooth', 0.15, 0.06); },
  sc: () => { for (let i = 0; i < 3; i++) tone(i % 2 ? 600 : 800, 0.18, 'sine', i * 0.2, 0.1); },
  red: () => { tone(300, 0.5, 'sawtooth', 0, 0.1); },
  decision: () => tone(520, 0.12, 'triangle', 0, 0.1),
  radio: () => { tone(1200, 0.04, 'square', 0, 0.04); tone(1500, 0.04, 'square', 0.06, 0.04); },
  chequered: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.16, 'triangle', i * 0.12, 0.1)); }
};
