// Orquestrador do pipeline do Buscador Inteligente:
// intenção (IA) -> coleta (provedor) -> deduplicação -> avaliação (IA)
// -> Top 10 ranqueado. Provedores novos entram em PROVIDERS sem tocar
// na interface nem no sistema de notas.
//
// Contrato do proxy (sem chave no front-end), um único endpoint:
//   POST {action:"expand",   query, filters}            -> {keywords[], exclusions[], weights{}}
//   POST {action:"collect",  keywords, filters, limit}  -> {items:[{title,url,source,snippet,publishedAt}]}
//   POST {action:"evaluate", objective, criteria, items}-> {results:[{url,score,summary,reason,matchedFilters,scoreBreakdown}]}
import { dedupeItems, rankTop10, urlKey, clampScore } from './scoring-schema.js';
import { aiConfigured, chatCompletion, parseAiJson } from './ai-client.js';

// Intenção e avaliação via IA da aba Ajustes (quando configurada).
async function aiExpand(query, filters, signal) {
  const text = await chatCompletion({ signal, json: true, messages: [
    { role: 'system', content: 'Você estrutura intenções de busca. Responda SOMENTE JSON: ' +
      '{"keywords":["..."],"exclusions":["..."],"weights":{"relevance":0.5,"objective":0.25,"source":0.15,"freshness":0.1}}' },
    { role: 'user', content: `Objetivo: ${query}\nFiltros: ${JSON.stringify(filters)}` }] });
  const data = parseAiJson(text);
  if (!Array.isArray(data.keywords) || !data.keywords.length) throw new SearchError('IA sem keywords.');
  return data;
}
async function aiEvaluate(objective, intent, items, signal) {
  const text = await chatCompletion({ signal, json: true, timeoutMs: 60000, messages: [
    { role: 'system', content: 'Você avalia resultados de busca para um objetivo. Para CADA item, ' +
      'dê nota 0.0-10.0 ponderando relevância semântica, aderência ao objetivo, confiabilidade da ' +
      'fonte e atualidade. Responda SOMENTE JSON: {"results":[{"url":"...","score":8.5,' +
      '"summary":"...","reason":"por que essa nota","matchedFilters":["..."],' +
      '"scoreBreakdown":{"relevance":9,"source":8,"freshness":7}}]}' },
    { role: 'user', content: `Objetivo: ${objective}\nCritérios: ${JSON.stringify(intent)}\n` +
      `Itens: ${JSON.stringify(items.map(({ title, url, source, snippet, publishedAt }) =>
        ({ title, url, source, snippet, publishedAt })))}` }] });
  const data = parseAiJson(text);
  if (!Array.isArray(data.results) || !data.results.length) throw new SearchError('IA sem avaliação.');
  return data.results;
}

export class SearchError extends Error {
  constructor(message, { retryable = false } = {}) { super(message); this.retryable = retryable; }
}
const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason); }, { once: true });
});

async function postJson(endpoint, payload, { signal, timeoutMs = 45000, retries = 2 } = {}) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
    try {
      const r = await fetch(endpoint, { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: ctrl.signal });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new SearchError(data.error || `Servidor respondeu ${r.status}`,
        { retryable: r.status >= 500 || r.status === 429 });
      return data;
    } catch (e) {
      if (signal?.aborted) throw e;
      last = e instanceof SearchError ? e : new SearchError(
        e.message === 'timeout' ? 'A varredura demorou demais.' : 'Sem conexão com o servidor de busca.',
        { retryable: true });
      if (!last.retryable || attempt === retries) throw last;
      await sleep(700 * 2 ** attempt + Math.random() * 300, signal);
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
  throw last;
}

// Fallback local de intenção: extrai termos significativos da consulta.
const STOP = new Set('de da do das dos e ou a o as os um uma para pra com sem que em no na nos nas por pelo pela ao aos como onde quando quero encontrar achar buscar sobre tipo arquivo'.split(' '));
export function localIntent(query) {
  const keywords = [...new Set(query.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)))];
  return { keywords: keywords.length ? keywords : [query.trim()], exclusions: [],
    weights: { relevance: 0.5, objective: 0.25, source: 0.15, freshness: 0.1 } };
}

// Fallback local de avaliação (usado só se o proxy não avaliar):
// relevância por presença dos termos, fonte e atualidade heurísticas.
export function localEvaluate(objective, intent, items) {
  const terms = intent.keywords;
  return items.map((item) => {
    const hay = `${item.title ?? ''} ${item.snippet ?? ''} ${item.url}`.toLowerCase();
    const hits = terms.filter((t) => hay.includes(t)).length;
    const relevance = terms.length ? (hits / terms.length) * 10 : 5;
    const excluded = intent.exclusions.some((x) => hay.includes(String(x).toLowerCase()));
    const ageDays = item.publishedAt ? (Date.now() - new Date(item.publishedAt)) / 864e5 : null;
    const freshness = ageDays == null ? 5 : Math.max(0, 10 - ageDays / 90);
    const sourceScore = /\.(gov|edu|org)(\.|$)/.test(item.url) ? 8 : 6;
    const w = intent.weights;
    const score = excluded ? 0 : clampScore(
      relevance * (w.relevance + w.objective) + sourceScore * w.source + freshness * w.freshness);
    return { url: item.url, score,
      summary: item.snippet || '', matchedFilters: terms.filter((t) => hay.includes(t)),
      reason: excluded ? 'Contém critério de exclusão.'
        : `Casou ${hits}/${terms.length} termos do objetivo (avaliação local, sem IA).`,
      scoreBreakdown: { relevance, source: sourceScore, freshness } };
  });
}

// Modo comando único p/ execução externa (Termux/ferramentas futuras tipo robin):
// gera o bloco copiável; o usuário roda fora e pode importar o JSON de volta.
export function buildExternalCommand(query, filters = {}) {
  const q = `'${String(query).replaceAll("'", `'\\''`)}'`;
  const limit = Math.min(200, Math.max(10, Number(filters.limit) || 50));
  return [
    `# Buscador Inteligente — varredura externa`,
    `# Objetivo: ${String(query).replace(/\n/g, ' ')}`,
    `QUERY=${q} LIMIT=${limit}`,
    `# Plugue aqui sua ferramenta de varredura (ex.: robin) gerando resultados.json`,
    `# Formato esperado: {"items":[{"title":"...","url":"https://...","snippet":"..."}]}`,
    `echo "Consulta: $QUERY (analisar até $LIMIT itens)"`,
  ].join('\n');
}

export async function runSearch({ endpoint, query, filters = {}, signal, onProgress = () => {} }) {
  if (!query?.trim()) throw new SearchError('Descreva o que você quer encontrar.');
  const limit = Math.min(200, Math.max(10, Number(filters.limit) || 50));

  onProgress('intent', 'Interpretando seu objetivo…');
  let intent, intentByAi = false;
  if (aiConfigured()) {
    try {
      const data = await aiExpand(query, filters, signal);
      intent = { keywords: data.keywords, exclusions: data.exclusions ?? [],
        weights: { ...localIntent(query).weights, ...(data.weights ?? {}) } };
      intentByAi = true;
    } catch (e) { if (signal?.aborted) throw e; }
  }
  if (!intent && endpoint) {
    try {
      const data = await postJson(endpoint, { action: 'expand', query, filters }, { signal });
      if (Array.isArray(data.keywords) && data.keywords.length) {
        intent = { keywords: data.keywords, exclusions: data.exclusions ?? [],
          weights: { ...localIntent(query).weights, ...(data.weights ?? {}) } };
        intentByAi = true;
      }
    } catch (e) { if (signal?.aborted) throw e; /* segue com fallback local */ }
  }
  intent ??= localIntent(query);

  onProgress('collect', `Varrendo fontes (${intent.keywords.join(', ')})…`);
  if (!endpoint) throw new SearchError(
    'Configure o endpoint de busca nas opções da aba — ou use o modo comando externo.');
  const collected = await postJson(endpoint,
    { action: 'collect', keywords: intent.keywords, exclusions: intent.exclusions, filters, limit },
    { signal });
  const candidates = dedupeItems(collected.items ?? []).slice(0, limit);
  if (!candidates.length) return { results: [], intent, intentByAi, evaluatedByAi: false,
    totalEvaluated: 0, belowMinimum: 0, empty: true };

  onProgress('evaluate', `Avaliando ${candidates.length} itens e montando o Top 10…`);
  let evaluated, evaluatedByAi = false;
  if (aiConfigured()) {
    try { evaluated = await aiEvaluate(query, intent, candidates, signal); evaluatedByAi = true; }
    catch (e) { if (signal?.aborted) throw e; }
  }
  if (!evaluated) try {
    const data = await postJson(endpoint,
      { action: 'evaluate', objective: query, criteria: intent, filters, items: candidates }, { signal });
    if (Array.isArray(data.results) && data.results.length) { evaluated = data.results; evaluatedByAi = true; }
  } catch (e) { if (signal?.aborted) throw e; }
  evaluated ??= localEvaluate(query, intent, candidates);

  const byUrl = new Map(candidates.map((c) => [urlKey(c.url), c]));
  const ranked = rankTop10(evaluated, byUrl);
  onProgress('done', 'Pronto.');
  return { ...ranked, intent, intentByAi, evaluatedByAi, empty: ranked.results.length === 0 };
}

// Importação do modo externo: aceita {"items":[...]} ou lista pura,
// avalia localmente (ou via proxy, se houver endpoint) e ranqueia.
export async function rankImported({ endpoint, query, jsonText, signal }) {
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch { throw new SearchError('JSON inválido.'); }
  const items = dedupeItems(Array.isArray(parsed) ? parsed : parsed.items ?? []);
  if (!items.length) throw new SearchError('Nenhum item válido (com URL) no JSON.');
  const intent = localIntent(query || 'resultados importados');
  let evaluated, evaluatedByAi = false;
  if (aiConfigured()) {
    try { evaluated = await aiEvaluate(query, intent, items, signal); evaluatedByAi = true; }
    catch (e) { if (signal?.aborted) throw e; }
  }
  if (!evaluated && endpoint) {
    try {
      const data = await postJson(endpoint,
        { action: 'evaluate', objective: query, criteria: intent, items }, { signal });
      if (Array.isArray(data.results) && data.results.length) { evaluated = data.results; evaluatedByAi = true; }
    } catch (e) { if (signal?.aborted) throw e; }
  }
  evaluated ??= localEvaluate(query, intent, items);
  return { ...rankTop10(evaluated, new Map(items.map((c) => [urlKey(c.url), c]))),
    intent, evaluatedByAi };
}
