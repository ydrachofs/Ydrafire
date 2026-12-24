// Cliente de IA compartilhado (Persona + Buscador): lê provedor/chave/modelo
// da aba Ajustes (store local) e fala o formato OpenAI /chat/completions,
// que Groq, Gemini, OpenRouter, Cerebras e Mistral aceitam.
import { store } from '../core/store.js';
import { PROVIDERS } from './ai-providers.js';

export function getAiConfig() {
  const provider = store.get('ai.provider', 'groq');
  const preset = PROVIDERS[provider] ?? PROVIDERS.custom;
  return {
    provider,
    apiKey: store.get('ai.apiKey', ''),
    model: store.get('ai.model', '') || preset.models[0] || '',
    baseUrl: (store.get('ai.baseUrl', '') || preset.baseUrl).replace(/\/$/, ''),
  };
}
export const aiConfigured = () => {
  const c = getAiConfig();
  return Boolean(c.apiKey && c.model && c.baseUrl);
};

export class AiError extends Error {
  constructor(message, { status = 0, retryable = false } = {}) {
    super(message); this.status = status; this.retryable = retryable;
  }
}
const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason); }, { once: true });
});

export async function chatCompletion({ messages, signal, timeoutMs = 45000, retries = 2, json = false }) {
  const cfg = getAiConfig();
  if (!aiConfigured())
    throw new AiError('Configure provedor, API Key e modelo na aba Ajustes ⚙️');
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
    try {
      const r = await fetch(cfg.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
        body: JSON.stringify({ model: cfg.model, messages,
          ...(json ? { response_format: { type: 'json_object' } } : {}) }),
        signal: ctrl.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new AiError(
        r.status === 401 ? 'API Key inválida para esse provedor.'
        : r.status === 429 ? 'Limite do plano grátis atingido — espera um pouco e tenta de novo.'
        : data.error?.message || `Provedor respondeu ${r.status}`,
        { status: r.status, retryable: r.status >= 500 });
      const text = data.choices?.[0]?.message?.content;
      if (!text) throw new AiError('Resposta vazia do provedor de IA.');
      return String(text);
    } catch (e) {
      if (signal?.aborted) throw e;
      last = e instanceof AiError ? e : new AiError(
        e.message === 'timeout' ? 'A IA demorou demais para responder.'
          : 'Sem conexão com o provedor de IA.', { retryable: true });
      if (!last.retryable || attempt === retries) throw last;
      await sleep(700 * 2 ** attempt + Math.random() * 300, signal);
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
  throw last;
}

// Extrai JSON de uma resposta da IA (aceita cercas ```json e texto ao redor).
export function parseAiJson(text) {
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(cleaned); } catch {}
  const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch {}
  }
  throw new AiError('A IA não devolveu JSON válido.');
}

export async function listModels({ signal } = {}) {
  const cfg = getAiConfig();
  if (!cfg.baseUrl || !cfg.apiKey) throw new AiError('Preencha provedor e API Key primeiro.');
  const r = await fetch(cfg.baseUrl + '/models',
    { headers: { Authorization: 'Bearer ' + cfg.apiKey }, signal });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new AiError(data.error?.message || `Provedor respondeu ${r.status}`, { status: r.status });
  return (data.data ?? []).map((m) => m.id).filter(Boolean).sort();
}
