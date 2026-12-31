// /muse: ponte com a Muse (assistente do Ikaro). O pedido de foto/video
// entra numa fila persistente; a Muse processa fora do bot, gera a midia
// e o bot entrega no chat onde foi pedido. So dono/mod (geracao custa
// tempo/credito da Muse, nao e comando publico).
import {
  museQueue,
  parseMuseRequest,
  quotedAudioInfo,
  saveVoiceCloneAudio,
  formatBytes,
} from "../System/MuseBridge.js";
import {
  panelConfig,
  updatePanelConfig,
  askSlot,
  publicSlot,
  normalizeSlot,
  slotHistory,
  rememberSlotTurn,
  rememberPerson,
  GEMINI_DEFAULT_MODEL,
} from "../System/PanelBridge.js";
import { personaById, resolvePersonaChoice, formatPersonaList, GAME_PERSONA } from "../System/Personas.js";
import { shouldSilenceGameMuse1 } from "../System/GameMode.js";
import { getGuildInfo } from "../System/Database_Core.js";
import { currentEmotions, resetEmotions, formatEmotions, formatEmotionsSummary } from "../System/Emotions.js";
import { listStickers, addSticker, removeSticker, describeSticker, redescribeMissing, extractStickerMarker, stickerBuffer, stickerCooldownOk, slugTag, noteStickerReply } from "../System/Stickers.js";
import { humanWait } from "../System/Bypass.js";
import { extractAudioMarker, speakPersona, clonedVoiceEnabled } from "../System/Voice.js";

export default {
  name: "muse",
  alias: ["muse", "musevideo", "musefoto", "museimagem", "muse1", "muse2", "at", "by", "pecfig", "cl"],
  uniquecommands: ["muse", "musevideo", "musefoto", "muse1", "muse2", "at", "by", "pecfig", "cl"],
  description: "Pede foto/video pra Muse; /muse1 e /muse2 = IA com chave propria e personas; /at liga em todos os grupos, /by bypass antibot, /pecfig classifica figurinhas no privado, /cl manda audio marcado pra Muse clonar a voz",
  start: async (Apex, m, { inputCMD, text, doReact, prefix, isCreator, modcheck, isAdmin, gameModeOn, groupName }) => {
    // /cl: clonar voz. Dono/mod responde (marca) um audio com /cl; o
    // bot baixa, salva em data/voice-clone/ e enfileira pra Muse
    // pegar a amostra depois. Texto apos o comando vira observacao.
    if (inputCMD === "cl") {
      if (!isCreator && !modcheck) return m.reply("🔒 Só o dono usa esse comando.");
      const info = quotedAudioInfo(m.quoted);
      if (!info) {
        await doReact("🎙️");
        return m.reply(
          [
            "🎙️ *Clonar voz* — como usar:",
            "",
            `1. Manda ou encaminha aqui o áudio com a voz (ideal: 30s a 1min, limpo, sem música nem ruído)`,
            `2. Responde *marcando esse áudio* com *${prefix}cl*`,
            "",
            `Eu baixo o arquivo, guardo e mando pra Muse clonar. Pode anotar de quem é: *${prefix}cl voz da Yuna*`,
          ].join("\n"),
        );
      }
      try {
        await doReact("👀");
        const buf = await m.quoted.download().catch(() => null);
        if (!buf?.length)
          return m.reply("❌ Não consegui baixar esse áudio, tenta de novo (se for antigo, encaminha ele de novo antes).");
        const saved = await saveVoiceCloneAudio(buf, { mimetype: info.mimetype });
        const note = String(text || "").trim();
        const { job, position } = await museQueue().enqueue({
          kind: "voice-clone",
          prompt: note,
          chatJid: m.from,
          requester: m.sender,
          pushName: m.pushName,
          filePath: saved.filePath,
          fileName: saved.fileName,
          seconds: info.seconds,
          sizeBytes: saved.sizeBytes,
          mimetype: info.mimetype,
        });
        // Linha que a Muse (vigia do terminal/Colab) usa pra acordar.
        console.log(
          `[MUSE_QUEUE] id=${job.id} kind=voice-clone chat=${job.chatJid} file=${job.filePath} seconds=${job.seconds} bytes=${job.sizeBytes}`,
        );
        await doReact("🎙️");
        return m.reply(
          `🎙️ Áudio recebido e guardado pra clonagem!\n` +
            `⏱️ Duração: *${info.seconds ? `${info.seconds}s` : "não informada"}* · 📦 Tamanho: *${formatBytes(saved.sizeBytes)}*\n` +
            `📁 Arquivo: \`${saved.filePath}\`\n` +
            `🧠 Entrou na fila da Muse (posição *${position}*) — ela pega a amostra e clona a voz.${note ? `\n📝 Obs.: *${note}*` : ""}`,
        );
      } catch (e) {
        await doReact("❌");
        return m.reply(`❌ Não consegui guardar esse áudio: ${e.message}`);
      }
    }
    // /at, /by, /pecfig: atalhos do dono pro /muse1.
    if (inputCMD === "at" || inputCMD === "by" || inputCMD === "pecfig") {
      if (!isCreator && !modcheck) return m.reply("🔒 Só o dono usa esse comando.");
      const arg = String(text || "").trim().toLowerCase();
      if (inputCMD === "at") {
        const groups = await Apex.groupFetchAllParticipating().catch(() => ({}));
        const jids = Object.keys(groups || {});
        let ligou = 0;
        await updatePanelConfig((c) => {
          const s = c.slots.muse1;
          if (arg === "off") {
            s.autoChats = s.autoChats.filter((j) => !j.endsWith("@g.us"));
          } else {
            for (const j of jids) if (!s.autoChats.includes(j)) { s.autoChats.push(j); ligou++; }
          }
        });
        return m.reply(arg === "off"
          ? "🔕 Chatbot desligado em todos os grupos."
          : `✅ Chatbot ligado em *${jids.length} grupo(s)* (${ligou} novo(s))! Ela responde quando chamarem pelo nome, marcarem ou responderem ela. Desligar tudo: *${prefix}at off*`);
      }
      const campo = inputCMD === "by" ? "bypass" : "pecfig";
      let estado = false;
      await updatePanelConfig((c) => {
        const s = c.slots.muse1;
        s[campo] = arg === "off" ? false : arg === "on" ? true : !s[campo];
        estado = s[campo];
      });
      return m.reply(inputCMD === "by"
        ? estado
          ? "🕵️ *Bypass ligado*: ela demora mais pra responder e fica 'digitando…' que nem gente, e o /menu vira só texto (sem botão/lista), pra antibot não detectar. Desligar: */by off*"
          : "🕵️ Bypass desligado: respostas no ritmo normal."
        : estado
          ? "🎴 *Pecfig ligado*: manda as figurinhas aqui no privado do bot, uma por uma ou várias — ela classifica, organiza na biblioteca e reage a cada uma. Desligar: */pecfig off*"
          : "🎴 Pecfig desligado.");
    }
    // /muse1 e /muse2: IA adicionada pelo Ikaro (chave no painel/.env).
    // Qualquer um pergunta; so dono/mod configura e liga o automatico.
    if (inputCMD === "muse1" || inputCMD === "muse2") {
      const cfg = await panelConfig();
      const slot = cfg.slots[inputCMD];
      const raw = String(text || "").trim();
      const [sub, ...rest] = raw.split(/\s+/);
      const arg = rest.join(" ").trim();
      // /game ligado: o /muse1 vira a Muse Game pra TODO mundo
      // (membro comum incluso). Membro so pergunta: subcomando de
      // status/config/persona/figurinha continua bloqueado em
      // silencio, igual o resto dos comandos no game.
      const gameHere = !!(m.isGroup && gameModeOn && inputCMD === "muse1");
      if (shouldSilenceGameMuse1({ gameHere, isAdmin, modcheck, raw })) {
        return;
      }
      if (!raw || /^(status|ajuda|help)$/i.test(sub)) {
        const pub = publicSlot(slot);
        const persona = personaById(slot.personaId);
        const lines = [
          `🧠 *${slot.name}* (${prefix}${inputCMD})`,
          `Provedor: ${pub.provider} · Modelo: ${pub.model || GEMINI_DEFAULT_MODEL} · Chave: ${pub.hasKey ? pub.keyMask : "❌ sem chave"}`,
          `Automatico neste chat: ${slot.autoChats.includes(m.from) ? "✅ ligado — chama pelo nome (ex.: opa muse), marca ou responde ela" : "desligado"}`,
          `Persona: ${persona ? `${persona.emoji} *${persona.name}*` : "padrão"} — lista/trocar: *${prefix}${inputCMD} per*`,
          ...(gameHere
            ? [`🎮 *Modo game ligado aqui:* quem atende é a *Muse Game* (Free Fire/guilda), com as infos do *${prefix}info1* deste grupo.`]
            : []),
          "",
          `Perguntar: *${prefix}${inputCMD} sua pergunta*`,
          `Automatico: *${prefix}${inputCMD} on|off* (dono)`,
          `Personas: *${prefix}${inputCMD} per* lista · *${prefix}${inputCMD} per 1|2|3* escolhe · *per off* padrão · *per reset* zera emoções (dono)`,
          `Figurinhas dela: responde uma figurinha com *${prefix}${inputCMD} fig add* (ela vê e cataloga) · *fig* lista · *fig del tag* apaga (dono)`,
          `Nome: *${prefix}${inputCMD} nome NovoNome* (dono)`,
          `Provedor/modelo: *${prefix}${inputCMD} provedor openai|gemini|anthropic* · *${prefix}${inputCMD} modelo nome* (dono)`,
          `_Chave de API: coloca no painel Base44 ou AI${inputCMD === "muse1" ? 1 : 2}_API_KEY no .env — nunca manda a chave no grupo._`,
        ];
        // Emocoes atuais so pro dono/mod ver (a persona nao cita isso).
        if (isCreator || modcheck) {
          const emo = await currentEmotions(inputCMD, m.from, persona).catch(() => null);
          if (emo) lines.push("", "🎭 *Emoções neste chat (resumo):*", formatEmotionsSummary(emo, persona, inputCMD, prefix));
        }
        return m.reply(lines.join("\n"));
      }
      // /muse1 per: lista de personas; escolher/resetar so dono/mod.
      if (/^(per|persona|personas)$/i.test(sub)) {
        const persona = personaById(slot.personaId);
        if (!arg) {
          const lines = [formatPersonaList(slot.personaId, prefix, inputCMD)];
          if (isCreator || modcheck) {
            const emo = await currentEmotions(inputCMD, m.from, persona).catch(() => null);
            if (emo) lines.push("", "🎭 *Emoções neste chat:*", formatEmotions(emo));
          }
          return m.reply(lines.join("\n"));
        }
        if (!isCreator && !modcheck)
          return m.reply("🔒 Só o dono escolhe a persona.");
        if (/^(reset|zerar)$/i.test(arg)) {
          const emo = await resetEmotions(inputCMD, m.from, persona);
          return m.reply(`✅ Emoções de *${slot.name}* zeradas neste chat.\n\n${formatEmotions(emo)}`);
        }
        const choice = resolvePersonaChoice(arg);
        if (!choice)
          return m.reply(`❔ Não achei essa persona. Vê a lista: *${prefix}${inputCMD} per*`);
        await updatePanelConfig((c) => {
          c.slots[inputCMD].personaId = choice.persona ? choice.persona.id : "";
        });
        return m.reply(
          choice.persona
            ? `✅ ${slot.name} agora é ${choice.persona.emoji} *${choice.persona.name}*!\n${choice.persona.desc}\n_Chama ela normal (opa muse) que o jeito já muda._`
            : `✅ ${slot.name} voltou pra persona padrão.`,
        );
      }
      // /muse1 fig: biblioteca de figurinhas da persona. Dono responde
      // uma figurinha com "fig add [tag]": a IA ve a imagem, descreve e
      // cataloga por situacao; na conversa ela manda no contexto.
      if (/^(fig|figurinha|figurinhas|sticker|stickers)$/i.test(sub)) {
        const [acao, ...resto] = arg.split(/\s+/).filter(Boolean);
        if (!acao || /^(lista|list)$/i.test(acao)) {
          await redescribeMissing(slot).catch(() => 0);
          const figs = await listStickers();
          if (!figs.length)
            return m.reply(`🎴 Nenhuma figurinha ainda. Responde uma figurinha com *${prefix}${inputCMD} fig add* que ela vê, cataloga e passa a mandar no contexto.`);
          return m.reply([`🎴 *Figurinhas dela* (${figs.length})`, "", ...figs.map((s) => `• *${s.tags[0]}* — ${s.desc || s.tags.join(", ")}`)].join("\n"));
        }
        if (!isCreator && !modcheck) return m.reply("🔒 Só o dono mexe nas figurinhas dela.");
        if (/^(add|adicionar|salvar)$/i.test(acao)) {
          if (m.quoted?.type !== "stickerMessage")
            return m.reply(`🎴 Responde *uma figurinha* com *${prefix}${inputCMD} fig add* (pode passar a tag: *fig add risada*).`);
          await doReact("👀");
          const buf = await m.quoted.download().catch(() => null);
          if (!buf?.length) return m.reply("❌ Não consegui baixar essa figurinha, tenta de novo.");
          const manualTag = slugTag(resto.join(" "));
          const seen = manualTag ? null : await describeSticker(slot, buf);
          const { sticker, duplicate } = await addSticker(buf, {
            desc: seen?.desc || (manualTag ? `figurinha de ${manualTag}` : ""),
            tags: manualTag ? [manualTag] : seen?.tags || [],
            addedBy: m.sender,
          });
          return m.reply(
            duplicate
              ? `🎴 Essa já tá na biblioteca: *${sticker.tags[0]}* — ${sticker.desc}`
              : `🎴 Figurinha salva! Ela viu e catalogou como *${sticker.tags.join(", ")}*${sticker.desc ? `\n_${sticker.desc}_` : ""}\nAgora ela manda sozinha quando o contexto combinar.`,
          );
        }
        if (/^(redesc|redescrever|rever)$/i.test(acao)) {
          const n = await redescribeMissing(slot, true).catch(() => 0);
          const figs = await listStickers();
          return m.reply([`🎴 Redescrevi ${n} figurinha(s) vendo de verdade:`, "", ...figs.map((s) => `• *${s.tags[0]}* — ${s.desc || s.tags.join(", ")}`)].join("\n"));
        }
        if (/^(del|apagar|remover)$/i.test(acao)) {
          const gone = await removeSticker(resto.join(" "));
          return m.reply(gone ? `🗑️ Figurinha *${gone.tags[0]}* apagada.` : "❔ Não achei essa figurinha. Vê a lista: *fig*");
        }
        return m.reply(`🎴 Uso: *${prefix}${inputCMD} fig* lista · responde figurinha com *fig add [tag]* · *fig del tag*`);
      }
      if (/^(on|off|nome|provedor|modelo|baseurl)$/i.test(sub)) {
        if (!isCreator && !modcheck)
          return m.reply("🔒 Só o dono configura a IA.");
        await updatePanelConfig((c) => {
          const s = c.slots[inputCMD];
          if (/^on$/i.test(sub) && !s.autoChats.includes(m.from)) s.autoChats.push(m.from);
          if (/^off$/i.test(sub)) s.autoChats = s.autoChats.filter((j) => j !== m.from);
          if (/^nome$/i.test(sub) && arg) s.name = arg.slice(0, 40);
          if (/^provedor$/i.test(sub) && arg) {
            s.provider = arg.toLowerCase();
            Object.assign(s, normalizeSlot(s, inputCMD === "muse1" ? 1 : 2));
          }
          if (/^modelo$/i.test(sub) && arg) {
            s.model = arg;
            Object.assign(s, normalizeSlot(s, inputCMD === "muse1" ? 1 : 2));
          }
          if (/^baseurl$/i.test(sub) && arg) s.baseUrl = arg;
        });
        if (/^on$/i.test(sub))
          return m.reply(
            `✅ ${slot.name} automatica neste chat! Chama pelo nome (ex.: *opa muse*), marca o bot ou responde uma mensagem dela — sem precisar de comando. Conversa dos outros ela ignora. Desligar: *${prefix}${inputCMD} off*`,
          );
        return m.reply(`✅ ${slot.name}: ${sub} ${arg || ""}`.trim());
      }
      try {
        await Apex.sendPresenceUpdate("composing", m.from).catch(() => {});
        const histKey = `${inputCMD}:${m.from}`;
        const answer = await askSlot(slot, raw, gameHere ? "" : cfg.persona, {
          history: slotHistory(histKey),
          senderName: m.pushName || "",
          senderId: m.sender || "",
          isOwner: isCreator,
          slotId: inputCMD,
          chatJid: m.from,
          // No /game: persona Muse Game + infos da guilda deste grupo.
          ...(gameHere
            ? {
                persona: GAME_PERSONA,
                guildInfo: await getGuildInfo(m.from).catch(() => ""),
                groupName: groupName || "",
                emotions: false,
              }
            : {}),
        });
        const { text: noFig, sticker } = extractStickerMarker(answer, await listStickers().catch(() => []), m.from);
        const { text: cleanAnswer, wantsAudio } = extractAudioMarker(noFig);
        if (answer) {
          rememberSlotTurn(histKey, "user", `[${m.pushName || "alguem"}]: ${raw}`);
          rememberPerson(inputCMD, m.sender, m.pushName, raw, cleanAnswer || answer);
          rememberSlotTurn(histKey, "assistant", (cleanAnswer || answer) + (sticker ? ` [figurinha enviada pelo sistema: ${sticker.desc || sticker.tags.join(", ")}]` : ""));
        }
        let sentVoice = false;
        if (wantsAudio && cleanAnswer) {
          if (slot.bypass) await humanWait(Apex, m.from, cleanAnswer, "recording");
          const voice = await speakPersona(slot, gameHere ? GAME_PERSONA : personaById(slot.personaId), cleanAnswer).catch(() => null);
          if (voice?.buffer) {
            try {
              await Apex.sendMessage(m.from, { audio: voice.buffer, mimetype: voice.mimetype, ptt: true }, { quoted: m });
              sentVoice = true;
            } catch (e) { console.error("[ A.P.E.X ] /muse manual: envio de audio falhou:", e.message); }
          }
        }
        if (!sentVoice && cleanAnswer) {
          if (slot.bypass) await humanWait(Apex, m.from, cleanAnswer, "composing");
          await m.reply(cleanAnswer);
        } else if (!sentVoice && !sticker) {
          await m.reply("🤔 A IA respondeu vazio, tenta de novo.");
        }
        noteStickerReply(m.from, sticker && stickerCooldownOk(m.from) ? sticker : null);
        if (sticker) {
          const buf = await stickerBuffer(sticker).catch(() => null);
          if (buf) {
            await new Promise((r) => setTimeout(r, 1200 + Math.random() * 1800));
            await Apex.sendMessage(m.from, { sticker: buf }).catch(() => {});
          }
        }
      } catch (e) {
        await m.reply(`❌ ${slot.name}: ${e.message}`);
      } finally {
        Apex.sendPresenceUpdate("paused", m.from).catch(() => {});
      }
      return;
    }

    if (!isCreator && !modcheck) {
      await doReact("🔒");
      return m.reply("🔒 O /muse é só do dono do bot.");
    }

    if (inputCMD === "muse" && /^(status|fila)$/i.test(String(text || "").trim())) {
      const jobs = await museQueue().list();
      const active = jobs.filter(
        (j) => j.status === "pending" || j.status === "processing",
      );
      const vozYuna = clonedVoiceEnabled({ id: "anime-obcecada" })
        ? "🎙️ Voz clonada da Yuna: *ligada* (XTTS local, fallback automático)"
        : "🎙️ Voz clonada da Yuna: *desligada* (sem XTTS_URL; voz Gemini/Google)";
      if (!active.length) return m.reply(`🧠 Fila da Muse vazia, nenhum pedido pendente.\n${vozYuna}`);
      const lines = active.map(
        (j, i) =>
          `${i + 1}. ${j.kind === "video" ? "🎬" : j.kind === "voice-clone" ? "🎙️" : "🖼️"} *${(j.prompt || j.fileName || "").slice(0, 60)}*${j.kind === "voice-clone" && j.seconds ? ` (${j.seconds}s)` : ""} — ${j.status === "processing" ? "processando…" : "na fila"} (\`${j.id}\`)`,
      );
      return m.reply(`🧠 *Fila da Muse* (${active.length})\n${vozYuna}\n\n${lines.join("\n")}`);
    }

    const { kind, prompt } = parseMuseRequest(inputCMD, text);
    if (!prompt) {
      await doReact("❔");
      return m.reply(
        [
          "🧠 *Ponte com a Muse* — ela gera e entrega aqui no chat:",
          "",
          `🖼️ Foto: *${prefix}muse foto um dragao roxo voando*`,
          `🎬 Vídeo: *${prefix}muse video um dragao roxo voando*`,
          `📋 Fila: *${prefix}muse status*`,
          "",
          "_Sem foto/vídeo na frente, o padrão é foto._",
        ].join("\n"),
      );
    }

    try {
      const { job, position } = await museQueue().enqueue({
        kind,
        prompt,
        chatJid: m.from,
        requester: m.sender,
        pushName: m.pushName,
      });
      // Linha que a Muse (vigia do terminal/Colab) usa pra acordar.
      console.log(
        `[MUSE_QUEUE] id=${job.id} kind=${job.kind} chat=${job.chatJid} prompt=${JSON.stringify(job.prompt)}`,
      );
      await doReact(kind === "video" ? "🎬" : "🎨");
      await m.reply(
        `🧠 Pedido enviado pra Muse! ${kind === "video" ? "🎬 Vídeo" : "🖼️ Foto"}: *${prompt}*\n` +
          `Posição na fila: *${position}* — ela gera e entrega aqui mesmo, pode demorar um pouco.`,
      );
    } catch (e) {
      await doReact("❌");
      await m.reply(`❌ Não entrou na fila: ${e.message}`);
    }
  },
};
