// Renderização isolada da aba IA. Não conhece rede nem store:
// recebe estado e callbacks do controller.
import { ROLES, POSTURES } from './ia-prompts.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const options = (obj, sel) => Object.entries(obj)
  .map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(v.label)}</option>`).join('');

export function renderIaView(root, state, handlers) {
  root.innerHTML = `
  <section class="fade-up">
    <details class="card ia-settings" ${state.history.length ? '' : 'open'}>
      <summary>🎭 Configurar simulação</summary>
      <label>Papel / Personalidade</label>
      <select data-f="role">${options(ROLES, state.role)}</select>
      <label>Postura</label>
      <select data-f="posture">${options(POSTURES, state.posture)}</select>
      <label>Cenário / contexto</label>
      <textarea data-f="scenario" rows="2" placeholder="Ex.: abordagem de trânsito à noite; paciente com ansiedade há 2 anos...">${esc(state.scenario)}</textarea>
      <label>Endpoint da IA (proxy, sem chave no app)</label>
      <input data-f="endpoint" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="https://seu-proxy.exemplo.com/persona" value="${esc(state.endpoint)}">
      <div class="row" style="margin-top:12px">
        <button class="btn ghost" data-a="clear">Limpar conversa</button>
        <button class="btn ghost" data-a="debrief">Debriefing</button>
      </div>
    </details>
    <div class="ia-chat" data-r="chat"></div>
    <div class="ia-composer">
      <textarea data-f="draft" rows="1" placeholder="Digite sua mensagem...">${esc(state.draft)}</textarea>
      <button class="btn" data-a="send">Enviar</button>
    </div>
  </section>`;

  const q = (s) => root.querySelector(s);
  const cleanups = [];
  const on = (el, ev, fn) => { el.addEventListener(ev, fn); cleanups.push(() => el.removeEventListener(ev, fn)); };

  for (const f of ['role', 'posture', 'scenario', 'endpoint'])
    on(q(`[data-f="${f}"]`), 'change', (e) => handlers.onConfig(f, e.target.value.trim()));
  on(q('[data-f="draft"]'), 'input', (e) => handlers.onDraft(e.target.value));
  on(q('[data-a="send"]'), 'click', () => handlers.onSend());
  on(q('[data-a="clear"]'), 'click', () => handlers.onClear());
  on(q('[data-a="debrief"]'), 'click', () => handlers.onDebrief());
  on(q('[data-f="draft"]'), 'keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handlers.onSend(); }
  });

  return {
    renderChat(history, typing) {
      const chat = q('[data-r="chat"]');
      chat.innerHTML = history.length
        ? history.map((m) => `<div class="ia-msg ${m.role}">${esc(m.content)}</div>`).join('')
        : '<div class="ia-msg system">Configure a simulação e mande a primeira mensagem.</div>';
      if (typing) chat.innerHTML += '<div class="ia-typing">digitando…</div>';
      chat.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    },
    setSending(sending) { q('[data-a="send"]').disabled = sending; },
    clearDraft() { q('[data-f="draft"]').value = ''; },
    destroy() { cleanups.forEach((fn) => fn()); root.innerHTML = ''; },
  };
}
