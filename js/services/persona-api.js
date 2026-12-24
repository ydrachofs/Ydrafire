// Cliente HTTP da Persona. Sem chave hardcoded: aponta para um endpoint/proxy
// configurável (a chave fica no servidor). Contrato esperado do proxy:
//   POST { system, messages:[{role,content}] }  ->  { reply: "..." }
// Também aceita resposta estilo OpenAI: { choices:[{message:{content}}] }
export class PersonaApiError extends Error {
  constructor(message, { status = 0, retryable = false } = {}) {
    super(message); this.name = 'PersonaApiError'; this.status = status; this.retryable = retryable;
  }
}

const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason); }, { once: true });
});

import { aiConfigured, chatCompletion } from './ai-client.js';

export async function sendPersonaMessage({ endpoint, system, messages, signal, timeoutMs = 30000, retries = 2 }) {
  // Prioridade: provedor/chave/modelo da aba Ajustes; senão, endpoint proxy.
  if (aiConfigured()) {
    return chatCompletion({ signal, timeoutMs, retries,
      messages: [{ role: 'system', content: system }, ...messages] });
  }
  if (!endpoint) throw new PersonaApiError(
    'Configure provedor, API Key e modelo na aba Ajustes ⚙️ (ou um endpoint proxy aqui).');
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ system, messages }),
        signal: ctrl.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new PersonaApiError(data.error || `Servidor respondeu ${r.status}`,
        { status: r.status, retryable: r.status >= 500 || r.status === 429 });
      const reply = data.reply ?? data.choices?.[0]?.message?.content;
      if (!reply) throw new PersonaApiError('Resposta vazia do servidor de IA.');
      return String(reply);
    } catch (e) {
      if (signal?.aborted) throw e; // cancelamento do usuário/unmount: não tenta de novo
      lastError = e instanceof PersonaApiError ? e
        : new PersonaApiError(e.message === 'timeout'
            ? 'A IA demorou demais para responder.' : 'Sem conexão com o servidor de IA.',
            { retryable: true });
      if (!lastError.retryable || attempt === retries) throw lastError;
      await sleep(600 * 2 ** attempt + Math.random() * 300, signal); // backoff exponencial + jitter
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastError;
}
