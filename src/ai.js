'use strict';
const config = require('./config');
const { systemPrompt } = require('./persona');

const LOCAL = [
  'Oi! Sou a Muse, assistente do Ikaro 🤖 Ele nao pode responder agora, mas pode falar comigo.',
  'Entendi! Vou passar pro Ikaro assim que ele voltar. Quer deixar um recado?',
  'Boa! Me conta mais que eu anoto aqui pra ele.',
];
let localIdx = 0;

async function chatFree(messages, jid) {
  // IA gratuita sem chave (Pollinations). Limite diario por rede; se falhar, resposta local.
  const last = [...messages].reverse().find((m) => m.role === 'user');
  const prompt = `${systemPrompt(jid)}\n\nMensagem da pessoa: ${last ? last.content : 'oi'}\nResponda curto e natural:`;
  const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai&referrer=muse-whatsapp-bot`);
  const text = (await res.text()).trim();
  if (!res.ok || !text || text.startsWith('Free limit') || text.startsWith('{')) throw new Error('IA gratis indisponivel');
  return text;
}

async function chat(messages, model, jid) {
  if (!config.aiApiKey || config.aiApiKey === 'cole_sua_chave_aqui') {
    try { return await chatFree(messages, jid); }
    catch { return LOCAL[localIdx++ % LOCAL.length]; }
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
        messages: [{ role: 'system', content: systemPrompt(jid) }, ...messages],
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
