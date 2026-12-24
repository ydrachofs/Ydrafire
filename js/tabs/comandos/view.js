export function renderComandosView(root, state, handlers) {
  root.innerHTML = `
  <section class="fade-up">
    <div class="card">
      <h3 style="margin:4px 0">📱 Instalação completa no Termux</h3>
      <p class="muted">Bloco único: instala <b>git, python, curl, wget, unzip, zip, jq
      e termux-api</b>, ativa o <b>wake-lock</b> e pede liberação da otimização de
      bateria para o Android <b>não matar o Termux em segundo plano</b>, baixa/atualiza
      o Ydrafire e sobe o servidor do Buscador com reinício automático.</p>
      <div class="cmd-output" data-r="full"></div>
      <button class="btn" data-a="copy-full" style="width:100%">Copiar instalação completa</button>
      <p class="muted" data-r="battery-tip"></p>
    </div>
    <div class="card">
      <h3 style="margin:4px 0">⌨️ Clonar outro repositório</h3>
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
  on('[data-a="copy-full"]', 'click', () => handlers.onCopyFull());
  return {
    setFullCommand(cmd, tip) {
      root.querySelector('[data-r="full"]').textContent = cmd;
      root.querySelector('[data-r="battery-tip"]').textContent = tip;
    },
    showCommand(cmd) {
      const out = root.querySelector('[data-r="out"]');
      out.textContent = cmd; out.classList.remove('hidden');
      root.querySelector('[data-a="copy"]').disabled = !cmd;
    },
    destroy() { cleanups.forEach((fn) => fn()); root.innerHTML = ''; },
  };
}
