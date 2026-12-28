// /muse: ponte com a Muse (assistente do Ikaro). O pedido de foto/video
// entra numa fila persistente; a Muse processa fora do bot, gera a midia
// e o bot entrega no chat onde foi pedido. So dono/mod (geracao custa
// tempo/credito da Muse, nao e comando publico).
import { museQueue, parseMuseRequest } from "../System/MuseBridge.js";

export default {
  name: "muse",
  alias: ["muse", "musevideo", "musefoto", "museimagem"],
  uniquecommands: ["muse", "musevideo", "musefoto"],
  description: "Pede foto/video pra Muse gerar e entregar no chat",
  start: async (Apex, m, { inputCMD, text, doReact, prefix, isCreator, modcheck }) => {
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
