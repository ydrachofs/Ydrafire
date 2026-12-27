'use strict';
const path = require('path');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
} = require('@whiskeysockets/baileys');
const config = require('./config');
process.on('unhandledRejection', (e) => { const m=e&&e.message; if(m&&m!=='bad-request') console.log('⚠️ erro ignorado:', m); });
const ai = require('./ai');
const store = require('./store');
const { startApi } = require('./api');
const antilink = require('./antilink').createAntilink();
const persona = require('./persona');
const antibot = require('./antibot');
const moderacao = require('./moderacao');
const musica = require('./musica');
const extras = require('./extras');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
// Chave de dono: so quem tem ela cria/altera funcoes pelo painel
const ownerKeyFile = path.join(__dirname, '..', 'owner-key.txt');
if (!fs.existsSync(ownerKeyFile)) fs.writeFileSync(ownerKeyFile, crypto.randomBytes(12).toString('hex'));
const ownerKey = fs.readFileSync(ownerKeyFile, 'utf8').trim();
console.log('🔑 CHAVE DE DONO (cole na aba Comandos do painel):', ownerKey);
// Comandos salvos pela aba Comandos: arquivos em src/commands/<nome>.js
// Formato seguro (sem executar codigo): module.exports = { response: "texto" };
function loadCommands() {
  const map = new Map();
  try {
    for (const f of fs.readdirSync(path.join(__dirname, 'commands'))) {
      if (!f.endsWith('.js')) continue;
      const src = fs.readFileSync(path.join(__dirname, 'commands', f), 'utf8');
      map.set(f.slice(0, -3).toLowerCase(), src);
    }
  } catch (e) { console.log('comandos:', e.message); }
  return map;
}
let commands = loadCommands();

let connected = false;
let autoReply = config.autoReply;
let sockRef = null;
const contacts = new Map();
const recentMsgs = new Map(); // id da fila -> msg original (reagir/citar/baixar audio)

// Historico curto por conversa (memoria, some ao reiniciar).
const histories = new Map();
const MAX_HISTORY = 12;
// Anti-spam: no maximo 1 resposta a cada 3s por pessoa.
const lastReply = new Map();

function textOf(msg) {
  const m = msg.message || {};
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.buttonsMessage?.contentText ||
    m.templateMessage?.hydratedTemplate?.hydratedContentText ||
    m.listMessage?.description ||
    m.interactiveMessage?.body?.text ||
    (m.audioMessage ? '[audio]' : '') ||
    (m.imageMessage ? '[foto]' : '') ||
    (m.videoMessage ? '[video]' : '') ||
    (m.stickerMessage ? '[figurinha]' : '') ||
    ''
  ).trim();
}

function helpText() {
  const p = config.prefix;
  return [
    `Oi! Eu sou a Muse, assistente do ${config.ownerName} 🤖`,
    'Pode conversar comigo normalmente que eu respondo.',
    '',
    `${p}ajuda — mostra isto`,
    `${p}comparar <pergunta> — comparo minha resposta com a de outra IA`,
    `${p}limpar — apaga o historico desta conversa`,
    '/persona <prompt> — troca minha personalidade nesta conversa (só admin/dono)',
    '/persona — mostra a atual · /persona off — volta pra padrão',
    '/persona global <prompt> — personalidade padrão de todas as conversas',
  ].join('\n');
}

async function send(sock, jid, text) {
  await sock.sendMessage(jid, { text });
  store.add({ jid, name: 'Muse', isGroup: jid.endsWith('@g.us'), direction: 'out', text });
}

async function handle(sock, msg) {
  const jid = msg.key.remoteJid;
  if (!jid || jid === 'status@broadcast') return;
  if (msg.key.fromMe) return; // nunca responder a si mesmo (anti-loop)
  const isGroup = jid.endsWith('@g.us');

  const text = textOf(msg);
  // Sem texto (botao/lista/reacao de outro bot) ainda passa pelo antibot.
  if (!text) { await antibot.handle(sock, msg).catch(() => {}); return; }
  const hasPrefix = /^\//.test(text); // so / e nosso, ! e de outro bot
  const added = store.add({ jid, msgId: msg.key.id, name: msg.pushName || jid.split('@')[0], isGroup, direction: 'in', text, handled: hasPrefix }); // prefixo = bot responde, Muse nao acorda
  if (!added) return; // duplicada
  recentMsgs.set(added.id, msg); if (recentMsgs.size > 200) recentMsgs.delete(recentMsgs.keys().next().value);
  // So / e nosso prefixo: !comando e de outro bot (antibot registra pra
  // detectar a resposta dele, mas a gente nao responde nem alterna nada).
  const cmdMatch = text.match(/^\/([a-z0-9_-]+)\s*([\s\S]*)$/i);
  // /antilink (ou /antlink): alterna liga/desliga nesta conversa.
  // Mandar de novo com ele ativo desliga, e vice-versa. /antilink on|off define direto.
  // No grupo so admin mexe; o estado fica salvo e sobrevive a reinicio do bot.
  if (cmdMatch && ['antilink', 'antlink'].includes(cmdMatch[1].toLowerCase())) {
    if (isGroup) {
      const sender = msg.key.participant || '';
      let isAdmin = false;
      try {
        const meta = await sock.groupMetadata(jid);
        isAdmin = meta.participants.some(p => (p.id === sender || p.lid === sender) && p.admin);
      } catch (e) { console.log('antilink groupMetadata:', e.message); }
      if (!sender.includes('174672746430610')) { await send(sock, jid, '🚫 só o Ikaro pode ligar/desligar o antilink.'); return; }
    }
    const on = antilink.apply(jid, cmdMatch[2]);
    const onde = isGroup ? 'neste grupo' : 'neste chat';
    if (on === null) await send(sock, jid, `uso: /antilink (alterna), /antilink on ou /antilink off — agora ele está ${antilink.isEnabled(jid) ? 'ATIVADO' : 'DESATIVADO'} ${onde}.`);
    else if (on) await send(sock, jid, `🚫 antilink ATIVADO ${onde}: links serão apagados! Manda /antilink de novo pra desativar.`);
    else await send(sock, jid, `✅ antilink DESATIVADO ${onde}: links liberados. Manda /antilink de novo pra ativar.`);
    return;
  }
  // /persona <prompt>: personalidade do bot (por conversa, ou global).
  // Grupo: so admin mexe (senao qualquer um sequestra o bot). Privado: vale
  // so pra aquela conversa; global no privado exige OWNER_JIDS no .env.
  if (cmdMatch && cmdMatch[1].toLowerCase() === 'persona') {
    const sender = isGroup ? (msg.key.participant || '') : jid;
    const isOwner = config.ownerJids.includes(sender) || config.ownerJids.includes(jid);
    let isAdmin = false;
    if (isGroup) {
      try {
        const meta = await sock.groupMetadata(jid);
        isAdmin = meta.participants.some(p => (p.id === sender || p.lid === sender) && p.admin);
      } catch (e) { console.log('persona groupMetadata:', e.message); }
    }
    const { action, prompt } = persona.interpret(cmdMatch[2]);
    const globalAction = action.endsWith('Global');
    if (action === 'show' || action === 'showGlobal') {
      const cur = action === 'show' ? persona.store.get(jid) : persona.store.getGlobal();
      const own = persona.store.getOwn(jid);
      await send(sock, jid, cur
        ? `🎭 persona ${action === 'show' ? (own ? 'desta conversa' : 'global (esta conversa usa a global)') : 'global'}:\n${cur}\n\n/persona <prompt> troca · /persona off volta pra padrão`
        : '🎭 persona padrão (nenhuma customizada). Manda /persona <prompt> pra trocar, ex: /persona fala igual pirata 🏴‍☠️');
      return;
    }
    if (!isOwner && !sender.includes('174672746430610')) {
      await send(sock, jid, globalAction && !isGroup
        ? '🚫 /persona global no privado só com seu JID em OWNER_JIDS no .env do bot. Aqui dá pra usar /persona <prompt> só nesta conversa.'
        : '🚫 só admin pode trocar minha persona neste grupo, senão vira bagunça kkkk');
      return;
    }
    const corta = (t) => (t.length > 200 ? t.slice(0, 200) + '…' : t);
    if (action === 'set') {
      const saved = persona.store.set(jid, prompt);
      await send(sock, jid, `🎭 persona ativada nesta conversa:\n${corta(saved)}\n\n/persona off volta pra padrão.`);
    } else if (action === 'clear') {
      persona.store.clear(jid);
      await send(sock, jid, persona.store.getGlobal()
        ? '🎭 persona desta conversa apagada — agora vale a global.'
        : '🎭 persona padrão de volta ✅');
    } else if (action === 'setGlobal') {
      const saved = persona.store.setGlobal(prompt);
      await send(sock, jid, `🎭 persona GLOBAL ativada (todas as conversas sem persona própria):\n${corta(saved)}\n\n/persona global off limpa.`);
    } else if (action === 'clearGlobal') {
      persona.store.clearGlobal();
      await send(sock, jid, '🎭 persona global apagada — padrão de volta onde não tem persona própria ✅');
    }
    return;
  }
  if (cmdMatch && cmdMatch[1].toLowerCase()==='menu') { const fs=require('fs'),path=require('path'); const img=path.join(__dirname,'..','menu.b64'); const cap='🤖 *Muse Bot*\n/menu /ping /saudacoes /persona <prompt> /musica <nome>\nSó Ikaro: /antilink /antibot /marcarbot /mute /desmute /antpalavrao'; if(fs.existsSync(img)) await sock.sendMessage(jid,{image:Buffer.from(fs.readFileSync(img,'utf8'),'base64'),caption:cap}); else await send(sock,jid,cap); return; }
  if (await extras.handle(sock, msg, text).catch(() => false)) return;
  if (await musica.handle(sock, msg, text).catch(() => false)) return;
  if (await moderacao.handle(sock, msg, text).catch(() => false)) return;
  if (await antibot.handle(sock, msg)) return;
  // antilink ligado neste grupo + mensagem com link: apaga e avisa
  if (isGroup && antilink.isEnabled(jid) && antilink.hasLink(text) && !/^[!\/]/.test(text)) {
    try { await sock.sendMessage(jid, { delete: msg.key }); } catch (e) {}
    await send(sock, jid, '🚫 link apagado! antilink ativado neste grupo.');
    return;
  }
  // comandos salvos no bot (aba Comandos): resposta instantanea, sem acordar a Muse
  const cmdDelay = () => new Promise(r => setTimeout(r, 3000 + Math.random() * 2000)); // delay 3-5s anti-ban nos comandos salvos
  if (cmdMatch && commands.has(cmdMatch[1].toLowerCase())) {
    const code = commands.get(cmdMatch[1].toLowerCase());
    const resp = code.match(/response:\s*("(?:[^"\\]|\\.)*")/);
    if (resp && !code.includes('module.exports = async') && !code.includes('module.exports=async')) { await cmdDelay(); await send(sock, jid, JSON.parse(resp[1])); return; }
    try {
      const sandbox = { module: { exports: {} }, console };
      vm.createContext(sandbox);
      vm.runInContext(code, sandbox, { timeout: 2000 });
      const fn = sandbox.module.exports;
      const ctx = { text, args: cmdMatch[2] || '', jid, name: msg.pushName || '', isGroup,
        reply: (t) => send(sock, jid, String(t)),
        react: (e) => sock.sendMessage(jid, { react: { text: e, key: msg.key } }),
        deleteMsg: () => sock.sendMessage(jid, { delete: msg.key }) };
      await cmdDelay();
      const out = typeof fn === 'function' ? await fn(ctx) : fn.response;
      if (out) await send(sock, jid, String(out));
    } catch (e) { await send(sock, jid, '⚠️ erro no comando: ' + e.message); }
    return;
  }
  if (hasPrefix && !['ping','status','ajuda','menu','comparar','limpar','persona'].includes((cmdMatch && cmdMatch[1].toLowerCase()) || '')) {
    await new Promise(r => setTimeout(r, 3000 + Math.random() * 2000));
    await send(sock, jid, '❓ comando nao encontrado. comandos: ' + [...commands.keys()].map(c => '/' + c).join(', '));
    return;
  }
  // comandos locais instantaneos (sem esperar a Muse)
  if (text === `${config.prefix}ping`) { await send(sock, jid, 'pong 🏓'); return; }
  if (text === `${config.prefix}status`) { await send(sock, jid, `Muse online ✅ mensagens registradas: ${store.metrics().total}`); return; }
  if (!autoReply) { sock.sendPresenceUpdate('composing', jid).catch(() => {}); setTimeout(() => sock.sendPresenceUpdate('paused', jid).catch(() => {}), 25000); return; } // modo manual: digitando ate a Muse responder
  if (isGroup && !config.respondGroups) return; // grupo: registra, nao responde sozinha

  const now = Date.now();
  if (now - (lastReply.get(jid) || 0) < 3000) return;
  lastReply.set(jid, now);

  const p = config.prefix;
  try {
    await sock.sendPresenceUpdate('composing', jid).catch(() => {});

    if (text === `${p}ajuda` || text === `${p}menu`) {
      await send(sock, jid, helpText());
      return;
    }
    if (text === `${p}limpar`) {
      histories.delete(jid);
      await send(sock, jid, 'Historico limpo ✅');
      return;
    }
    if (text.startsWith(`${p}comparar`)) {
      const q = text.slice(`${p}comparar`.length).trim();
      if (!q) {
        await send(sock, jid, `Uso: ${p}comparar sua pergunta aqui`);
        return;
      }
      const out = await ai.compare([{ role: 'user', content: q }]);
      await send(sock, jid, out);
      return;
    }

    const history = histories.get(jid) || [];
    history.push({ role: 'user', content: text });
    const reply = await ai.chat(history.slice(-MAX_HISTORY), undefined, jid);
    history.push({ role: 'assistant', content: reply });
    histories.set(jid, history.slice(-MAX_HISTORY));
    await send(sock, jid, reply);
  } catch (err) {
    console.error('Erro ao responder', jid, err.message);
    await sock
      .sendMessage(jid, { text: 'Ops, tive um probleminha aqui 😅 Tenta de novo em instantes.' })
      .catch(() => {});
  } finally {
    await sock.sendPresenceUpdate('paused', jid).catch(() => {});
  }
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(__dirname, '..', 'auth'));
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['Muse Bot', 'Chrome', '1.0'],
  });

  sockRef = sock;
  sock.ev.on('creds.update', saveCreds);
  const saveContacts = (list) => { for (const c of list || []) if (c.id) contacts.set(c.id, { jid: c.id, name: c.name || c.notify || c.verifiedName || '' }); };
  sock.ev.on('contacts.upsert', saveContacts);
  sock.ev.on('contacts.update', saveContacts);
  sock.ev.on('messaging-history.set', ({ contacts: cs }) => saveContacts(cs));
  sock.ev.on('connection.update', (u) => { console.log('conexao:', u.connection || '', u.qr ? 'QR' : '', u.lastDisconnect?.error?.message || ''); const { connection, lastDisconnect, qr } = u;
    if (qr) {
      console.log('\nEscaneie o QR code com o WhatsApp do numero do bot (Aparelhos conectados):\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') { connected = true; console.log('✅ Muse bot conectado ao WhatsApp!'); }
    if (connection === 'close') { connected = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.log('Sessao deslogada. Apague a pasta auth/ e escaneie o QR de novo.');
      } else {
        console.log('Conexao caiu, reconectando em 5s...');
        setTimeout(start, 5000);
      }
    }
  });
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) await handle(sock, msg);
  });
}

startApi({
  port: config.apiPort,
  token: config.apiToken === 'invente_uma_senha_longa_aqui' ? '' : config.apiToken,
  getContacts: () => [...contacts.values()],
    getGroup: async (jid) => { const m = await sockRef.groupMetadata(jid); return { subject: m.subject, participants: m.participants.map(p => ({ jid: p.id, admin: p.admin || null })) }; },
    getStatus: () => ({ connected, owner: config.ownerName }),
  getAutoReply: () => autoReply,
  setAutoReply: (v) => { autoReply = v; console.log('Modo automatico:', v); },
  sendReply: async (jid, text, mentions, quotedId) => {
    if (!sockRef || !connected) throw new Error('WhatsApp nao conectado');
    const quoted = quotedId ? recentMsgs.get(Number(quotedId)) : undefined;
    await sockRef.sendMessage(jid, { text, mentions: mentions && mentions.length ? mentions : undefined }, quoted ? { quoted } : undefined);
    store.add({ jid, name: 'Muse', isGroup: jid.endsWith('@g.us'), direction: 'out', text });
  },
  deleteMsg: async (id) => { const m = recentMsgs.get(Number(id)); if (!m) throw new Error('mensagem nao encontrada'); await sockRef.sendMessage(m.key.remoteJid, { delete: m.key }); },
  react: async (id, emoji) => { const m = recentMsgs.get(Number(id)); if (!m) throw new Error('mensagem nao encontrada'); await sockRef.sendMessage(m.key.remoteJid, { react: { text: emoji, key: m.key } }); },
  poll: async (jid, name, values) => { await sockRef.sendMessage(jid, { poll: { name, values, selectableCount: 1 } }); store.add({ jid, name: 'Muse', isGroup: jid.endsWith('@g.us'), direction: 'out', text: `[enquete] ${name}` }); },
  location: async (jid, lat, lng, name) => { await sockRef.sendMessage(jid, { location: { degreesLatitude: lat, degreesLongitude: lng, name } }); },
  saveCommand: async (name, code) => {
    const safe = String(name || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!safe) throw new Error('nome invalido');
    if (!code || code.length > 20000) throw new Error('codigo invalido');
    fs.mkdirSync(path.join(__dirname, 'commands'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, 'commands', safe + '.js'), code);
    commands = loadCommands();
    return [...commands.keys()];
  },
  listCommands: () => [...commands.entries()].map(([name, code]) => ({ name, code })),
  ownerKey,
  getPersona: (jid) => ({ persona: persona.store.get(jid), own: persona.store.getOwn(jid), ...persona.store.all() }),
  download: async (id) => { const m = recentMsgs.get(Number(id)); if (!m) throw new Error('mensagem nao encontrada'); return downloadMediaMessage(m, 'buffer', {}, { reuploadRequest: sockRef.updateMediaMessage }); },
  sendMedia: async (jid, { url, data, type, caption, fileName, mimetype }) => {
    if (!sockRef || !connected) throw new Error('WhatsApp nao conectado');
    if (!data && !/^https:\/\//.test(url||'')) throw new Error('url precisa ser https'); const media = data ? Buffer.from(data, 'base64') : { url };
    if (data && media.length > 16 * 1024 * 1024) throw new Error('arquivo maior que 16MB');
    let content;
    if (type === 'image') content = { image: media, caption };
    else if (type === 'video') content = { video: media, caption };
    else if (type === 'audio') content = { audio: media, mimetype: mimetype || 'audio/ogg; codecs=opus', ptt: true };
    else if (type === 'sticker') content = { sticker: media };
    else content = { document: media, fileName: fileName || 'arquivo', caption };
    await sockRef.sendMessage(jid, content);
    store.add({ jid, name: 'Muse', isGroup: jid.endsWith('@g.us'), direction: 'out', text: `[${type || 'document'}] ${caption || fileName || url || 'arquivo'}` });
  },
});


start().catch((e) => console.error('Erro ao iniciar WhatsApp:', e));
