'use strict';
// Testes sem rede: config limpa colagem, persona, e IA com fetch simulado.
const assert = require('assert');
process.env.AI_API_KEY = '  "chave-teste"  ';
process.env.OWNER_NAME = 'Ikaro';

const config = require('../src/config');
assert.strictEqual(config.aiApiKey, 'chave-teste', 'chave deve ser limpa de espacos/aspas');

const { systemPrompt } = require('../src/persona');
assert.ok(systemPrompt().includes('Muse') && systemPrompt().includes('Ikaro'));

let lastBody = null;
global.fetch = async (url, opts) => {
  lastBody = JSON.parse(opts.body);
  return {
    ok: true,
    json: async () => ({ choices: [{ message: { content: 'oi, sou a Muse!' } }] }),
  };
};
const ai = require('../src/ai');

// Antilink: /antilink alterna liga/desliga, on/off define, estado persiste.
{
  const fs = require('fs'), os = require('os'), path = require('path');
  const f = path.join(os.tmpdir(), 'antilink-test-' + Date.now() + '.json');
  const { createAntilink } = require('../src/antilink');
  let a = createAntilink(f);
  assert.strictEqual(a.apply('g1', ''), true, '1a vez liga');
  assert.strictEqual(a.apply('g1', ''), false, '2a vez desliga');
  assert.strictEqual(a.apply('g1', ''), true, '3a vez liga de novo');
  assert.strictEqual(a.apply('g1', 'off'), false);
  assert.strictEqual(a.apply('g1', 'on'), true);
  assert.strictEqual(a.isEnabled('outro-grupo'), false, 'estado por conversa');
  a = createAntilink(f);
  assert.strictEqual(a.isEnabled('g1'), true, 'persiste apos reinicio');
  assert.ok(a.hasLink('entra www.exemplo.com ai') && !a.hasLink('oi gente'));
  fs.unlinkSync(f);
}

// Persona: /persona por conversa + global, persiste, regras fixas por ultimo.
{
  const fs = require('fs'), os = require('os'), path = require('path');
  const f = path.join(os.tmpdir(), 'persona-test-' + Date.now() + '.json');
  const { createPersona, interpret } = require('../src/persona');
  let p = createPersona(f);
  assert.strictEqual(p.get('g1'), '', 'comeca na padrao');
  assert.deepStrictEqual(interpret(''), { action: 'show' });
  assert.deepStrictEqual(interpret('off'), { action: 'clear' });
  assert.deepStrictEqual(interpret('fala igual pirata'), { action: 'set', prompt: 'fala igual pirata' });
  assert.deepStrictEqual(interpret('global seja formal'), { action: 'setGlobal', prompt: 'seja formal' });
  assert.deepStrictEqual(interpret('global off'), { action: 'clearGlobal' });
  assert.deepStrictEqual(interpret('global'), { action: 'showGlobal' });
  p.setGlobal('seja formal');
  assert.strictEqual(p.get('g1'), 'seja formal', 'sem persona propria usa a global');
  p.set('g1', 'fala igual pirata');
  assert.strictEqual(p.get('g1'), 'fala igual pirata', 'propria ganha da global');
  assert.strictEqual(p.get('outra'), 'seja formal');
  p.clear('g1');
  assert.strictEqual(p.get('g1'), 'seja formal', 'off volta pra global');
  p = createPersona(f);
  assert.strictEqual(p.getGlobal(), 'seja formal', 'persiste apos reinicio');
  assert.ok(p.set('g1', 'x'.repeat(5000)).length === 1000, 'limite de 1000 caracteres');
  fs.unlinkSync(f);
  // systemPrompt: persona entra, mas a trava anti-sequestro vem depois dela.
  const sp = systemPrompt('sem-persona@g.us');
  assert.ok(sp.includes('so o Ikaro manda'), 'trava presente mesmo sem persona');
}

// Antibot v2: pontuacao, sem precisar citar comando; ! nao desliga o nosso.
async function antibotTests() {
  const fs = require('fs'), os = require('os'), path = require('path');
  process.env.ANTIBOT_STATE_FILE = path.join(os.tmpdir(), 'antibot-test-' + Date.now() + '.json');
  delete require.cache[require.resolve('../src/antibot')];
  const antibot = require('../src/antibot');
  const sent = [];
  const sock = {
    groupMetadata: async () => ({ participants: [{ id: 'admin@lid', admin: 'admin' }] }),
    sendMessage: async (jid, content) => { sent.push(content); },
  };
  const G = '123@g.us';
  const msg = (who, text, id, extra = {}) => ({
    key: { remoteJid: G, participant: who, id, fromMe: false },
    message: extra.message || { conversation: text },
    messageTimestamp: Math.floor(Date.now() / 1000),
  });
  // admin liga com /antbot (alias); nao-admin nao desliga; !antibot nao alterna
  assert.strictEqual(await antibot.handle(sock, msg('admin@lid', '/antbot on', 'A1')), true);
  assert.ok(sent.at(-1).text.includes('ATIVADO'));
  await antibot.handle(sock, msg('vitinho@lid', '/antibot off', 'A2'));
  assert.ok(sent.at(-1).text.includes('só admin'), 'nao-admin nao desliga');
  assert.strictEqual(await antibot.handle(sock, msg('vitinho@lid', '!antibot', 'A3')), false, '! e do outro bot');
  // outro bot responde sem citar, logo apos !comando, texto cara de bot
  await antibot.handle(sock, msg('vitinho@lid', '!menu', 'A4'));
  sent.length = 0;
  const botMsg = msg('deusebu@lid', '- _✅ • O recurso foi ativado com sucesso no grupo_', 'BAE5ABCDEF123456');
  assert.strictEqual(await antibot.handle(sock, botMsg), true, 'detecta sem citacao');
  assert.ok(sent.some(c => c.delete), 'apaga a mensagem do outro bot');
  // marcado: tudo dele apaga dai em diante
  sent.length = 0;
  assert.strictEqual(await antibot.handle(sock, msg('deusebu@lid', 'oi', 'B1')), true);
  assert.ok(sent.some(c => c.delete), 'marcado apaga sempre');
  // humano conversando normal nao apaga
  sent.length = 0;
  assert.strictEqual(await antibot.handle(sock, msg('kaivyn@lid', 'kkkkk que isso mano', 'C1')), false);
  assert.ok(!sent.some(c => c.delete), 'humano nao apaga');
  // mensagem de botoes de outro bot apaga
  sent.length = 0;
  const btn = msg('outrobot@lid', '', 'D1', { message: { buttonsMessage: { contentText: 'escolha' } } });
  await antibot.handle(sock, msg('kaivyn@lid', '!play x', 'D0'));
  assert.strictEqual(await antibot.handle(sock, btn), true, 'botao/lista detecta');
  fs.unlinkSync(process.env.ANTIBOT_STATE_FILE);
}

(async () => {
  await antibotTests();
  const r = await ai.chat([{ role: 'user', content: 'oi' }]);
  assert.strictEqual(r, 'oi, sou a Muse!');
  assert.strictEqual(lastBody.messages[0].role, 'system');
  const cmp = await ai.compare([{ role: 'user', content: 'oi' }]);
  assert.ok(cmp.includes('Muse') && cmp.includes('Segunda opiniao'));
  console.log('TESTES OK');
})().catch((e) => { console.error(e); process.exit(1); });
