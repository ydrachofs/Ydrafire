export function renderComandosView(root, state, handlers) {
  root.innerHTML = `
  <section class="fade-up">
    <div class="card">
      <h3 style="margin:4px 0">⌨️ Comando para o Termux</h3>
      <p class="muted">Cole a URL do repositório e copie o bloco único:
      ele instala o básico, clona (ou atualiza, se já existir) e entra na pasta.</p>
      <label>URL do repositório no GitHub</label>
      <input data-f="url" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="https://github.com/usuario/repositorio" value="">
      <div class="cmd-output hidden" data-r="out"></div>
      <div class="row" style="margin-top:12px">
        <button class="btn" data-a="build">Gerar comando</button>
        <button class="btn ghost" data-a="copy" disabled>Copiar</button>
      </div>
    </div>
  </section>`;
  root.querySelector('[data-f="url"]').value = state.url || '';
  const cleanups = [];
  const on = (s, ev, fn) => { const el = root.querySelector(s);
    el.addEventListener(ev, fn); cleanups.push(() => el.removeEventListener(ev, fn)); };
  on('[data-f="url"]', 'input', (e) => handlers.onUrl(e.target.value));
  on('[data-a="build"]', 'click', () => handlers.onBuild());
  on('[data-a="copy"]', 'click', () => handlers.onCopy());
  return {
    showCommand(cmd) {
      const out = root.querySelector('[data-r="out"]');
      out.textContent = cmd; out.classList.remove('hidden');
      root.querySelector('[data-a="copy"]').disabled = !cmd;
    },
    destroy() { cleanups.forEach((fn) => fn()); root.innerHTML = ''; },
  };
}
