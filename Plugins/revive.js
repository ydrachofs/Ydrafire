import {
  downloadContentFromMessage,
  downloadMediaMessage,
} from "@whiskeysockets/baileys";
import { extractViewOnceMedia, downloadViewOnce } from "../System/ViewOnce.js";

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

      const rawQuoted = contextInfo.quotedMessage;
      const fromQuoted = extractViewOnceMedia(rawQuoted);

      // Mensagem original do cache do bot: proto completo da midia.
      // O quoted do contextInfo pode vir sem url/directPath/mediaKey,
      // e era isso que fazia o download falhar sempre ("expired").
      let cachedMsg = null;
      try {
        cachedMsg = await Apex.loadCachedMessage?.(m.from, contextInfo.stanzaId);
      } catch {}
      const fromCache = cachedMsg ? extractViewOnceMedia(cachedMsg.message) : null;

      const found = fromCache || fromQuoted;
      if (!found) {
        await doReact("❌");
        return m.reply(
          `Isso não é visualização única.\nResponde uma foto/vídeo de *visualização única* com *${prefix}revive*`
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
        console.log(
          `[ A.P.E.X ] /revive falhou (${mediaType}, cache=${Boolean(cachedMsg)}):`,
          e.message
        );
        await doReact("❌");
        return m.reply(
          "Não consegui baixar essa visualização única 😕\n" +
            "Se ela foi enviada antes do bot ligar (ou já foi aberta/expirou), o WhatsApp não entrega mais. " +
            "Testa com uma nova, com o bot online."
        );
      }

      const caption =
        `👁️ *Visualização única revivida*\n\n` +
        (media.caption ? `${media.caption}\n\n` : "") +
        `_Revivido por ${global.botName || "A.P.E.X"}_`;

      if (mediaType === "image") {
        await Apex.sendMessage(m.from, { image: buffer, caption }, { quoted: m });
      } else if (mediaType === "video") {
        await Apex.sendMessage(m.from, { video: buffer, caption }, { quoted: m });
      } else {
        await Apex.sendMessage(
          m.from,
          { audio: buffer, mimetype: media.mimetype || "audio/ogg; codecs=opus", ptt: true },
          { quoted: m }
        );
      }
      await doReact("✅");
    } catch (e) {
      console.log("[ A.P.E.X ] /revive erro:", e);
      await doReact("❌");
      m.reply("Deu erro no /revive. Olha o log do terminal.");
    }
  },
};
