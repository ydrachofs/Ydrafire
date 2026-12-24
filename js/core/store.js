// Estado centralizado com persistência resiliente p/ WebView Android.
// Salva em toda mudança (debounced) e força flush em visibilitychange/pagehide,
// que é quando o Android pode matar o WebView sem avisar.
import { bus, EVENTS } from './event-bus.js';

const KEY = 'ydrafire-store-v1';
let state = load();
let saveTimer = null;
const subscribers = new Set();

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
  catch { return {}; } // storage corrompido/indisponível não derruba o app
}
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { console.warn('[store] não consegui salvar', e); }
}
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 250); }

if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
if (typeof window !== 'undefined') window.addEventListener('pagehide', flush);

export const store = {
  get(path, fallback) {
    const v = path.split('.').reduce((o, k) => o?.[k], state);
    return v === undefined ? fallback : v;
  },
  set(path, value) {
    const keys = path.split('.');
    let o = state;
    for (const k of keys.slice(0, -1)) o = o[k] ??= {};
    o[keys.at(-1)] = value;
    scheduleSave();
    bus.emit(EVENTS.STORE_CHANGED, { path, value });
    for (const fn of subscribers) fn(path, value);
  },
  subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
  flush,
};
