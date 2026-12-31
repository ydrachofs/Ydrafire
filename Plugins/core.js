import fs from "fs";
import axios from "axios";
import path from "path";
import { pathToFileURL } from "url";
import os from "os";
import {
  sendInteractive,
  withTimeout,
  quickReplyButton,
  singleSelectButton,
  buildCategorySections,
  buildCommandSections,
} from "../System/InteractiveMenu.js";
import { makeBaseZip } from "../System/BaseZip.js";
import { filterMenuForGameMode, isGameAdminMenuFile } from "../System/GameMode.js";
import { panelConfig } from "../System/PanelBridge.js";
// Velocidade do /menu: lista de comandos e video em cache na memoria.
// Antes: reimportava todos os plugins e baixava o video da URL a cada /menu.
let menuCache = null; // { formattedCommands, totalCmds, at }
const menuVideoCache = new Map(); // url -> Buffer
async function getMenuVideo(url) {
  if (!url) return null;
  if (menuVideoCache.has(url)) return menuVideoCache.get(url);
  try {
    const res = await axios.get(url, { responseType: "arraybuffer", timeout: 15000 });
    const buf = Buffer.from(res.data);
    if (buf.length) menuVideoCache.set(url, buf);
    return buf.length ? buf : null;
  } catch {
    return null;
  }
}
// Pre-carrega o video padrao em background na subida do bot.
setTimeout(() => { getMenuVideo(global.botVideo).catch(() => {}); }, 3000).unref?.();

// Foto do bot (~2,7MB) lida 1x e cacheada, nao a cada comando.
let botPicCache;
function getBotPic() {
  if (botPicCache !== undefined) return botPicCache;
  try {
    botPicCache = fs.readFileSync("./Assets/apex.jpg");
  } catch {
    botPicCache = null;
  }
  return botPicCache;
}

// Voz da Yuna no menu: audio de abertura com voz clonada (Assets/yuna.ogg,
// decodificado do .b64 pelo start.sh). Cooldown 5min por chat.
let yunaVoiceCache;
const yunaVoiceAt = new Map();
async function sendYunaVoice(Apex, jid) {
  if (Date.now() - (yunaVoiceAt.get(jid) || 0) < 5 * 60_000) return;
  try {
    if (yunaVoiceCache === undefined) {
      try { yunaVoiceCache = fs.readFileSync("./Assets/yuna.ogg"); }
      catch { yunaVoiceCache = Buffer.from(fs.readFileSync("./Assets/yuna.ogg.b64", "utf8"), "base64"); }
    }
    if (!yunaVoiceCache?.length) return;
    yunaVoiceAt.set(jid, Date.now());
    await Apex.sendMessage(jid, { audio: yunaVoiceCache, mimetype: "audio/ogg; codecs=opus", ptt: true });
  } catch (e) {
    console.error("[ A.P.E.X ] Voz da Yuna falhou:", e.message);
  }
}

let mergedCommands = [
  "help",
  "h",
  "menu",
  "menutexto",
  "menucat",
  "sc",
  "support",
  "instagram",
  "supportgc",
  "script",
  "alive",
  "uptime",
  "runtime",
  "ping",
  "status",
  "info",
  "sys",
  "restart",
  "reboot",
  "base",
];

export default {
  name: "systemcommands",
  alias: [...mergedCommands],
  uniquecommands: ["script", "support", "instagram", "help", "alive", "restart", "base"],
  description: "All system commands",
  start: async (
    Apex,
    m,
    {
      pushName,
      prefix,
      inputCMD,
      doReact,
      text,
      args,
      isCreator,
      isintegrated,
      gameModeOn,
    },
  ) => {
    const pic = getBotPic();
    switch (inputCMD) {
      case "alive":
      case "ping":
      case "status":
      case "info":
      case "sys":
      case "runtime":
      case "uptime": {
        await doReact("⚡");
        try {
          // safe() runs fn and returns null instead of throwing
          const safe = (fn) => {
            try {
              return fn() ?? null;
            } catch {
              return null;
            }
          };

          const botUptime = safe(() => {
            const up = process.uptime();
            return `${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m ${Math.floor(up % 60)}s`;
          });
          const sysUptime = safe(() => {
            const up = os.uptime();
            return `${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m`;
          });
          const heap = safe(() => {
            const m = process.memoryUsage();
            return `${(m.heapUsed / 1024 / 1024).toFixed(1)} / ${(m.heapTotal / 1024 / 1024).toFixed(1)} MB`;
          });
          const rss = safe(
            () => `${(process.memoryUsage().rss / 1024 / 1024).toFixed(1)} MB`,
          );
          const ram = safe(
            () =>
              `${((os.totalmem() - os.freemem()) / 1024 / 1024 / 1024).toFixed(2)} / ${(os.totalmem() / 1024 / 1024 / 1024).toFixed(2)} GB`,
          );
          const runtime = safe(() =>
            process.versions.bun
              ? `Bun v${process.versions.bun}`
              : `Node.js ${process.version}`,
          );
          const platform = safe(() => `${os.platform()} (${process.arch})`);
          const env = safe(() => {
            if (process.env.DYNO) return "Heroku";
            if (
              process.env.RAILWAY_PROJECT_ID ||
              process.env.RAILWAY_ENVIRONMENT
            )
              return "Railway";
            if (process.env.RENDER) return "Render";
            if (process.env.KOYEB_APP_NAME || process.env.KOYEB_REGION)
              return "Koyeb";
            if (fs.existsSync("/.dockerenv")) return "Docker";
            if (
              process.env.PM2_HOME !== undefined ||
              process.env.pm_id !== undefined
            )
              return "pm2 (local)";
            return "Local";
          });
          const cpu = safe(() => {
            const c = os.cpus();
            return `${c.length}x ${c[0]?.model?.trim() || "Unknown"}`;
          });
          const load = safe(() => {
            const l = os.loadavg();
            return l[0] > 0
              ? `${l[0].toFixed(2)} / ${l[1].toFixed(2)} / ${l[2].toFixed(2)}`
              : null;
          });
          const pid = safe(() => String(process.pid));
          const ver = safe(() => {
            const v = global.botVersion;
            if (!v) return null;
            return global.updateAvailable
              ? `v${v} *(Update: v${global.latestVersion})*`
              : `v${v} ✓`;
          });

          // L() returns a formatted line or null — nulls are filtered out
          const L = (icon, label, val) =>
            val ? `${icon} *${label} :* ${val}` : null;

          const uptimeLines = [
            L("🔋", "Bot Uptime", botUptime),
            L("🖥️", "System Uptime", sysUptime),
          ].filter(Boolean);
          const memLines = [
            L("📦", "Heap", heap),
            L("🗃️", "RSS", rss),
            L("🧠", "System RAM", ram),
          ].filter(Boolean);
          const sysLines = [
            L("⚙️", "Runtime", runtime),
            L("🌐", "Platform", platform),
            L("🏠", "Environment", env),
            L("🔢", "CPU", cpu),
            L("📊", "Load Avg", load),
            L("🆔", "PID", pid),
          ].filter(Boolean);

          const parts = [
            `⚡ *A.P.E.X — System Status*`,
            `👑 *Creator :* A.P.E.X`,
            ``,
            `👤 *User :* ${pushName}`,
            `🤖 *Bot Status :* Online ✅`,
            ...(ver ? [`🔖 *Version :* ${ver}`] : []),
            ...(uptimeLines.length
              ? [``, `*━━━━━ 🕐 Uptime ━━━━━*`, ...uptimeLines]
              : []),
            ...(memLines.length
              ? [``, `*━━━━━ 💾 Memory ━━━━━*`, ...memLines]
              : []),
            ...(sysLines.length
              ? [``, `*━━━━━ 🔧 System ━━━━━*`, ...sysLines]
              : []),
          ];

          await Apex.sendMessage(
            m.from,
            { image: pic, caption: parts.join("\n") },
            { quoted: m },
          );
        } catch (e) {
          await doReact("❌");
          m.reply(`Error: ${e.message}`);
        }
        break;
      }

      case "script":
      case "sc": {
        // Texto puro: foto de 2,7MB a cada comando = upload lento no movel.
        const t0 = Date.now();
        await doReact("🧣");
        let txt;
        try {
          const { data: repo } = await axios.get(
            "https://api.github.com/repos/ydrachofs/Ydrafire",
            { timeout: 8000 },
          );
          txt = `🧣 *${botName}'s Script* 🧣\n\n*🎀 Total Forks:* ${repo.forks_count}\n*⭐ Total Stars:* ${repo.stargazers_count}\n*📜 License:* ${repo.license?.name || "MIT"}\n*📁 Repo Size:* ${(repo.size / 1024).toFixed(2)} MB\n*📅 Last Updated:* ${repo.updated_at}\n\n*🔗 Repo Link:* ${repo.html_url}\n\n*©️ A.P.E.X- ${new Date().getFullYear()}*`;
        } catch (e) {
          console.error("[ A.P.E.X ] /script GitHub falhou:", e.message);
          txt = `🧣 *${botName}'s Script* 🧣\n\n*🔗 Repo Link:* https://github.com/ydrachofs/Ydrafire\n\n*©️ A.P.E.X- ${new Date().getFullYear()}*`;
        }
        await withTimeout(Apex.sendMessage(m.from, { text: txt }, { quoted: m }), 15000, "script");
        console.log(`[ A.P.E.X ] /script concluido em ${Date.now() - t0}ms`);
        break;
      }

      case "instagram":
      case "insta": {
        await doReact("📸");
        await Apex.sendMessage(m.from, {
          text: "📸 *Instagram da Muse*\n\nSegue lá pra ver os bastidores do bot, da Yuna e dos projetos:\nhttps://www.instagram.com/musebot.apex/\n\n*@musebot.apex* 🧠✨",
        }, { quoted: m });
        break;
      }

      case "support":
      case "supportgc": {
        const t0 = Date.now();
        await doReact("🔰");
        const txt2 = `🔰 *Support Group* 🔰\n\n*${botName}* is an open source project, and we are always happy to help you.\n\n*Link:* ${suppL}\n\n*Note:* Please don't spam in the group, and don't message *Admins directly* without permission. Ask for help inside *Group*.\n\n*Instagram:* https://www.instagram.com/musebot.apex/\n\n*Thanks for using A.P.E.X — by A.P.E.X.*`;
        await withTimeout(Apex.sendMessage(m.from, { text: txt2 }, { quoted: m }), 15000, "support");
        console.log(`[ A.P.E.X ] /support concluido em ${Date.now() - t0}ms`);
        break;
      }

      case "help":
      case "h":
      case "menu":
      case "menutexto":
      case "menucat": {
        const menuT0 = Date.now();
        await doReact("☃️").catch(() => {});
        Apex.sendPresenceUpdate("composing", m.from).catch(() => {});
        async function readUniqueCommands(dirPath) {
          const allCommands = [];

          const files = fs.readdirSync(dirPath);

          for (const file of files) {
            const filePath = path.join(dirPath, file);
            const stat = fs.statSync(filePath);

            if (stat.isDirectory()) {
              const subCommands = await readUniqueCommands(filePath);
              allCommands.push(...subCommands);
            } else if (stat.isFile() && file.endsWith(".js")) {
              try {
                const command = await import(pathToFileURL(filePath).href);
                const cmdDefault = command.default;

                if (cmdDefault && Array.isArray(cmdDefault.uniquecommands)) {
                  // Preferred: explicit uniquecommands list
                  const subArray = [file, ...cmdDefault.uniquecommands];
                  allCommands.push(subArray);
                } else if (
                  cmdDefault &&
                  Array.isArray(cmdDefault.alias) &&
                  cmdDefault.alias.length
                ) {
                  // Fallback: use alias list when uniquecommands not defined
                  const subArray = [file, ...cmdDefault.alias];
                  allCommands.push(subArray);
                }
              } catch (e) {
                // Skip broken plugins silently — don't let one bad import kill -h
              }
            }
          }

          return allCommands;
        }

        const categoryIcons = {
          core: { icon: "🎐", label: "ᴄᴏʀᴇ" },
          moderator: { icon: "🛡️", label: "ᴍᴏᴅᴇʀᴀᴛᴏʀ" },
          group: { icon: "🏮", label: "ɢʀᴏᴜᴘ ᴍᴀɴᴀɢᴇᴍᴇɴᴛ" },
          search: { icon: "🔍", label: "ꜱᴇᴀʀᴄʜ" },
          pictures: { icon: "🖼️", label: "ᴘɪᴄᴛᴜʀᴇꜱ" },
          sticker: { icon: "🎨", label: "ꜱᴛɪᴄᴋᴇʀ" },
          reactions: { icon: "🎭", label: "ʀᴇᴀᴄᴛɪᴏɴꜱ" },
          downloader: { icon: "📥", label: "ᴅᴏᴡɴʟᴏᴀᴅᴇʀ" },
          "youtube-dl": { icon: "🎬", label: "ʏᴏᴜᴛᴜʙᴇ ᴅʟ" },
          tiktokdl: { icon: "🎵", label: "ᴛɪᴋᴛᴏᴋ ᴅʟ" },
          converter: { icon: "🔄", label: "ᴄᴏɴᴠᴇʀᴛᴇʀ" },
          fun: { icon: "🎮", label: "ꜰᴜɴ & ᴍᴇᴅɪᴀ" },
          others: { icon: "✨", label: "ᴏᴛʜᴇʀꜱ" },
          plugin: { icon: "🔌", label: "ᴘʟᴜɢɪɴ" },

          "logo-maker": { icon: "🎨", label: "ʟᴏɢᴏ ᴍᴀᴋᴇʀ" },
          logo: { icon: "🖼️", label: "ʟᴏɢᴏ ꜱᴛʏʟᴇꜱ" },
          systemcommands: { icon: "⚙️", label: "ꜱʏꜱᴛᴇᴍ" },
          revive: { icon: "👁️", label: "ᴠɪᴇᴡ ᴏɴᴄᴇ" },
          tools: { icon: "🧰", label: "ᴛᴏᴏʟꜱ" },
          extras: { icon: "✨", label: "ᴇxᴛʀᴀꜱ" },
          hotwheels: { icon: "🏎️", label: "ʜᴏᴛ ᴡʜᴇᴇʟꜱ" },
          muse: { icon: "🧠", label: "ᴍᴜsᴇ ɪᴀ" },
        };

        function formatCommands(allCommands) {
          let formatted = "";
          for (const [file, ...commands] of allCommands) {
            const name = file.replace(".js", "");
            const meta = categoryIcons[name] || {
              icon: "📌",
              label: name.toUpperCase(),
            };
            const rows = [];
            for (let i = 0; i < commands.length; i += 3) {
              const chunk = commands
                .slice(i, i + 3)
                .map((c) => `${prefix}${c}`)
                .join(", ");
              rows.push(`    ❯  ${chunk}`);
            }
            const cmdLines = rows.join("\n");
            formatted += `╭─❖ *${meta.label}* ❖\n${cmdLines}\n╰──────────────────\n\n`;
          }
          return formatted.trim();
        }

        // Uptime calculation
        const upSec = Math.floor(process.uptime());
        const upH = Math.floor(upSec / 3600);
        const upM = Math.floor((upSec % 3600) / 60);
        const upS = upSec % 60;
        const uptimeStr = `${upH}h ${upM}m ${upS}s`;

        let formattedCommands, totalCmds, allCommands;
        if (menuCache && Date.now() - menuCache.at < 300_000) {
          ({ formattedCommands, totalCmds, allCommands } = menuCache);
        } else {
          const pluginsDir = path.join(process.cwd(), "Plugins");
          allCommands = await readUniqueCommands(pluginsDir);
          totalCmds = allCommands.reduce(
            (acc, arr) => acc + arr.length - 1,
            0,
          );
          formattedCommands = formatCommands(allCommands);
          menuCache = { formattedCommands, totalCmds, allCommands, at: Date.now() };
        }

        // Categorias p/ menu interativo (lista clicavel).
        let categories = (allCommands || []).map(([file, ...commands]) => {
          const name = file.replace(".js", "");
          const meta = categoryIcons[name] || { icon: "📌", label: name.toUpperCase() };
          return { file: name, icon: meta.icon, label: meta.label, commands };
        });

        // /game ligado neste grupo: menu (texto e interativo) so
        // mostra administracao (group + moderator, com /conv e
        // /antgifu); o resto some do menu.
        const gameOn = !!gameModeOn && !!m.isGroup;
        if (gameOn) {
          const visible = filterMenuForGameMode(allCommands || [], true);
          categories = filterMenuForGameMode(categories, true);
          totalCmds = visible.reduce((acc, arr) => acc + arr.length - 1, 0);
          formattedCommands = formatCommands(visible);
        }

        var helpText = [
          `ᴋᴏɴɴɪᴄʜɪᴡᴀ *${pushName}* ꜱᴇɴᴘᴀɪ 👋`,
          `ɪ ᴀᴍ *${botName}*, ᴀ ᴡʜᴀᴛꜱᴀᴘᴘ ʙᴏᴛ`,
          `ᴅᴇᴠᴇʟᴏᴘᴇᴅ ʙʏ *ᴀ.ᴘ.ᴇ.x* 🌸`,
          ``,
          `🎀 *ᴘʀᴇꜰɪx* : \`${prefix}\``,
          `📦 *ᴄᴏᴍᴍᴀɴᴅꜱ* : *${totalCmds}* ᴀᴠᴀɪʟᴀʙʟᴇ`,
          `🕐 *ᴜᴘᴛɪᴍᴇ* : ${uptimeStr}`,
          ``,
          formattedCommands,
          ``,
          `*ꜱᴜᴘᴘᴏʀᴛ ɢʀᴏᴜᴘ:* \`${prefix}support\``,
          `📸 *ɪɴꜱᴛᴀɢʀᴀᴍ:* @musebot.apex (\`${prefix}instagram\`)`,
          ``,
          `ᴘᴏᴡᴇʀᴇᴅ ʙʏ: © *ᴀ.ᴘ.ᴇ.x*`,
        ].join("\n");

        const sendTextMenu = async () => {
          if (bypassOn) {
            // Bypass: texto puro, sem video/gif nem interativo.
            await Apex.sendMessage(m.from, { text: helpText }, { quoted: m });
            return;
          }
          try {
            // So usa video ja em cache: baixar aqui segurava o menu
            // (timeout de 15s + upload). Sem cache, texto na hora e
            // o download acontece em background p/ proxima vez.
            const videoBuf = menuVideoCache.get(botVideo) || null;
            if (!videoBuf) {
              getMenuVideo(botVideo).catch(() => {});
              throw new Error("video do menu ainda nao em cache");
            }
            await withTimeout(
              Apex.sendMessage(
                m.from,
                { video: videoBuf, gifPlayback: true, caption: helpText },
                { quoted: m },
              ),
              Number(process.env.MENU_VIDEO_TIMEOUT_MS) || 8000,
              "menu video",
            );
          } catch (e) {
            console.error("[ A.P.E.X ] Menu com video falhou, enviando texto:", e.message);
            await Apex.sendMessage(m.from, { text: helpText }, { quoted: m });
          }
        };

        // /menutexto, MENU_INTERACTIVE=off ou /by ligado: menu so
        // texto. Botao/lista interativa e assinatura classica de bot
        // que antibot detecta facil — com bypass, nada interativo.
        const bypassOn = Object.values(
          (await panelConfig().catch(() => ({ slots: {} }))).slots || {},
        ).some((slot) => slot.bypass);
        const interactiveOff =
          inputCMD === "menutexto" ||
          bypassOn ||
          String(process.env.MENU_INTERACTIVE || "").toLowerCase() === "off";

        if (inputCMD === "menucat" && gameOn && !isGameAdminMenuFile(args[0])) {
          // Clique antigo em categoria escondida pelo /game.
          await Apex.sendMessage(
            m.from,
            { text: `🎮 Modo game ligado: essa categoria não aparece aqui. Use *${prefix}menu*.` },
            { quoted: m },
          );
          break;
        }

        if (inputCMD === "menucat" && !interactiveOff) {
          // Segundo nivel: comandos da categoria clicada.
          const cat = categories.find(
            (c) => c.file === String(args[0] || "").toLowerCase(),
          );
          if (!cat) {
            await Apex.sendMessage(
              m.from,
              { text: `Categoria nao encontrada. Use *${prefix}menu*.` },
              { quoted: m },
            );
            break;
          }
          try {
            await sendInteractive(Apex, m.from, {
              headerTitle: `${cat.icon} ${cat.label}`,
              headerImage: pic,
              body: [
                `${cat.icon} *${cat.label}*`,
                ``,
                `👋 Ola, *${pushName}*! Toque em *Comandos* e escolha um:`,
                `📦 *${cat.commands.length}* comandos nesta categoria`,
                ``,
                `Comando que precisa de texto/midia pede o resto depois.`,
              ].join("\n"),
              footer: `${botName} • by A.P.E.X`,
              buttons: [
                singleSelectButton(
                  "📂 Comandos",
                  buildCommandSections(cat, prefix),
                ),
                quickReplyButton("↩️ Menu principal", `${prefix}menu`),
              ],
              quoted: m,
            });
          } catch (e) {
            console.error("[ A.P.E.X ] Menu interativo (categoria) falhou, texto:", e.message);
            await Apex.sendMessage(
              m.from,
              {
                text: `${cat.icon} *${cat.label}*\n\n${cat.commands.map((c) => `${prefix}${c}`).join(", ")}`,
              },
              { quoted: m },
            );
          }
          break;
        }

        if (!interactiveOff) {
          // Menu principal interativo: botao "Menu completo" abre a
          // lista de categorias (igual aos outros bots).
          try {
            await sendInteractive(Apex, m.from, {
              headerTitle: `📂 MENU PRINCIPAL`,
              headerImage: pic,
              body: [
                `📂 *MENU PRINCIPAL*`,
                ``,
                `👋 Ola, *${pushName}*!`,
                `🤖 *Bot:* ${botName}`,
                `⌨️ *Prefixo:* ${prefix}`,
                `📦 *Comandos:* ${totalCmds} disponiveis`,
                `🕐 *Uptime:* ${uptimeStr}`,
                `👑 *Criador:* A.P.E.X`,
                `📸 *Instagram:* @musebot.apex`,
                ``,
                `Toque em *Menu completo* para visualizar os comandos.`,
              ].join("\n"),
              footer: `${botName} • by A.P.E.X`,
              buttons: [
                singleSelectButton(
                  "📂 Menu completo",
                  buildCategorySections(categories, prefix),
                ),
                quickReplyButton("⚡ Status", `${prefix}alive`),
                quickReplyButton("🔰 Suporte", `${prefix}support`),
              ],
              quoted: m,
            });
            console.log(
              `[ A.P.E.X ] /${inputCMD} interativo concluido em ${Date.now() - menuT0}ms`,
            );
            await sendYunaVoice(Apex, m.from);
            break;
          } catch (e) {
            console.error("[ A.P.E.X ] Menu interativo falhou, fallback texto/video:", e.message);
          }
        }
        await sendTextMenu();
        await sendYunaVoice(Apex, m.from);
        console.log(
          `[ A.P.E.X ] /${inputCMD} concluido em ${Date.now() - menuT0}ms`,
        );
        break;
      }

      case "base": {
        // So dono: zip do codigo (sem .env/sessao/dados) no WhatsApp.
        if (!isCreator) {
          await doReact("❌");
          return Apex.sendMessage(m.from, { text: "So o *dono* pode usar /base." }, { quoted: m });
        }
        await doReact("📦");
        const baseT0 = Date.now();
        try {
          const { zip, files } = makeBaseZip(process.cwd());
          const stamp = new Date().toISOString().slice(0, 10);
          console.log(`[ A.P.E.X ] /base zip pronto: ${files.length} arquivos, ${(zip.length / 1024).toFixed(0)} KB em ${Date.now() - baseT0}ms, enviando...`);
          await withTimeout(Apex.sendMessage(m.from, {
            document: zip,
            mimetype: "application/zip",
            fileName: `apex-base-${stamp}.zip`,
            caption: `📦 *Base do bot* — ${files.length} arquivos, ${(zip.length / 1024).toFixed(0)} KB\nSem .env, sessao, dados, node_modules nem imagem pesada (.b64).`,
          }, { quoted: m }), Number(process.env.BASE_SEND_TIMEOUT_MS) || 60000, "base");
          console.log(`[ A.P.E.X ] /base enviado em ${Date.now() - baseT0}ms`);
        } catch (e) {
          console.error(`[ A.P.E.X ] /base falhou apos ${Date.now() - baseT0}ms:`, e.message);
          await doReact("❌");
          await Apex.sendMessage(m.from, { text: `Erro ao enviar a base: ${e.message}\nTenta de novo com Wi-Fi; log no terminal mostra onde travou.` }, { quoted: m }).catch(() => {});
        }
        break;
      }

      case "reboot":
      case "restart": {
        if (!isCreator) {
          await doReact("❌");
          return Apex.sendMessage(
            m.from,
            { text: `Only *Owners* can restart the bot !` },
            { quoted: m },
          );
        }
        await doReact("🔄");
        await Apex.sendMessage(
          m.from,
          {
            text: `♻️ *Restarting bot...*\n\nBot will be back online shortly !`,
          },
          { quoted: m },
        );

        setTimeout(async () => {
          const isPm2 =
            process.env.PM2_HOME !== undefined ||
            process.env.pm_id !== undefined;
          if (isPm2) {
            process.exit(0);
          } else {
            const { spawn } = await import("child_process");
            const logPath = path.join(process.cwd(), "apex.log");
            const logFd = fs.openSync(logPath, "a");
            const child = spawn(
              process.execPath,
              [...process.execArgv, ...process.argv.slice(1)],
              {
                detached: true,
                stdio: ["ignore", logFd, logFd],
                env: process.env,
                cwd: process.cwd(),
              },
            );
            child.unref();
            process.exit(0);
          }
        }, 2000);
        break;
      }

      default:
        break;
    }
  },
};
