import "./Configurations.js";
import "./System/BotCharacters.js";
import chalk from "chalk";
import axios from "axios";
import { GoogleGenAI } from "@google/genai";
import { getGeminiConfig, GEMINI_MODEL } from "./System/__system_prompt.js";
import { QuickDB, JSONDriver } from "quick.db";
import {
  checkBan,
  checkMod,
  getChar,
  checkPmChatbot,
  getBotMode,
  checkBanGroup,
  checkAntilink,
  checkAntispam,
  checkAntibot,
  checkDmOnly,
  checkAntiporn,
  checkGameMode,
  checkAntigifu,
  getGuildInfo,
  checkGroupChatbot,
} from "./System/Database_Core.js";
import {
  SlidingWindowLimiter,
  envPositiveInt,
  envEnabled,
} from "./System/RateLimit.js";
import { classifyBotMessage } from "./System/Antibot.js";
import { shouldBlockDmOnly } from "./System/DmOnly.js";
import { shouldBlockGameMode, shouldBlockGameAutoAi } from "./System/GameMode.js";
import { antigifuKind, shouldDeleteAntigifu } from "./System/Antigifu.js";
import {
  antipornMediaKind,
  shouldAnalyzeAntiporn,
  videoThumbnailBuffer,
  antipornHash,
  antipornCacheGet,
  antipornCacheSet,
  pickVisionSlot,
  classifyExplicitImage,
  isExplicitVerdict,
  antipornMaxBytes,
  shouldAnalyzeAntipornText,
  antipornTextHash,
  heavyProfanityMatch,
  classifyHateText,
  isHateVerdict,
} from "./System/Antiporn.js";
import { scanMessageForLinks } from "./System/Antilink.js";
import { listStickers, extractStickerMarker, stickerBuffer, stickerCooldownOk, describeSticker, addSticker, noteStickerReply } from "./System/Stickers.js";
import { transcribeAudio, speakPersona, extractAudioMarker } from "./System/Voice.js";
import { personaById, GAME_PERSONA } from "./System/Personas.js";
import { parseInteractiveReply, INTERACTIVE_RESPONSE_TYPES } from "./System/InteractiveMenu.js";
import { scheduleReply } from "./System/ReplyDelay.js";
import { humanWait } from "./System/Bypass.js";
import {
  panelConfig,
  askSlot,
  recordInbox,
  isCalledByName,
  slotHistory,
  rememberSlotTurn,
  rememberPerson,
} from "./System/PanelBridge.js";

// IA automatica (/muse1 on): janela de continuacao por chat+slot+pessoa
// (respondeu pra pessoa, ela segue falando = conversa com a IA por 2min)
// + fila por chat: se outra pessoa chamar enquanto uma resposta gera,
// ela entra na fila e e respondida em seguida (antes era descartada,
// parecia que o bot so via as mensagens de quem chamou primeiro).
const autoFollowUp = new Map(); // key -> expira em (ms)
const autoQueues = new Map(); // chat -> { chain, pending }
function enqueueAuto(chat, task) {
  let q = autoQueues.get(chat);
  if (!q) {
    q = { chain: Promise.resolve(), pending: 0 };
    autoQueues.set(chat, q);
  }
  if (q.pending >= 8) return Promise.resolve(false); // anti-flood
  q.pending += 1;
  const run = q.chain.then(task, task).finally(() => {
    q.pending -= 1;
    if (q.pending <= 0) autoQueues.delete(chat);
  });
  q.chain = run.catch(() => {});
  return run;
}

// Anti-flood de comandos: vale sempre (desliga com CMD_LIMIT=off no .env).
// Dono/mod nunca sao limitados.
const commandLimiter = new SlidingWindowLimiter({
  max: envEnabled("CMD_LIMIT") ? envPositiveInt("CMD_LIMIT_MAX", 6) : 0,
  windowMs: envPositiveInt("CMD_LIMIT_WINDOW_MS", 10_000),
});
// Anti-spam de mensagens em grupo: so onde /antispam estiver ligado.
const floodLimiter = new SlidingWindowLimiter({
  max: envPositiveInt("ANTISPAM_MAX", 8),
  windowMs: envPositiveInt("ANTISPAM_WINDOW_MS", 10_000),
});
// Antibot: aviso no maximo 1x por minuto por remetente (apagar e sempre).
const antibotWarnedAt = new Map();
// Antiporn: aviso generico no maximo 1x por minuto por grupo.
const antipornWarnedAt = new Map();
// Antigifu: aviso generico no maximo 1x por minuto por grupo.
const antigifuWarnedAt = new Map();
const prefix = global.prefa;

// Velocidade: indice nome/alias -> comando, montado 1x (antes varria
// todos os plugins 2x por mensagem). Reconstruido se o tamanho mudar.
const aliasIndexCache = new WeakMap();
function findCommand(commands, name) {
  if (!name) return undefined;
  let entry = aliasIndexCache.get(commands);
  if (!entry || entry.size !== commands.size) {
    const index = new Map();
    for (const cmd of commands.values()) {
      if (cmd?.name) index.set(cmd.name.toLowerCase(), cmd);
      for (const a of cmd?.alias || []) index.set(String(a).toLowerCase(), cmd);
    }
    entry = { size: commands.size, index };
    aliasIndexCache.set(commands, entry);
  }
  return entry.index.get(name);
}

// Velocidade: QuickDB uma vez so (antes era criado a cada mensagem).
const db = new QuickDB({ driver: new JSONDriver() });

// Velocidade: metadata do grupo em cache com refresh em background.
// Antes: groupMetadata() (rede) aguardado em TODA mensagem de grupo.
const groupMetaCache = new Map(); // jid -> { data, at }
const GROUP_META_FRESH_MS = 15_000;
async function getGroupMetadata(Apex, jid) {
  const hit = groupMetaCache.get(jid);
  if (hit) {
    if (Date.now() - hit.at > GROUP_META_FRESH_MS) {
      hit.at = Date.now(); // evita refresh duplicado
      Apex.groupMetadata(jid)
        .then((data) => groupMetaCache.set(jid, { data, at: Date.now() }))
        .catch(() => {});
    }
    return hit.data;
  }
  const data = await Promise.race([
    Apex.groupMetadata(jid).catch(() => ({})),
    new Promise((r) => setTimeout(() => r({}), 8000)),
  ]);
  if (data && data.participants) groupMetaCache.set(jid, { data, at: Date.now() });
  return data;
}

// Velocidade: status do bot no maximo 1x a cada 5 min, sem aguardar.
let lastStatusAt = 0;
function setStatusThrottled(Apex, text) {
  const now = Date.now();
  if (now - lastStatusAt < 300_000) return;
  lastStatusAt = now;
  Promise.resolve(Apex.setStatus(text)).catch(() => {});
}
export default async (Apex, m, commands, chatUpdate) => {
  try {
    let { type, isGroup, sender, from } = m;
    // Clique em botao/lista do menu interativo vira comando:
    // quick_reply -> templateButtonReply, single_select ->
    // interactiveResponse (paramsJson com { id: "/comando" }).
    const interactiveId = INTERACTIVE_RESPONSE_TYPES.has(type)
      ? parseInteractiveReply(type, m.message)
      : "";
    let body = interactiveId || m.text || "";
    let response =
      body?.startsWith(prefix) &&
      (type === "conversation" ||
        type === "imageMessage" ||
        type === "videoMessage" ||
        type === "extendedTextMessage" ||
        INTERACTIVE_RESPONSE_TYPES.has(type))
        ? body
        : "";

    const metadata = m.isGroup ? await getGroupMetadata(Apex, from) : {};
    const pushname = m.pushName || "NO name";
    const participants = m.isGroup ? metadata.participants || [] : [sender];
    const quoted = m.quoted ? m.quoted : m;
    const sanitize = (jid) => {
      if (!jid) return "";
      return jid.split("@")[0].split(":")[0] + "@" + jid.split("@")[1];
    };
    const botNumber = await Apex.decodeJid(Apex.user.id);
    const botIdClean = sanitize(botNumber);
    const botLid = Apex.user?.lid ? sanitize(Apex.user.lid) : botIdClean;
    const adminParticipants = m.isGroup
      ? participants.filter(
          (p) => p.admin === "admin" || p.admin === "superadmin",
        )
      : [];
    const groupAdmins = adminParticipants.map((p) => p.id);
    // Participante pode vir como LID, PN ou com campos lid/phoneNumber
    // separados (Baileys v7): compara todas as formas, senao o bot
    // "admin" nao se reconhece e antibot/antilink nao apagam nada.
    const participantIds = (p) =>
      [p?.id, p?.lid, p?.phoneNumber].filter(Boolean).map(sanitize);
    const isBotAdmin = m.isGroup
      ? adminParticipants.some((p) => {
          const ids = participantIds(p);
          return ids.includes(botIdClean) || ids.includes(botLid);
        })
      : false;
    const senderIds = [
      sanitize(m.sender),
      m.key?.participant ? sanitize(m.key.participant) : null,
      m.key?.participantAlt ? sanitize(m.key.participantAlt) : null,
    ].filter(Boolean);
    const isGroupAdmin = m.isGroup
      ? adminParticipants.some((p) =>
          participantIds(p).some((id) => senderIds.includes(id)),
        )
      : false;
    // Baileys v7 LID resolution: m.sender is a LID (@lid).
    // The phone JID is available from:
    //   1. m.key.participantAlt (set by Baileys on every group message)
    //   2. participant.phoneNumber (in group metadata)
    //   3. Apex.user.id (if sender is the bot itself)
    let resolvedSender = m.sender;
    if (m.sender.endsWith("@lid")) {
      // 1. Check cached LID→phone mapping first
      const cached = global.lidToJidMap?.get(sanitize(m.sender));
      if (cached && cached.endsWith("@s.whatsapp.net")) {
        resolvedSender = cached;
      } else if (m.key?.participantAlt?.endsWith("@s.whatsapp.net")) {
        // 2. Baileys v7 participantAlt field
        resolvedSender = sanitize(m.key.participantAlt);
      } else if (m.isGroup) {
        // 3. Group metadata phone number
        const pMatch = participants.find(
          (p) => sanitize(p.id) === sanitize(m.sender) && p.phoneNumber
        );
        if (pMatch) resolvedSender = sanitize(pMatch.phoneNumber);
      }
      // 4. Bot self-check
      if (resolvedSender === m.sender && sanitize(m.sender) === botLid) {
        resolvedSender = botIdClean;
      }
      // Cache for future lookups
      if (resolvedSender !== m.sender) {
        global.lidToJidMap.set(sanitize(m.sender), resolvedSender);
      }
    }
    const ownerDigits = new Set(
      [botIdClean, ...global.owner].map((v) => v.replace(/[^0-9]/g, ""))
    );
    const isCreator =
      ownerDigits.has(resolvedSender.replace(/[^0-9]/g, "")) ||
      ownerDigits.has(m.sender.replace(/[^0-9]/g, ""));
    // Dono PRINCIPAL (so o Ikaro): unico que pode dar/tirar dono de
    // outro (/addoslt, /deloslt). Dono extra/mod nao pode.
    const isPrimaryOwner = [m.sender, resolvedSender, m.key?.participant]
      .filter(Boolean)
      .some(
        (id) =>
          String(id).split("@")[0].split(":")[0].replace(/[^0-9]/g, "") ===
          global.primaryOwner,
      );
    // Ikaro (dono) conta como admin em todos os comandos do bot,
    // mesmo sem ser admin do grupo. isBotAdmin continua separado.
    const isAdmin = isGroupAdmin || isCreator;
    const messSender = m.sender;
    // Todas as formas do proprio bot (numero, LID e as que o metadata do
    // grupo usa): marcacao/resposta pode vir em qualquer uma delas.
    const botIds = new Set([botIdClean, botLid].filter(Boolean));
    if (m.isGroup) {
      for (const p of participants) {
        const ids = participantIds(p);
        if (ids.includes(botIdClean) || ids.includes(botLid))
          ids.forEach((id) => botIds.add(id));
      }
    }
    // Comparacao EXATA: o includes() antigo marcava como "sou eu" qualquer
    // remetente cujo LID contivesse os digitos do numero do bot, e a
    // mensagem da pessoa era ignorada como se fosse do proprio bot.
    const itsMe =
      !!m.key?.fromMe ||
      botIds.has(sanitize(m.sender)) ||
      botIds.has(sanitize(resolvedSender));
    const groupAdmin = groupAdmins;

    const isCmd = body.startsWith(prefix);
    const mime = (quoted.msg || m.msg).mimetype || " ";
    const isMedia = /image|video|sticker|audio/.test(mime);
    const budy = typeof m.text == "string" ? m.text : "";
    const args = body.trim().split(/ +/).slice(1);
    const ar = args.map((v) => v.toLowerCase());
    const text = args.join(" ");
    global.suppL = "https://github.com/ydrachofs/Ydrafire";
    const inputCMD = body
      .slice(prefix.length)
      .trim()
      .split(/ +/)
      .shift()
      .toLowerCase();
    const groupName = m.isGroup ? metadata.subject : "";
    const isintegrated = () => isCreator; // compat: dono = Ikaro
    // Reacao e cosmetica: dispara em background para nao atrasar a resposta
    // (antes cada comando esperava a reacao voltar da rede antes de responder).
    function doReact(emoji) {
      Apex.sendMessage(m.from, { react: { text: emoji, key: m.key } }).catch(
        () => {},
      );
      return Promise.resolve();
    }
    const cmdName = response
      .slice(prefix.length)
      .trim()
      .split(/ +/)
      .shift()
      .toLowerCase();
    const icmd = findCommand(commands, cmdName);
    const cmd = icmd || "";
    // Marcacoes vem no contextInfo de qualquer tipo (texto, foto com
    // legenda, temporaria desembrulhada): usa o que o serialize extraiu.
    const mentionByTag =
      m.mentions?.length
        ? m.mentions
        : m.msg?.contextInfo?.mentionedJid || [];

    const timeNow = new Date().toLocaleTimeString();
    const dateNow = new Date().toLocaleDateString();
    const timePrefix = chalk.black(chalk.bgCyan(`[ ${dateNow} - ${timeNow} ]`));

    // In Baileys v7, JIDs can be LIDs (@lid) instead of phone numbers (@s.whatsapp.net)
    const displayJid = (jid) => {
      if (!jid) return "unknown";
      const [local, domain] = jid.split("@");
      if (domain === "lid") return `LID:${local}`;
      return "+" + local.split(":")[0];
    };

    if (m.message && isGroup) {
      console.log(
        `${timePrefix} ` + chalk.black(chalk.bgWhite("[ GROUP ]")) + " " +
        chalk.black(chalk.bgBlueBright(isGroup ? metadata.subject : m.pushName)) + "\n" +
        `${timePrefix} ` + chalk.black(chalk.bgWhite("[ SENDER ]")) + " " +
        chalk.black(chalk.bgBlueBright(m.pushName)) + "\n" +
        `${timePrefix} ` + chalk.black(chalk.bgWhite("[ MESSAGE ]")) + " " +
        chalk.black(chalk.bgBlueBright(body || type))
      );
    }
    if (m.message && !isGroup) {
      console.log(
        `${timePrefix} ` + chalk.black(chalk.bgWhite("[ PRIVATE ]")) + " " +
        chalk.black(chalk.bgRedBright(displayJid(m.from))) + "\n" +
        `${timePrefix} ` + chalk.black(chalk.bgWhite("[ SENDER ]")) + " " +
        chalk.black(chalk.bgRedBright(m.pushName)) + "\n" +
        `${timePrefix} ` + chalk.black(chalk.bgWhite("[ MESSAGE ]")) + " " +
        chalk.black(chalk.bgRedBright(body || type))
      );
    }

    // ----------------------------- System Configuration (Do not modify this part) ---------------------------- //

    const [
      isbannedUser,
      modcheck,
      isBannedGroup,
      isAntilinkOn,
      isAntispamOn,
      isAntibotOn,
      isDmOnlyOn,
      isAntipornOn,
      isGameModeOn,
      isAntigifuOn,
      isPmChatbotOn,
      isGroupChatbotOn,
      botWorkMode,
    ] = await Promise.all([
      checkBan(m.sender),
      checkMod(m.sender),
      checkBanGroup(m.from),
      checkAntilink(m.from),
      m.isGroup ? checkAntispam(m.from) : false,
      m.isGroup ? checkAntibot(m.from) : false,
      m.isGroup ? checkDmOnly(m.from) : false,
      m.isGroup ? checkAntiporn(m.from) : false,
      m.isGroup ? checkGameMode(m.from) : false,
      m.isGroup ? checkAntigifu(m.from) : false,
      checkPmChatbot(),
      checkGroupChatbot(m.from),
      getBotMode(),
    ]);

    if (isCmd || icmd) {
      if (botWorkMode == "private") {
        if (!isCreator && !modcheck) {
          return console.log(`${timePrefix} ` + chalk.black(chalk.bgYellow("[ REJECTED ]")) + " " + chalk.black(chalk.bgYellow(`Private mode — ${m.pushName} (${body})`)));
        }
      }
      if (botWorkMode == "self") {
        if (m.sender != botNumber) {
          return console.log(`${timePrefix} ` + chalk.black(chalk.bgYellow("[ REJECTED ]")) + " " + chalk.black(chalk.bgYellow(`Self mode — ${m.pushName} (${body})`)));
        }
      }
    }

    const infoCommands = ["mods", "modlist", "owner", "owners", "support", "supportgc"];

    if (isCmd || icmd) {
      if (isbannedUser && !isCreator && !modcheck) {
        return; // Silently ignore banned users
      }
    }

    if (isCmd || icmd) {
      if (
        isBannedGroup &&
        budy != `${prefix}unbangc` &&
        budy != `${prefix}unbangroup` &&
        !isCreator && !modcheck && !infoCommands.includes(inputCMD)
      ) {
        return; // Silently ignore in banned groups (except contact/info commands)
      }
    }

// Antibot de grupo (/antibot on): apaga PARA TODOS a mensagem de
    // outro bot (delete como admin do grupo). Deteccao em
    // System/Antibot.js. Regras:
    //  - Sinal FORTE (ID BAE5/3EB0 ou mensagem interativa, que pessoa
    //    no app oficial nao gera): apaga mesmo se o bot rival for
    //    admin do grupo. So dono/mod/proprio bot sao isentos.
    //  - Sinal fraco combinado (menu/prefixo estrangeiro + ID curto):
    //    admins humanos continuam isentos (evita falso positivo).
    //  - Clique em botao/lista (interactiveResponse etc.) e pessoa
    //    usando o menu: nunca apaga.
    //  - Sem bot admin nao da para apagar para todos: avisa 1x/min
    //    no grupo pedindo admin, em vez de falhar em silencio.
    // Fica antes do limiter/"command not found" para o bot rival nao
    // disparar resposta nossa e virar loop bot x bot.
    if (
      isAntibotOn &&
      m.isGroup &&
      !isCreator &&
      !modcheck &&
      !itsMe &&
      !m.key?.fromMe &&
      !INTERACTIVE_RESPONSE_TYPES.has(type)
    ) {
      const verdict = classifyBotMessage({
        id: m.id,
        type,
        text: budy,
        message: m.message,
        senderKey: `${m.from}|${m.sender}`,
      });
      const shouldDelete =
        verdict.isBot && (verdict.strong || !isGroupAdmin);
      if (shouldDelete) {
        if (!isBotAdmin) {
          const warnKey = `${m.from}|sem-admin`;
          if (Date.now() - (antibotWarnedAt.get(warnKey) || 0) > 60_000) {
            antibotWarnedAt.set(warnKey, Date.now());
            await Apex.sendMessage(from, {
              text: `🤖🚫 Detectei mensagem de outro bot, mas preciso ser *admin do grupo* para apagar para todos (antibot ligado).`,
            }).catch(() => {});
          }
          return;
        }
        if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
        global.botDeletedMsgIds.add(m.id);
        setTimeout(() => global.botDeletedMsgIds?.delete(m.id), 300000);
        // Apagar para todos exige a chave EXATA da mensagem original:
        // remoteJid do grupo + participant como veio no key (LID ou PN).
        // Se a 1a tentativa falhar, tenta as outras formas do remetente.
        const participantForms = [
          m.key?.participant,
          m.sender,
          m.key?.participantAlt,
          resolvedSender,
        ].filter((v, i, a) => v && a.indexOf(v) === i);
        let deleted = false;
        for (const participant of participantForms) {
          try {
            await Apex.sendMessage(from, {
              delete: {
                remoteJid: m.key?.remoteJid || m.from,
                fromMe: false,
                id: m.id,
                participant,
              },
            });
            deleted = true;
            break;
          } catch (e) {
            console.error(
              `[ A.P.E.X ] Antibot: delete falhou (${participant}):`,
              e.message,
            );
          }
        }
        console.log(
          `[ A.P.E.X ] Antibot: ${deleted ? "apagou" : "NAO conseguiu apagar"} msg de ${m.sender} (${verdict.reasons.join(",")})`,
        );
        const warnKey = `${m.from}|${m.sender}`;
        if (deleted && Date.now() - (antibotWarnedAt.get(warnKey) || 0) > 60_000) {
          antibotWarnedAt.set(warnKey, Date.now());
          await Apex.sendMessage(
            from,
            {
              text: `🤖🚫 @${m.sender.split("@")[0]}, mensagem de bot apagada para todos (antibot ligado neste grupo).`,
              mentions: [m.sender],
            },
            { quoted: m },
          ).catch(() => {});
        }
        return;
      }
    }

    // /antiporn ligado no grupo: imagem/figurinha/video de todo
    // mundo (adm/mod/dono extra inclusive; so Ikaro e o bot
    // isentos) passa pela IA de visao; so apaga pornografia/
    // nudez explicita com confianca alta. Sem bot admin, sem chave,
    // erro ou duvida = nao apaga nada. Midia so na memoria, nunca
    // em disco; video so pela miniatura (nunca baixa o arquivo).
    // Fica depois do antibot e antes do /dm/limiter/persona, pra
    // midia explicita nao virar figurinha aprendida nem resposta.
    {
      const kind = antipornMediaKind(type, m.msg?.mimetype || "");
      if (
        shouldAnalyzeAntiporn({
          isGroup: m.isGroup,
          antipornOn: isAntipornOn,
          isBotAdmin,
          isPrimaryOwner,
          itsMe: itsMe || !!m.key?.fromMe,
          kind,
          fileLength: m.msg?.fileLength,
        })
      ) {
        const slot = pickVisionSlot(await panelConfig().catch(() => null));
        if (!slot) {
          console.log(`[ A.P.E.X ] Antiporn: ligado em ${m.from} mas sem chave de IA, nao analisou ${kind} de ${m.sender}`);
        } else {
          let buf = null;
          let mediaMime = "image/jpeg";
          if (kind === "video") {
            buf = videoThumbnailBuffer(m.msg);
          } else {
            buf = await m.download().catch(() => null);
            if (buf && buf.length > antipornMaxBytes(kind)) buf = null;
            mediaMime = kind === "sticker" ? "image/webp" : (m.msg?.mimetype || "image/jpeg");
          }
          if (buf?.length) {
            const hash = antipornHash(buf);
            let explicit = antipornCacheGet(hash);
            if (explicit === null) {
              const verdict = await classifyExplicitImage(slot, buf, mediaMime).catch(() => null);
              explicit = isExplicitVerdict(verdict);
              // So cacheia veredito de verdade; erro/sem resposta
              // (verdict null) nao vira "limpo" pra sempre.
              if (verdict) antipornCacheSet(hash, explicit);
              console.log(`[ A.P.E.X ] Antiporn midia ${kind} de ${m.sender} em ${m.from}: veredito=${verdict ? `explicit=${verdict.explicit} conf=${verdict.confidence.toFixed(2)}` : "sem-resposta-IA"} -> ${explicit ? "apagar" : "manter"}`);
            } else {
              console.log(`[ A.P.E.X ] Antiporn midia ${kind} de ${m.sender} em ${m.from}: cache explicit=${explicit} -> ${explicit ? "apagar" : "manter"}`);
            }
            buf = null; // solta a midia da memoria
            if (explicit) {
              if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
              global.botDeletedMsgIds.add(m.id);
              setTimeout(() => global.botDeletedMsgIds?.delete(m.id), 300000);
              const participantForms = [m.key?.participant, m.sender, m.key?.participantAlt, resolvedSender]
                .filter((v, i, a) => v && a.indexOf(v) === i);
              let deleted = false;
              for (const participant of participantForms) {
                try {
                  await Apex.sendMessage(from, { delete: { remoteJid: m.key?.remoteJid || m.from, fromMe: false, id: m.id, participant } });
                  deleted = true; break;
                } catch {}
              }
              console.log(`[ A.P.E.X ] Antiporn: ${deleted ? "apagou" : "NAO conseguiu apagar"} ${kind} explicito de ${m.sender}`);
              if (deleted && Date.now() - (antipornWarnedAt.get(m.from) || 0) > 60_000) {
                antipornWarnedAt.set(m.from, Date.now());
                await Apex.sendMessage(from, {
                  text: `🛡️ Conteúdo impróprio removido (antiporn ligado neste grupo).`,
                }).catch(() => {});
              }
              return;
            }
          } else {
            console.log(`[ A.P.E.X ] Antiporn midia ${kind} de ${m.sender} em ${m.from}: sem buffer/miniatura utilizavel -> manter (nao analisou)`);
          }
        }
      }
    }

    // /antiporn tambem no TEXTO: pre-filtro local de xingamento
    // pesado obvio (apaga direto, mesmo sem chave de IA) e, pro
    // resto, classificacao IA reforcada (palavrão pesado apaga
    // mesmo sem alvo nomeado; interjeicao leve fica). Roda em
    // background pra nao atrasar o bot; teto de 4 analises IA
    // simultaneas pra flood nao virar custo de API (pre-filtro
    // nao conta no teto).
    if (
      shouldAnalyzeAntipornText({
        isGroup: m.isGroup,
        antipornOn: isAntipornOn,
        isBotAdmin,
        isPrimaryOwner,
        itsMe: itsMe || !!m.key?.fromMe,
        isCmd,
        text: budy,
      })
    ) {
      const prefilterHit = heavyProfanityMatch(budy);
      if (prefilterHit || (global.antipornTextInFlight || 0) < 4) {
        if (!prefilterHit) global.antipornTextInFlight = (global.antipornTextInFlight || 0) + 1;
        (async () => {
          try {
            let hate = false;
            if (prefilterHit) {
              hate = true;
              console.log(`[ A.P.E.X ] Antiporn texto de ${m.sender} em ${m.from}: pre-filtro xingamento pesado -> apagar`);
            } else {
              const slot = pickVisionSlot(await panelConfig().catch(() => null));
              if (!slot) {
                console.log(`[ A.P.E.X ] Antiporn texto de ${m.sender} em ${m.from}: sem chave de IA e fora do pre-filtro -> manter (nao analisou)`);
                return;
              }
              const hash = antipornTextHash(budy);
              hate = antipornCacheGet(hash);
              if (hate === null) {
                const verdict = await classifyHateText(slot, budy).catch(() => null);
                hate = isHateVerdict(verdict);
                if (verdict) antipornCacheSet(hash, hate);
                console.log(`[ A.P.E.X ] Antiporn texto de ${m.sender} em ${m.from}: veredito=${verdict ? `hate=${verdict.hate} conf=${verdict.confidence.toFixed(2)}` : "sem-resposta-IA"} -> ${hate ? "apagar" : "manter"}`);
              } else {
                console.log(`[ A.P.E.X ] Antiporn texto de ${m.sender} em ${m.from}: cache hate=${hate} -> ${hate ? "apagar" : "manter"}`);
              }
            }
            if (!hate) return;
            if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
            global.botDeletedMsgIds.add(m.id);
            setTimeout(() => global.botDeletedMsgIds?.delete(m.id), 300000);
            const participantForms = [m.key?.participant, m.sender, m.key?.participantAlt, resolvedSender]
              .filter((v, i, a) => v && a.indexOf(v) === i);
            let deleted = false;
            for (const participant of participantForms) {
              try {
                await Apex.sendMessage(from, { delete: { remoteJid: m.key?.remoteJid || m.from, fromMe: false, id: m.id, participant } });
                deleted = true; break;
              } catch {}
            }
            console.log(`[ A.P.E.X ] Antiporn: ${deleted ? "apagou" : "NAO conseguiu apagar"} texto de odio/xingamento de ${m.sender}`);
            if (deleted && Date.now() - (antipornWarnedAt.get(m.from) || 0) > 60_000) {
              antipornWarnedAt.set(m.from, Date.now());
              await Apex.sendMessage(from, {
                text: `🛡️ Mensagem removida: xingamento/ódio não é permitido aqui (antiporn ligado neste grupo).`,
              }).catch(() => {});
            }
          } catch (e) {
            console.log(`[ A.P.E.X ] Antiporn texto de ${m.sender} em ${m.from}: erro na analise (${e?.message || e}) -> manter`);
          } finally {
            if (!prefilterHit) global.antipornTextInFlight -= 1;
          }
        })();
      }
    }

    // /dm ligado no grupo: comando de membro comum e ignorado em
    // silencio total (sem resposta, sem reacao, sem aviso do limiter),
    // igual comando invalido. Adm do grupo, dono e mod usam normal.
    // Fica depois do antibot (bot rival continua sendo apagado) e
    // antes do limiter (que avisaria e quebraria o silencio).
    if (
      shouldBlockDmOnly({
        isGroup: m.isGroup,
        isCmd,
        dmOnlyOn: isDmOnlyOn,
        isAdmin,
        isCreator,
        modcheck,
        itsMe: itsMe || !!m.key?.fromMe,
      })
    ) {
      return;
    }

    // /antgifu ligado no grupo: FIGURINHA COM SOM (animada) e
    // apagada para todos, inclusive adm/mod/dono extra (so Ikaro
    // e o bot isentos; sem bot admin nao apaga). Figurinha normal
    // e audio normal nao
    // caem. Moderacao: roda mesmo com /game ligado, e a mensagem
    // apagada nao segue pra IA automatica.
    {
      const kind = antigifuKind(type, m.msg?.mimetype || "", m.msg || {});
      if (
        shouldDeleteAntigifu({
          isGroup: m.isGroup,
          antigifuOn: isAntigifuOn,
          isBotAdmin,
          isPrimaryOwner,
          itsMe: itsMe || !!m.key?.fromMe,
          kind,
        })
      ) {
        if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
        global.botDeletedMsgIds.add(m.id);
        setTimeout(() => global.botDeletedMsgIds?.delete(m.id), 300000);
        const participantForms = [m.key?.participant, m.sender, m.key?.participantAlt, resolvedSender]
          .filter((v, i, a) => v && a.indexOf(v) === i);
        let deleted = false;
        for (const participant of participantForms) {
          try {
            await Apex.sendMessage(from, { delete: { remoteJid: m.key?.remoteJid || m.from, fromMe: false, id: m.id, participant } });
            deleted = true; break;
          } catch {}
        }
        console.log(`[ A.P.E.X ] Antigifu: ${deleted ? "apagou" : "NAO conseguiu apagar"} ${kind} de ${m.sender}`);
        if (deleted && Date.now() - (antigifuWarnedAt.get(m.from) || 0) > 60_000) {
          antigifuWarnedAt.set(m.from, Date.now());
          await Apex.sendMessage(from, {
            text: `🚫 Figurinha com som removida (antgifu ligado neste grupo).`,
          }).catch(() => {});
        }
        return;
      }
    }

    // /game ligado no grupo: comando de membro comum e ignorado em
    // silencio total (igual /dm); adm/dono/mod usam tudo, inclusive
    // todas as funcoes de administrador. Excecao: /muse1 (Muse
    // Game) e /info1 ver sao de todo mundo. Conversa normal nao barra.
    if (
      shouldBlockGameMode({
        isGroup: m.isGroup,
        isCmd,
        gameOn: isGameModeOn,
        inputCMD,
        isAdmin,
        isCreator,
        modcheck,
        itsMe: itsMe || !!m.key?.fromMe,
      })
    ) {
      return;
    }
    // /game: o chatbot generico do grupo continua calado pra membro
    // comum; quem atende e a Muse Game pelo slot muse1 (abaixo).
    const gameChatbotBlocked = shouldBlockGameAutoAi({
      isGroup: m.isGroup,
      gameOn: isGameModeOn,
      isAdmin,
      isCreator,
      modcheck,
      itsMe: itsMe || !!m.key?.fromMe,
    });

    // Limiter de comandos: excesso e ignorado em silencio (avisa 1x).
    if (isCmd && !isCreator && !modcheck) {
      const verdict = commandLimiter.hit(`${m.from}|${m.sender}`);
      if (!verdict.allowed) {
        if (verdict.firstExceeded) {
          await m
            .reply(
              `⏳ Calma aí! Muitos comandos seguidos. Espera ${Math.ceil(verdict.retryAfterMs / 1000)}s.`,
            )
            .catch(() => {});
        }
        return;
      }
    }

    if (body == prefix) return;
    if (body.startsWith(prefix) && !icmd) return; // comando invalido: silencio, sem flood

    // Antilink reforcado (System/Antilink.js): normaliza disfarces
    // (homoglifos, zero-width, espacos, [dot], hxxp), pega dominio sem
    // esquema, encurtador, legenda, nome de documento, vCard, botao/
    // nativeFlow com URL e convite nativo de grupo. Admin/dono/mod
    // isentos; convite do proprio grupo e permitido.
    if (isAntilinkOn && m.isGroup && !isAdmin && !isCreator && !modcheck && !isintegrated() && isBotAdmin && !itsMe) {
      let ownInviteCode = "";
      try { ownInviteCode = await Apex.groupInviteCode(from); } catch {}
      const scan = scanMessageForLinks({ text: budy, message: m.message, ownInviteCode });
      if (scan.hasLink && !scan.ownOnly) {
        if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
        global.botDeletedMsgIds.add(m.id);
        setTimeout(() => global.botDeletedMsgIds?.delete(m.id), 300000);
        const participantForms = [m.key?.participant, m.sender, m.key?.participantAlt, resolvedSender]
          .filter((v, i, a) => v && a.indexOf(v) === i);
        let deleted = false;
        for (const participant of participantForms) {
          try {
            await Apex.sendMessage(from, { delete: { remoteJid: m.key?.remoteJid || m.from, fromMe: false, id: m.id, participant } });
            deleted = true; break;
          } catch {}
        }
        console.log(`[ A.P.E.X ] Antilink: ${deleted ? "apagou" : "NAO conseguiu apagar"} link de ${m.sender} (${scan.links.slice(0, 3).join(", ")})`);
        if (deleted) {
          const bvl = `\`\`\`「  Antilink System  」\`\`\`\n\n*⚠️ Link detectado!*\n\n*🚫 @${m.sender.split("@")[0]}, links não são permitidos neste grupo!*\n`;
          await Apex.sendMessage(from, { text: bvl, mentions: [m.sender] }, { quoted: m }).catch(() => {});
        }
        return;
      }
    }

    // Antispam de grupo    // Antispam de grupo (/antispam on): flood apaga a mensagem excedente.
    // Admin/dono/mod sao isentos; sem bot admin nao da para apagar, entao
    // nesse caso nao bloqueia nada (so o limiter de comandos continua).
    if (
      isAntispamOn &&
      m.isGroup &&
      !isAdmin &&
      !isCreator &&
      !modcheck &&
      isBotAdmin
    ) {
      const verdict = floodLimiter.hit(`${m.from}|${m.sender}`);
      if (!verdict.allowed) {
        if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
        global.botDeletedMsgIds.add(m.id);
        setTimeout(() => global.botDeletedMsgIds?.delete(m.id), 300000);
        await Apex.sendMessage(from, {
          delete: {
            remoteJid: m.from,
            fromMe: false,
            id: m.id,
            participant: m.sender,
          },
        }).catch(() => {});
        if (verdict.firstExceeded) {
          await Apex.sendMessage(
            from,
            {
              text: `🚫 @${m.sender.split("@")[0]}, para de floodar! Mensagens em excesso serão apagadas.`,
              mentions: [m.sender],
            },
            { quoted: m },
          ).catch(() => {});
        }
        return;
      }
    }

    const fetchGeminiReply = async (promptText) => {
      const fetchFallback = async (text) => {
        try {
          const url = `https://api-faa.my.id/faa/gemini-ai?text=${encodeURIComponent(text)}`;
          const response = await axios.get(url);
          if (response.data && response.data.status) {
            return response.data.result;
          }
        } catch (e) {
          console.error("Fallback API failed:", e.message);
        }
        return null;
      };

      const geminiKey = global.pickKey(global.geminiAPIKeys);
      let responseText = null;

      if (geminiKey) {
        try {
          const ai = new GoogleGenAI({ apiKey: geminiKey });
          const result = await ai.models.generateContent({
            model: GEMINI_MODEL,
            config: getGeminiConfig(),
            contents: [{ role: "user", parts: [{ text: promptText }] }],
          });
          responseText = result.text;
        } catch (err) {
          console.log(
            "Gemini API rejected, falling back to 3rd party API...\nError:",
            err.message || err,
          );
          responseText = await fetchFallback(promptText);
        }
      } else {
        console.log("No valid Gemini key provided, utilizing fallback API.");
        responseText = await fetchFallback(promptText);
      }
      return typeof responseText === 'string' && responseText.trim() ? responseText.trim() : "Service unavailable at the moment.";
    };

    if (m.isGroup && !isCmd && !icmd) {
      let txtSender = m.quoted ? m.quoted.sender : mentionByTag[0];
      const isBotMentioned =
        (txtSender && botIds.has(sanitize(txtSender))) ||
        mentionByTag.some((j) => botIds.has(sanitize(j)));
      const panelSlots = (await panelConfig().catch(() => ({ slots: {} }))).slots || {};
      const autoSlotOn =
        budy &&
        !itsMe &&
        (Object.values(panelSlots).some(
          (slot) => slot.autoChats?.includes(m.from) && slot.apiKey,
        ) ||
          // /game ligado: a Muse Game (slot muse1) ja atende, o
          // chatbot generico nao responde por cima dela.
          (isGameModeOn && !!panelSlots.muse1?.apiKey));
      if (isGroupChatbotOn == true && isBotMentioned && !autoSlotOn && !gameChatbotBlocked) {
        try {
          await Apex.sendPresenceUpdate('composing', m.from);
          const txtChatbot = await fetchGeminiReply(budy);
          await m.reply(txtChatbot);
        } catch (e) {
          console.error("[ A.P.E.X ] Group chatbot error:", e.message);
        } finally {
          Apex.sendPresenceUpdate('paused', m.from).catch(() => {});
        }
      }
    }

    // Painel Base44: registra a mensagem na inbox que o painel le.
    if (!isCmd && budy && !itsMe) {
      recordInbox({
        id: m.id,
        jid: m.from,
        sender: m.sender,
        pushName: m.pushName || "",
        group: !!m.isGroup,
        text: budy.slice(0, 2000),
      });
    }

    // /muse1 e /muse2 automatico (dono ligou com /muse1 on no chat):
    // responde QUALQUER pessoa do grupo como pessoa, SEM comando, quando
    // falam COM ela — nome/apelido ("opa muse"), marcacao, resposta a
    // mensagem dela, ou continuacao da mesma pessoa logo depois dela
    // responder (2min). Conversa dos outros sem chamar: ignora.
    // No privado ligado, responde tudo. Comando de outro bot (!, .)
    // e comando nosso nao entram. Chamadas simultaneas entram em fila
    // por chat (ninguem e descartado enquanto outra resposta gera).
    // /game ligado no grupo: o slot muse1 vira a Muse Game (Free
    // Fire/guilda, infos do /info1) e atende TODO mundo mesmo sem
    // /muse1 on; o slot muse2 continua calado pra membro comum.
    const isVoiceNote = type === "audioMessage";
    const isStickerMsg = type === "stickerMessage";
    const gameHere = !!(m.isGroup && isGameModeOn);
    if (
      !isCmd &&
      !icmd &&
      (budy || isVoiceNote || isStickerMsg) &&
      !itsMe &&
      !/^[!.#]/.test(budy.trim())
    ) {
      try {
        const cfg = await panelConfig();
        for (const [slotId, slot] of Object.entries(cfg.slots)) {
          const pecfigMode = isStickerMsg && !m.isGroup && isCreator && slot.pecfig;
          const gameSlot = gameHere && slotId === "muse1";
          if (
            shouldBlockGameAutoAi({
              isGroup: m.isGroup,
              gameOn: isGameModeOn,
              slotId,
              isAdmin,
              isCreator,
              modcheck,
              itsMe: itsMe || !!m.key?.fromMe,
            })
          ) continue;
          // No game, a Muse Game ja nasce ligada pelo /game.
          if (!slot.autoChats?.includes(m.from) && !pecfigMode && !gameSlot) continue;
          if (!slot.apiKey) {
            console.log(`[ A.P.E.X ] IA automatica ${slotId}: chat ligado mas sem chave, ignorando ${m.pushName || m.sender}`);
            continue;
          }
          const followKey = `${slotId}:${m.from}:${sanitize(m.sender)}`;
          const quotedSender = m.quoted?.sender ? sanitize(m.quoted.sender) : "";
          const isReplyToBot = !!quotedSender && botIds.has(quotedSender);
          const mentioned = mentionByTag.some((j) => botIds.has(sanitize(j)));
          const byName = isCalledByName(slot, budy, { gameMode: gameSlot });
          const followUp = (autoFollowUp.get(followKey) || 0) > Date.now();
          // Audio: ela ouve quando e privado, resposta a ela ou
          // continuacao da conversa (nao transcreve audio alheio do grupo).
          const called = pecfigMode || (isVoiceNote || isStickerMsg
            ? !m.isGroup || isReplyToBot || followUp
            : !m.isGroup || byName || isReplyToBot || mentioned || followUp);
          if (!called) continue;
          const reason = byName ? "nome" : mentioned ? "marcacao" : isReplyToBot ? "resposta" : followUp ? "continuacao" : "privado";
          console.log(
            `[ A.P.E.X ] IA automatica ${slotId}: ${m.pushName || m.sender} chamou (${reason})${isCreator ? " [dono]" : ""} em ${m.isGroup ? groupName || m.from : "privado"}`,
          );
          await enqueueAuto(m.from, async () => {
            try {
              await Apex.sendPresenceUpdate(isVoiceNote ? "recording" : "composing", m.from).catch(() => {});
              const histKey = `${slotId}:${m.from}`;
              let heard = budy;
              if (isVoiceNote) {
                const buf = await m.download().catch(() => null);
                heard = buf ? await transcribeAudio(slot, buf, m.msg?.mimetype || "audio/ogg") : "";
                if (!heard) return;
                console.log(`[ A.P.E.X ] IA automatica ${slotId}: ouviu audio de ${m.pushName || m.sender}: ${heard.slice(0, 80)}`);
              }
              if (isStickerMsg) {
                // Ela VE a figurinha que mandaram, interpreta e guarda na
                // biblioteca dela sozinha (sem precisar de fig add).
                const buf = await m.download().catch(() => null);
                const seen = buf ? await describeSticker(slot, buf).catch(() => null) : null;
                // No /game ela interpreta, mas nao guarda figurinha
                // do grupo da guilda na biblioteca da persona.
                if (buf && seen?.desc && !gameSlot) {
                  await addSticker(buf, { desc: seen.desc, tags: seen.tags, addedBy: m.sender }).catch(() => {});
                }
                if (pecfigMode) {
                  await Apex.sendMessage(m.from, { react: { text: "🎴", key: m.key } }).catch(() => {});
                  await m.reply(seen?.desc
                    ? `🎴 Classificada e guardada: *${(seen.tags || []).join(", ")}*\n_${seen.desc}_`
                    : "🎴 Recebi, mas não consegui ver essa direito — manda de novo?");
                  return;
                }
                heard = seen?.desc
                  ? `[a pessoa mandou uma figurinha: ${seen.desc}]`
                  : "[a pessoa mandou uma figurinha]";
                console.log(`[ A.P.E.X ] IA automatica ${slotId}: viu figurinha de ${m.pushName || m.sender}: ${heard.slice(0, 80)}`);
              }
              const answer = await askSlot(slot, heard, gameSlot ? "" : cfg.persona, {
                history: slotHistory(histKey),
                senderName: m.pushName || "",
                senderId: m.sender || "",
                isOwner: isCreator,
                slotId,
                chatJid: m.from,
                // No /game: persona Muse Game + infos da guilda
                // DESTE grupo (/info1), sem humor da outra persona.
                ...(gameSlot
                  ? {
                      persona: GAME_PERSONA,
                      guildInfo: await getGuildInfo(m.from).catch(() => ""),
                      groupName: groupName || "",
                      emotions: false,
                    }
                  : {}),
              });
              if (answer) {
                const { text: noFig, sticker } = extractStickerMarker(answer, await listStickers().catch(() => []), m.from);
                const { text: cleanAnswer, wantsAudio } = extractAudioMarker(noFig);
                rememberSlotTurn(histKey, "user", `[${m.pushName || "alguem"}]: ${heard}`);
                rememberPerson(slotId, m.sender, m.pushName, heard, cleanAnswer || answer);
                rememberSlotTurn(histKey, "assistant", (cleanAnswer || answer) + (sticker ? ` [figurinha enviada pelo sistema: ${sticker.desc || sticker.tags.join(", ")}]` : ""));
                autoFollowUp.set(followKey, Date.now() + 120_000);
                // Responde em audio se mandaram audio pra ela ou se ela
                // pediu com [audio]; voz propria da persona.
                let sentVoice = false;
                if ((isVoiceNote || wantsAudio) && cleanAnswer) {
                  if (slot.bypass) await humanWait(Apex, m.from, cleanAnswer, "recording");
                  const voice = await speakPersona(slot, gameSlot ? GAME_PERSONA : personaById(slot.personaId), cleanAnswer).catch(() => null);
                  if (voice?.buffer) {
                    try {
                      await Apex.sendMessage(m.from, { audio: voice.buffer, mimetype: voice.mimetype, ptt: true }, { quoted: m });
                      sentVoice = true;
                      console.log("[ A.P.E.X ] IA automatica muse" + slotId + ": respondeu em audio");
                    } catch (e) {
                      console.error("[ A.P.E.X ] IA automatica: envio de audio falhou:", e.message);
                    }
                  }
                }
                if (slot.bypass && cleanAnswer && !sentVoice) {
                  await humanWait(Apex, m.from, cleanAnswer, "composing");
                }
                if (cleanAnswer && !sentVoice) await m.reply(cleanAnswer);
                noteStickerReply(m.from, sticker && stickerCooldownOk(m.from) ? sticker : null);
                if (sticker) {
                  const buf = await stickerBuffer(sticker).catch(() => null);
                  if (buf) {
                    await new Promise((r) => setTimeout(r, 1200 + Math.random() * 1800));
                    await Apex.sendMessage(m.from, { sticker: buf }).catch(() => {});
                  }
                }
              }
            } catch (e) {
              console.error("[ A.P.E.X ] IA automatica:", e.message);
            } finally {
              Apex.sendPresenceUpdate("paused", m.from).catch(() => {});
            }
          });
          break;
        }
      } catch (e) {
        console.error("[ A.P.E.X ] IA automatica:", e.message);
      }
    }

    if (!m.isGroup && !isCmd && !icmd) {
      const pmAutoOn =
        budy &&
        !itsMe &&
        Object.values((await panelConfig().catch(() => ({ slots: {} }))).slots || {}).some(
          (slot) => slot.autoChats?.includes(m.from) && slot.apiKey,
        );
      if (isPmChatbotOn == true && !pmAutoOn) {
        try {
          await Apex.sendPresenceUpdate('composing', m.from);
          const txtChatbot = await fetchGeminiReply(budy);
          await m.reply(txtChatbot);
        } catch (e) {
          console.error("[ A.P.E.X ] PM chatbot error:", e.message);
        } finally {
          Apex.sendPresenceUpdate('paused', m.from).catch(() => {});
        }
      }
    }

    // ------------------------ Character Configuration (Do not modify this part) ------------------------ //

    const char = "0"; // default one
    let CharacterSelection = "0"; // user selected character

    try {
      const charx = await getChar();
      CharacterSelection = charx;
    } catch (e) {
      CharacterSelection = "0";
    }

    if (CharacterSelection == char) {
      CharacterSelection = "0";
    }

    const idConfig = "charID" + CharacterSelection;
    const charConfig = global[idConfig] || global["charID0"];

    global.botName = charConfig.botName;
    global.botVideo = charConfig.botVideo;
    global.botImage1 = charConfig.botImage1;
    global.botImage2 = charConfig.botImage2;
    global.botImage3 = charConfig.botImage3;
    global.botImage4 = charConfig.botImage4;
    global.botImage5 = charConfig.botImage5;
    global.botImage6 = charConfig.botImage6;

    // ------------------------------------------------------------------------------------------------------- //

    const pad = (s) => (s < 10 ? "0" : "") + s;
    const formatTime = (seconds) => {
      const hours = Math.floor(seconds / (60 * 60));
      const minutes = Math.floor((seconds % (60 * 60)) / 60);
      const secs = Math.floor(seconds % 60);
      return `${pad(hours)}:${pad(minutes)}:${pad(secs)}`;
    };
    const uptime = () => formatTime(process.uptime());

    let upTxt = `〘  ${botName} Personal Edition  〙    ⚡ Uptime: ${uptime()}`;
    setStatusThrottled(Apex, upTxt);

    if (!icmd || typeof cmd.start !== "function") return;
    // Delay aleatorio de 1-2s antes de responder o comando, sem travar
    // o bot: outras mensagens (moderacao etc.) seguem processando.
    Apex.sendPresenceUpdate("composing", m.from).catch(() => {});
    const ctx = {
      name: "A.P.E.X",
      metadata,
      pushName: pushname,
      participants,
      body,
      inputCMD,
      args,
      botNumber,
      botLid,
      isCmd,
      isMedia,
      ar,
      isAdmin,
      groupAdmin,
      text,
      itsMe,
      doReact,
      modcheck,
      isCreator,
      isPrimaryOwner,
      gameModeOn: isGameModeOn,
      quoted,
      isintegrated,
      groupName,
      mentionByTag,
      mentionedJid: mentionByTag,
      mime,
      isBotAdmin,
      prefix,
      db,
      command: cmd.name,
      commands,
      toUpper: function toUpper(query) {
        return query.replace(/^\w/, (c) => c.toUpperCase());
      },
    };
    scheduleReply(async () => {
      try {
        await Promise.race([
          cmd.start(Apex, m, ctx),
          new Promise((_, rej) =>
            setTimeout(() => rej(new Error("tempo esgotado (120s) — API lenta ou fora do ar")), 120000),
          ),
        ]);
      } catch (e) {
        console.error(`[ A.P.E.X ] Comando /${inputCMD} falhou:`, e);
        await m.reply(`❌ Erro no comando /${inputCMD}: ${e.message || e}`).catch(() => {});
      } finally {
        Apex.sendPresenceUpdate("paused", m.from).catch(() => {});
      }
    });
  } catch (e) {
    console.error("[ A.P.E.X ] Erro ao processar mensagem:", e);
  }
};
