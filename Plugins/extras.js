// Funcoes inspiradas na analise comparativa (agendamento, warn, enquete,
// sorteio) implementadas do zero para a API de plugins do Atlas.
// Nenhum codigo de terceiros foi copiado.
import fs from "fs";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data");
const WARN_FILE = path.join(DATA_DIR, "warns.json");
const MAX_WARN = 3;
const MAX_LEMBRETE_MIN = 24 * 60;

function loadWarns() {
  try {
    return JSON.parse(fs.readFileSync(WARN_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveWarns(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${WARN_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, WARN_FILE);
}

const timers = new Set();

export default {
  name: "extras",
  alias: ["lembrete", "warn", "warns", "unwarn", "enquete", "sorteio", "hora"],
  uniquecommands: ["lembrete", "warn", "enquete", "sorteio", "hora"],
  description: "Lembrete, advertencias, enquete, sorteio e hora",
  start: async (
    Atlas,
    m,
    { inputCMD, text, args, prefix, doReact, isAdmin, isCreator, mentionedJid, participants },
  ) => {
    const reply = (t, extra = {}) =>
      Atlas.sendMessage(m.from, { text: t, ...extra }, { quoted: m });

    switch (inputCMD) {
      case "hora": {
        const agora = new Date().toLocaleString("pt-BR", {
          timeZone: "America/Fortaleza",
        });
        return reply(`🕐 ${agora} (Fortaleza)`);
      }

      case "lembrete": {
        const minutos = Number(args[0]);
        const msg = args.slice(1).join(" ").trim();
        if (!Number.isFinite(minutos) || minutos < 1 || minutos > MAX_LEMBRETE_MIN || !msg) {
          return reply(
            `Uso: ${prefix}lembrete <minutos 1-${MAX_LEMBRETE_MIN}> <texto>`,
          );
        }
        await doReact("⏰");
        await reply(`⏰ Lembrete em ${minutos} min: ${msg}`);
        const t = setTimeout(() => {
          timers.delete(t);
          Atlas.sendMessage(m.from, {
            text: `⏰ Lembrete: ${msg}`,
            mentions: m.sender ? [m.sender] : [],
          }).catch(() => {});
        }, minutos * 60 * 1000);
        if (t.unref) t.unref();
        timers.add(t);
        return;
      }

      case "warn":
      case "unwarn":
      case "warns": {
        if (!m.isGroup) return reply("Só em grupo.");
        const alvo = (mentionedJid && mentionedJid[0]) || null;
        if (inputCMD !== "warns" && !isAdmin && !isCreator) {
          return reply("Só admin do grupo ou o dono.");
        }
        if (!alvo) return reply(`Uso: ${prefix}${inputCMD} @pessoa`);
        const data = loadWarns();
        data[m.from] = data[m.from] || {};
        const atual = data[m.from][alvo] || 0;
        if (inputCMD === "warns") {
          return reply(`⚠️ @${alvo.split("@")[0]} tem ${atual}/${MAX_WARN} advertências.`, {
            mentions: [alvo],
          });
        }
        const novo =
          inputCMD === "warn" ? atual + 1 : Math.max(0, atual - 1);
        data[m.from][alvo] = novo;
        saveWarns(data);
        await doReact("⚠️");
        return reply(
          novo >= MAX_WARN
            ? `🚨 @${alvo.split("@")[0]} atingiu ${novo}/${MAX_WARN} advertências! Admin, decide o destino.`
            : `⚠️ @${alvo.split("@")[0]}: ${novo}/${MAX_WARN} advertências.`,
          { mentions: [alvo] },
        );
      }

      case "enquete": {
        const partes = text.split("|").map((s) => s.trim()).filter(Boolean);
        if (partes.length < 3) {
          return reply(`Uso: ${prefix}enquete Pergunta? | opção1 | opção2`);
        }
        const [pergunta, ...opcoes] = partes;
        return Atlas.sendMessage(m.from, {
          poll: {
            name: pergunta.slice(0, 200),
            values: opcoes.slice(0, 12).map((o) => o.slice(0, 100)),
            selectableCount: 1,
          },
        });
      }

      case "sorteio": {
        if (!m.isGroup || !participants?.length) {
          return reply("Só em grupo com participantes.");
        }
        const ids = participants.map((p) => p.id).filter(Boolean);
        if (!ids.length) return reply("Sem participantes para sortear.");
        const vencedor = ids[Math.floor(Math.random() * ids.length)];
        await doReact("🎲");
        return reply(`🎉 Sorteado: @${vencedor.split("@")[0]}`, {
          mentions: [vencedor],
        });
      }
    }
  },
};
