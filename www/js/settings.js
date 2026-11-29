// Flash Attack — player settings, kept in this browser/app between sessions
const KEY = 'flashattack.settings.v1';
const DEFAULTS = { shake: true, vibrate: true, music: true, sfx: true, skin: 'none', difficulty: 'normal', tutorialDone: false };

export const S = { ...DEFAULTS };
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* storage unavailable: use defaults */ }

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable: settings last this session only */ }
}
