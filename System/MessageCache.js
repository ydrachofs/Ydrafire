// Cache de mensagens: escolha da melhor versao e buffer de view-once.
//
// Diagnostico do /revive falhando mesmo com cache=true: a foto view-once
// chegou pro bot como stub sem conteudo (decrypt falhou, hasMsg=false no
// log) e o store guardou esse stub. O quotedMessage do contextInfo vem
// sem url/directPath/mediaKey (o WhatsApp corta), entao nao sobrava fonte
// de download. Pior: o store sobrescrevia qualquer entrada com a ultima
// versao do upsert — um stub/revoke com o mesmo id apagava o proto bom.
//
// Correcoes aqui:
// 1. chooseCachedMessage: nunca troca mensagem com conteudo por stub.
// 2. Buffer de view-once pre-baixado na chegada (so RAM, TTL curto): o
//    /revive usa mesmo se a midia expirar/for apagada depois.

const contentScore = (msg) => {
  const message = msg?.message;
  if (!message || typeof message !== "object") return 0;
  const keys = Object.keys(message);
  if (!keys.length) return 0;
  // protocolMessage (revoke/edit) nao substitui o conteudo original.
  if (keys.every((k) => k === "protocolMessage" || k === "messageContextInfo"))
    return 1;
  return 2;
};

// Retorna a versao que deve ficar no cache.
export function chooseCachedMessage(existing, incoming) {
  if (!existing) return incoming;
  if (!incoming) return existing;
  return contentScore(incoming) >= contentScore(existing)
    ? incoming
    : existing;
}

// ─── Buffer de view-once (pre-download) ─────────────────────────────────────
const VO_TTL_MS = 6 * 60 * 60 * 1000;
const VO_MAX_ENTRIES = 20;
const VO_MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const voBuffers = new Map(); // "jid|id" -> {buffer, mediaType, caption, mimetype, at}
let voTotalBytes = 0;

const voKey = (jid, id) => `${jid}|${id}`;

function pruneVoBuffers(now = Date.now()) {
  for (const [key, entry] of voBuffers) {
    if (now - entry.at > VO_TTL_MS) {
      voTotalBytes -= entry.buffer.length;
      voBuffers.delete(key);
    }
  }
  // Mais antigos primeiro ate caber nos limites.
  while (
    voBuffers.size > VO_MAX_ENTRIES ||
    voTotalBytes > VO_MAX_TOTAL_BYTES
  ) {
    const oldestKey = voBuffers.keys().next().value;
    if (oldestKey === undefined) break;
    voTotalBytes -= voBuffers.get(oldestKey).buffer.length;
    voBuffers.delete(oldestKey);
  }
}

export function rememberViewOnceBuffer(jid, id, entry, now = Date.now()) {
  if (!jid || !id || !entry?.buffer?.length) return false;
  if (entry.buffer.length > VO_MAX_TOTAL_BYTES) return false;
  const key = voKey(jid, id);
  const previous = voBuffers.get(key);
  if (previous) voTotalBytes -= previous.buffer.length;
  voBuffers.delete(key); // reinserir no fim (mais recente)
  voBuffers.set(key, { ...entry, at: now });
  voTotalBytes += entry.buffer.length;
  pruneVoBuffers(now);
  return voBuffers.has(key);
}

export function getViewOnceBuffer(jid, id, now = Date.now()) {
  if (!jid || !id) return null;
  pruneVoBuffers(now);
  return voBuffers.get(voKey(jid, id)) || null;
}

// So pra teste.
export function _resetViewOnceBuffers() {
  voBuffers.clear();
  voTotalBytes = 0;
}
