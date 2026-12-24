// Controller do Buscador Inteligente: ciclo de vida, cancelamento,
// integração com Store/EventBus e histórico/favoritos.
import { store } from '../../core/store.js';
import { bus, EVENTS } from '../../core/event-bus.js';
import { copyText } from '../../core/clipboard.js';
import { runSearch, rankImported, buildExternalCommand } from '../../services/search-engine.js';
import { scannerHistory, scannerFavorites } from './history.js';
import { renderScannerView } from './view.js';

const TERMUX_CODE = [
  'pkg install -y git python',
  'if [ -d Ydrafire/.git ]; then cd Ydrafire && git pull; else git clone https://github.com/ydrachofs/Ydrafire.git && cd Ydrafire; fi',
  'termux-wake-lock',
  'python termux/scanner_server.py',
].join('\n');
const DEFAULT_ENDPOINT = 'http://127.0.0.1:8765/search';

export const scannerTab = {
  id: 'scanner', label: 'Buscador', icon: '🔍',
  mount(root) {
    let abort = null; // busca ativa (cancelada no unmount ou no botão)
    let pingTimer = null, pingDelay = 4000, destroyed = false;
    const state = {
      query: store.get('scanner.query', ''),
      endpoint: store.get('scanner.endpoint', DEFAULT_ENDPOINT),
      filters: store.get('scanner.filters',
        { scope: '', type: 'Qualquer', period: 'Qualquer época', limit: 50 }),
      outcome: null,
    };
    let view;
    const toast = (m) => bus.emit(EVENTS.TOAST, m);
    const refreshLists = () => {
      view.renderHistory(scannerHistory.list());
      view.renderFavorites(scannerFavorites.list());
    };
    const showOutcome = (outcome, query) => {
      state.outcome = outcome;
      view.renderResults(outcome, scannerFavorites.list());
      scannerHistory.add({ id: String(Date.now()), at: Date.now(), query,
        filters: state.filters, results: outcome.results });
      refreshLists();
    };

    async function search() {
      abort?.abort();
      abort = new AbortController();
      view.setSearching(true); view.showExtra('');
      try {
        const outcome = await runSearch({ endpoint: state.endpoint, query: state.query,
          filters: state.filters, signal: abort.signal,
          onProgress: (step, msg) => view.setProgress(step, msg) });
        if (outcome.empty) toast('Nenhum resultado com qualidade mínima foi encontrado.');
        showOutcome(outcome, state.query);
      } catch (e) {
        if (!abort.signal.aborted) { view.setProgress('done', '⚠️ ' + e.message); toast(e.message); }
      } finally { if (!abort.signal.aborted) view.setSearching(false); }
    }

    view = renderScannerView(root, state, {
      onField(field, value) {
        if (field === 'query' || field === 'endpoint') {
          state[field] = value; store.set('scanner.' + field, value);
        } else {
          state.filters[field] = field === 'limit' ? Number(value) || 50 : value;
          store.set('scanner.filters', state.filters);
        }
      },
      async onCopyTermux() {
        toast(await copyText(TERMUX_CODE) ? 'Código copiado! Cola no Termux.' : 'Não consegui copiar.');
      },
      onPing() { pingDelay = 4000; ping(); },
      onSearch: search,
      onCancel() { abort?.abort(); view.setSearching(false); view.setProgress('done', 'Busca cancelada.'); },
      onCommand() {
        const cmd = buildExternalCommand(state.query || 'minha busca', state.filters);
        view.showExtra(`<div class="cmd-output"></div>
          <button class="btn ghost" data-x="copy-cmd">Copiar comando</button>`);
        view.extraEl().querySelector('.cmd-output').textContent = cmd;
        view.extraEl().querySelector('[data-x="copy-cmd"]')
          .addEventListener('click', async () =>
            toast(await copyText(cmd) ? 'Comando copiado! Cola no Termux.' : 'Não consegui copiar.'));
      },
      onImport() {
        view.showExtra(`<label>Cole o JSON de resultados da varredura externa</label>
          <textarea data-x="json" rows="4" placeholder='{"items":[{"title":"...","url":"https://..."}]}'></textarea>
          <button class="btn" data-x="rank" style="margin-top:8px">Avaliar e montar Top 10</button>`);
        view.extraEl().querySelector('[data-x="rank"]').addEventListener('click', async () => {
          abort?.abort(); abort = new AbortController();
          try {
            const outcome = await rankImported({ endpoint: state.endpoint, query: state.query,
              jsonText: view.extraEl().querySelector('[data-x="json"]').value, signal: abort.signal });
            showOutcome(outcome, state.query || 'Importação externa');
          } catch (e) { if (!abort.signal.aborted) toast(e.message); }
        });
      },
      onOpen(url) { window.open(url, '_blank', 'noopener'); },
      async onCopy(url) { toast(await copyText(url) ? 'Link copiado!' : 'Não consegui copiar.'); },
      onFavorite(item) {
        if (!item) return;
        const saved = scannerFavorites.toggle(item);
        toast(saved ? '⭐ Favoritado!' : 'Removido dos favoritos.');
        view.renderResults(state.outcome, scannerFavorites.list());
        refreshLists();
      },
      onOpenHistory(id) {
        const entry = scannerHistory.list().find((h) => h.id === id);
        if (!entry) return;
        state.outcome = { results: entry.results, belowMinimum: 0 };
        view.renderResults(state.outcome, scannerFavorites.list());
        view.setProgress('done', `Histórico: "${entry.query}" (sem refazer a varredura)`);
        window.scrollTo(0, 0);
      },
      onDeleteHistory(id) { scannerHistory.remove(id); refreshLists(); },
    });
    // Ping resiliente: testa /health, mostra o estado e reconecta sozinho
    // com backoff (4s -> 30s) quando a conexão cai, sem travar a aba.
    async function ping() {
      if (destroyed) return;
      const base = state.endpoint.replace(/\/search\/?$/, '');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      try {
        const r = await fetch(base + '/health', { signal: ctrl.signal, cache: 'no-store' });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.ok) throw new Error('health falhou');
        view.setConnection(true);
        pingDelay = 8000; // conectado: ping espaçado, economiza bateria
      } catch {
        view.setConnection(false, '🔴 servidor fora — reconectando…');
        pingDelay = Math.min(30000, pingDelay * 1.6);
      } finally {
        clearTimeout(timer);
        if (!destroyed) pingTimer = setTimeout(ping, pingDelay);
      }
    }
    view.setTermuxCode(TERMUX_CODE);
    refreshLists();
    ping();
    return () => { // unmount cancela busca ativa e o ping
      destroyed = true;
      clearTimeout(pingTimer);
      abort?.abort();
      view.destroy();
    };
  },
};
