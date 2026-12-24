// Histórico e favoritos do Buscador, persistidos no store central
// (flush em visibilitychange/pagehide já é garantido pelo core/store).
import { store } from '../../core/store.js';

const MAX_HISTORY = 20;

export const scannerHistory = {
  list: () => store.get('scanner.history', []),
  add(entry) { // {id, at, query, filters, results, meta}
    const list = [entry, ...scannerHistory.list().filter((h) => h.id !== entry.id)]
      .slice(0, MAX_HISTORY);
    store.set('scanner.history', list);
    return list;
  },
  remove(id) { store.set('scanner.history', scannerHistory.list().filter((h) => h.id !== id)); },
  clear() { store.set('scanner.history', []); },
};

export const scannerFavorites = {
  list: () => store.get('scanner.favorites', []),
  has: (url) => scannerFavorites.list().some((f) => f.url === url),
  toggle(item) {
    const list = scannerFavorites.list();
    const next = scannerFavorites.has(item.url)
      ? list.filter((f) => f.url !== item.url)
      : [{ ...item, savedAt: Date.now() }, ...list];
    store.set('scanner.favorites', next);
    return scannerFavorites.has(item.url);
  },
};
