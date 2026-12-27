'use strict';
// Relay de saida via ntfy: o bot publica mensagens recebidas e escuta comandos,
// sem precisar de tunel de entrada (serveo caia a cada ~10min).
const TOPIC_IN = process.env.RELAY_TOPIC_IN || 'muse-ikaro-bot-7f3a9c-in';
const TOPIC_CMD = process.env.RELAY_TOPIC_CMD || 'muse-ikaro-bot-7f3a9c-cmd';
const BASE = 'https://ntfy.sh';

async function publish(msg) {
  try {
    await fetch(`${BASE}/${TOPIC_IN}`, { method: 'POST', body: JSON.stringify(msg) });
  } catch (e) { console.log('relay publish falhou:', e.message); }
}

function startRelay({ onCommand }) {
  let since = Math.floor(Date.now() / 1000);
  const seen = new Set();
  async function poll() {
    try {
      const r = await fetch(`${BASE}/${TOPIC_CMD}/json?poll=1&since=${since}`);
      const text = await r.text();
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.event !== 'message' || seen.has(ev.id)) continue;
        seen.add(ev.id);
        since = Math.max(since, ev.time);
        let cmd; try { cmd = JSON.parse(ev.message); } catch { continue; }
        try { await onCommand(cmd); } catch (e) { console.log('relay comando falhou:', e.message); }
      }
    } catch (e) { /* sem rede: tenta de novo */ }
    setTimeout(poll, 3000);
  }
  poll();
  console.log('🔁 Relay ativo (sem tunel):', TOPIC_IN);
}

module.exports = { publish, startRelay };
