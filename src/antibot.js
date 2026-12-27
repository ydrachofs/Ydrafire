const fs = require('fs'), path = require('path')
const FILE = path.join(__dirname, '..', 'antibot-state.json')
const LOG = path.join(__dirname, '..', 'antibot.log')
let db = {}
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch {}
const save = () => fs.writeFileSync(FILE, JSON.stringify(db))
const log = o => fs.appendFile(LOG, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n', () => {})
const group = jid => {
  if (typeof db[jid] !== 'object') db[jid] = { on: db[jid] === true, bots: [] }
  return db[jid]
}
const strikes = new Map(), cmds = new Map(), warned = new Map()

function unwrap(m = {}) {
  const w = m.ephemeralMessage || m.viewOnceMessage || m.viewOnceMessageV2 || m.documentWithCaptionMessage
  return w ? unwrap(w.message) : m
}
const textOf = (m = {}) => (m.conversation || m.extendedTextMessage?.text ||
  m.imageMessage?.caption || m.videoMessage?.caption || '').trim()

async function isAdmin(sock, jid, who) {
  try {
    const { participants } = await sock.groupMetadata(jid)
    return participants.some(p => p.admin && [p.id, p.lid, p.jid].includes(who))
  } catch (e) { log({ erro: e.message }); return false }
}

async function handle(sock, msg) {
  const jid = msg.key.remoteJid, who = msg.key.participant
  if (!jid?.endsWith('@g.us') || !who || msg.key.fromMe || !msg.message) return false
  const m = unwrap(msg.message), text = textOf(m), g = group(jid), now = Date.now()
  const ctx = Object.values(m).find(v => v?.contextInfo)?.contextInfo
  const say = t => sock.sendMessage(jid, { text: t }).catch(e => log({ erro: e.message }))

  const cmd = text.match(/^\/(antibot|marcarbot|desmarcarbot)\b\s*(.*)$/i)
  if (cmd) {
    if (!await isAdmin(sock, jid, who)) { await say('🚫 só admin.'); return true }
    const name = cmd[1].toLowerCase(), arg = cmd[2].trim().toLowerCase()
    if (name === 'antibot') {
      if (['on', 'off'].includes(arg)) g.on = arg === 'on'
      else if (!arg) g.on = !g.on
      save(); await say(`antibot ${g.on ? 'LIGADO' : 'DESLIGADO'}`)
    } else {
      const target = ctx?.participant
      if (!target) { await say('Responda uma mensagem do bot com o comando.'); return true }
      g.bots = g.bots.filter(b => b !== target)
      if (name === 'marcarbot') g.bots.push(target)
      strikes.delete(jid + target); save()
      log({ jid, acao: name, alvo: target, por: who })
      await say(name === 'marcarbot' ? '🤖 marcado como bot.' : '✅ desmarcado.')
    }
    return true
  }

  if (/^[!\/]/.test(text)) { cmds.set(msg.key.id, now); if (cmds.size > 500) cmds.delete(cmds.keys().next().value); return false }
  if (!g.on) return false

  let motivo = g.bots.includes(who) ? 'marcado' : null
  const recent = now / 1000 - Number(msg.messageTimestamp || now / 1000) < 60
  if (!motivo && recent) {
    // resposta citando um comando feito ha pouco
    const sentAt = cmds.get(ctx?.stanzaId)
    const quotesCmd = ctx && ctx.participant !== who && sentAt && now - sentAt < 15000 &&
      /^[!\/]/.test(textOf(unwrap(ctx.quotedMessage)))
    if (quotesCmd) {
      const k = jid + who, h = (strikes.get(k) || []).filter(t => now - t < 600000)
      h.push(now); strikes.set(k, h)
      if (msg.key.id.startsWith('BAE5')) motivo = 'cita comando + BAE5'
      else if (h.length >= 2) motivo = '2 respostas a comandos'
      else log({ jid, who, acao: 'suspeita' })
    }
  }
  if (!motivo || await isAdmin(sock, jid, who) && motivo !== 'marcado') return false

  if (motivo !== 'marcado') { g.bots.push(who); save() }
  let ok = true
  try { await sock.sendMessage(jid, { delete: msg.key }) } catch (e) { ok = false; log({ erro: e.message }) }
  log({ jid, who, motivo, apagada: ok })
  if (ok && now - (warned.get(jid) || 0) > 600000) { warned.set(jid, now); await say('🤖 mensagem de bot apagada.') }
  return true
}
module.exports = { handle }
