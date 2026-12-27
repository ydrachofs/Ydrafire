// Menu interativo nativo (botoes/lista) do WhatsApp via Baileys.
//
// O Baileys 7.0.0-rc14 usado pelo bot nao tem API pronta de botoes
// (isso so veio em versoes bem mais novas), entao montamos a
// interactiveMessage/nativeFlowMessage na mao e enviamos com
// relayMessage + additionalNodes "biz/interactive/native_flow" —
// e o formato que o cliente oficial renderiza como botao clicavel
// (igual ao "Menu completo" dos outros bots).
//
// Cliques voltam assim:
//   - quick_reply  -> templateButtonReplyMessage.selectedId
//   - single_select -> interactiveResponseMessage
//        .nativeFlowResponseMessage.paramsJson  (JSON com { id })
// O Core.js ja traduz os dois para comando (id = "/comando").
//
// Tudo aqui e best-effort: se qualquer passo falhar, quem chama
// cai para o menu em texto/video de sempre (fallback).

export function quickReplyButton(displayText, id) {
  return {
    name: "quick_reply",
    buttonParamsJson: JSON.stringify({ display_text: displayText, id }),
  };
}

export function singleSelectButton(title, sections) {
  return {
    name: "single_select",
    buttonParamsJson: JSON.stringify({ title, sections }),
  };
}

// categories: [{ file, icon, label, commands: [...] }]
// Uma linha por categoria; tocar abre /menucat <file>.
export function buildCategorySections(categories, prefix) {
  const rows = categories.map((c) => ({
    header: `${c.commands.length} comandos`,
    title: `${c.icon} ${c.label}`,
    description: c.commands.slice(0, 4).map((cmd) => `${prefix}${cmd}`).join(", "),
    id: `${prefix}menucat ${c.file}`,
  }));
  return [{ title: "Categorias", rows }];
}

// Uma linha por comando da categoria; tocar executa /comando.
// Secoes de no maximo 10 linhas (limite pratico do cliente) e
// teto total para categorias gigantes (ex.: logo-maker).
export function buildCommandSections(category, prefix, maxRows = 50) {
  const cmds = category.commands.slice(0, maxRows);
  const sections = [];
  for (let i = 0; i < cmds.length; i += 10) {
    sections.push({
      title: `${category.icon} ${category.label}${cmds.length > 10 ? ` (${i / 10 + 1})` : ""}`,
      rows: cmds.slice(i, i + 10).map((cmd) => ({
        header: category.label,
        title: `${prefix}${cmd}`,
        description: `Executar ${prefix}${cmd}`,
        id: `${prefix}${cmd}`,
      })),
    });
  }
  return sections;
}

// Extrai o id clicado de uma resposta interativa, ou "" se nao for.
// Cobre quick_reply (template), lista antiga e single_select novo.
export function parseInteractiveReply(type, message) {
  try {
    if (!message) return "";
    if (type === "templateButtonReplyMessage") {
      return message.templateButtonReplyMessage?.selectedId || "";
    }
    if (type === "buttonsResponseMessage") {
      return message.buttonsResponseMessage?.selectedButtonId || "";
    }
    if (type === "listResponseMessage") {
      return (
        message.listResponseMessage?.singleSelectReply?.selectedRowId || ""
      );
    }
    if (type === "interactiveResponseMessage") {
      const params =
        message.interactiveResponseMessage?.nativeFlowResponseMessage
          ?.paramsJson;
      if (!params) return "";
      const parsed = typeof params === "string" ? JSON.parse(params) : params;
      return parsed?.id || "";
    }
  } catch {
    return "";
  }
  return "";
}

export const INTERACTIVE_RESPONSE_TYPES = new Set([
  "templateButtonReplyMessage",
  "buttonsResponseMessage",
  "listResponseMessage",
  "interactiveResponseMessage",
]);

// Cache do header de imagem ja enviado (upload 1x, reusa por 1h).
let headerImageCache = null; // { key, imageMessage, at }

async function buildHeader(Atlas, headerImage, title) {
  if (headerImage && Atlas?.waUploadToServer) {
    try {
      const key = `${headerImage.length}`;
      if (
        headerImageCache &&
        headerImageCache.key === key &&
        Date.now() - headerImageCache.at < 3_600_000
      ) {
        return {
          title: "",
          hasMediaAttachment: true,
          imageMessage: headerImageCache.imageMessage,
        };
      }
      const { generateWAMessageContent } = await import(
        "@whiskeysockets/baileys"
      );
      const media = await generateWAMessageContent(
        { image: headerImage },
        { upload: Atlas.waUploadToServer },
      );
      if (media?.imageMessage) {
        headerImageCache = { key, imageMessage: media.imageMessage, at: Date.now() };
        return { title: "", hasMediaAttachment: true, imageMessage: media.imageMessage };
      }
    } catch (e) {
      console.error("[ ATLAS ] Header do menu interativo falhou:", e.message);
    }
  }
  return { title: title || "", hasMediaAttachment: false };
}

// Envia a mensagem interativa. Lanca erro se nao der — quem chama
// decide o fallback (menu em texto/video).
export async function sendInteractive(Atlas, jid, opts = {}) {
  const { body, footer, headerTitle, headerImage, buttons, quoted } = opts;
  if (!Atlas?.relayMessage) throw new Error("relayMessage indisponivel");
  if (!buttons?.length) throw new Error("sem botoes");

  const { generateWAMessageFromContent } = await import(
    "@whiskeysockets/baileys"
  );
  const header = await buildHeader(Atlas, headerImage, headerTitle);

  const content = {
    interactiveMessage: {
      header,
      body: { text: body || "" },
      footer: { text: footer || "" },
      nativeFlowMessage: { buttons, messageParamsJson: "" },
      ...(quoted?.key
        ? {
            contextInfo: {
              stanzaId: quoted.key.id,
              participant: quoted.key.participant || quoted.sender,
              quotedMessage: quoted.message,
            },
          }
        : {}),
    },
  };

  const msg = generateWAMessageFromContent(jid, content, {
    userJid: Atlas.user?.id,
  });
  await Atlas.relayMessage(jid, msg.message, {
    messageId: msg.key.id,
    additionalNodes: [
      {
        tag: "biz",
        attrs: {},
        content: [
          {
            tag: "interactive",
            attrs: { type: "native_flow", v: "1" },
            content: [
              { tag: "native_flow", attrs: { v: "9", name: "mixed" } },
            ],
          },
        ],
      },
    ],
  });
  return msg;
}
