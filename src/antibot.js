'use strict';
// Antibot v2: detecta outros bots em grupo e apaga as mensagens deles.
//
// Por que a v1 era fraca: so apagava se o outro bot CITASSE um comando
// (contextInfo.stanzaId) em ate 15s e ainda exigia BAE5 ou 2 strikes.
// Bot que responde sem citar (caso do DEUSEBU: "- _✅ • O recurso..._"
// logo apos um !comando) nunca era detectado. Mensagens de botao/lista
// nem chegavam aqui (sem texto). E qualquer um podia desligar com
// !antibot, porque nosso bot respondia prefixo ! que e do outro bot.
//
// v2 pontua sinais (scoreMessage) e apaga a partir do limiar, marcando
// o remetente pra apagar tudo dele dai em diante:
//   marcado manualmente/automaticamente ....... apaga sempre
//   botao/lista/template/interativo ........... +3 (humano nao manda)
//   id BAE5 (mensagem gerada via Baileys) ..... +2
//   citou um comando de outra pessoa .......... +2
//   respondeu <20s apos comando !/./# alheio .. +2 (sem precisar citar)
//   texto cara de bot (menu/caixa/"comandos:")  +2
//   resposta longa formatada <5s apos comando . +1
//   flood (>=5 msgs/10s) ou texto repetido .... +1/+2
// Limiar 4 apaga e marca; 3 vira strike (2 strikes em 10min apaga).
// Admin so escapa de sinal fraco; marcado/sinal forte apaga mesmo admin.
// Pra apagar msg dos outros nosso numero PRECISA ser admin do grupo:
// se a exclusao falhar, avisa no grupo (com throttle) em vez de calar.
const fs = require('fs'), path = require('path');
const FILE = process.env.ANTIBOT_STATE_FILE || path.join(__dirname, '..', 'antibot-state.json');
const MARKED_FILE = path.join(__dirname, '..', 'marked-bots.json');
const LOG = path.join(__dirname, '..', 'antibot.log');
let db = {};
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch (e) { db = {}; }
// Compat: versao intermediaria salvava state[jid]=bool e marcados em
// marked-bots.json; a v1 salvava {on, bots}. Aceita os dois formatos.
try {
  const marked = JSON.parse(fs.readFileSync(MARKED_FILE, 'utf8')) || {};
  for (const [jid, bots] of Object.entries(marked)) {
    const g = group(jid);
    for (const b of bots || []) if (!g.bots.includes(b)) g.bots.push(b);
  }
} catch (e) {}
const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(db)); } catch (e) {} };
const log = o => fs.appendFile(LOG, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n', () => {});
function group(jid) {
  if (typeof db[jid] !== 'object' || !db[jid]) db[jid] = { on: db[jid] === true, bots: [] };
  if (!Array.isArray(db[jid].bots)) db[jid].bots = [];
  return db[jid];
}
const strikes = new Map(), cmds = new Map(), lastCmd = new Map();
const history = new Map(), warned = new Map(), warnedFail = new Map();
const CMD_RE = /^[!\/\.#]\S/; // comando de qualquer bot (nosso so responde /)

function unwrap(m = {}) {
  const w = m.ephemeralMessage || m.viewOnceMessage || m.viewOnceMessageV2 || m.documentWithCaptionMessage;
  return w ? unwrap(w.message) : m;
}
function textOf(m = {}) {
  return (m.conversation || m.extendedTextMessage?.text ||
    m.imageMessage?.caption || m.videoMessage?.caption ||
    m.buttonsMessage?.contentText || m.templateMessage?.hydratedTemplate?.hydratedContentText ||
    m.listMessage?.description || m.interactiveMessage?.body?.text || '').trim();
}
const BOT_TEXT_RE = /[╭╮╰╯│┃┏┓┗┛]|comandos?\s*:|digite\s+[!\/\.#]|menu\s+do\s+bot|^\s*[-*]\s*_[✅🔕🚫🤖]/im;

function scoreMessage({ text, msgId, m, ctx, quotedCmd, sinceCmdMs, flood, repeated }) {
  const motivos = [];
  let pts = 0;
  if (m.buttonsMessage || m.listMessage || m.templateMessage || m.interactiveMessage) { pts += 3; motivos.push('botao/lista'); }
  if (/^BAE5[0-9A-Fa-f]{12}$/.test(msgId || '')) { pts += 2; motivos.push('BAE5'); }
  if (quotedCmd) { pts += 2; motivos.push('citou comando'); }
  if (sinceCmdMs != null && sinceCmdMs < 20000) { pts += 2; motivos.push('resposta a comando'); }
  if (BOT_TEXT_RE.test(text || '')) { pts += 2; motivos.push('texto de bot'); }
  if (sinceCmdMs != null && sinceCmdMs < 5000 && (text || '').length > 120) { pts += 1; motivos.push('resposta longa rapida'); }
  if (flood >= 5) { pts += 1; motivos.push('flood'); }
  if (repeated >= 3) { pts += 2; motivos.push('repetido'); }
  return { pts, motivos };
}

async function isAdmin(sock, jid, ids) {
  try {
    const { participants } = await sock.groupMetadata(jid);
    return participants.some(p => p.admin && [p.id, p.lid, p.jid].some(x => x && ids.includes(x)));
  } catch (e) { log({ erro: e.message }); return false; }
}

async function handle(sock, msg) {
  const jid = msg.key.remoteJid;
  const ids = [msg.key.participant, msg.key.participantAlt].filter(Boolean);
  const who = ids[0];
  if (!jid?.endsWith('@g.us') || !who || msg.key.fromMe || !msg.message) return false;
  const m = unwrap(msg.message), text = textOf(m), g = group(jid), now = Date.now();
  const ctx = Object.values(m).find(v => v?.contextInfo)?.contextInfo;
  const say = t => sock.sendMessage(jid, { text: t }).catch(e => log({ erro: e.message }));

  // Nosso comando e so com / (/antibot ou /antbot). !antibot e do outro bot:
  // nao alterna nada nosso, so registra como comando pra deteccao abaixo.
  const cmd = text.match(/^\/(antibot|antbot|marcarbot|desmarcarbot)\b\s*(.*)$/i);
  if (cmd) {
    if (!ids.some(x=>x&&x.includes('174672746430610'))) { await say('🚫 só o Ikaro pode mexer no antibot.'); return true; }
    const name = cmd[1].toLowerCase(), arg = cmd[2].trim().toLowerCase();
    if (name === 'antibot' || name === 'antbot') {
      if (['on', 'ativar', 'ligar', '1'].includes(arg)) g.on = true;
      else if (['off', 'desativar', 'desligar', '0'].includes(arg)) g.on = false;
      else if (arg === 'status') { await say(`🤖 antibot ${g.on ? 'ATIVADO' : 'DESATIVADO'} neste grupo (${g.bots.length} bot(s) marcado(s)).`); return true; }
      else if (!arg) g.on = !g.on;
      else { await say('uso: /antibot on, /antibot off ou /antibot status'); return true; }
      save();
      await say(g.on ? '🤖🚫 antibot ATIVADO: outros bots serão detectados e apagados!' : '✅ antibot DESATIVADO');
    } else {
      const target = ctx?.participant || ctx?.mentionedJid?.[0];
      if (!target) { await say('Use /marcarbot @numero ou responda uma mensagem dele.'); return true; }
      g.bots = g.bots.filter(b => b !== target);
      if (name === 'marcarbot') g.bots.push(target);
      strikes.delete(jid + target); save();
      log({ jid, acao: name, alvo: target, por: who });
      await say(name === 'marcarbot' ? '🤖🚫 bot marcado! Tudo dele será apagado.' : '✅ desmarcado.');
    }
    return true;
  }

  // Comando de qualquer prefixo: registra e nao pontua o autor (quem
  // manda !menu e humano; bot e quem responde depois).
  if (CMD_RE.test(text)) {
    cmds.set(msg.key.id, { at: now, who });
    if (cmds.size > 500) cmds.delete(cmds.keys().next().value);
    lastCmd.set(jid, { at: now, who });
    return false;
  }
  if (!g.on) return false;

  const marked = ids.some(id => g.bots.includes(id));
  const lc = lastCmd.get(jid);
  const sinceCmdMs = lc && !ids.includes(lc.who) ? now - lc.at : null;
  const quoted = ctx && cmds.get(ctx.stanzaId);
  const quotedCmd = Boolean(quoted && !ids.includes(quoted.who) && now - quoted.at < 60000);
  const h = (history.get(jid + who) || []).filter(t => now - t.at < 10000);
  h.push({ at: now, text }); history.set(jid + who, h);
  const { pts, motivos } = scoreMessage({
    text, msgId: msg.key.id, m, ctx, quotedCmd, sinceCmdMs,
    flood: h.length, repeated: text ? h.filter(t => t.text === text).length : 0,
  });

  let motivo = marked ? 'marcado' : null;
  if (!motivo && pts >= 4) motivo = motivos.join('+');
  if (!motivo && pts === 3) {
    const k = jid + who, s = (strikes.get(k) || []).filter(t => now - t < 600000);
    s.push(now); strikes.set(k, s);
    if (s.length >= 2) motivo = '2 strikes: ' + motivos.join('+');
    else log({ jid, who, acao: 'suspeita', pts, motivos });
  }
  if (!motivo) return false;
  // Admin escapa de sinal fraco, nao de marcado/sinal forte.
  if (!marked && pts < 5 && await isAdmin(sock, jid, ids)) return false;

  if (!marked) { for (const id of ids) if (!g.bots.includes(id)) g.bots.push(id); save(); }
  let ok = true;
  try { await sock.sendMessage(jid, { delete: msg.key }); } catch (e) { ok = false; log({ erro: e.message }); }
  log({ jid, who, motivo, pts, apagada: ok });
  if (ok && now - (warned.get(jid) || 0) > 600000) { warned.set(jid, now); await say('🤖🚫 mensagem de bot apagada.'); }
  if (!ok && now - (warnedFail.get(jid) || 0) > 600000) {
    warnedFail.set(jid, now);
    await say('⚠️ detectei outro bot mas não consegui apagar: preciso ser admin do grupo pra apagar mensagem dos outros.');
  }
  return true;
}
module.exports = { handle, scoreMessage, textOf };
