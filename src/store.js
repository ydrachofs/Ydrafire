'use strict';
// Fila persistente de mensagens (sobrevive a reinicio) + long-polling.
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'data.json');
const MAX = 1000;
let messages = [];
let seq = 0;
const waiters = new Set();
try {
  const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  messages = raw.messages || [];
  seq = raw.seq || (messages.length ? messages[messages.length - 1].id : 0);
} catch {}
let saveTimer = null;
function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.writeFile(FILE, JSON.stringify({ seq, messages }), () => {});
  }, 300);
}
function add(entry) {
  if (entry.msgId && messages.some((m) => m.msgId === entry.msgId)) return null; // dedupe
  const item = { id: ++seq, time: new Date().toISOString(), ...entry };
  messages.push(item);
  if (messages.length > MAX) messages.splice(0, messages.length - MAX);
  persist();
  for (const w of [...waiters]) { waiters.delete(w); w(); }
  return item;
}
function list(sinceId = 0) { return messages.filter((m) => m.id > sinceId); }
function waitFor(sinceId, timeoutMs) {
  return new Promise((resolve) => {
    if (list(sinceId).some((m) => m.direction === 'in' && !m.handled)) return resolve(list(sinceId));
    const timer = setTimeout(() => { waiters.delete(wake); resolve(list(sinceId)); }, timeoutMs);
    const wake = () => { clearTimeout(timer); resolve(list(sinceId)); };
    waiters.add(wake);
  });
}
function conversations() {
  const byJid = new Map();
  for (const m of messages) {
    const c = byJid.get(m.jid) || { jid: m.jid, name: m.name, isGroup: m.isGroup, count: 0, last: null };
    c.count += 1; c.last = m;
    if (m.name) c.name = m.name;
    byJid.set(m.jid, c);
  }
  return [...byJid.values()].sort((a, b) => b.last.id - a.last.id);
}
function metrics() {
  return { total: messages.length, lastId: seq,
    in: messages.filter((m) => m.direction === 'in' && !m.handled).length,
    out: messages.filter((m) => m.direction === 'out').length };
}
module.exports = { add, list, conversations, waitFor, metrics };
