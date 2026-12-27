// Antibot de grupo (/antibot on): apaga mensagem de OUTRO bot no grupo.
// Codigo original nosso, inspirado no conceito (nao no codigo) do antibot
// do Al-Jin, com deteccao afinada: la, texto comecando com prefixo de
// comando (!, /, .) ja era apagado, o que derrubava comando legitimo de
// pessoa comum. Aqui prefixo sozinho NUNCA apaga.
//
// Sinais fortes (pessoa no app oficial nao consegue gerar):
//   - ID de mensagem com assinatura de biblioteca de bot (Baileys e
//     afins geram IDs curtos comecando com BAE5/3EB0; o app oficial
//     gera IDs longos, ~32 hex).
//   - Mensagem interativa (botoes/lista/template): so bot envia.
// Sinais fracos (so contam combinados, nunca sozinhos):
//   - Texto com prefixo de outro bot (!, ., #) + comando.
//   - Texto tipo "menu de bot": varias linhas com comandos prefixados.
//   - ID curto generico (<= 22 chars) sem assinatura conhecida.
// Apaga se: sinal forte (mesmo de admin — bot rival admin nao escapa)
 // OU sinal fraco de texto + ID curto juntos (admin humano isento
 // nesse caso, regra aplicada no Core.js).
// (ex.: menu longo com prefixo estrangeiro vindo de ID curto). Texto
// sozinho nunca apaga: um humano digitando "!menu" ou encaminhando o
// menu de outro bot tem ID normal do app oficial -> nao apaga.

const BOT_ID_SIGNATURE = /^(BAE5|3EB0)[0-9A-F]+$/i;
const INTERACTIVE_TYPES = new Set([
  "buttonsMessage",
  "listMessage",
  "templateMessage",
  "interactiveMessage",
]);
// Resposta a botao/lista = pessoa clicando no menu (nosso ou de
// outro bot). Nunca e mensagem de bot, mesmo com ID curto.
const RESPONSE_TYPES = new Set([
  "interactiveResponseMessage",
  "templateButtonReplyMessage",
  "buttonsResponseMessage",
  "listResponseMessage",
]);
const FOREIGN_PREFIX_CMD = /^[!.#][a-zA-Z][\w-]*(\s|$)/;
const MENU_CMD_LINE = /^\s*[!./#][a-zA-Z][\w-]*\b/gm;

export function classifyBotMessage({ id = "", type = "", text = "" } = {}) {
  if (RESPONSE_TYPES.has(type)) {
    return { isBot: false, strong: false, weak: 0, reasons: ["resposta-interativa"] };
  }
  const reasons = [];
  let strong = false;
  let weak = 0;

  const msgId = String(id || "");
  if (BOT_ID_SIGNATURE.test(msgId) && msgId.length <= 24) {
    strong = true;
    reasons.push("id-assinatura-bot");
  } else if (msgId && msgId.length <= 22) {
    weak += 1;
    reasons.push("id-curto");
  }

  if (INTERACTIVE_TYPES.has(type)) {
    strong = true;
    reasons.push("mensagem-interativa");
  }

  const body = typeof text === "string" ? text.trim() : "";
  if (body && FOREIGN_PREFIX_CMD.test(body)) {
    weak += 1;
    reasons.push("prefixo-outro-bot");
  }
  if (body) {
    const cmdLines = body.match(MENU_CMD_LINE);
    if (cmdLines && cmdLines.length >= 5) {
      weak += 1;
      reasons.push("menu-de-bot");
    }
  }

  const weakCombo = weak >= 2 && reasons.includes("id-curto");
  return { isBot: strong || weakCombo, strong, weak, reasons };
}
