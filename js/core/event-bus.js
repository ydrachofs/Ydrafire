// Pub/Sub interno: shell e abas se comunicam sem se conhecerem.
const listeners = new Map();

export const bus = {
  on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => bus.off(event, fn); // retorna unsubscribe p/ limpeza no unmount
  },
  off(event, fn) { listeners.get(event)?.delete(fn); },
  emit(event, payload) {
    for (const fn of listeners.get(event) ?? []) {
      try { fn(payload); } catch (e) { console.error(`[bus] ${event}`, e); }
    }
  },
};
export const EVENTS = { TOAST: 'toast', TAB_CHANGED: 'tab:changed', STORE_CHANGED: 'store:changed' };
