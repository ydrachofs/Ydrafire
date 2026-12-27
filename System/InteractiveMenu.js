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

// Timeout: menu nao pode ficar ~1min esperando upload/rede.
// Se estourar, quem chama usa fallback rapido (header em texto /
// menu em texto) e o upload continua em background p/ cachear.
export function withTimeout(promise, ms, label = "operacao") {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timeout apos ${ms}ms`)),
      ms,
    );
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const envMs = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

// Cache do header de imagem ja enviado (upload 1x, reusa por 1h).
// A imagem tem ~2,7MB: subir ela no caminho do /menu em rede movel
// era a causa da demora de ~1min (sem timeout e sem cache negativo,
// toda tentativa lenta/falha repetia o upload inteiro).
let headerImageCache = null; // { key, imageMessage, at }
let headerUploadPromise = null; // upload em andamento (dedup)
let headerFailedAt = 0; // cache negativo: nao retentar por 5min

function startHeaderUpload(Atlas, headerImage, key) {
  if (headerUploadPromise) return headerUploadPromise;
  const t0 = Date.now();
  headerUploadPromise = (async () => {
    const { generateWAMessageContent } = await import(
      "@whiskeysockets/baileys"
    );
    const media = await generateWAMessageContent(
      { image: headerImage },
      { upload: Atlas.waUploadToServer },
    );
    if (!media?.imageMessage) throw new Error("upload sem imageMessage");
    headerImageCache = { key, imageMessage: media.imageMessage, at: Date.now() };
    headerFailedAt = 0;
    console.log(
      `[ ATLAS ] Menu header imagem pronta em ${Date.now() - t0}ms (cache 1h)`,
    );
    return media.imageMessage;
  })()
    .catch((e) => {
      headerFailedAt = Date.now();
      console.error(
        `[ ATLAS ] Menu header imagem falhou em ${Date.now() - t0}ms:`,
        e.message,
      );
      return null;
    })
    .finally(() => {
      headerUploadPromise = null;
    });
  return headerUploadPromise;
}

// Pre-aquece o cache do header em background (chamado na conexao),
// para o primeiro /menu ja sair com imagem sem esperar upload.
export function warmMenuHeader(Atlas, headerImage) {
  if (!headerImage || !Atlas?.waUploadToServer) return;
  const key = `${headerImage.length}`;
  if (headerImageCache?.key === key) return;
  if (Date.now() - headerFailedAt < 300_000) return;
  startHeaderUpload(Atlas, headerImage, key);
}

async function buildHeader(Atlas, headerImage, title) {
  const textHeader = { title: title || "", hasMediaAttachment: false };
  if (!headerImage || !Atlas?.waUploadToServer) return textHeader;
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
  // Falhou ha pouco: header em texto na hora, sem retentar upload.
  if (Date.now() - headerFailedAt < 300_000 && !headerUploadPromise) {
    return textHeader;
  }
  // Espera so um pouco pelo upload (padrao 2,5s). Se demorar mais,
  // menu sai com header em texto e o upload termina em background;
  // o proximo /menu ja usa a imagem do cache.
  const waitMs = envMs("MENU_HEADER_WAIT_MS", 2500);
  const t0 = Date.now();
  try {
    const imageMessage = await withTimeout(
      startHeaderUpload(Atlas, headerImage, key),
      waitMs,
      "menu header",
    );
    if (imageMessage) {
      return { title: "", hasMediaAttachment: true, imageMessage };
    }
  } catch {
    console.log(
      `[ ATLAS ] Menu header imagem demorando (>${waitMs}ms), usando texto; upload segue em background`,
    );
  }
  console.log(`[ ATLAS ] Menu header texto em ${Date.now() - t0}ms`);
  return textHeader;
}

// Envia a mensagem interativa. Lanca erro se nao der — quem chama
// decide o fallback (menu em texto/video).
export async function sendInteractive(Atlas, jid, opts = {}) {
  const t0 = Date.now();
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
  await withTimeout(
    Atlas.relayMessage(jid, msg.message, {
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
    }),
    envMs("MENU_RELAY_TIMEOUT_MS", 8000),
    "menu relay",
  );
  console.log(`[ ATLAS ] Menu interativo enviado em ${Date.now() - t0}ms`);
  return msg;
}
