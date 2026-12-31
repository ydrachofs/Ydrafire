// /antgifu: anti FIGURINHA COM SOM. Ligado no grupo, figurinha
// animada/com som e apagada para todos — inclusive adm do grupo,
// mod e dono extra (/addoslt); SO o Ikaro (dono principal) e o
// proprio bot sao isentos (pedido dele 2026-12-31). Figurinha
// normal (estatica, sem som) NAO apaga e audio/nota de voz normal
// NAO apaga. Precisa do bot
// admin (sem admin nao da pra apagar, entao nem tenta). Estado por
// grupo em data/apex-db.json (campo antigifu), sincronizado pelo
// CloudSync. Gate puro/testavel, aplicado no Core.js.
//
// Deteccao: o protocolo do WhatsApp nao expoe um campo "tem som"
// confiavel na figurinha; o que o Baileys entrega e o stickerMessage
// com isAnimated (figurinha animada, que e a que vem com som/
// movimento) e, em alguns clientes, mimetype de video. Entao apaga
// figurinha animada (isAnimated) ou com mimetype de video/campo de
// audio — e o texto do comando deixa isso claro.
export function isSoundSticker(type = "", mime = "", msg = {}) {
  if (type !== "stickerMessage") return false;
  const m = String(mime || msg?.mimetype || "").toLowerCase();
  if (msg?.isAnimated) return true;
  if (m.startsWith("video/")) return true;
  // Campos que alguns clientes/versoes expoem indicando audio.
  if (msg?.hasAudio || msg?.isAudioSticker || msg?.audioUrl) return true;
  return false;
}

export function antigifuKind(type = "", mime = "", msg = {}) {
  return isSoundSticker(type, mime, msg) ? "figurinha-com-som" : "";
}

export function shouldDeleteAntigifu({
  isGroup = false,
  antigifuOn = false,
  isBotAdmin = false,
  isPrimaryOwner = false, // so Ikaro isento; adm/mod/dono extra apaga
  itsMe = false,
  kind = "",
} = {}) {
  if (!isGroup || !antigifuOn || !isBotAdmin) return false;
  if (isPrimaryOwner || itsMe) return false;
  return kind === "figurinha-com-som";
}
