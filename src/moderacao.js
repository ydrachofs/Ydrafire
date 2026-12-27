const fs = require('fs'), path = require('path')
const FILE = path.join(__dirname, '..', 'moderacao.json')
let db = {}; try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch {}
const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE) }
const norm = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/1/g, 'i').replace(/0/g, 'o').replace(/[$5]/g, 's')
  .replace(/(.)\1+/g, '$1')
const LISTA = new Set(['porra', 'caralho', 'merda', 'bosta', 'puta', 'puto', 'foder', 'foda', 'fodase',
  'fdp', 'pqp', 'vsf', 'vtnc', 'cu', 'cuzao', 'buceta', 'arrombado', 'arrombada', 'desgraçado', 'otario', 'babaca']
  .map(norm))
const temPalavrao = t => norm(t).split(/[^a-z]+/).some(w => LISTA.has(w))

async function handle(sock, msg, text) {
  const jid = msg.key.remoteJid, who = msg.key.participant
  if (!jid?.endsWith('@g.us') || !who || msg.key.fromMe) return false
  const g = db[jid] ||= { mudos: [], palavrao: false }
  const cmd = text.match(/^\/(mute|unmute|desmute|antpalavrao|antipalavrao)(?:\s+(.*))?$/i)
  const bad = !cmd && g.palavrao && temPalavrao(text)
  if (!cmd && !bad && !g.mudos.includes(who)) return false

  let admins = []
  try {
    const { participants } = await sock.groupMetadata(jid)
    admins = participants.filter(p => p.admin).flatMap(p => [p.id, p.lid, p.jid]).filter(Boolean)
  } catch (e) { console.log('moderacao:', e.message); return Boolean(cmd) }
  const say = t => sock.sendMessage(jid, { text: t }).catch(e => console.log('moderacao:', e.message))

  if (cmd) {
    if (!who.includes('174672746430610')) { await say('🚫 só admin.'); return true }
    const name = cmd[1].toLowerCase()
    if (name.startsWith('ant')) {
      const a = (cmd[2] || '').trim().toLowerCase()
      g.palavrao = a === 'on' ? true : a === 'off' ? false : !g.palavrao
      save(); await say(`antipalavrão ${g.palavrao ? 'LIGADO' : 'DESLIGADO'}`); return true
    }
    const ctx = msg.message.extendedTextMessage?.contextInfo
    const alvo = ctx?.mentionedJid?.[0] || ctx?.participant
    if (!alvo) { await say('Marque a pessoa ou responda uma mensagem dela.'); return true }
    if (admins.includes(alvo)) { await say('Não dá para mutar admin.'); return true }
    g.mudos = g.mudos.filter(x => x !== alvo)
    if (name === 'mute') g.mudos.push(alvo)
    save(); await say(name === 'mute' ? '🔇 mutado.' : '🔊 desmutado.'); return true
  }

  if (admins.includes(who)) return false
  try { await sock.sendMessage(jid, { delete: msg.key }) } catch (e) { console.log('moderacao:', e.message) }
  return true
}
module.exports = { handle, temPalavrao }
