// Flash Attack — player settings, kept in this browser/app between sessions
const KEY = 'flashattack.settings.v1';
const DEFAULTS = {
  musicVol: 60, sfxVol: 80, sfx: true,        // sfx: the in-game SFX quick-mute button
  shake: true, vibrate: true, aimAssist: true, leftHanded: false,
  buttons: 'm', stick: 'm',                   // s / m / l
  fps: 60, showFps: false, side: 'atk', map: 'random',
  skin: 'none', iso: true, difficulty: 'normal', tutorialDone: false, name: '', announcer: true, banter: true, hud: {}, aimColor: 'white',
  roundTime: 120,                             // round length for quick-play bomb matches, as Classic seconds (other modes scale the same)
};

export const S = { ...DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (saved.music === false && saved.musicVol == null) saved.musicVol = 0; // older versions had an on/off switch
  delete saved.music;
  Object.assign(S, saved);
} catch (e) { /* storage unavailable: use defaults */ }

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable: settings last this session only */ }
}
