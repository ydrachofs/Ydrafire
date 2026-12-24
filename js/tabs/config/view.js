// Renderização isolada dos Ajustes de IA.
import { PROVIDERS } from '../../services/ai-providers.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderConfigView(root, state, handlers) {
  const preset = PROVIDERS[state.provider] ?? PROVIDERS.custom;
  root.innerHTML = `
  <section class="fade-up">
    <div class="card">
      <h3 style="margin:4px 0">⚙️ Inteligência Artificial</h3>
      <p class="muted">Escolha um provedor com plano grátis, cole sua API Key e o modelo.
      Vale para a IA Persona e para o Buscador. A chave fica <b>só neste aparelho</b>,
      nunca vai para o GitHub.</p>
      <label>Provedor</label>
      <select data-f="provider">
        ${Object.entries(PROVIDERS).map(([k, v]) =>
          `<option value="${k}"${k === state.provider ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}
      </select>
      ${preset.keyUrl ? `<p class="muted" style="margin:6px 0">Sem chave ainda?
        <a href="${preset.keyUrl}" target="_blank" rel="noopener" style="color:var(--accent)">
        Criar chave grátis no ${esc(preset.label.split(' (')[0])} ↗</a></p>` : ''}
      <label>API Key</label>
      <div class="row">
        <input data-f="apiKey" type="password" autocapitalize="none" autocorrect="off"
          placeholder="Cole sua chave aqui" value="${esc(state.apiKey)}" style="flex:3">
        <button class="btn ghost" data-a="toggle-key">Mostrar</button>
      </div>
      <label>Modelo</label>
      <input data-f="model" list="model-list" autocapitalize="none" autocorrect="off"
        placeholder="Ex.: ${esc(preset.models[0] ?? 'nome-do-modelo')}" value="${esc(state.model)}">
      <datalist id="model-list">
        ${preset.models.map((m) => `<option value="${esc(m)}">`).join('')}
      </datalist>
      <label>URL base da API</label>
      <input data-f="baseUrl" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="${esc(preset.baseUrl || 'https://.../v1')}" value="${esc(state.baseUrl)}">
      <div class="row" style="margin-top:14px">
        <button class="btn" data-a="test">Testar conexão</button>
        <button class="btn ghost" data-a="models">Buscar modelos</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn ghost" data-a="clear-key">Apagar chave</button>
      </div>
      <p data-r="status" class="muted"></p>
    </div>
    <div class="card">
      <h3 style="margin:4px 0">Como funciona</h3>
      <p class="muted">1. Crie a chave grátis no provedor escolhido.<br>
      2. Cole a chave, confira o modelo e toque em <b>Testar conexão</b>.<br>
      3. Pronto: a IA Persona já conversa e o Buscador usa a IA para
      interpretar e avaliar (a coleta de resultados continua pelo endpoint
      de busca ou pelo comando externo).</p>
    </div>
  </section>`;
  const q = (s) => root.querySelector(s);
  const cleanups = [];
  const on = (el, ev, fn) => { el.addEventListener(ev, fn); cleanups.push(() => el.removeEventListener(ev, fn)); };
  for (const f of ['provider', 'apiKey', 'model', 'baseUrl'])
    on(q(`[data-f="${f}"]`), 'change', (e) => handlers.onField(f, e.target.value.trim()));
  on(q('[data-a="toggle-key"]'), 'click', (e) => {
    const input = q('[data-f="apiKey"]');
    input.type = input.type === 'password' ? 'text' : 'password';
    e.target.textContent = input.type === 'password' ? 'Mostrar' : 'Ocultar';
  });
  on(q('[data-a="test"]'), 'click', () => handlers.onTest());
  on(q('[data-a="models"]'), 'click', () => handlers.onModels());
  on(q('[data-a="clear-key"]'), 'click', () => handlers.onClearKey());
  return {
    setStatus(msg, ok) {
      const el = q('[data-r="status"]');
      el.textContent = msg;
      el.style.color = ok === true ? 'var(--ok)' : ok === false ? 'var(--err)' : '';
    },
    setModelOptions(models) {
      q('#model-list').innerHTML = models.map((m) => `<option value="${esc(m)}">`).join('');
    },
    destroy() { cleanups.forEach((fn) => fn()); root.innerHTML = ''; },
  };
}
