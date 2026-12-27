'use strict';
// Estado do antilink por conversa (jid): /antilink alterna liga/desliga,
// /antilink on|off (ou ativar|desativar) define direto. Persiste em JSON
// para nao resetar quando o bot reinicia.
const fs = require('fs');
const path = require('path');

const DEFAULT_FILE = path.join(__dirname, '..', 'antilink-state.json');
const LINK_RE = /https?:\/\/|chat\.whatsapp\.com|www\.\S+|\b\S+\.(com|net|org|io|gg|xyz|top|click|link)\b/i;

function createAntilink(file = DEFAULT_FILE) {
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { state = {}; }

  function save() {
    try { fs.writeFileSync(file, JSON.stringify(state, null, 2)); } catch (e) { console.log('antilink:', e.message); }
  }
  function isEnabled(jid) { return state[jid] === true; }
  function set(jid, on) { state[jid] = Boolean(on); save(); return state[jid]; }
  function toggle(jid) { return set(jid, !isEnabled(jid)); }
  // arg vazio = alterna; on/ativar/ligar = liga; off/desativar/desligar = desliga.
  // Retorna o novo estado, ou null se o argumento nao foi entendido.
  function apply(jid, arg) {
    const a = String(arg || '').trim().toLowerCase();
    if (!a) return toggle(jid);
    if (['on', 'ativar', 'liga', 'ligar', '1', 'sim'].includes(a)) return set(jid, true);
    if (['off', 'desativar', 'desliga', 'desligar', '0', 'nao', 'não'].includes(a)) return set(jid, false);
    return null;
  }
  function hasLink(text) { return LINK_RE.test(String(text || '')); }

  return { isEnabled, set, toggle, apply, hasLink };
}

module.exports = { createAntilink, LINK_RE };
