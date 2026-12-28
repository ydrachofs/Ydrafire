// /muse: ponte com a Muse (assistente do Ikaro). O pedido de foto/video
// entra numa fila persistente; a Muse processa fora do bot, gera a midia
// e o bot entrega no chat onde foi pedido. So dono/mod (geracao custa
// tempo/credito da Muse, nao e comando publico).
import { museQueue, parseMuseRequest } from "../System/MuseBridge.js";
import {
  panelConfig,
  updatePanelConfig,
  askSlot,
  publicSlot,
  normalizeSlot,
  slotHistory,
  rememberSlotTurn,
  GEMINI_DEFAULT_MODEL,
} from "../System/PanelBridge.js";

export default {
  name: "muse",
  alias: ["muse", "musevideo", "musefoto", "museimagem", "muse1", "muse2"],
  uniquecommands: ["muse", "musevideo", "musefoto", "muse1", "muse2"],
  description: "Pede foto/video pra Muse; /muse1 e /muse2 = IA com chave propria",
  start: async (Apex, m, { inputCMD, text, doReact, prefix, isCreator, modcheck }) => {
    // /muse1 e /muse2: IA adicionada pelo Ikaro (chave no painel/.env).
    // Qualquer um pergunta; so dono/mod configura e liga o automatico.
    if (inputCMD === "muse1" || inputCMD === "muse2") {
      const cfg = await panelConfig();
      const slot = cfg.slots[inputCMD];
      const raw = String(text || "").trim();
      const [sub, ...rest] = raw.split(/\s+/);
      const arg = rest.join(" ").trim();
      if (!raw || /^(status|ajuda|help)$/i.test(sub)) {
        const pub = publicSlot(slot);
        return m.reply(
          [
            `🧠 *${slot.name}* (${prefix}${inputCMD})`,
            `Provedor: ${pub.provider} · Modelo: ${pub.model || GEMINI_DEFAULT_MODEL} · Chave: ${pub.hasKey ? pub.keyMask : "❌ sem chave"}`,
            `Automatico neste chat: ${slot.autoChats.includes(m.from) ? "✅ ligado — chama pelo nome (ex.: opa muse), marca ou responde ela" : "desligado"}`,
            "",
            `Perguntar: *${prefix}${inputCMD} sua pergunta*`,
            `Automatico: *${prefix}${inputCMD} on|off* (dono)`,
            `Nome: *${prefix}${inputCMD} nome NovoNome* (dono)`,
            `Provedor/modelo: *${prefix}${inputCMD} provedor openai|gemini|anthropic* · *${prefix}${inputCMD} modelo nome* (dono)`,
            `_Chave de API: coloca no painel Base44 ou AI${inputCMD === "muse1" ? 1 : 2}_API_KEY no .env — nunca manda a chave no grupo._`,
          ].join("\n"),
        );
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
        const answer = await askSlot(slot, raw, cfg.persona, {
          history: slotHistory(histKey),
          senderName: m.pushName || "",
          isOwner: isCreator,
        });
        if (answer) {
          rememberSlotTurn(histKey, "user", `[${m.pushName || "alguem"}]: ${raw}`);
          rememberSlotTurn(histKey, "assistant", answer);
        }
        await m.reply(answer || "🤔 A IA respondeu vazio, tenta de novo.");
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
      if (!active.length) return m.reply("🧠 Fila da Muse vazia, nenhum pedido pendente.");
      const lines = active.map(
        (j, i) =>
          `${i + 1}. ${j.kind === "video" ? "🎬" : "🖼️"} *${j.prompt.slice(0, 60)}* — ${j.status === "processing" ? "gerando…" : "na fila"} (\`${j.id}\`)`,
      );
      return m.reply(`🧠 *Fila da Muse* (${active.length})\n\n${lines.join("\n")}`);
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
