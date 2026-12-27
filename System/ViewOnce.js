// Helpers puros do /revive (sem import do Baileys, pra dar pra testar).
//
// Diagnostico do "sempre expired": o quotedMessage do contextInfo nem
// sempre carrega o proto completo da midia view-once (url/directPath/
// mediaKey podem vir cortados), e o downloadContentFromMessage direto
// nao tem retry de reupload — qualquer 404/410 (midia expirada no CDN)
// virava o erro generico. A correcao usa a mensagem ORIGINAL do cache
// do bot (proto completo) + downloadMediaMessage com reuploadRequest,
// e so cai pro quoted como ultimo recurso.

const WRAPPERS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
];

const MEDIA_TYPES = {
  imageMessage: "image",
  videoMessage: "video",
  audioMessage: "audio",
};

// Desembrulha viewOnce/ephemeral/etc. Retorna
// { mediaType, media, wasViewOnce } ou null se nao for midia view-once.
export function extractViewOnceMedia(raw) {
  if (!raw || typeof raw !== "object") return null;
  let content = raw;
  let wasViewOnce = false;
  for (let i = 0; i < 5; i++) {
    const wrapper = WRAPPERS.find((w) => content?.[w]?.message);
    if (!wrapper) break;
    if (wrapper.startsWith("viewOnce")) wasViewOnce = true;
    content = content[wrapper].message;
  }
  const type = Object.keys(MEDIA_TYPES).find((t) => content?.[t]);
  if (!type) return null;
  const media = content[type];
  if (!wasViewOnce && media?.viewOnce !== true) return null;
  return { mediaType: MEDIA_TYPES[type], media, wasViewOnce: true };
}

export const hasDownloadFields = (media) =>
  Boolean(media && (media.url || media.directPath) && media.mediaKey);

// Baixa tentando, em ordem: mensagem original do cache (com reupload),
// quoted montado como mensagem (com reupload) e download direto do proto.
// deps: { downloadMediaMessage, downloadContentFromMessage, reuploadRequest, logger }
export async function downloadViewOnce({ cachedMsg, quotedMsg, media, mediaType }, deps) {
  const errors = [];
  const attempts = [];
  if (cachedMsg?.key && cachedMsg?.message) attempts.push(["cache", cachedMsg]);
  else if (cachedMsg)
    errors.push("cache: stub sem conteudo (decrypt falhou na chegada)");
  else errors.push("cache: mensagem nao esta no cache do bot");
  if (quotedMsg?.key && quotedMsg?.message) attempts.push(["quoted", quotedMsg]);

  for (const [label, msg] of attempts) {
    try {
      const buffer = await deps.downloadMediaMessage(msg, "buffer", {}, {
        logger: deps.logger,
        reuploadRequest: deps.reuploadRequest,
      });
      if (buffer?.length) return { buffer, via: label };
      errors.push(`${label}: buffer vazio`);
    } catch (e) {
      errors.push(`${label}: ${e?.status || e?.statusCode || ""} ${e?.message || e}`.trim());
    }
  }

  if (hasDownloadFields(media)) {
    try {
      const stream = await deps.downloadContentFromMessage(media, mediaType);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const buffer = Buffer.concat(chunks);
      if (buffer.length) return { buffer, via: "direct" };
      errors.push("direct: buffer vazio");
    } catch (e) {
      errors.push(`direct: ${e?.status || e?.statusCode || ""} ${e?.message || e}`.trim());
    }
  } else {
    errors.push("direct: proto sem url/directPath/mediaKey");
  }

  const err = new Error(errors.join(" | ") || "sem fonte de download");
  err.attempts = errors;
  throw err;
}

// Quando a mensagem chegou como stub (decrypt falhou), o WhatsApp reenvia
// via retry com o mesmo id. Espera a versao completa cair no cache em vez
// de falhar na hora. Retorna a mensagem com conteudo, ou a ultima vista.
export async function waitForCachedMessage(
  load,
  { timeoutMs = 25_000, intervalMs = 1_000, sleep } = {}
) {
  const doSleep =
    sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + timeoutMs;
  let last = null;
  for (;;) {
    try {
      last = (await load()) || last;
    } catch {}
    if (last?.message) return last;
    if (Date.now() >= deadline) return last;
    await doSleep(Math.min(intervalMs, Math.max(0, deadline - Date.now())));
  }
}
