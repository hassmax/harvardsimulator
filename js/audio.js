// All sound is synthesised: engines, skids, sirens, impacts, city ambience and four radio stations.
let ac, master, noiseBuf, eng, skid, sir, amb, rainG, music, musicBus;
const now = () => ac.currentTime;
export function initAudio() {
  if (ac) { ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createDynamicsCompressor(); const out = ac.createGain(); out.gain.value = .75; master.connect(out).connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const G = (v = 0, to = master) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; }, F = (t, f, q, to) => { const b = ac.createBiquadFilter(); b.type = t; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }, O = (t, f, to) => { const o = ac.createOscillator(); o.type = t; o.frequency.value = f; o.connect(to); o.start(); return o; }, Nz = to => { const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true; n.connect(to); n.start(); return n; };
    { const g = G(), f = F('lowpass', 400, 1.2, g), sh = ac.createWaveShaper(), cv = new Float32Array(256); for (let i = 0; i < 256; i++) cv[i] = Math.tanh((i / 128 - 1) * 2.6); sh.curve = cv; sh.connect(f); eng = { g, f, a: O('sawtooth', 50, sh), b: O('square', 25, G(.5, sh)), c: O('sawtooth', 75, G(.35, sh)) }; Nz(G(.05, sh)); }
    { const g = G(); Nz(F('bandpass', 1150, 5, g)); skid = g; } { const g = G(); sir = { g, o: O('sawtooth', 700, F('lowpass', 1900, .8, g)) }; } { const g = G(.035); Nz(F('lowpass', 240, .5, g)); amb = g; } { const g = G(); Nz(F('highpass', 1700, .4, g)); rainG = g; }
    musicBus = G(.0);
  } catch { ac = null; }
}
const ramp = (p, v, t = .06) => p.setTargetAtTime(v, now(), t);
export function engine(on, rpm, load, v) { if (!ac) return; ramp(eng.g.gain, on ? .05 + load * .07 : 0, .08); const f = 34 + rpm * 128; ramp(eng.a.frequency, f); ramp(eng.b.frequency, f / 2); ramp(eng.c.frequency, f * 1.503); ramp(eng.f.frequency, 260 + rpm * 1500 + load * 900); }
export function skidding(k) { if (ac) ramp(skid.gain, k * .16); }
export function siren(k, t) { if (!ac) return; ramp(sir.g.gain, k * .05, .2); sir.o.frequency.setTargetAtTime(760 + Math.sin(t * (k > .7 ? 9 : 2.4)) * 330, now(), .02); }
export function weather(r) { if (ac) ramp(rainG.gain, r * .055, .5); }
export function sfx(k, vol = 1) {
  if (!ac || vol < .02) return; const t = now(), g = ac.createGain(); g.connect(master);
  const nz = (type, f0, f1, len, v, q = 1) => { const n = ac.createBufferSource(); n.buffer = noiseBuf; const b = ac.createBiquadFilter(); b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + len); const h = ac.createGain(); h.gain.setValueAtTime(v * vol, t); h.gain.exponentialRampToValueAtTime(.0008, t + len); n.connect(b).connect(h).connect(g); n.start(t, Math.random()); n.stop(t + len); };
  const tone = (type, f0, f1, len, v, at = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t + at); o.frequency.exponentialRampToValueAtTime(f1, t + at + len); const h = ac.createGain(); h.gain.setValueAtTime(0.0001, t + at); h.gain.linearRampToValueAtTime(v * vol, t + at + .006); h.gain.exponentialRampToValueAtTime(.0008, t + at + len); o.connect(h).connect(g); o.start(t + at); o.stop(t + at + len + .02); };
  ({ shot: () => { nz('bandpass', 1900, 500, .09, .5, .8); tone('triangle', 420, 90, .08, .35); }, splat: () => { nz('lowpass', 1400, 200, .12, .4); }, punch: () => { nz('lowpass', 900, 120, .11, .7); tone('sine', 150, 50, .12, .6); }, crash: () => { nz('lowpass', 3600, 180, .5, .9); nz('bandpass', 2700, 900, .28, .35, 3); tone('square', 110, 38, .2, .3); }, bump: () => { nz('lowpass', 700, 110, .18, .6); },
    boom: () => { nz('lowpass', 1500, 40, 1.9, 1.5); tone('sine', 95, 24, 1.2, 1.1); }, launch: () => { nz('bandpass', 500, 3600, .6, .4, 2); tone('sine', 300, 1400, .55, .12); }, door: () => { nz('lowpass', 1300, 160, .13, .6); }, horn: () => { tone('sawtooth', 392, 390, .45, .13); tone('sawtooth', 494, 492, .45, .13); }, cash: () => { [1047, 1319, 1568].forEach((f, i) => tone('triangle', f, f, .16, .2, i * .06)); }, pick: () => { tone('triangle', 700, 1200, .14, .25); }, star: () => { tone('square', 330, 330, .12, .08); tone('square', 440, 440, .18, .08, .12); },
    pass: () => { [[0, 392], [.0, 494], [.0, 587], [.42, 440], [.42, 554], [.42, 659], [.84, 587], [.84, 740], [.84, 880]].forEach(([a, f]) => tone('sawtooth', f, f, a > .8 ? 1.9 : .5, .1, a)); }, fail: () => { [[0, 220], [0, 262], [.5, 196], [.5, 233], [1, 147], [1, 175]].forEach(([a, f]) => tone('sawtooth', f, f * .99, a ? .9 : .6, .12, a)); }, tick: () => tone('square', 880, 880, .07, .1), scream: () => { tone('sawtooth', 520 + Math.random() * 300, 760, .32, .05); }, splash: () => nz('lowpass', 2600, 240, .9, .8) })[k]?.();
}
/* radio: a small step sequencer per station */
export const STATIONS = [{ n: 'Radio off' }, { n: 'Crimson FM', t: 'Ivy Drive — "Tenure Track"', bpm: 108, root: 45, ch: [0, -4, 3, -2], kind: 'synth' }, { n: 'Vice Charles 90.2', t: 'DJ Longfellow — "Low Tide"', bpm: 122, root: 41, ch: [0, 0, 5, 3], kind: 'house' }, { n: 'Lamont Lo-Fi', t: 'All-Nighter — "4 A.M. Carrel"', bpm: 76, root: 48, ch: [0, 5, -3, 7], kind: 'lofi' }, { n: 'WRKR Brattle Bass', t: 'Redline — "Alewife Bound"', bpm: 140, root: 38, ch: [0, 0, -2, 1], kind: 'trap' }];
let st = 0, step = 0, next = 0;
export function station(i) { st = i; step = 0; if (ac) next = now() + .1; }
export function radio(audible) {
  if (!ac) return; ramp(musicBus.gain, st && audible ? .5 : 0, .15); if (!st || !audible) { next = now() + .05; return; }
  const S = STATIONS[st], len = 60 / S.bpm / 4; if (next < now() - .5) next = now();
  while (next < now() + .15) { play(S, step++, next, len); next += len; }
}
function play(S, i, t, len) {
  const hz = m => 440 * Math.pow(2, (m - 69) / 12), q = i % 16, bar = Math.floor(i / 16), root = S.root + S.ch[bar % 4], minor = [0, 3, 7, 10, 12, 15];
  const n = (type, f, dur, v, cut, f1) => { const o = ac.createOscillator(), h = ac.createGain(), b = ac.createBiquadFilter(); o.type = type; o.frequency.setValueAtTime(f, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur * .5); b.type = 'lowpass'; b.frequency.setValueAtTime(cut, t); b.frequency.exponentialRampToValueAtTime(Math.max(120, cut * .3), t + dur); h.gain.setValueAtTime(.0001, t); h.gain.linearRampToValueAtTime(v, t + .008); h.gain.exponentialRampToValueAtTime(.0005, t + dur); o.connect(b).connect(h).connect(musicBus); o.start(t); o.stop(t + dur + .02); };
  const z = (f, dur, v) => { const s = ac.createBufferSource(); s.buffer = noiseBuf; const b = ac.createBiquadFilter(), h = ac.createGain(); b.type = 'highpass'; b.frequency.value = f; h.gain.setValueAtTime(v, t); h.gain.exponentialRampToValueAtTime(.0005, t + dur); s.connect(b).connect(h).connect(musicBus); s.start(t, Math.random()); s.stop(t + dur); };
  const kick = () => n('sine', 150, .28, .75, 900, 42), snare = () => { z(1500, .16, .35); n('triangle', 210, .1, .25, 1800, 120); }, chord = (dur, v, cut, type = 'sawtooth') => [0, 3, 7, 10].forEach((d, k) => { n(type, hz(root + 12 + d) * (1 + (k - 1.5) * .002), dur, v, cut); });
  if (S.kind === 'synth') { if (q % 8 === 0) kick(); if (q % 8 === 4) snare(); if (q % 2 === 0) z(8000, .04, .08); n('sawtooth', hz(root - 12 + (q % 4 === 2 ? 12 : 0)), len * .9, .22, 900); if (q === 0) chord(len * 15, .06, 1700); n('square', hz(root + 24 + minor[(i * 5 + bar) % 6]), len * 1.4, bar % 8 > 1 ? .045 : 0.0001, 3200); }
  else if (S.kind === 'house') { if (q % 4 === 0) kick(); if (q % 4 === 2) z(7000, .09, .16); if (q % 8 === 4) snare(); if ([3, 6, 11, 14].includes(q)) n('square', hz(root - 12), len, .24, 600); if ([0, 3, 7, 10].includes(q)) chord(len * 1.6, .07, 2400 + bar % 8 * 260); }
  else if (S.kind === 'lofi') { if (q === 0 || q === 7 || q === 10) kick(); if (q % 8 === 4) snare(); if (q % 2 === 0) z(6000, .05, .05); if (q === 0 || q === 9) chord(len * 8, .1, 850, 'triangle'); if (q % 3 === 0) n('sine', hz(root + 24 + minor[(i * 7 + bar * 3) % 6]), len * 3, .09, 1800); if (q === 0) n('sine', hz(root - 12), len * 7, .32, 400); }
  else { if (q === 0 || q === 6 || q === 11) { kick(); n('sine', hz(root - 12), len * 5, .5, 300); } if (q === 8) snare(); z(9000, .03, q % 4 === 3 ? .13 : .08); if (q % 4 === 0) n('triangle', hz(root + 24 + minor[(bar * 2 + q / 4) % 6]), len * 3.2, .11, 2200); }
}
