// Controller dos Ajustes: salva provedor/chave/modelo no store local
// e testa a conexão de verdade (chamada mínima ao provedor).
import { store } from '../../core/store.js';
import { bus, EVENTS } from '../../core/event-bus.js';
import { PROVIDERS } from '../../services/ai-providers.js';
import { chatCompletion, listModels, getAiConfig } from '../../services/ai-client.js';
import { renderConfigView } from './view.js';

export const configTab = {
  id: 'config', label: 'Ajustes', icon: '⚙️',
  mount(root) {
    const abort = new AbortController();
    let view;
    const render = () => {
      const cfg = getAiConfig();
      view?.destroy();
      view = renderConfigView(root,
        { provider: cfg.provider, apiKey: cfg.apiKey, model: cfg.model, baseUrl: cfg.baseUrl },
        handlers);
    };
    const handlers = {
      onField(field, value) {
        if (field === 'provider') {
          store.set('ai.provider', value);
          const preset = PROVIDERS[value] ?? PROVIDERS.custom;
          store.set('ai.baseUrl', preset.baseUrl);
          store.set('ai.model', preset.models[0] ?? '');
          render(); // atualiza URL/modelo sugeridos do novo provedor
          return;
        }
        store.set('ai.' + field, value);
        bus.emit(EVENTS.TOAST, 'Salvo neste aparelho ✔');
      },
      async onTest() {
        view.setStatus('Testando…');
        try {
          const reply = await chatCompletion({ signal: abort.signal, retries: 0, timeoutMs: 20000,
            messages: [{ role: 'user', content: 'Responda só: OK' }] });
          view.setStatus(`✅ Conectado! O modelo respondeu: "${reply.slice(0, 60)}"`, true);
        } catch (e) { if (!abort.signal.aborted) view.setStatus('❌ ' + e.message, false); }
      },
      async onModels() {
        view.setStatus('Buscando modelos do provedor…');
        try {
          const models = await listModels({ signal: abort.signal });
          view.setModelOptions(models);
          view.setStatus(`✅ ${models.length} modelo(s) encontrados — toque no campo Modelo para escolher.`, true);
        } catch (e) { if (!abort.signal.aborted) view.setStatus('❌ ' + e.message, false); }
      },
      onClearKey() {
        store.set('ai.apiKey', '');
        render();
        bus.emit(EVENTS.TOAST, 'Chave apagada deste aparelho.');
      },
    };
    render();
    return () => { abort.abort(); view?.destroy(); };
  },
};
