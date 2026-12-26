'use strict';
// Registro em memoria das mensagens (terminal do painel) + fila de respostas manuais.
const MAX = 500;
const messages = [];
let seq = 0;

function add(entry) {
  const item = { id: ++seq, time: new Date().toISOString(), ...entry };
  messages.push(item);
  if (messages.length > MAX) messages.splice(0, messages.length - MAX);
  return item;
}
function list(sinceId = 0) {
  return messages.filter((m) => m.id > sinceId);
}
function conversations() {
  const byJid = new Map();
  for (const m of messages) {
    const c = byJid.get(m.jid) || { jid: m.jid, name: m.name, isGroup: m.isGroup, count: 0, last: null };
    c.count += 1;
    c.last = m;
    if (m.name) c.name = m.name;
    byJid.set(m.jid, c);
  }
  return [...byJid.values()].sort((a, b) => b.last.id - a.last.id);
}
module.exports = { add, list, conversations };
