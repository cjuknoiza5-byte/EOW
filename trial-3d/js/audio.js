// All sound is synthesised, so there are no audio files to load.
let ac, out, nb, on = true, mus;
export function startAudio() {
  if (ac) return ac.resume(); const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
  ac = new A(); out = ac.createGain(); out.gain.value = on ? .7 : 0; const cp = ac.createDynamicsCompressor(); out.connect(cp).connect(ac.destination);
  nb = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const wind = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), lg = ac.createGain(); wind.buffer = nb; wind.loop = true; f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = .6; g.gain.value = .035; l.frequency.value = .13; lg.gain.value = .02; l.connect(lg).connect(g.gain); wind.connect(f).connect(g).connect(out); wind.start(); l.start();
  music();
}
export function setSound(v) { on = v; if (ac) out.gain.setTargetAtTime(v ? .7 : 0, ac.currentTime, .05); }
export function pauseAudio(p) { if (ac) p ? ac.suspend() : ac.resume(); }
const env = (g, t, a, v, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
function noise(f0, f1, dur, v, q = 1, type = 'bandpass', delay = 0, a = .01) { if (!ac || !on) return; const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = nb; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); env(g, t, a, v, dur); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * .5, dur + a + .05); }
function tone(f0, f1, dur, v, type = 'sine', delay = 0, a = .004) { if (!ac || !on) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); env(g, t, a, v, dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + a + .05); }
function pluck(f, v, delay = 0) { tone(f, f * .998, 1.7, v, 'triangle', delay); tone(f * 2.001, f * 2, .7, v * .35, 'sine', delay); tone(f * 3, f * 2.99, .25, v * .2, 'sine', delay); }
function music() { const S = [146.8, 174.6, 196, 220, 261.6, 293.7, 349.2, 392, 440, 523.3]; let i = 5, n = 0; clearInterval(mus); mus = setInterval(() => { if (!on || ac.state !== 'running') return; n++; if (n % 8 === 1) pluck(S[[0, 2, 1, 3][(n >> 3) % 4]] / 2, .085); if (Math.random() < .58) { i = Math.max(3, Math.min(9, i + (Math.random() * 5 | 0) - 2)); pluck(S[i], .05 + Math.random() * .03); if (Math.random() < .2) pluck(S[Math.max(0, i - 2)], .035, .17); } }, 430); }
export const sfx = {
  swing: () => noise(900, 3800, .16, .22, 1.2), hit: () => { noise(2600, 500, .13, .4, .8); tone(170, 60, .14, .4); tone(2400, 1500, .16, .05, 'square'); }, hurt: () => { noise(700, 200, .2, .35); tone(140, 60, .2, .35); },
  crescent: () => { noise(300, 4200, .5, .45, .9); noise(160, 60, .9, .6, .7, 'lowpass', .05); tone(660, 220, .6, .09, 'sawtooth'); }, rise: () => { for (let i = 0; i < 9; i++) tone(700 + i * 130, 760 + i * 135, .5, .035, 'sine', i * .05); noise(1200, 5000, .8, .12, 2); }, sword: () => { tone(2100 + Math.random() * 900, 1300, .22, .045, 'triangle'); noise(900, 160, .16, .22, .8); },
  boom: () => { tone(110, 26, 1.1, .85); noise(1200, 60, 1.0, .75, .5, 'lowpass'); noise(3000, 700, .35, .2); }, dragon: () => { tone(95, 210, 1.0, .22, 'sawtooth', 0, .2); tone(142, 330, 1.2, .13, 'sawtooth', .1, .25); noise(260, 1500, 1.5, .3, .8, 'bandpass', 0, .3); }, dash: () => noise(700, 2600, .22, .25, .8), jump: () => noise(400, 1500, .28, .16, .8),
  roar: () => { tone(120, 48, 1.3, .4, 'sawtooth', 0, .1); tone(83, 40, 1.4, .4, 'square', 0, .1); noise(700, 180, 1.3, .5, .6, 'bandpass', 0, .1); }, win: () => [0, 2, 4, 5, 7].forEach((k, i) => pluck([293.7, 349.2, 392, 440, 523.3, 587.3, 0, 784][k], .16, i * .14))
};
