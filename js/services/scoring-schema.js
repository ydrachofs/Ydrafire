// Validação/normalização do contrato Top 10. Nada que a IA devolve entra
// na tela sem passar por aqui: nota sempre 0.0–10.0 (1 casa), URL válida,
// ordenação determinística (nota desc, título asc como desempate).
export const MIN_SCORE = 4.0; // abaixo disso o item não entra no Top 10

export const clampScore = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;
};

export function validUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u : null;
  } catch { return null; }
}

// Chave de deduplicação: ignora www, barra final e parâmetros de rastreio.
export function urlKey(raw) {
  const u = validUrl(raw);
  if (!u) return String(raw).trim().toLowerCase();
  for (const p of [...u.searchParams.keys()])
    if (/^(utm_|fbclid|gclid|ref$)/.test(p)) u.searchParams.delete(p);
  return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') +
    (u.search ? '?' + u.searchParams.toString() : '')).toLowerCase();
}

export function dedupeItems(items) {
  const seen = new Map();
  for (const item of items ?? []) {
    if (!item || !validUrl(item.url)) continue;
    const key = urlKey(item.url);
    const prev = seen.get(key);
    // mantém o mais completo (título+resumo mais longos)
    const richness = (i) => (i.title?.length ?? 0) + (i.summary?.length ?? i.snippet?.length ?? 0);
    if (!prev || richness(item) > richness(prev)) seen.set(key, item);
  }
  return [...seen.values()];
}

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const strList = (v) => Array.isArray(v) ? v.map((x) => str(x, 80)).filter(Boolean).slice(0, 8) : [];

export function normalizeResult(raw, fallback = {}) {
  const url = validUrl(raw?.url ?? fallback.url);
  if (!url) return null; // sem URL válida não é resultado
  const breakdown = raw?.scoreBreakdown ?? {};
  return {
    rank: 0, // preenchido no rankTop10
    score: clampScore(raw?.score ?? fallback.score),
    title: str(raw?.title ?? fallback.title, 200) || url.hostname,
    url: url.href,
    source: str(raw?.source ?? fallback.source, 80) || url.hostname.replace(/^www\./, ''),
    summary: str(raw?.summary ?? fallback.summary ?? fallback.snippet),
    reason: str(raw?.reason),
    matchedFilters: strList(raw?.matchedFilters),
    scoreBreakdown: {
      relevance: clampScore(breakdown.relevance ?? breakdown.relevancia),
      source: clampScore(breakdown.source ?? breakdown.fonte),
      freshness: clampScore(breakdown.freshness ?? breakdown.atualidade),
    },
  };
}

// Recebe itens avaliados (da IA ou do fallback local), filtra qualidade
// mínima, ordena e devolve no máximo 10 — sem inventar para preencher.
export function rankTop10(rawResults, candidatesByUrl = new Map()) {
  const normalized = (rawResults ?? [])
    .map((r) => normalizeResult(r, candidatesByUrl.get(urlKey(r?.url)) ?? {}))
    .filter(Boolean);
  const unique = dedupeItems(normalized);
  const valid = unique.filter((r) => r.score >= MIN_SCORE);
  valid.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'pt-BR'));
  const top = valid.slice(0, 10);
  top.forEach((r, i) => { r.rank = i + 1; });
  return { results: top, totalEvaluated: unique.length, belowMinimum: unique.length - valid.length };
}
