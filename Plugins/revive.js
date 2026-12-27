import {
  downloadContentFromMessage,
  downloadMediaMessage,
} from "@whiskeysockets/baileys";
import {
  extractViewOnceMedia,
  downloadViewOnce,
  waitForCachedMessage,
} from "../System/ViewOnce.js";
import { getViewOnceBuffer } from "../System/MessageCache.js";

let mergedCommands = ["revive", "viewonce", "vo", "antiviewonce"];

const silentLogger = {
  info: () => {},
  debug: () => {},
  warn: () => {},
  error: () => {},
  child: () => silentLogger,
};

export default {
  name: "revive",
  alias: [...mergedCommands],
  uniquecommands: ["revive", "viewonce"],
  description: "Download and resend view once messages",

  start: async (Apex, m, { doReact, prefix }) => {
    try {
      const contextInfo = m.msg?.contextInfo;
      if (!m.quoted || !contextInfo?.quotedMessage) {
        await doReact("❌");
        return m.reply(
          `Responde uma mensagem de *visualização única* com *${prefix}revive*`
        );
      }

      const sendRevived = async (buffer, mediaType, captionText, mimetype) => {
        const caption =
          `👁️ *Visualização única revivida*\n\n` +
          (captionText ? `${captionText}\n\n` : "") +
          `_Revivido por ${global.botName || "A.P.E.X"}_`;
        if (mediaType === "image") {
          await Apex.sendMessage(m.from, { image: buffer, caption }, { quoted: m });
        } else if (mediaType === "video") {
          await Apex.sendMessage(m.from, { video: buffer, caption }, { quoted: m });
        } else {
          await Apex.sendMessage(
            m.from,
            { audio: buffer, mimetype: mimetype || "audio/ogg; codecs=opus", ptt: true },
            { quoted: m }
          );
        }
        await doReact("✅");
      };

      // 1) Buffer pre-baixado na chegada da mensagem (caminho mais confiavel:
      //    nao depende de cache de proto, CDN nem da midia ainda existir).
      const precached = getViewOnceBuffer(m.from, contextInfo.stanzaId);
      if (precached) {
        await doReact("⏳");
        return sendRevived(
          precached.buffer,
          precached.mediaType,
          precached.caption,
          precached.mimetype
        );
      }

      const rawQuoted = contextInfo.quotedMessage;
      const fromQuoted = extractViewOnceMedia(rawQuoted);

      // 2) Mensagem original do cache do bot: proto completo da midia.
      //    O quoted do contextInfo pode vir sem url/directPath/mediaKey.
      let cachedMsg = null;
      try {
        cachedMsg = await Apex.loadCachedMessage?.(m.from, contextInfo.stanzaId);
      } catch {}

      // Stub no cache = decrypt falhou quando a mensagem chegou; o retry
      // do WhatsApp reenvia com o mesmo id. Pede reenvio (se a API existir)
      // e espera a versao completa cair no cache antes de desistir.
      let decryptStub = Boolean(cachedMsg && !cachedMsg.message);
      if (decryptStub || (!cachedMsg && fromQuoted)) {
        await doReact("⏳");
        try {
          await Apex.requestPlaceholderResend?.({
            remoteJid: m.from,
            id: contextInfo.stanzaId,
            ...(contextInfo.participant
              ? { participant: contextInfo.participant }
              : {}),
          });
        } catch {}
        const waited = await waitForCachedMessage(
          () => Apex.loadCachedMessage?.(m.from, contextInfo.stanzaId),
          {
            timeoutMs:
              parseInt(process.env.REVIVE_WAIT_MS || "25000", 10) || 25000,
          }
        );
        if (waited) cachedMsg = waited;
        decryptStub = Boolean(cachedMsg && !cachedMsg.message);
        if (cachedMsg?.message)
          console.log("[ A.P.E.X ] /revive: mensagem completa chegou via retry");
      }

      const fromCache = cachedMsg ? extractViewOnceMedia(cachedMsg.message) : null;
      const found = fromCache || fromQuoted;
      if (!found) {
        await doReact("❌");
        return m.reply(
          decryptStub
            ? "O bot não conseguiu descriptografar essa visualização única quando ela chegou 😕\n" +
                "Pede pra pessoa reenviar com o bot online e tenta de novo."
            : `Isso não é visualização única.\nResponde uma foto/vídeo de *visualização única* com *${prefix}revive*`
        );
      }

      await doReact("⏳");
      const { media, mediaType } = found;

      const quotedMsg = {
        key: {
          remoteJid: m.from,
          fromMe: false,
          id: contextInfo.stanzaId,
          ...(contextInfo.participant
            ? { participant: contextInfo.participant }
            : {}),
        },
        message: rawQuoted,
      };

      let buffer;
      try {
        ({ buffer } = await downloadViewOnce(
          { cachedMsg, quotedMsg, media, mediaType },
          {
            downloadMediaMessage,
            downloadContentFromMessage,
            reuploadRequest: Apex.updateMediaMessage,
            logger: silentLogger,
          }
        ));
      } catch (e) {
        const cacheState = !cachedMsg
          ? "none"
          : cachedMsg.message
            ? "full"
            : "stub";
        console.log(
          `[ A.P.E.X ] /revive falhou (${mediaType}, cache=${cacheState}):`,
          e.message
        );
        await doReact("❌");
        return m.reply(
          decryptStub
            ? "O bot não conseguiu descriptografar essa visualização única quando ela chegou 😕\n" +
                "Pede pra pessoa reenviar com o bot online e tenta de novo."
            : "Não consegui baixar essa visualização única 😕\n" +
                "Se ela foi enviada antes do bot ligar (ou já foi aberta/expirou), o WhatsApp não entrega mais. " +
                "Testa com uma nova, com o bot online."
        );
      }

      return sendRevived(buffer, mediaType, media.caption, media.mimetype);
    } catch (e) {
      console.log("[ A.P.E.X ] /revive erro:", e);
      await doReact("❌");
      m.reply("Deu erro no /revive. Olha o log do terminal.");
    }
  },
};
