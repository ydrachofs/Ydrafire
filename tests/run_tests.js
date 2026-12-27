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

(async () => {
  const r = await ai.chat([{ role: 'user', content: 'oi' }]);
  assert.strictEqual(r, 'oi, sou a Muse!');
  assert.strictEqual(lastBody.messages[0].role, 'system');
  const cmp = await ai.compare([{ role: 'user', content: 'oi' }]);
  assert.ok(cmp.includes('Muse') && cmp.includes('Segunda opiniao'));
  console.log('TESTES OK');
})().catch((e) => { console.error(e); process.exit(1); });
