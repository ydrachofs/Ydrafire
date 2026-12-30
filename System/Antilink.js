// Antilink reforcado: bots rivais burlam o antilink comum escondendo o
// link onde ele nao olha. Este modulo normaliza o texto (homoglifos,
// zero-width, espacos, [dot], hxxp), detecta dominio sem esquema e
// encurtadores, e extrai strings de TODA a mensagem (legenda, nome de
// documento, vCard, botoes/nativeFlow com URL, convite de grupo,
// enquete, mensagem editada desembrulhada pelo serialize).

const HOMOGLYPHS = {
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", ѕ: "s",
  і: "i", ј: "j", һ: "h", ԁ: "d", ɡ: "g", ａ: "a", ｂ: "b", ｃ: "c",
  ｄ: "d", ｅ: "e", ｆ: "f", ｇ: "g", ｈ: "h", ｉ: "i", ｊ: "j", ｋ: "k",
  ｌ: "l", ｍ: "m", ｎ: "n", ｏ: "o", ｐ: "p", ｑ: "q", ｒ: "r", ｓ: "s",
  ｔ: "t", ｕ: "u", ｖ: "v", ｗ: "w", ｘ: "x", ｙ: "y", ｚ: "z",
  "。": ".", "․": ".", "·": ".", "•": ".",
};

export function normalizeForLinkScan(text) {
  let t = String(text || "").toLowerCase();
  t = t.replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g, "");
  t = [...t].map((ch) => HOMOGLYPHS[ch] || ch).join("");
  t = t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  t = t
    .replace(/hxxps?/g, "https")
    .replace(/\[\s*dot\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}/g, ".")
    .replace(/\s*(?:\[\.\]|\(\.\)|\{\.\})\s*/g, ".")
    .replace(/\s+ponto\s+/g, ".")
    .replace(/\s*\.\s*/g, ".")
    .replace(/\s*\/\s*/g, "/")
    .replace(/https?:\/\//g, "https://")
    .replace(/\s+/g, " ");
  return t;
}

const SHORTENERS = [
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "cutt.ly",
  "rebrand.ly", "shorturl.at", "encurtador.dev", "linktr.ee", "beacons.ai",
  "wa.me", "api.whatsapp.com", "chat.whatsapp.com", "whatsapp.com",
  "t.me", "telegram.me", "discord.gg", "discord.com/invite",
];

const DOMAIN_RE =
  /\b(?:[a-z0-9-]+\.)+(?:com|com\.br|net|org|io|gg|me|ly|at|dev|app|site|online|xyz|top|info|link|click|br|co|tv|live|store|shop|club|vip|pro|fun|icu|buzz|rest|monster|quest|bond|cfd|sbs|pics|video|social|chat|group|groups|invite|join)\b(?:\/[^\s]*)?/gi;

export function findLinks(text) {
  const t = normalizeForLinkScan(text);
  const found = new Set();
  for (const m of t.matchAll(/https?:\/\/[^\s]+/gi)) found.add(m[0]);
  for (const m of t.matchAll(DOMAIN_RE)) found.add(m[0]);
  for (const s of SHORTENERS) {
    if (t.includes(s)) found.add(s);
  }
  // Convite de grupo sem dominio, so o codigo colado apos "chat.whatsapp"
  // ja cai acima; codigo solto nao e link (evita falso positivo).
  return [...found];
}

// Extrai strings de qualquer canto da mensagem (com teto de tamanho e
// profundidade): legenda, filename, vcard, botoes, nativeFlow, convite,
// enquete, texto editado etc. Chaves binarias/ids longos sao ignorados.
const SKIP_KEYS = new Set([
  "mediaKey", "fileSha256", "fileEncSha256", "jpegThumbnail", "thumbnail",
  "directPath", "id", "stanzaId", "participant", "remoteJid",
  "mentionedJid", "quotedMessage", "contextInfo",
]);
export function extractMessageStrings(message, maxStrings = 60) {
  const out = [];
  const seen = new Set();
  const walk = (node, depth) => {
    if (!node || depth > 6 || out.length >= maxStrings) return;
    if (typeof node === "string") {
      if (node.length >= 4 && node.length <= 4000 && !seen.has(node)) {
        seen.add(node);
        out.push(node);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const v of node) walk(v, depth + 1);
      return;
    }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (SKIP_KEYS.has(k)) continue;
        // url de botao conta; url de midia do CDN do WhatsApp nao.
        if (k === "url" && typeof v === "string" && /whatsapp\.net|mmg\.|pps\.whatsapp/.test(v)) continue;
        walk(v, depth + 1);
      }
    }
  };
  walk(message, 0);
  return out;
}

// Veredito: { hasLink, links, ownOnly }
export function scanMessageForLinks({ text = "", message = null, ownInviteCode = "" } = {}) {
  const parts = [text, ...extractMessageStrings(message)];
  const links = new Set();
  for (const part of parts) {
    for (const l of findLinks(part)) links.add(l);
  }
  // Convite nativo de grupo (groupInviteMessage) conta como link,
  // salvo se for o convite do proprio grupo.
  let inviteCode = "";
  const invite =
    message?.groupInviteMessage ||
    message?.ephemeralMessage?.message?.groupInviteMessage ||
    message?.viewOnceMessage?.message?.groupInviteMessage;
  if (invite) {
    inviteCode = String(invite.inviteCode || "");
    links.add(`chat.whatsapp.com/${inviteCode}`);
  }
  const list = [...links];
  const ownOnly =
    list.length > 0 &&
    !!ownInviteCode &&
    list.every((l) => l.toLowerCase().includes(`chat.whatsapp.com/${String(ownInviteCode).toLowerCase()}`) || l === "chat.whatsapp.com" || l === "whatsapp.com");
  return { hasLink: list.length > 0, links: list, ownOnly };
}
