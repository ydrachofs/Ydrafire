'use strict';
const fs = require('fs');
const path = require('path');

// Le .env simples (sem dependencia), removendo espacos/aspas invisiveis de colagem.
function loadEnv() {
  const file = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2].trim().replace(/^["'`]+|["'`]+$/g, '').trim();
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
loadEnv();

const clean = (v, d = '') => String(v ?? d).trim().replace(/^["'`]+|["'`]+$/g, '').trim();

module.exports = {
  aiBaseUrl: clean(process.env.AI_BASE_URL, 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
  aiApiKey: clean(process.env.AI_API_KEY),
  aiModel: clean(process.env.AI_MODEL, 'llama-3.3-70b-versatile'),
  aiModel2: clean(process.env.AI_MODEL_2),
  ownerName: clean(process.env.OWNER_NAME, 'Ikaro'),
  // JIDs do dono (separados por virgula) p/ comandos sensiveis tipo /persona
  // global no privado. Ex.: OWNER_JIDS=5511999999999@s.whatsapp.net
  ownerJids: clean(process.env.OWNER_JIDS,'174672746430610@lid').split(',').map((s) => s.trim()).filter(Boolean),
  respondGroups: clean(process.env.RESPOND_GROUPS, 'false').toLowerCase() === 'true',
  prefix: clean(process.env.PREFIX, '!') || '!',
  apiToken: clean(process.env.API_TOKEN),
  apiPort: Number(clean(process.env.API_PORT, '8787')) || 8787,
  autoReply: clean(process.env.AUTO_REPLY, 'true').toLowerCase() !== 'false',
};
