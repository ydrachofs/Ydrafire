import { extensionForMediaMessage, extractMessageContent, jidNormalizedUser, getContentType, normalizeMessageContent, proto, delay, downloadContentFromMessage, getBinaryNodeChild } from "@whiskeysockets/baileys";
import fs from "fs";
import { fileTypeFromBuffer } from "file-type";
import { getRandom, fetchBuffer } from "./Function.js";

class WAConnection {
  constructor(Apex) {
    for (let v in Apex) {
      this[v] = Apex[v];
    }
  }

  /**
   *
   * @param {*} m
   */
  async serializeM(m) {
    return serialize(this, m);
  }

  /**
   *
   * @param {*} text
   * @returns
   */
  parseMention(text) {
    return [...text.matchAll(/@([0-9]{5,16}|0)/g)].map(
      (v) => v[1] + "@s.whatsapp.net"
    );
  }

  /**
   *
   * @param {*} message
   * @param {*} fileName
   * @returns
   */
  async downloadMediaMessage(message, fileName) {
    message = message?.msg ? message?.msg : message;
    let mimetype = (message.msg || message).mimetype || "";
    let mtype = message.type
      ? message.type.replace(/Message/gi, "")
      : mimetype.split("/")[0];
    const stream = await downloadContentFromMessage(message, mtype);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) {
      buffer = Buffer.concat([buffer, chunk]);
    }

    if (fileName) {
      let ftype = await fileTypeFromBuffer(buffer);
      let trueFileName = fileName
        ? fileName + "." + ftype.ext || mimetype.split("/")[1]
        : getRandom(ftype.ext || mimetype.split("/")[1]);
      return fs.writeFileSync(trueFileName, buffer);
    } else {
      return buffer;
    }
  }

  /**
   *
   * @param {*} message
   * @param {*} fileName
   * @param {*} attachExtension
   * @returns
   */
  async downloadAndSaveMediaMessage(message, filename, attachExtension = true) {
    let quoted = message.msg ? message.msg : message;
    let mime = (message.msg || message).mimetype || "";
    let messageType = message.mtype
      ? message.mtype.replace(/Message/gi, "")
      : mime.split("/")[0];
    const stream = await downloadContentFromMessage(quoted, messageType);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) {
      buffer = Buffer.concat([buffer, chunk]);
    }
    let type = await fileTypeFromBuffer(buffer);
    let trueFileName = attachExtension ? filename + "." + type.ext : filename;
    // save to file
    await fs.writeFileSync(trueFileName, buffer);
    return trueFileName;
  }
}
export { WAConnection };

export const serialize = (Apex, m, options = {}) => {
  if (!m) return m;
  let M = proto.WebMessageInfo;
  m = M.create(m);
  if (m.key) {
    m.from = jidNormalizedUser(m.key.remoteJid || m.key.participant);
    m.fromMe = m.key.fromMe;
    m.id = m.key.id;
    m.isBot = m.id.startsWith("BAE5") && m.id.length == 16;
    m.isGroup = m.from.endsWith("@g.us");
    m.sender = jidNormalizedUser(
      (m.fromMe && Apex.user?.id) || m.key.participant || m.from || ""
    );
  }
  if (m.message) {
    // Mensagem temporaria/view-once vem embrulhada (ephemeralMessage etc.):
    // desembrulha ANTES de ler type/msg/texto, senao m.text sai vazio e o
    // bot "nao ve" a mensagem da pessoa (so via quem mandava sem embrulho).
    m.message = extractMessageContent(m.message);
    m.type = getContentType(m.message);
    m.msg = m.message[m.type];
    m.mentions = m.msg?.contextInfo ? m.msg?.contextInfo.mentionedJid : [];
    m.quoted = m.msg?.contextInfo ? m.msg?.contextInfo.quotedMessage : null;
    if (m.quoted) {
      m.quoted.type = getContentType(m.quoted);
      m.quoted.msg = m.quoted[m.quoted.type];
      m.quoted.mentions = m.msg.contextInfo.mentionedJid;
      m.quoted.id = m.msg.contextInfo.stanzaId;
      m.quoted.sender = jidNormalizedUser(
        m.msg.contextInfo.participant || m.sender
      );
      m.quoted.from = m.from;
      m.quoted.isGroup = m.quoted.from.endsWith("@g.us");
      m.quoted.isBot = m.quoted.id.startsWith("BAE5") && m.quoted.id == 16;
      m.quoted.fromMe =
        m.quoted.sender == jidNormalizedUser(Apex.user && Apex.user?.id);
      m.quoted.text =
        m.quoted.msg?.text ||
        m.quoted.msg?.caption ||
        m.quoted.msg?.conversation ||
        m.quoted.msg?.contentText ||
        m.quoted.msg?.selectedDisplayText ||
        m.quoted.msg?.title ||
        "";
      let vM = (m.quoted.fakeObj = M.create({
        key: {
          remoteJid: m.quoted.from,
          fromMe: m.quoted.fromMe,
          id: m.quoted.id,
        },
        message: m.quoted,
        ...(m.quoted.isGroup ? { participant: m.quoted.sender } : {}),
      }));
      m.quoted.delete = () =>
        Apex.sendMessage(m.quoted.from, { delete: vM.key });
      m.quoted.download = (pathFile) =>
        Apex.downloadMediaMessage(m.quoted.msg, pathFile);
    }
  }
  m.download = (pathFile) => Apex.downloadMediaMessage(m.msg, pathFile);
  m.body = m.text =
    m.message?.conversation ||
    m.message?.[m.type]?.text ||
    m.message?.[m.type]?.caption ||
    m.message?.[m.type]?.contentText ||
    m.message?.[m.type]?.selectedDisplayText ||
    m.message?.[m.type]?.title ||
    "";
  m.reply = (text, chatId = m.from, options = {}) =>
    Buffer.isBuffer(text)
      ? Apex.sendFile(chatId, text, "file", "", m, { ...options })
      : Apex.sendText(chatId, text, m, { ...options });

  return m;
};
