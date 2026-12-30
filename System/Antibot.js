// Antibot de grupo (/antibot on): apaga mensagem de OUTRO bot no grupo.
// Deteccao por score, sem falso positivo em pessoa:
//  - Texto sozinho NUNCA apaga (humano digitando "!menu" ou encaminhando
//    menu de bot tem ID normal do app -> nao apaga).
//  - Dono/mod/proprio bot isentos (Core.js); clique em botao/lista e
//    pessoa usando menu: nunca apaga.
//
// Sinais (pesquisa Baileys/WhatsApp):
//  FORTES (app oficial nao gera): ID com assinatura BAE5 (Baileys
//   antigo), mensagem interativa/botoes/lista/template/nativeFlow em
//   qualquer nivel do objeto (inclusive dentro de wrapper), botMetadata
//   (metadado de bot da Meta).
//  MEDIOS (companion/biblioteca, pessoa no WhatsApp Web tambem pode):
//   ID 3EB0 (generateMessageIDV2, estilo WhatsApp Web/Baileys novo),
//   ID hex de exatamente 18 chars (generateMessageID do Baileys),
//   ID curto generico <= 22 chars.
//  FRACOS (texto): prefixo estrangeiro (! . #) + comando, menu com
//   varias linhas de comando, assinatura de menu de bot (caixa/moldura
//   + comandos, "prefixo:", "powered by").
//  COMPORTAMENTO (historico por grupo+remetente, janela 60s):
//   3+ comandos com prefixo estrangeiro, ou rajada de 5+ mensagens
//   com ID curto/medio em 10s, ou mesmo menu repetido.
//
// Apaga se: sinal forte OU (medio + fraco) OU 2 medios OU
// (comportamento + medio/fraco). 3EB0 sozinho segue apagando como
// antes (rival usa Baileys novo; humano no Web mandando texto comum
// com 3EB0 e o risco conhecido, mitigado: so em grupo com /antibot on).

const INTERACTIVE_TYPES = new Set([
  "buttonsMessage",
  "listMessage",
  "templateMessage",
  "interactiveMessage",
  "nativeFlowMessage",
]);
const RESPONSE_TYPES = new Set([
  "interactiveResponseMessage",
  "templateButtonReplyMessage",
  "buttonsResponseMessage",
  "listResponseMessage",
]);
const FOREIGN_PREFIX_CMD = /^[!.#][a-zA-Z][\w-]*(\s|$)/;
const MENU_CMD_LINE = /^\s*[!./#][a-zA-Z][\w-]*\b/gm;
const BOT_TEXT_SIGNATURE =
  /(prefixo\s*[:»]|powered by|menu (do|de) bot|comandos?\s*[:»]|dono\s*[:»].{0,40}prefixo)/i;
const BOX_CHARS = /[╭╮╰╯│┃┏┓┗┛═║╔╗╚╝]/;

// Varre o objeto cru da mensagem (limitado) atras de tipo interativo
// ou botMetadata escondidos em wrapper (ephemeral, viewOnce, etc.).
function scanRawMessage(message, depth = 0, seen = new Set()) {
  const found = { interactive: false, botMetadata: false, response: false };
  if (!message || typeof message !== "object" || depth > 6 || seen.has(message))
    return found;
  seen.add(message);
  for (const [key, value] of Object.entries(message)) {
    if (INTERACTIVE_TYPES.has(key)) found.interactive = true;
    if (RESPONSE_TYPES.has(key)) found.response = true;
    if (key === "botMetadata" && value && typeof value === "object")
      found.botMetadata = true;
    if (value && typeof value === "object") {
      const sub = scanRawMessage(value, depth + 1, seen);
      found.interactive ||= sub.interactive;
      found.botMetadata ||= sub.botMetadata;
      found.response ||= sub.response;
    }
  }
  return found;
}

// Historico curto por grupo+remetente p/ sinal de comportamento.
const history = new Map(); // key -> [{at, foreignCmd, shortId, menuHash}]
const HISTORY_TTL_MS = 120_000;
export function resetAntibotHistory() {
  history.clear();
}
function noteHistory(key, entry, now) {
  if (!key) return { foreignCmds: 0, burst: 0, repeatedMenu: false };
  let list = (history.get(key) || []).filter((e) => now - e.at < HISTORY_TTL_MS);
  list.push(entry);
  if (list.length > 30) list = list.slice(-30);
  history.set(key, list);
  if (history.size > 2000) {
    for (const [k, v] of history)
      if (!v.length || now - v[v.length - 1].at >= HISTORY_TTL_MS) history.delete(k);
  }
  return {
    foreignCmds: list.filter((e) => e.foreignCmd && now - e.at < 60_000).length,
    burst: list.filter((e) => e.shortId && now - e.at < 10_000).length,
    repeatedMenu:
      !!entry.menuHash &&
      list.filter((e) => e.menuHash === entry.menuHash).length >= 2,
  };
}

export function classifyBotMessage({
  id = "",
  type = "",
  text = "",
  message = null,
  senderKey = "",
  now = Date.now(),
} = {}) {
  const raw = scanRawMessage(message);
  if (RESPONSE_TYPES.has(type) || (raw.response && !raw.interactive)) {
    return { isBot: false, strong: false, weak: 0, score: 0, reasons: ["resposta-interativa"] };
  }
  const reasons = [];
  let strong = false;
  let medium = 0;
  let weak = 0;

  const msgId = String(id || "");
  if (/^BAE5[0-9A-F]+$/i.test(msgId) && msgId.length <= 24) {
    strong = true;
    reasons.push("id-assinatura-bot");
  } else if (/^3EB0[0-9A-F]+$/i.test(msgId) && msgId.length <= 24) {
    strong = true; // legado: rival Baileys novo; ver nota no topo
    reasons.push("id-3eb0-companion");
  } else if (/^[0-9A-F]{18}$/i.test(msgId)) {
    medium += 1;
    reasons.push("id-18hex-baileys");
  } else if (msgId && msgId.length <= 22) {
    medium += 1;
    reasons.push("id-curto");
  }

  if (INTERACTIVE_TYPES.has(type) || raw.interactive) {
    strong = true;
    reasons.push("mensagem-interativa");
  }
  if (raw.botMetadata) {
    strong = true;
    reasons.push("bot-metadata");
  }

  const body = typeof text === "string" ? text.trim() : "";
  const foreignCmd = !!body && FOREIGN_PREFIX_CMD.test(body);
  if (foreignCmd) {
    weak += 1;
    reasons.push("prefixo-outro-bot");
  }
  let menuHash = "";
  if (body) {
    const cmdLines = body.match(MENU_CMD_LINE);
    if (cmdLines && cmdLines.length >= 3) {
      weak += 1;
      reasons.push("menu-de-bot");
      menuHash = body.slice(0, 120);
    }
    if (BOT_TEXT_SIGNATURE.test(body) || (BOX_CHARS.test(body) && cmdLines?.length >= 2)) {
      weak += 1;
      reasons.push("assinatura-menu-bot");
    }
  }

  const behavior = noteHistory(
    senderKey,
    { at: now, foreignCmd, shortId: medium > 0 || strong, menuHash },
    now,
  );
  let behaviorHit = false;
  if (behavior.foreignCmds >= 3) {
    behaviorHit = true;
    reasons.push("rajada-comandos-estrangeiros");
  }
  if (behavior.burst >= 5) {
    behaviorHit = true;
    reasons.push("rajada-id-curto");
  }
  if (behavior.repeatedMenu && medium > 0) {
    behaviorHit = true;
    reasons.push("menu-repetido");
  }

  const isBot =
    strong ||
    (medium >= 1 && weak >= 1) ||
    medium >= 2 ||
    (behaviorHit && (medium >= 1 || weak >= 1));
  return {
    isBot,
    strong,
    weak,
    medium,
    score: (strong ? 10 : 0) + medium * 2 + weak + (behaviorHit ? 2 : 0),
    reasons,
  };
}
