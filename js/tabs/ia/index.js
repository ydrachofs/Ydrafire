// Controller da aba IA: estado (store), rede (persona-api) e ciclo de vida.
import { store } from '../../core/store.js';
import { bus, EVENTS } from '../../core/event-bus.js';
import { sendPersonaMessage } from '../../services/persona-api.js';
import { buildSystemPrompt } from './prompts.js';
import { IA_CONFIG } from './config.js';
import { renderIaView } from './view.js';

export const iaTab = {
  id: 'ia', label: 'IA Persona', icon: '🎭',
  mount(root) {
    const abort = new AbortController(); // cancela requisição pendente no unmount
    const state = {
      role: store.get('ia.role', 'cidadao'),
      posture: store.get('ia.posture', 'colaborativa'),
      scenario: store.get('ia.scenario', ''),
      endpoint: store.get('ia.endpoint', IA_CONFIG.defaultEndpoint),
      draft: store.get('ia.draft', ''),
      history: store.get('ia.history', []),
    };
    let view;
    const saveHistory = () => store.set('ia.history', state.history.slice(-IA_CONFIG.maxHistory));

    async function send(text) {
      const content = text.trim();
      if (!content) return;
      state.history.push({ role: 'user', content });
      saveHistory(); view.renderChat(state.history, true); view.setSending(true);
      try {
        const reply = await sendPersonaMessage({
          endpoint: state.endpoint,
          system: buildSystemPrompt(state),
          messages: state.history.filter((m) => m.role !== 'system'),
          signal: abort.signal,
          timeoutMs: IA_CONFIG.timeoutMs, retries: IA_CONFIG.retries,
        });
        state.history.push({ role: 'assistant', content: reply });
      } catch (e) {
        if (abort.signal.aborted) return;
        state.history.push({ role: 'system', content: '⚠️ ' + e.message });
        bus.emit(EVENTS.TOAST, e.message);
      } finally {
        saveHistory();
        if (!abort.signal.aborted) { view.renderChat(state.history, false); view.setSending(false); }
      }
    }

    view = renderIaView(root, state, {
      onConfig(field, value) { state[field] = value; store.set('ia.' + field, value); },
      onDraft(value) { state.draft = value; store.set('ia.draft', value); },
      onSend() { const t = state.draft; state.draft = ''; store.set('ia.draft', ''); view.clearDraft(); send(t); },
      onClear() { state.history = []; saveHistory(); view.renderChat([], false); },
      onDebrief() { send('DEBRIEFING'); },
    });
    view.renderChat(state.history, false);

    return () => { abort.abort(); view.destroy(); }; // unmount
  },
};
