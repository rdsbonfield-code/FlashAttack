// Flash Attack — tiny synthesized sound kit (no audio files)
let ac = null, master = null, noiseBuf = null, ring = null;
export let muted = false;

export function unlock() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC(); master = ac.createGain(); master.gain.value = muted ? 0 : .5 * sfxVol; master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume();
}
let sfxVol = 1;
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : .5 * sfxVol; }
export function setSfxVolume(v) { sfxVol = v; if (master) master.gain.value = muted ? 0 : .5 * v; }

function env(g, t, a, d, vol) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function tone(type, f0, f1, dur, vol = .3, delay = 0) {
  if (!ac) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  env(g, t, .005, dur, vol); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .05);
}
function noise(dur, vol = .3, freq = 2000, q = .7, type = 'lowpass', delay = 0) {
  if (!ac) return; const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q;
  env(g, t, .003, dur, vol); s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + .05);
}

// vol: 0..1 distance falloff supplied by caller
// Surfaces: [band centre Hz, filter Q, length s, extra crunch]
const SURFACE = { sand: [900, 1.1, .075, 0], snow: [2400, .9, .09, 1], grass: [1200, .7, .06, 0], wood: [650, 1.6, .08, 0], metal: [3200, 3, .05, 1] };

export const sfx = {
  // one footstep; vol 0..1 by distance, pan -1..1 left/right of the listener
  step(vol = 1, pan = 0, surface = 'sand', foot = false) {
    if (!ac || vol < .03) return;
    const t = ac.currentTime, [f0, q, len, crunch] = SURFACE[surface] || SURFACE.sand;
    const out = ac.createGain(); out.gain.value = 1;
    let tail = out;
    if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(p); tail = p; }
    tail.connect(master);
    const burst = (delay, freq, amp, dur) => {
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      env(g, t + delay, .003, dur, amp); s.connect(f); f.connect(g); g.connect(out);
      s.start(t + delay, Math.random()); s.stop(t + delay + dur + .05);
    };
    const r = (foot ? 1.07 : .94) * (.92 + Math.random() * .16);
    burst(0, f0 * r, .55 * vol, len);
    if (crunch) burst(.025, f0 * 1.6 * r, .3 * vol, len * .7);
    // low heel thump
    const o = ac.createOscillator(), og = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(120 * r, t); o.frequency.exponentialRampToValueAtTime(50, t + .07);
    env(og, t, .003, .07, .3 * vol); o.connect(og); og.connect(out); o.start(t); o.stop(t + .12);
  },
  // every gun has its own layered voice: a crack (filtered noise), a body (pitched sweep), a low thump for
  // the big ones and a short echo tail; a little random pitch per shot keeps sprays from sounding robotic
  shot(wid, vol = 1) {
    if (vol < .03) return;
    const j = .94 + Math.random() * .12, far = 1 - Math.min(1, vol); // distant shots lose their top end
    const crack = (dur, v, f, q = .8, type = 'lowpass', d = 0) => noise(dur, v * vol, f * j * (1 - far * .55), q, type, d);
    const body = (type, f0, f1, dur, v, d = 0) => tone(type, f0 * j, f1 * j, dur, v * vol, d);
    switch (wid) {
      case 'whisper': crack(.05, .16, 2600, 1.4, 'bandpass'); body('sine', 420, 240, .05, .06); crack(.03, .05, 6000, 2, 'highpass', .01); break;
      case 'pip': crack(.06, .24, 3400); body('square', 700, 180, .07, .14); crack(.12, .06, 1500, .7, 'lowpass', .05); break;
      case 'buzzer': crack(.045, .22, 4600, 1.1); body('sawtooth', 560, 200, .045, .1); crack(.05, .05, 2000, .7, 'lowpass', .03); break;
      case 'thumper': crack(.25, .55, 1300); body('square', 180, 45, .22, .26); body('sine', 90, 40, .25, .3); crack(.3, .14, 700, .7, 'lowpass', .1); break;
      case 'triad': crack(.07, .3, 3000, 1); body('sawtooth', 420, 110, .07, .15); crack(.1, .06, 1200, .7, 'lowpass', .05); break;
      case 'lancer': crack(.09, .36, 2700); body('sawtooth', 360, 85, .09, .17); body('sine', 120, 50, .1, .14); crack(.16, .08, 1100, .7, 'lowpass', .06); break;
      case 'hammer': crack(.09, .36, 1800); body('square', 240, 65, .09, .18); body('sine', 100, 45, .1, .2); break;
      default: // longshot: a sharp crack, a deep boom and a long rolling echo
        crack(.06, .5, 5200, 1.2, 'bandpass'); body('square', 280, 38, .35, .3); body('sine', 70, 30, .5, .32);
        crack(.45, .3, 1500, .7, 'lowpass', .04); crack(.6, .1, 700, .7, 'lowpass', .28); body('sine', 1900, 320, .28, .07);
    }
  },
  slash(vol = 1) { noise(.12, .3 * vol, 3500, 1.5, 'bandpass'); },
  stab(vol = 1) { noise(.05, .35 * vol, 1200, 1, 'lowpass'); tone('triangle', 300, 120, .1, .25 * vol); },
  hit(vol = 1) { tone('triangle', 900, 500, .06, .2 * vol); },
  hurt() { tone('square', 180, 90, .14, .25); noise(.1, .2, 900); },
  kill(vol = 1) { tone('square', 520, 120, .22, .2 * vol); tone('triangle', 780, 1560, .12, .16 * vol, .05); },
  reload() { noise(.04, .2, 5000, 2, 'bandpass'); noise(.05, .25, 3000, 2, 'bandpass', .18); },
  click() { tone('triangle', 700, 900, .06, .2); },
  buy() { tone('triangle', 660, 660, .08, .22); tone('triangle', 990, 990, .12, .22, .08); },
  deny() { tone('square', 200, 150, .12, .15); },
  throw() { noise(.16, .18, 1500, 1, 'bandpass'); },
  bounce(vol = 1) { tone('triangle', 500, 300, .04, .12 * vol); },
  flash(vol = 1, blinded = false) {
    noise(.3, .6 * vol, 6000, .5, 'highpass'); tone('square', 1400, 300, .15, .2 * vol);
    if (blinded && ac) { // ear ring
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 3400; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.0001, t + 2.6);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 2.7);
    }
  },
  ignite(vol = 1) { noise(.1, .4 * vol, 4500, 2, 'bandpass'); tone('triangle', 2600, 1700, .08, .12 * vol); noise(.8, .35 * vol, 700, .8, 'lowpass', .05); },
  smoke(vol = 1) { noise(.08, .3 * vol, 1800, 1, 'bandpass'); noise(1.6, .28 * vol, 5200, .5, 'highpass', .04); },
  wood(vol = 1) { noise(.05, .22 * vol, 900, 2, 'bandpass'); tone('triangle', 220, 140, .05, .12 * vol); },
  splinter(vol = 1) { noise(.35, .5 * vol, 1100, 1.2, 'bandpass'); tone('triangle', 180, 70, .25, .3 * vol); noise(.2, .25 * vol, 3200, 2, 'bandpass', .08); },
  door(vol = 1, open = true) { tone('triangle', open ? 160 : 120, open ? 240 : 90, .18, .22 * vol); noise(.12, .14 * vol, 700, 1.5, 'bandpass', .03); },
  radio() { tone('sine', 1500, 1500, .03, .07); noise(.06, .05, 2500, 1, 'bandpass', .03); },
  ping(kind = 'spot') { const f = kind === 'enemy' ? 1320 : kind === 'site' ? 990 : 1170; tone('sine', f, f, .09, .2); tone('sine', f * 1.5, f * 1.5, .12, .14, .07); },
  defuseStart(vol = 1) { if (vol < .05) return; tone('square', 1700, 1700, .03, .12 * vol); tone('square', 1700, 1700, .03, .12 * vol, .09); noise(.12, .15 * vol, 4000, 2, 'bandpass', .02); },
  hiss(vol = 1) { noise(.5, .2 * vol, 3000, .6, 'highpass'); },
  crit(vol = 1) { tone('triangle', 1250, 1250, .05, .22 * vol); tone('square', 1900, 2600, .08, .1 * vol, .03); },
  crackle(vol = 1) { if (vol < .05) return; noise(.04, .14 * vol, 1500 + Math.random() * 2500, 3, 'bandpass'); },
  boom(vol = 1, big = false) { noise(big ? 1.4 : .6, .9 * vol, big ? 500 : 800); tone('sine', 120, 30, big ? 1.2 : .5, .6 * vol); },
  beep(vol = 1) { tone('square', 1250, 1250, .07, .13 * vol); },
  planted() { tone('square', 440, 440, .12, .2); tone('square', 330, 330, .12, .2, .14); tone('square', 220, 220, .25, .2, .28); },
  defused() { tone('triangle', 520, 520, .1, .25); tone('triangle', 780, 780, .1, .25, .1); tone('triangle', 1040, 1040, .25, .25, .2); },
  go() { tone('square', 520, 520, .08, .18); tone('square', 780, 780, .2, .18, .1); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, .18, .28, i * .11)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f, .22, .25, i * .14)); },
};

// ---------- music: a looping 4-bar synth groove for the menu and buy phase; silent during rounds ----------
const mus = { on: true, vol: 1, want: null, gain: null, timer: null, next: 0, step: 0, stopT: null };
const midi = m => 440 * Math.pow(2, (m - 69) / 12);
const CHORDS = [[48, 55, 60, 64], [43, 50, 55, 59], [45, 52, 57, 60], [41, 48, 53, 57]]; // C  G  Am  F
const STEP = 60 / 112 / 4; // 16th notes at 112 bpm
function mNote(type, f0, f1, t, dur, vol) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, .006, dur, vol); o.connect(g); g.connect(mus.gain); o.start(t); o.stop(t + dur + .05);
}
function mNoise(t, dur, vol, freq, type) {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
  env(g, t, .002, dur, vol); s.connect(f); f.connect(g); g.connect(mus.gain); s.start(t, Math.random()); s.stop(t + dur + .05);
}
function musicStep(i, t) {
  const bar = (i >> 4) % 4, s = i % 16, ch = CHORDS[bar];
  if (s % 4 === 0) mNote('triangle', midi(ch[0] - 12), midi(ch[0] - 12), t, .26, .55);          // bass
  if (s === 10) mNote('triangle', midi(ch[0] - 5), midi(ch[0] - 5), t, .18, .4);
  if (s % 2 === 0) { const arp = [1, 2, 3, 2][(s / 2) % 4]; mNote('square', midi(ch[arp] + 12), midi(ch[arp] + 12), t, .09, .07); } // arpeggio
  if (s === 0 || s === 8) mNote('sine', 150, 42, t, .16, .8);                                      // kick
  if (s === 4 || s === 12) mNoise(t, .09, .22, 1900, 'bandpass');                                 // snare
  if (s % 4 === 2) mNoise(t, .03, .12, 8000, 'highpass');                                          // hat
}
// level: 'menu' | 'buy' | null (silent)
// Announcer: the device's own text-to-speech (silently does nothing where there isn't one)
let voiceOn = true, lastSay = 0;
export function setAnnouncer(on) { voiceOn = on; }
export function announce(text, { rate = 1.08, pitch = .75, urgent = false } = {}) {
  if (!voiceOn || muted || !('speechSynthesis' in window)) return;
  const now = performance.now(); if (!urgent && now - lastSay < 900) return; lastSay = now;
  try {
    const u = new SpeechSynthesisUtterance(text); u.rate = rate; u.pitch = pitch; u.volume = Math.min(1, sfxVol * 1.1);
    const en = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); const pick = en.find(v => /male|daniel|alex|fred|google uk english male/i.test(v.name)) || en[0];
    if (pick) u.voice = pick;
    if (urgent) speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch (e) { /* no speech on this device */ }
}
export function setMusic(level) {
  mus.want = level;
  if (!ac) return;
  if (!mus.gain) { mus.gain = ac.createGain(); mus.gain.gain.value = 0; mus.gain.connect(ac.destination); }
  const target = mus.on && level ? (level === 'menu' ? .2 : .1) * mus.vol : 0;
  mus.gain.gain.setTargetAtTime(target, ac.currentTime, .35);
  if (target > 0) {
    if (mus.stopT) { clearTimeout(mus.stopT); mus.stopT = null; }
    if (!mus.timer) {
      mus.next = ac.currentTime + .05;
      mus.timer = setInterval(() => { while (mus.next < ac.currentTime + .3) { musicStep(mus.step++, mus.next); mus.next += STEP; } }, 60);
    }
  } else if (mus.timer && !mus.stopT) {
    mus.stopT = setTimeout(() => { clearInterval(mus.timer); mus.timer = null; mus.stopT = null; }, 1500); // after the fade
  }
}
export function setMusicEnabled(on) { mus.on = on; setMusic(mus.want); }
export function setMusicVolume(v) { mus.vol = v; mus.on = v > 0; setMusic(mus.want); }
