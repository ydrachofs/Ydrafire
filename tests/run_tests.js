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

(async () => {
  const r = await ai.chat([{ role: 'user', content: 'oi' }]);
  assert.strictEqual(r, 'oi, sou a Muse!');
  assert.strictEqual(lastBody.messages[0].role, 'system');
  const cmp = await ai.compare([{ role: 'user', content: 'oi' }]);
  assert.ok(cmp.includes('Muse') && cmp.includes('Segunda opiniao'));
  console.log('TESTES OK');
})().catch((e) => { console.error(e); process.exit(1); });
