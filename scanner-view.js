// Renderização isolada do Buscador: formulário, progresso, Top 10,
// histórico e favoritos. Sem rede/store — recebe estado e callbacks.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STEPS = [['intent', 'Intenção'], ['collect', 'Varredura'], ['evaluate', 'Avaliação'], ['done', 'Top 10']];
const scoreClass = (s) => s >= 8 ? 'high' : s >= 6 ? 'mid' : 'low';

export function renderScannerView(root, state, handlers) {
  root.innerHTML = `
  <section class="fade-up">
    <div class="card">
      <h3 style="margin:4px 0">🔍 Buscador Inteligente</h3>
      <p class="muted">Descreva em linguagem natural o que quer encontrar.
      A IA interpreta, varre, avalia e devolve o Top 10 com nota de 0 a 10.</p>
      <label>O que você procura?</label>
      <textarea data-f="query" rows="2" placeholder="Ex.: apostilas de psicologia comportamental em PDF, recentes e confiáveis">${esc(state.query)}</textarea>
      <div class="row">
        <div><label>Escopo / domínio</label>
          <input data-f="scope" placeholder="Ex.: .edu, github.com" value="${esc(state.filters.scope)}"></div>
        <div><label>Tipo de conteúdo</label>
          <select data-f="type">
            ${['Qualquer', 'PDF', 'Artigo', 'Vídeo', 'Repositório', 'Arquivo', 'Site']
              .map((t) => `<option${t === state.filters.type ? ' selected' : ''}>${t}</option>`).join('')}
          </select></div>
      </div>
      <div class="row">
        <div><label>Período</label>
          <select data-f="period">
            ${['Qualquer época', 'Último mês', 'Último ano', 'Últimos 5 anos']
              .map((t) => `<option${t === state.filters.period ? ' selected' : ''}>${t}</option>`).join('')}
          </select></div>
        <div><label>Máx. analisados</label>
          <input data-f="limit" type="number" min="10" max="200" value="${state.filters.limit}"></div>
      </div>
      <label>Endpoint de busca (proxy, sem chave no app)</label>
      <input data-f="endpoint" inputmode="url" autocapitalize="none" autocorrect="off"
        placeholder="https://seu-proxy.exemplo.com/busca" value="${esc(state.endpoint)}">
      <div class="row" style="margin-top:14px">
        <button class="btn" data-a="search">Buscar</button>
        <button class="btn ghost" data-a="cancel" disabled>Cancelar</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn ghost" data-a="command">Comando externo</button>
        <button class="btn ghost" data-a="import">Importar JSON</button>
      </div>
      <div data-r="extra"></div>
      <div class="scan-steps hidden" data-r="steps">
        ${STEPS.map(([id, label]) => `<span class="scan-step" data-step="${id}">${label}</span>`).join('')}
      </div>
      <p class="muted" data-r="status"></p>
    </div>
    <div class="card">
      <h3 style="margin:4px 0">📱 Servidor do Buscador no Termux
        <span data-r="conn" class="scan-tag">verificando…</span></h3>
      <p class="muted">A varredura roda neste servidor Python (só biblioteca padrão,
      sem instalar nada). Cola o bloco abaixo no Termux e deixa ele rodando —
      o app reconecta sozinho se o ping cair.</p>
      <div class="cmd-output" data-r="termux-code"></div>
      <div class="row">
        <button class="btn" data-a="copy-termux">Copiar código</button>
        <button class="btn ghost" data-a="ping">Testar conexão</button>
      </div>
    </div>
    <div data-r="results"></div>
    <div class="card" data-r="history-card">
      <h3 style="margin:4px 0">🕘 Histórico</h3><div data-r="history"></div>
    </div>
    <div class="card" data-r="fav-card">
      <h3 style="margin:4px 0">⭐ Favoritos</h3><div data-r="favorites"></div>
    </div>
  </section>`;

  const q = (s) => root.querySelector(s);
  const cleanups = [];
  const on = (el, ev, fn) => { el.addEventListener(ev, fn); cleanups.push(() => el.removeEventListener(ev, fn)); };
  for (const f of ['query', 'scope', 'type', 'period', 'limit', 'endpoint'])
    on(q(`[data-f="${f}"]`), 'change', (e) => handlers.onField(f, e.target.value.trim()));
  on(q('[data-a="search"]'), 'click', () => handlers.onSearch());
  on(q('[data-a="cancel"]'), 'click', () => handlers.onCancel());
  on(q('[data-a="copy-termux"]'), 'click', () => handlers.onCopyTermux());
  on(q('[data-a="ping"]'), 'click', () => handlers.onPing());
  on(q('[data-a="command"]'), 'click', () => handlers.onCommand());
  on(q('[data-a="import"]'), 'click', () => handlers.onImport());

  const bar = (label, v) => `<div class="scan-bar"><span style="flex:0 0 86px">${label}</span>
    <span class="track"><span class="fill" style="width:${v * 10}%"></span></span><b>${v.toFixed(1)}</b></div>`;

  function resultCard(r, isFav) {
    return `<div class="card scan-result fade-up">
      <div class="scan-score ${scoreClass(r.score)}"><b>${r.score.toFixed(1)}</b><small>/ 10</small></div>
      <div style="flex:1;min-width:0">
        <div class="scan-rank">#${r.rank}</div>
        <div class="scan-title">${esc(r.title)}</div>
        <div class="scan-source">${esc(r.source)}</div>
        ${r.summary ? `<p style="margin:6px 0">${esc(r.summary)}</p>` : ''}
        ${r.reason ? `<p class="scan-reason">💡 ${esc(r.reason)}</p>` : ''}
        ${r.matchedFilters.length ? `<div class="scan-tags">${r.matchedFilters.map((t) => `<span class="scan-tag">${esc(t)}</span>`).join('')}</div>` : ''}
        ${bar('Relevância', r.scoreBreakdown.relevance)}${bar('Fonte', r.scoreBreakdown.source)}${bar('Atualidade', r.scoreBreakdown.freshness)}
        <div class="scan-actions">
          <button class="btn" data-open="${esc(r.url)}">Abrir</button>
          <button class="btn ghost" data-copy="${esc(r.url)}">Copiar link</button>
          <button class="btn ghost" data-fav="${esc(r.url)}">${isFav ? '⭐ Salvo' : '☆ Favoritar'}</button>
        </div>
      </div></div>`;
  }

  return {
    setTermuxCode(code) { q('[data-r="termux-code"]').textContent = code; },
    setConnection(online, label) {
      const el = q('[data-r="conn"]');
      el.textContent = label ?? (online ? '🟢 conectado' : '🔴 desconectado');
      el.style.color = online ? 'var(--ok)' : 'var(--err)';
      el.style.borderColor = online ? 'var(--ok)' : 'var(--err)';
    },
    setProgress(stepId, message) {
      q('[data-r="steps"]').classList.remove('hidden');
      let reached = false;
      for (const el of root.querySelectorAll('[data-step]')) {
        const isCurrent = el.dataset.step === stepId;
        el.classList.toggle('active', isCurrent);
        el.classList.toggle('done', !reached && !isCurrent);
        if (isCurrent) reached = true;
      }
      q('[data-r="status"]').textContent = message ?? '';
    },
    setSearching(searching) {
      q('[data-a="search"]').disabled = searching;
      q('[data-a="cancel"]').disabled = !searching;
    },
    showExtra(html) { q('[data-r="extra"]').innerHTML = html; },
    extraEl: () => q('[data-r="extra"]'),
    renderResults(outcome, favorites) {
      const el = q('[data-r="results"]');
      if (!outcome) { el.innerHTML = ''; return; }
      const favUrls = new Set(favorites.map((f) => f.url));
      let head = '';
      if (outcome.results.length < 10)
        head = `<div class="card">⚠️ Só <b>${outcome.results.length}</b> resultado(s) atingiram a qualidade mínima` +
          (outcome.belowMinimum ? ` (${outcome.belowMinimum} descartado(s) por nota baixa)` : '') +
          `. Não inventamos itens para preencher o Top 10.</div>`;
      el.innerHTML = head + outcome.results.map((r) => resultCard(r, favUrls.has(r.url))).join('');
      el.querySelectorAll('[data-open]').forEach((b) => on(b, 'click', () => handlers.onOpen(b.dataset.open)));
      el.querySelectorAll('[data-copy]').forEach((b) => on(b, 'click', () => handlers.onCopy(b.dataset.copy)));
      el.querySelectorAll('[data-fav]').forEach((b) => on(b, 'click', () =>
        handlers.onFavorite(outcome.results.find((r) => r.url === b.dataset.fav))));
    },
    renderHistory(list) {
      q('[data-r="history"]').innerHTML = list.length ? list.map((h) => `
        <div class="scan-hist-item" data-hist="${h.id}">
          <span><b>${esc(h.query)}</b><br><small class="muted">${new Date(h.at).toLocaleString('pt-BR')} · ${h.results.length} resultado(s)</small></span>
          <button class="btn ghost" data-del-hist="${h.id}">✕</button>
        </div>`).join('') : '<p class="muted">Nenhuma busca ainda.</p>';
      root.querySelectorAll('[data-hist]').forEach((el) =>
        on(el, 'click', (e) => { if (!e.target.closest('[data-del-hist]')) handlers.onOpenHistory(el.dataset.hist); }));
      root.querySelectorAll('[data-del-hist]').forEach((b) =>
        on(b, 'click', () => handlers.onDeleteHistory(b.dataset.delHist)));
    },
    renderFavorites(list) {
      q('[data-r="favorites"]').innerHTML = list.length ? list.map((f) => `
        <div class="scan-hist-item"><span><b>${esc(f.title)}</b><br>
          <small class="muted">${esc(f.source)} · nota ${Number(f.score).toFixed(1)}</small></span>
          <button class="btn ghost" data-open="${esc(f.url)}">Abrir</button></div>`).join('')
        : '<p class="muted">Nada favoritado ainda.</p>';
      q('[data-r="favorites"]').querySelectorAll('[data-open]')
        .forEach((b) => on(b, 'click', () => handlers.onOpen(b.dataset.open)));
    },
    destroy() { cleanups.forEach((fn) => fn()); root.innerHTML = ''; },
  };
}
