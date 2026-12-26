'use strict';
const config = require('./config');
const { systemPrompt } = require('./persona');

async function chat(messages, model) {
  if (!config.aiApiKey || config.aiApiKey === 'cole_sua_chave_aqui') {
    throw new Error('AI_API_KEY nao configurada no .env');
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(`${config.aiBaseUrl}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.aiApiKey}`,
      },
      body: JSON.stringify({
        model: model || config.aiModel,
        messages: [{ role: 'system', content: systemPrompt() }, ...messages],
        temperature: 0.7,
        max_tokens: 500,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`IA respondeu ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('IA retornou resposta vazia');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// Compara a resposta do modelo principal com a de um segundo modelo.
async function compare(messages) {
  const second = config.aiModel2 || config.aiModel;
  const [a, b] = await Promise.allSettled([chat(messages), chat(messages, second)]);
  const fmt = (r) => (r.status === 'fulfilled' ? r.value : `(falhou: ${r.reason.message})`);
  return [
    `*Muse (${config.aiModel}):*`,
    fmt(a),
    '',
    `*Segunda opiniao (${second}):*`,
    fmt(b),
  ].join('\n');
}

module.exports = { chat, compare };
