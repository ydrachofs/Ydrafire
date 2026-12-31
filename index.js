import "./Configurations.js";
import { ffmpegPath } from "./System/Ffmpeg.js";
if (ffmpegPath()) process.env.FFMPEG_PATH = ffmpegPath();
import {
  makeWASocket,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadContentFromMessage,
  downloadMediaMessage,
  jidDecode,
  makeCacheableSignalKeyStore,
  Browsers,
} from "@whiskeysockets/baileys";
import LocalAuth from "./System/LocalAuth.js";
import fs from "fs";
import figlet from "figlet";
import { join } from "path";
import got from "got";
import pino from "pino";
import path from "path";
import { fileTypeFromBuffer } from "file-type";
import { Boom } from "@hapi/boom";
import { serialize, WAConnection } from "./System/whatsapp.js";
import { extractViewOnceMedia } from "./System/ViewOnce.js";
import {
  chooseCachedMessage,
  rememberViewOnceBuffer,
} from "./System/MessageCache.js";
import { warmMenuHeader } from "./System/InteractiveMenu.js";
import { startCloudSync } from "./System/CloudSync.js";
startCloudSync();
import { enforceAllInfinito, handleGroupsUpdate } from "./System/Infinito.js";
import { smsg, getBuffer, getSizeMedia } from "./System/Function2.js";
import { fileURLToPath } from "url";
import { dirname } from "path";
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

fs.writeFileSync(path.join(__dirname, "apex.pid"), process.pid.toString());

// Map of noise prefixes → clean replacement line printed to stdout once per event
const _BAILEYS_NOISE_MAP = {
  "Failed to decrypt message with any known session":
    "[ A.P.E.X ] Signal: failed to decrypt (session key mismatch — skipped)",
  "Session error:": "[ A.P.E.X ] Signal: session error (Bad MAC — skipped)",
  "Closing open session in favor of incoming prekey bundle":
    "[ A.P.E.X ] Signal: rotating session (new prekey bundle received)",
  "Closing session:": null, // suppress entirely — too verbose (raw key dump)
  "Opening session:": null,
};

const _matchNoise = (str) => {
  for (const [prefix, replacement] of Object.entries(_BAILEYS_NOISE_MAP)) {
    if (str.startsWith(prefix)) return { matched: true, replacement };
  }
  return { matched: false };
};

// Patch console.log (stdout)
const _origLog = console.log;
console.log = (...args) => {
  const first = String(args[0] ?? "");
  const { matched, replacement } = _matchNoise(first);
  if (matched) {
    if (replacement) _origLog(replacement);
    return;
  }
  _origLog(...args);
};

// Patch console.error (stderr) — libsignal uses this path
const _origErr = console.error;
console.error = (...args) => {
  const first = String(args[0] ?? "");
  const { matched, replacement } = _matchNoise(first);
  if (matched) {
    if (replacement) _origLog(replacement); // route clean msg to stdout
    return;
  }
  _origErr(...args);
};

// Patch console.info — libsignal uses console.info("Closing session:", session)
const _origInfo = console.info;
console.info = (...args) => {
  const first = String(args[0] ?? "");
  const { matched, replacement } = _matchNoise(first);
  if (matched) {
    if (replacement) _origLog(replacement);
    return;
  }
  _origInfo(...args);
};

// Patch process.stderr.write — final fallback used by some internal Node streams
const _origStderrWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = (chunk, ...rest) => {
  const str = typeof chunk === "string" ? chunk : chunk.toString();
  const { matched, replacement } = _matchNoise(str.trimStart());
  if (matched) {
    if (replacement) _origLog(replacement);
    return true;
  }
  return _origStderrWrite(chunk, ...rest);
};

import express from "express";
const app = express();
const PORT = global.port;
import welcomeLeft from "./System/Welcome.js";
import { readcommands, commands } from "./System/ReadCommands.js";
import core from "./Core.js";
commands.prefix = global.prefa;
import qrcode from "qrcode";
import qrcodeTerminal from "qrcode-terminal";
import { renderMiniQr } from "./System/QrConsole.js";
import {
  getPluginURLs,
  checkAntidelete,
  checkMod,
} from "./System/Database_Core.js";
import chalk from "chalk";

app.use(express.json({ limit: "16mb" }));
// Painel Base44 (outra origem): CORS liberado, quem protege e o token.
app.use((req,res,next)=>{res.setHeader("Access-Control-Allow-Origin","*");res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization, X-API-Key, x-muse-token, x-owner-key");res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");if(req.method==="OPTIONS")return res.sendStatus(204);next();});

global.lidToJidMap = new Map();

const MESSAGE_CACHE_TTL_MS =
  Math.max(
    30,
    parseInt(process.env.MESSAGE_CACHE_TTL_MINUTES || "360", 10) || 360,
  ) *
  60 *
  1000;
const MESSAGE_CACHE_MAX_PER_CHAT = Math.max(
  50,
  parseInt(process.env.MESSAGE_CACHE_MAX_PER_CHAT || "500", 10) || 500,
);

const store = {
  contacts: {},
  messages: {},
  messageTimes: {},
  messageQueue: {},
  pruneMessages(now = Date.now()) {
    for (const [jid, queue] of Object.entries(store.messageQueue)) {
      const messages = store.messages[jid];
      const messageTimes = store.messageTimes[jid];
      if (!messages || !messageTimes) {
        delete store.messageQueue[jid];
        delete store.messages[jid];
        delete store.messageTimes[jid];
        continue;
      }

      while (
        queue.length > 0 &&
        (queue.length > MESSAGE_CACHE_MAX_PER_CHAT ||
          now - queue[0].cachedAt > MESSAGE_CACHE_TTL_MS)
      ) {
        const oldest = queue.shift();
        if (messageTimes[oldest.id] === oldest.cachedAt) {
          delete messages[oldest.id];
          delete messageTimes[oldest.id];
        }
      }

      if (queue.length === 0) {
        delete store.messageQueue[jid];
        delete store.messages[jid];
        delete store.messageTimes[jid];
      }
    }
  },
  bind(ev) {
    let _lidLogTimer = null;
    ev.on("contacts.upsert", (contacts) => {
      for (const contact of contacts) {
        store.contacts[contact.id] = contact;
        const phoneJid = contact.id?.endsWith("@s.whatsapp.net")
          ? contact.id
          : null;
        const lidJid = contact.id?.endsWith("@lid")
          ? contact.id
          : contact.lid?.endsWith("@lid")
            ? contact.lid
            : null;
        if (phoneJid && lidJid) {
          global.lidToJidMap.set(lidJid, phoneJid);
          global.lidToJidMap.set(phoneJid, lidJid);
        }
      }
      // Debounce: print one summary line after the batch settles
      clearTimeout(_lidLogTimer);
      _lidLogTimer = setTimeout(() => {
        if (global.lidToJidMap.size > 0)
          _origLog(
            `[ A.P.E.X ] LID map ready: ${global.lidToJidMap.size / 2} contact(s) mapped`,
          );
      }, 300);
    });
    ev.on("contacts.update", (updates) => {
      for (const update of updates) {
        if (store.contacts[update.id])
          Object.assign(store.contacts[update.id], update);
        else store.contacts[update.id] = update;
        const phoneJid = update.id?.endsWith("@s.whatsapp.net")
          ? update.id
          : store.contacts[update.id]?.id?.endsWith("@s.whatsapp.net")
            ? store.contacts[update.id].id
            : null;
        const lidJid = update.lid?.endsWith("@lid")
          ? update.lid
          : update.id?.endsWith("@lid")
            ? update.id
            : null;
        if (phoneJid && lidJid) {
          global.lidToJidMap.set(lidJid, phoneJid);
          global.lidToJidMap.set(phoneJid, lidJid);
        }
      }
    });
    ev.on("messages.upsert", ({ messages }) => {
      for (const msg of messages) {
        if (!msg.key?.remoteJid || !msg.key?.id) continue;
        const jid = msg.key.remoteJid;
        const cachedAt = Date.now();
        if (!store.messages[jid]) store.messages[jid] = {};
        if (!store.messageTimes[jid]) store.messageTimes[jid] = {};
        if (!store.messageQueue[jid]) store.messageQueue[jid] = [];
        // Nunca deixar stub (decrypt falhou) ou protocolMessage (revoke)
        // sobrescrever a mensagem com conteudo: era isso que matava o
        // /revive e o antidelete (cache existia, mas sem proto).
        const chosen = chooseCachedMessage(
          store.messages[jid][msg.key.id],
          msg,
        );
        if (chosen !== msg) continue;
        store.messages[jid][msg.key.id] = msg;
        store.messageTimes[jid][msg.key.id] = cachedAt;
        store.messageQueue[jid].push({ id: msg.key.id, cachedAt });

        while (store.messageQueue[jid].length > MESSAGE_CACHE_MAX_PER_CHAT) {
          const oldest = store.messageQueue[jid].shift();
          if (store.messageTimes[jid][oldest.id] === oldest.cachedAt) {
            delete store.messages[jid][oldest.id];
            delete store.messageTimes[jid][oldest.id];
          }
        }
      }
    });
  },
  loadMessage: async (jid, id) => store.messages[jid]?.[id],
};

// A.P.E.X Server configuration
let QR_GENERATE = "invalid";
let status = "initializing";
let ApexSocket = null; // module-level reference for pairing API
let clearAuthState = null;
let startPromise = null;
let restartTimer = null;
let pendingClearAuth = false;
let reconnectAttempt = 0;
let activeSocketGeneration = 0;
let socketGeneration = 0;
let socketStartedAt = 0;
let lastConnectionUpdateAt = Date.now();
let healthProbeFailures = 0;
let healthProbeRunning = false;
let stableConnectionTimer = null;
let shuttingDown = false;

const KEEP_ALIVE_INTERVAL_MS = 25_000;
const WATCHDOG_INTERVAL_MS =
  Math.max(
    30,
    Math.min(
      600,
      parseInt(process.env.WATCHDOG_INTERVAL_SECONDS || "60", 10) || 60,
    ),
  ) * 1000;
const HEALTH_QUERY_TIMEOUT_MS = 15_000;
const HEALTH_FAILURE_THRESHOLD = 2;
const CONNECT_STALL_TIMEOUT_MS = 180_000;
const SOCKET_CLOSE_TIMEOUT_MS = 5_000;
const RECONNECT_BASE_DELAY_MS = 3_000;
const RECONNECT_MAX_DELAY_MS = 60_000;
const STABLE_CONNECTION_MS = 300_000;

const isCurrentSocket = (socket, generation) =>
  ApexSocket === socket && activeSocketGeneration === generation;

const clearStableConnectionTimer = () => {
  if (stableConnectionTimer) {
    clearTimeout(stableConnectionTimer);
    stableConnectionTimer = null;
  }
};

const markConnectionStableLater = (socket, generation) => {
  clearStableConnectionTimer();
  stableConnectionTimer = setTimeout(() => {
    if (isCurrentSocket(socket, generation) && status === "open") {
      reconnectAttempt = 0;
      console.log(chalk.green(`[ A.P.E.X ] Connection stable - backoff reset`));
    }
  }, STABLE_CONNECTION_MS);
  stableConnectionTimer.unref?.();
};

const closeActiveSocket = async (reason) => {
  const socket = ApexSocket;
  if (!socket) return;

  ApexSocket = null;
  activeSocketGeneration = 0;
  socketStartedAt = 0;
  healthProbeFailures = 0;
  clearStableConnectionTimer();

  try {
    const endPromise = socket.end(
      new Boom(reason, {
        statusCode: DisconnectReason.connectionClosed,
      }),
    );
    const closedCleanly = await Promise.race([
      endPromise.then(() => true),
      new Promise((resolve) =>
        setTimeout(() => resolve(false), SOCKET_CLOSE_TIMEOUT_MS),
      ),
    ]);

    if (!closedCleanly) {
      console.log(
        chalk.yellow(
          `[ A.P.E.X ] Socket close timed out - forcing WebSocket termination`,
        ),
      );
      socket.ws?.socket?.terminate?.();
      await Promise.race([
        endPromise,
        new Promise((resolve) => setTimeout(resolve, 1_000)),
      ]);
    }
  } catch (err) {
    console.error(
      chalk.redBright(`[ A.P.E.X ] Socket cleanup error: ${err.message}`),
    );
  }
};

const getReconnectDelay = (immediate) => {
  if (immediate && reconnectAttempt === 1) return 250;
  const exponentialDelay = Math.min(
    RECONNECT_MAX_DELAY_MS,
    RECONNECT_BASE_DELAY_MS * 2 ** Math.max(0, reconnectAttempt - 1),
  );
  const jitter = Math.floor(exponentialDelay * 0.2 * Math.random());
  return exponentialDelay + jitter;
};

const scheduleReconnect = (
  reason,
  { clearAuth = false, immediate = false } = {},
) => {
  if (shuttingDown) return;

  pendingClearAuth = pendingClearAuth || clearAuth;
  if (restartTimer) {
    console.log(
      chalk.gray(`[ A.P.E.X ] Reconnect already scheduled - ${reason}`),
    );
    return;
  }

  reconnectAttempt += 1;
  const delay = getReconnectDelay(immediate);
  status = "reconnecting";
  QR_GENERATE = "invalid";

  console.log(
    chalk.yellow(
      `[ A.P.E.X ] Reconnect scheduled in ${(delay / 1000).toFixed(1)}s ` +
        `(attempt ${reconnectAttempt}) - ${reason}`,
    ),
  );

  restartTimer = setTimeout(async () => {
    restartTimer = null;
    const shouldClearAuth = pendingClearAuth;
    pendingClearAuth = false;

    try {
      await closeActiveSocket(`Reconnecting: ${reason}`);
      if (shouldClearAuth && clearAuthState) {
        await clearAuthState();
      }

      const inFlightStart = startPromise;
      if (inFlightStart) {
        await inFlightStart;
      }
      await startApex(`reconnect: ${reason}`);
    } catch (err) {
      console.error(
        chalk.redBright(`[ A.P.E.X ] Reconnect cycle failed: ${err.message}`),
      );
      scheduleReconnect(`reconnect cycle failed: ${err.message}`, {
        clearAuth: shouldClearAuth,
      });
    }
  }, delay);
};

async function startApex(trigger = "initial") {
  if (shuttingDown) return null;
  if (startPromise) return startPromise;
  if (ApexSocket?.ws?.isOpen && status === "open") return ApexSocket;

  status = "connecting";
  lastConnectionUpdateAt = Date.now();

  startPromise = connectApex(trigger)
    .catch((err) => {
      console.error(
        chalk.redBright(`[ A.P.E.X ] Connection startup failed: ${err.message}`),
      );
      scheduleReconnect(`startup failed: ${err.message}`);
      return null;
    })
    .finally(() => {
      startPromise = null;
    });

  return startPromise;
}

const connectApex = async (trigger) => {
  console.log(chalk.cyan(`[ A.P.E.X ] Starting connection (${trigger})...`));
  // ── Silently wipe the Cache folder on every boot / restart ──────────────
  try {
    const cacheDir = path.join(__dirname, "System", "Cache");
    if (fs.existsSync(cacheDir)) {
      for (const entry of fs.readdirSync(cacheDir)) {
        if (entry === ".gitkeep") continue; // preserve git tracker
        const entryPath = path.join(cacheDir, entry);
        fs.rmSync(entryPath, { recursive: true, force: true });
      }
    }
  } catch (_) {
    // intentionally silent
  }
  // ────────────────────────────────────────────────────────────────────────

  const { state, saveCreds, clearState } = await new LocalAuth(sessionId).init();
  clearAuthState = clearState;
  console.log(
    figlet.textSync("APEX", {
      font: "Standard",
      horizontalLayout: "default",
      vertivalLayout: "default",
      width: 70,
      whitespaceBreak: true,
    }),
  );

  // Version info + update check
  const pkg = JSON.parse(fs.readFileSync("./package.json", "utf8"));
  global.botVersion = pkg.version;
  global.latestVersion = pkg.version;
  global.updateAvailable = false;

  console.log(
    chalk.cyan(
      `[ A.P.E.X ] v${global.botVersion}  |  Node.js ${process.version}  |  ${process.platform}/${process.arch}  |  Prefixo: ${global.prefa} (ex.: ${global.prefa}menu)`,
    ),
  );

  try {
    const remote = await got(
      "https://raw.githubusercontent.com/ydrachofs/Ydrafire/main/package.json",
    ).json();
    global.latestVersion = remote.version;
    if (remote.version !== pkg.version) {
      global.updateAvailable = true;
      console.log(
        chalk.yellow(
          `[ A.P.E.X ] Update available: v${pkg.version} → v${remote.version}  |  git pull && npm install`,
        ),
      );
    } else {
      console.log(chalk.green(`[ A.P.E.X ] Up to date ✓`));
    }
  } catch {
    console.log(
      chalk.gray(`[ A.P.E.X ] Update check skipped (network unavailable)`),
    );
  }
  console.log("");

  await installPlugin();

  const { version, isLatest } = await fetchLatestBaileysVersion();

  const generation = ++socketGeneration;
  // Cache de retry (decrypt falhou -> WhatsApp pede reenvio): sem ele e
  // sem getMessage, a mensagem recuperada nunca volta e some em silencio.
  const msgRetryCounterCache = {
    _m: new Map(),
    get: (k) => msgRetryCounterCache._m.get(k),
    set: (k, v) => msgRetryCounterCache._m.set(k, v),
    del: (k) => msgRetryCounterCache._m.delete(k),
  };
  // Plataforma Android (nao Chrome/Ubuntu): o servidor do WhatsApp
  // redige visualizacao unica pra companion que nao controla screenshot
  // (web/desktop) — a mensagem chega como stub sem conteudo e o /revive
  // nunca tem o que baixar, mesmo com decrypt/cache certos. Anunciando
  // ANDROID_PHONE no registro, a view-once chega completa.
  // IMPORTANTE: platformType so e gravado no pareamento. Sessao antiga
  // (registrada como Chrome) continua redigida ate apagar
  // System/session/ e escanear o QR de novo.
  // Escape hatch: WA_PLATFORM=chrome volta pro comportamento antigo.
  const useAndroidPlatform = process.env.WA_PLATFORM !== "chrome";
  const platformMarker = path.join(
    __dirname,
    "System",
    "session",
    String(sessionId),
    ".apex-platform",
  );
  if (useAndroidPlatform && state.creds?.registered) {
    let marker = "";
    try {
      marker = fs.readFileSync(platformMarker, "utf8").trim();
    } catch {}
    if (marker !== "android")
      console.log(
        chalk.yellow(
          "[ A.P.E.X ] AVISO: sessao antiga pode ter sido registrada como Chrome; " +
            "visualizacao unica pode vir redigida (stub). Pra corrigir: pare o bot, " +
            "apague System/session/ e escaneie o QR de novo (pareamento Android).",
        ),
      );
  }
  const Apex = makeWASocket({
    logger: pino({ level: "silent" }),
    browser: useAndroidPlatform
      ? Browsers.android("A.P.E.X")
      : ["Ubuntu", "Chrome", "20.0.04"],
    auth: {
      creds: state.creds,
      // Cache de chaves Signal: evita write-then-read race que faz a
      // sessao recem-criada parecer "missing" e a mensagem nao decryptar.
      keys:
        typeof makeCacheableSignalKeyStore === "function"
          ? makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }))
          : state.keys,
    },
    version,
    syncFullHistory: false,
    msgRetryCounterCache,
    // Retry de decrypt: devolve a mensagem original do cache local.
    getMessage: async (key) => {
      const cached = store.messages[key?.remoteJid]?.[key?.id];
      return cached?.message || undefined;
    },
    // Send a WebSocket ping every 25 s so the server never silently drops
    // an idle connection. If the pong does not come back Baileys fires the
    // normal "connection.update" → "close" event, which restarts the bot.
    keepAliveIntervalMs: KEEP_ALIVE_INTERVAL_MS,
  });

  ApexSocket = Apex; // expose for pairing API
  activeSocketGeneration = generation;
  socketStartedAt = Date.now();
  lastConnectionUpdateAt = socketStartedAt;
  healthProbeFailures = 0;

  store.bind(Apex.ev);

  Apex.public = true;

  async function installPlugin() {
    console.log(chalk.cyan(`[ A.P.E.X ] Checking plugins...`));
    let plugins = [];
    try {
      plugins = await getPluginURLs();
    } catch (err) {
      console.error(
        chalk.redBright(`[ EXCEPTION ] Plugin DB error: ${err.message}`),
      );
    }

    if (!plugins.length) {
      console.log(chalk.gray(`[ A.P.E.X ] No extra plugins installed`));
    } else {
      console.log(
        chalk.cyan(`[ A.P.E.X ] Installing ${plugins.length} plugin(s)...`),
      );
      for (let i = 0; i < plugins.length; i++) {
        const pluginUrl = plugins[i];
        try {
          const { body, statusCode } = await got(pluginUrl);
          if (statusCode == 200) {
            const folderName = "Plugins";
            const fileName = path.basename(pluginUrl);
            const filePath = path.join(folderName, fileName);
            let pluginBody = body;

            if (
              pluginBody.includes("alias:") &&
              !pluginBody.includes("uniquecommands:")
            ) {
              pluginBody = pluginBody.replace(
                /alias:\s*(\[[\s\S]*?\]),/,
                (match, aliasPart) =>
                  `${match}\n  uniquecommands: ${aliasPart},`,
              );
            }

            fs.writeFileSync(filePath, pluginBody);
            console.log(chalk.green(`[ A.P.E.X ] ✓ ${fileName}`));
          } else {
            console.log(
              chalk.yellow(
                `[ A.P.E.X ] ✗ ${path.basename(pluginUrl)} (HTTP ${statusCode})`,
              ),
            );
          }
        } catch (error) {
          console.error(
            chalk.redBright(
              `[ EXCEPTION ] ✗ ${path.basename(pluginUrl)}: ${error.message}`,
            ),
          );
        }
      }
      console.log(chalk.green(`[ A.P.E.X ] Plugins ready`));
    }
  }

  await readcommands();

  let pairingRequested = false;
  Apex.ev.on("creds.update", saveCreds);
  Apex.serializeM = (m) => smsg(Apex, m, store);
  Apex.ev.on("groups.update", async (updates) => {
    if (!isCurrentSocket(Apex, generation)) return;
    await handleGroupsUpdate(Apex, updates).catch(() => {});
  });
  Apex.ev.on("connection.update", async (update) => {
    if (!isCurrentSocket(Apex, generation)) return;

    const { lastDisconnect, connection, qr } = update;
    lastConnectionUpdateAt = Date.now();

    if (connection) {
      status = connection;
      console.info(`[ A.P.E.X ] Server Status => ${connection}`);
    }

    if (connection === "open") {
      // Pareou agora (QR/codigo nesta subida): registra que a sessao
      // nasceu na plataforma atual, pra nao avisar de sessao Chrome antiga.
      if (QR_GENERATE !== "invalid" || pairingRequested) {
        try {
          fs.mkdirSync(path.dirname(platformMarker), { recursive: true });
          fs.writeFileSync(
            platformMarker,
            useAndroidPlatform ? "android" : "chrome",
          );
        } catch {}
      }
      QR_GENERATE = "invalid";
      // Conectou: apaga o qr.png para nao sobrar QR velho na raiz.
      fs.promises.unlink(path.join(__dirname, "qr.png")).catch(() => {});
      // Pre-sobe a imagem do header do /menu em background, para o
      // primeiro menu nao esperar o upload de ~2,7MB.
      try {
        warmMenuHeader(Apex, fs.readFileSync("./Assets/apex.jpg"));
      } catch {}
      healthProbeFailures = 0;
      // Modo Infinito persistente: refechamento dos grupos ligados.
      enforceAllInfinito(Apex).catch(() => {});
      markConnectionStableLater(Apex, generation);
    }

    if (connection === "close") {
      const reason = new Boom(lastDisconnect?.error)?.output.statusCode;
      const reasonName = DisconnectReason[reason] || `unknown (${reason})`;
      const shouldClearAuth =
        reason === DisconnectReason.badSession ||
        reason === DisconnectReason.loggedOut;

      ApexSocket = null;
      activeSocketGeneration = 0;
      socketStartedAt = 0;
      healthProbeFailures = 0;
      clearStableConnectionTimer();

      console.log(
        chalk.yellow(
          `[ A.P.E.X ] Connection closed - ${reasonName}. Recovery starting.`,
        ),
      );
      scheduleReconnect(`disconnect: ${reasonName}`, {
        clearAuth: shouldClearAuth,
        immediate: reason === DisconnectReason.restartRequired,
      });
    }

    if (qr) {
      QR_GENERATE = qr;
      status = "qr";
      // Salva o QR como imagem na raiz (qr.png): em hospedagem com
      // console pequeno (Enzonic) da pra baixar o arquivo e escanear,
      // sem depender do desenho no terminal.
      qrcode
        .toFile(path.join(__dirname, "qr.png"), qr, {
          width: 512,
          margin: 2,
        })
        .then(() =>
          console.log(
            "[ A.P.E.X ] QR salvo em qr.png (raiz do bot) - baixe e escaneie se o console deformar o desenho.",
          ),
        )
        .catch((err) =>
          console.error("[ A.P.E.X ] Falha ao salvar qr.png:", err.message),
        );
      // Terminal: versao miniaturizada (2x2 modulos por caractere,
      // metade da largura do qrcode-terminal small, que quebrava e
      // corrompia o QR em console estreito). Nivel L = menos modulos.
      try {
        console.log(
          renderMiniQr(
            qrcode.create(qr, { errorCorrectionLevel: "L" }).modules,
          ),
        );
      } catch {
        qrcodeTerminal.generate(qr, { small: true });
      }
      // Login sem QR (PAIR_NUMBER no .env): pede o codigo de pareamento
      // uma vez por socket e mostra no terminal. WhatsApp > Aparelhos
      // conectados > Conectar com numero de telefone.
      if (
        global.pairNumber &&
        !state.creds.registered &&
        !pairingRequested
      ) {
        pairingRequested = true;
        try {
          let code = await Apex.requestPairingCode(global.pairNumber);
          code = code?.match(/.{1,4}/g)?.join("-") || code;
          console.log(
            chalk.black.bgGreen(` CODIGO DE PAREAMENTO: `),
            chalk.black.bgWhite(` ${code} `),
          );
          console.log(
            "[ A.P.E.X ] No WhatsApp do numero do bot: Aparelhos conectados > Conectar aparelho > Conectar com numero de telefone.",
          );
        } catch (err) {
          pairingRequested = false;
          console.error(
            chalk.red("[ EXCEPTION ] Pairing code error: " + err.message),
          );
        }
      }
    }
  });

  Apex.ev.on("group-participants.update", async (m) => {
    if (!isCurrentSocket(Apex, generation)) return;
    Promise.resolve(welcomeLeft(Apex, m)).catch((e)=>console.error('[ A.P.E.X ] welcome:',e.message));
  });

  Apex.ev.on("messages.upsert", async (chatUpdate) => {
    if (!isCurrentSocket(Apex, generation)) return;
    // BUG corrigido: apos reconectar (fechar/abrir o Termux), o Baileys
    // marca mensagem NOVA como type "append" (janela do state-sync) e o
    // filtro antigo (so "notify") descartava tudo em silencio: bot online,
    // nada no terminal, nenhum comando respondido. Agora "append" recente
    // (<=5min, nao e historico antigo) tambem processa, com dedupe.
    const tsOf = (msg) => {
      const t = msg?.messageTimestamp;
      if (typeof t === "number") return t;
      if (typeof t === "string") return parseInt(t, 10) || 0;
      if (t && typeof t === "object")
        return Number(t.low ?? 0) + Number(t.high ?? 0) * 4294967296;
      return 0;
    };
    if (!global._seenMsgIds) global._seenMsgIds = new Map();
    for (const msg of chatUpdate.messages || []) {
      try {
        const ageS = Math.floor(Date.now() / 1000) - tsOf(msg);
        const isRecentAppend =
          chatUpdate.type === "append" && ageS >= -60 && ageS <= 300;
        if (chatUpdate.type !== "notify" && !isRecentAppend) continue;
        if (msg.key?.remoteJid === "status@broadcast") continue;
        // Log bruto de chegada: se a mensagem chegou, aparece no terminal
        // mesmo se depois for filtrada (decrypt falho, duplicada etc.).
        console.log(
          `[ A.P.E.X ] upsert type=${chatUpdate.type} from=${msg.key?.remoteJid} ` +
            `id=${String(msg.key?.id || "").slice(-6)} stub=${msg.messageStubType ?? "-"} ` +
            `hasMsg=${!!msg.message} age=${ageS}s`,
        );
        if (!msg.message) {
          // Stub CIPHERTEXT = decrypt falhou; o retry do WhatsApp reenvia
          // com o mesmo id, entao NAO marca como vista aqui.
          console.log(
            `[ A.P.E.X ] Mensagem sem conteudo (decrypt falhou ou view-once redigida?) ` +
              `stub=${msg.messageStubType} de=${msg.key?.participant || msg.key?.remoteJid} ` +
              `${(msg.messageStubParameters || []).join(" ")} - aguardando retry`,
          );
          continue;
        }
        const dedupeKey = `${msg.key?.remoteJid}|${msg.key?.id}`;
        if (global._seenMsgIds.has(dedupeKey)) continue;
        global._seenMsgIds.set(dedupeKey, Date.now());
        if (global._seenMsgIds.size > 2000) {
          const cutoff = Date.now() - 600_000;
          for (const [k, v] of global._seenMsgIds)
            if (v < cutoff) global._seenMsgIds.delete(k);
        }
        // Pre-download de view-once pra RAM: o quoted do /revive vem sem
        // url/mediaKey e a midia pode expirar/ser apagada; com o buffer
        // guardado na chegada, o /revive nao depende de nada disso.
        // Desliga com REVIVE_PRECACHE=off no .env.
        if (
          !msg.key.fromMe &&
          process.env.REVIVE_PRECACHE !== "off"
        ) {
          const vo = extractViewOnceMedia(msg.message);
          const size = Number(vo?.media?.fileLength || 0);
          if (vo && size <= 32 * 1024 * 1024) {
            downloadMediaMessage(msg, "buffer", {}, {
              logger: pino({ level: "silent" }),
              reuploadRequest: Apex.updateMediaMessage,
            })
              .then((buffer) => {
                if (
                  rememberViewOnceBuffer(msg.key.remoteJid, msg.key.id, {
                    buffer,
                    mediaType: vo.mediaType,
                    caption: vo.media.caption,
                    mimetype: vo.media.mimetype,
                  })
                )
                  console.log(
                    `[ A.P.E.X ] view-once guardada pra /revive (${vo.mediaType}, ${buffer.length} bytes)`,
                  );
              })
              .catch((e) =>
                console.log(
                  "[ A.P.E.X ] pre-download view-once falhou:",
                  e?.message || e,
                ),
              );
          }
        }
        const m = serialize(Apex, msg);
        if (!m?.message) continue;
        if (m.key?.id?.startsWith("BAE5") && m.key.id.length === 16) continue;
        Promise.resolve(core(Apex, m, commands, chatUpdate)).catch((e) =>
          console.error("[ A.P.E.X ] core:", e),
        );
      } catch (e) {
        console.error("[ A.P.E.X ] serialize:", e.message);
      }
    }
  });

  // ─── Anti-Delete: catch "delete for everyone" and resend ───────────────────
  Apex.ev.on("messages.update", async (updates) => {
    if (!isCurrentSocket(Apex, generation)) return;
    for (const { key, update } of updates) {
      try {
        // Only care about group "delete for everyone" events
        if (!key.remoteJid?.endsWith("@g.us")) continue;
        if (!update?.messageStubType) continue;
        // messageStubType 1 = REVOKE (delete for everyone)
        if (update.messageStubType !== 1) continue;

        const groupId = key.remoteJid;
        const isEnabled = await checkAntidelete(groupId);
        if (!isEnabled) continue;

        // Skip if this message was deleted by the bot itself (antilink, -delete cmd, etc.)
        if (global.botDeletedMsgIds?.has(key.id)) {
          global.botDeletedMsgIds.delete(key.id);
          continue;
        }

        // Look up the original message from store cache
        const cached = store.messages[groupId]?.[key.id];
        if (!cached) continue;

        const deleter = key.participant || key.remoteJid;

        const {
          extractMessageContent,
          getContentType,
          downloadContentFromMessage,
          jidNormalizedUser,
        } = await import("@whiskeysockets/baileys");

        // Skip if the original message was sent by the bot itself
        const botJid = Apex.user?.id ? jidNormalizedUser(Apex.user.id) : null;
        if (
          cached.key?.fromMe ||
          (botJid &&
            jidNormalizedUser(
              cached.key?.participant || cached.key?.remoteJid,
            ) === botJid)
        )
          continue;

        // Skip if the deleter is a group admin
        try {
          const groupMeta = await Apex.groupMetadata(groupId);
          const admins = groupMeta.participants
            .filter((p) => p.admin === "admin" || p.admin === "superadmin")
            .map((p) => jidNormalizedUser(p.id));
          if (admins.includes(jidNormalizedUser(deleter))) continue;
        } catch {}

        // Skip if the deleter is a mod
        const isDeleterMod = await checkMod(deleter);
        if (isDeleterMod) continue;

        // Skip if the deleter is an owner
        const deleterDigits = deleter.replace(/[^0-9]/g, "");
        const ownerDigits = (global.owner || []).map((o) =>
          o.replace(/[^0-9]/g, ""),
        );
        if (ownerDigits.includes(deleterDigits)) continue;


        const senderTag = `@${deleter.split("@")[0]}`;

        // Determine content type
        const msg = cached.message;
        if (!msg) continue;

        const extracted = extractMessageContent(msg);
        const contentType = getContentType(extracted);
        const content = extracted[contentType];

        // Text messages
        if (
          contentType === "conversation" ||
          contentType === "extendedTextMessage"
        ) {
          const text =
            contentType === "conversation"
              ? extracted.conversation
              : content?.text || "";
          await Apex.sendMessage(groupId, {
            text: `🛡️ *Anti-Delete*\n\n${senderTag} deleted:\n\n${text}`,
            mentions: [deleter],
          });
          continue;
        }

        // Media messages (image, video, audio, sticker, document)
        const isImage = contentType === "imageMessage";
        const isVideo = contentType === "videoMessage";
        const isAudio = contentType === "audioMessage";
        const isSticker = contentType === "stickerMessage";
        const isDoc = contentType === "documentMessage";

        if (isImage || isVideo || isAudio || isSticker || isDoc) {
          const mediaType = isImage
            ? "image"
            : isVideo
              ? "video"
              : isAudio
                ? "audio"
                : isSticker
                  ? "sticker"
                  : "document";
          const stream = await downloadContentFromMessage(content, mediaType);
          let buffer = Buffer.from([]);
          for await (const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk]);
          }

          const caption =
            `🛡️ *Anti-Delete*\n\n${senderTag} deleted this ${mediaType}` +
            (content.caption ? `:\n\n${content.caption}` : "");

          if (isImage) {
            await Apex.sendMessage(groupId, {
              image: buffer,
              caption,
              mentions: [deleter],
            });
          } else if (isVideo) {
            await Apex.sendMessage(groupId, {
              video: buffer,
              caption,
              mentions: [deleter],
            });
          } else if (isAudio) {
            await Apex.sendMessage(groupId, {
              audio: buffer,
              mimetype: content.mimetype || "audio/ogg; codecs=opus",
              caption: undefined,
              mentions: [deleter],
            });
            await Apex.sendMessage(groupId, {
              text: `🛡️ *Anti-Delete*\n\n${senderTag} deleted an audio message`,
              mentions: [deleter],
            });
          } else if (isSticker) {
            await Apex.sendMessage(groupId, { sticker: buffer });
            await Apex.sendMessage(groupId, {
              text: `🛡️ *Anti-Delete*\n\n${senderTag} deleted a sticker`,
              mentions: [deleter],
            });
          } else if (isDoc) {
            await Apex.sendMessage(groupId, {
              document: buffer,
              mimetype: content.mimetype || "application/octet-stream",
              fileName: content.fileName || "document",
              caption,
              mentions: [deleter],
            });
          }
          continue;
        }

        // Fallback: unknown type — just notify
        await Apex.sendMessage(groupId, {
          text: `🛡️ *Anti-Delete*\n\n${senderTag} deleted a message (type: ${contentType})`,
          mentions: [deleter],
        });
      } catch (e) {
        // Silently skip errors — don't crash the event loop
      }
    }
  });

  Apex.getName = async (jid, withoutContact = false) => {
    const id = Apex.decodeJid(jid) || "";
    if (id.endsWith("@g.us")) {
      let v = store.contacts[id] || {};
      if (!(v.name || v.subject)) {
        v = await Promise.race([
          Apex.groupMetadata(id).catch(() => ({})),
          new Promise((r) => setTimeout(() => r({}), 8000)),
        ]);
      }
      return v.name || v.subject || id.split("@")[0];
    }
    const v =
      id === "0@s.whatsapp.net"
        ? { id, name: "WhatsApp" }
        : id === Apex.decodeJid(Apex.user.id)
          ? Apex.user
          : store.contacts[id] || {};
    return (
      (withoutContact ? "" : v.name) ||
      v.subject ||
      v.verifiedName ||
      "+" + id.split("@")[0].split(":")[0]
    );
  };

  Apex.decodeJid = (jid) => {
    if (!jid) return jid;
    if (/:\d+@/gi.test(jid)) {
      let decode = jidDecode(jid) || {};
      return (
        (decode.user && decode.server && decode.user + "@" + decode.server) ||
        jid
      );
    } else return jid;
  };

  Apex.ev.on("contacts.update", (update) => {
    if (!isCurrentSocket(Apex, generation)) return;
    for (let contact of update) {
      let id = Apex.decodeJid(contact.id);
      if (store && store.contacts)
        store.contacts[id] = {
          id,
          name: contact.notify,
        };
    }
  });

  Apex.downloadAndSaveMediaMessage = async (
    message,
    filename,
    attachExtension = true,
  ) => {
    let buffer;
    // Try Baileys v7 high-level download with reupload support first
    const fakeMsg = message.fakeObj || message;
    if (fakeMsg.key && fakeMsg.message) {
      try {
        buffer = await downloadMediaMessage(
          fakeMsg,
          "buffer",
          {},
          {
            logger: {
              info: () => {},
              debug: () => {},
              warn: () => {},
              error: () => {},
              child: () => ({
                info: () => {},
                debug: () => {},
                warn: () => {},
                error: () => {},
              }),
            },
            reuploadRequest: Apex.updateMediaMessage,
          },
        );
      } catch (e) {
        // Fall through to legacy method
      }
    }
    // Legacy fallback using downloadContentFromMessage
    if (!buffer) {
      let quoted = message.msg ? message.msg : message;
      let mime = (message.msg || message).mimetype || "";
      let messageType = message.mtype
        ? message.mtype.replace(/Message/gi, "")
        : mime.split("/")[0];
      const stream = await downloadContentFromMessage(quoted, messageType);
      buffer = Buffer.from([]);
      for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
      }
    }
    let type = await fileTypeFromBuffer(buffer);
    const trueFileName = attachExtension ? filename + "." + type.ext : filename;
    await fs.promises.writeFile(trueFileName, buffer);
    return trueFileName;
  };

  // Mensagem original do cache (proto completo) — o /revive precisa dela,
  // porque o quotedMessage do contextInfo pode vir sem os campos de download.
  Apex.loadCachedMessage = async (jid, id) =>
    id ? store.messages[jid]?.[id] || null : null;

  Apex.downloadMediaMessage = async (message) => {
    // Try Baileys v7 high-level download with reupload support first
    const fakeMsg = message.fakeObj || message;
    if (fakeMsg.key && fakeMsg.message) {
      try {
        return await downloadMediaMessage(
          fakeMsg,
          "buffer",
          {},
          {
            logger: {
              info: () => {},
              debug: () => {},
              warn: () => {},
              error: () => {},
              child: () => ({
                info: () => {},
                debug: () => {},
                warn: () => {},
                error: () => {},
              }),
            },
            reuploadRequest: Apex.updateMediaMessage,
          },
        );
      } catch (e) {
        // Fall through to legacy method
      }
    }
    // Legacy fallback
    let mime = (message.msg || message).mimetype || "";
    let messageType = message.mtype
      ? message.mtype.replace(/Message/gi, "")
      : mime.split("/")[0];
    const stream = await downloadContentFromMessage(message, messageType);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) {
      buffer = Buffer.concat([buffer, chunk]);
    }
    return buffer;
  };

  Apex.parseMention = async (text) => {
    return [...text.matchAll(/@([0-9]{5,16}|0)/g)].map(
      (v) => v[1] + "@s.whatsapp.net",
    );
  };

  Apex.sendText = (jid, text, quoted = "", options) =>
    Apex.sendMessage(
      jid,
      {
        text: text,
        ...options,
      },
      {
        quoted,
      },
    );

  Apex.getFile = async (PATH, save) => {
    let res;
    let data = Buffer.isBuffer(PATH)
      ? PATH
      : /^data:.*?\/.*?;base64,/i.test(PATH)
        ? Buffer.from(PATH.split`,`[1], "base64")
        : /^https?:\/\//.test(PATH)
          ? await (res = await getBuffer(PATH))
          : fs.existsSync(PATH)
            ? fs.readFileSync(PATH)
            : typeof PATH === "string"
              ? PATH
              : Buffer.alloc(0);

    let type = (await fileTypeFromBuffer(data)) || {
      mime: "application/octet-stream",
      ext: ".bin",
    };
    let filename = path.join(
      __filename,
      "../src/" + new Date() * 1 + "." + type.ext,
    );
    if (data && save) await fs.promises.writeFile(filename, data);
    return {
      res,
      filename,
      size: await getSizeMedia(data),
      ...type,
      data,
    };
  };

  Apex.setStatus = (status) => {
    // v7: query() removed — use updateProfileStatus instead (fire-and-forget)
    Apex.updateProfileStatus(status).catch(() => {});
    return status;
  };

  Apex.sendFile = async (jid, PATH, fileName, quoted = {}, options = {}) => {
    let types = await Apex.getFile(PATH, true);
    let { filename, size, ext, mime, data } = types;
    let type = "",
      mimetype = mime,
      pathFile = filename;
    if (options.asDocument) type = "document";
    if (options.asSticker || /webp/.test(mime)) {
      const { makeSticker } = await import("./System/Sticker.js");
      const sticker = await makeSticker(data, {
        pack: global.packname,
        author: global.author,
      });
      pathFile = filename + ".webp";
      await fs.promises.writeFile(pathFile, sticker);
      await fs.promises.unlink(filename).catch(() => {});
      type = "sticker";
      mimetype = "image/webp";
    } else if (/image/.test(mime)) type = "image";
    else if (/video/.test(mime)) type = "video";
    else if (/audio/.test(mime)) type = "audio";
    else type = "document";
    await Apex.sendMessage(
      jid,
      {
        [type]: {
          url: pathFile,
        },
        mimetype,
        fileName,
        ...options,
      },
      {
        quoted,
        ...options,
      },
    );
    return fs.promises.unlink(pathFile);
  };

  return Apex;
};

process.on('unhandledRejection', (e) => console.error('[ A.P.E.X ] unhandledRejection:', e));
void startApex();

// Dynamic garbage collection — interval configurable via GC_INTERVAL_MINUTES env (default: 30)
const GC_INTERVAL_MINUTES = Math.max(
  1,
  parseInt(process.env.GC_INTERVAL_MINUTES || "30", 10),
);
const runWatchdog = async () => {
  if (shuttingDown || healthProbeRunning) return;

  const socket = ApexSocket;
  const generation = activeSocketGeneration;

  if (!socket) {
    const startingFor = Date.now() - lastConnectionUpdateAt;
    if (startPromise && startingFor > CONNECT_STALL_TIMEOUT_MS) {
      console.error(
        chalk.redBright(
          `[ A.P.E.X ] Connection startup stalled for ` +
            `${Math.round(startingFor / 1000)}s - exiting for supervisor restart`,
        ),
      );
      process.exit(1);
    }

    if (!startPromise && !restartTimer && status !== "reconnecting") {
      scheduleReconnect("watchdog found no active socket");
    }
    return;
  }

  if (status === "connecting") {
    const connectingFor = Date.now() - socketStartedAt;
    if (socketStartedAt && connectingFor > CONNECT_STALL_TIMEOUT_MS) {
      scheduleReconnect(
        `connection stalled for ${Math.round(connectingFor / 1000)}s`,
        { immediate: true },
      );
    }
    return;
  }

  if (status !== "open") return;

  if (!socket.ws?.isOpen) {
    scheduleReconnect("watchdog found WebSocket closed", { immediate: true });
    return;
  }

  // Baileys v7 pode nao expor query(): sem esse guard o watchdog falhava
  // a cada ciclo e forcava reconnect a cada ~2min (mensagem cai no meio).
  if (typeof socket.query !== "function") return;

  healthProbeRunning = true;
  try {
    const response = await socket.query(
      {
        tag: "iq",
        attrs: {
          to: "s.whatsapp.net",
          type: "get",
          xmlns: "w:p",
        },
        content: [{ tag: "ping", attrs: {} }],
      },
      HEALTH_QUERY_TIMEOUT_MS,
    );

    if (!response) {
      throw new Error("WhatsApp ping timed out");
    }

    if (isCurrentSocket(socket, generation)) {
      healthProbeFailures = 0;
      lastConnectionUpdateAt = Date.now();
    }
  } catch (err) {
    if (!isCurrentSocket(socket, generation)) return;

    healthProbeFailures += 1;
    console.error(
      chalk.yellow(
        `[ A.P.E.X ] Watchdog probe failed ${healthProbeFailures}/` +
          `${HEALTH_FAILURE_THRESHOLD}: ${err.message}`,
      ),
    );

    if (healthProbeFailures >= HEALTH_FAILURE_THRESHOLD) {
      scheduleReconnect("WhatsApp health probes failed", { immediate: true });
    }
  } finally {
    healthProbeRunning = false;
  }
};

const watchdogTimer = setInterval(() => {
  void runWatchdog();
}, WATCHDOG_INTERVAL_MS);
const messageCacheTimer = setInterval(
  () => store.pruneMessages(),
  Math.min(
    10 * 60 * 1000,
    Math.max(60_000, Math.floor(MESSAGE_CACHE_TTL_MS / 2)),
  ),
);
console.log(
  chalk.cyan(
    `[ A.P.E.X ] Connection watchdog active - probing every ` +
      `${WATCHDOG_INTERVAL_MS / 1000}s`,
  ),
);

let maintenanceTimer;
if (typeof global.gc === "function") {
  maintenanceTimer = setInterval(
    async () => {
      global.gc();
      console.log(
        chalk.cyan(
          `[ A.P.E.X ] Garbage collection triggered (interval: ${GC_INTERVAL_MINUTES}m)`,
        ),
      );
    },
    GC_INTERVAL_MINUTES * 60 * 1000,
  );
  console.log(
    chalk.cyan(
      `[ A.P.E.X ] GC scheduler active — running every ${GC_INTERVAL_MINUTES} minute(s)`,
    ),
  );
} else {
  console.warn(
    "[ A.P.E.X ] GC not available. Start the bot with 'npm start' to enable garbage collection.",
  );
  maintenanceTimer = setInterval(() => {}, GC_INTERVAL_MINUTES * 60 * 1000);
}

const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  status = "stopping";
  console.log(chalk.yellow(`[ A.P.E.X ] ${signal} received - shutting down`));

  if (restartTimer) clearTimeout(restartTimer);
  clearInterval(watchdogTimer);
  clearInterval(messageCacheTimer);
  clearInterval(maintenanceTimer);
  clearStableConnectionTimer();

  await closeActiveSocket(`Process shutdown: ${signal}`);
  process.exit(0);
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

app.use("/", express.static(join(__dirname, "Frontend")));

// --- GUI API Endpoints ---

app.get("/api/status", (req, res) => {
  res.json({
    status,
    websocketOpen: Boolean(ApexSocket?.ws?.isOpen),
    reconnectAttempt,
    healthProbeFailures,
    lastConnectionUpdate: new Date(lastConnectionUpdateAt).toISOString(),
  });
});

// QR e codigo de pareamento dao acesso a sessao do bot: so localhost.
const onlyLocalhost = (req, res, next) => {
  const ip = req.ip || req.socket?.remoteAddress || "";
  if (["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) return next();
  return res.status(403).json({ error: "Apenas acesso local." });
};

app.get("/api/qr", onlyLocalhost, async (req, res) => {
  if (status === "open") {
    return res.json({ status: "connected" });
  }
  if (!QR_GENERATE || QR_GENERATE === "invalid") {
    return res.json({ status: "waiting" });
  }
  try {
    const qrDataUrl = await qrcode.toDataURL(QR_GENERATE);
    return res.json({ status: "qr", qr: qrDataUrl });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});

app.post("/api/pair", onlyLocalhost, async (req, res) => {
  const { phone } = req.body;
  if (!phone) {
    return res.status(400).json({ error: "Phone number is required." });
  }
  if (status === "open") {
    return res.status(400).json({ error: "Session is already connected!" });
  }
  if (!ApexSocket) {
    return res
      .status(503)
      .json({ error: "Bot socket is not ready yet. Please wait a moment." });
  }
  try {
    const cleaned = phone.replace(/[^0-9]/g, "");
    let code = await ApexSocket.requestPairingCode(cleaned);
    code = code?.match(/.{1,4}/g)?.join("-") || code;
    console.log(
      chalk.black.bgGreen(` PAIRING CODE: `),
      chalk.black.bgWhite(` ${code} `),
    );
    return res.json({ code });
  } catch (err) {
    console.error(
      chalk.red("[ EXCEPTION ] Pairing code error: " + err.message),
    );
    return res
      .status(500)
      .json({ error: "Failed to generate pairing code: " + err.message });
  }
});

// --- Ponte /muse (fila de foto/video pra Muse gerar) ---
// So localhost + token: quem chama e a propria Muse na maquina onde o
// bot roda (celula do Colab / terminal), nunca a internet.
import {
  museQueue,
  museBridgeToken,
  isPublicHttpsUrl,
} from "./System/MuseBridge.js";
import { fetchMediaBuffer, mediaContent } from "./System/MediaDl.js";

const museAuth = (req, res, next) => {
  const token =
    req.get("x-muse-token") ||
    req.get("x-api-key") ||
    req.get("x-owner-key") ||
    (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let expected = "";
  try {
    expected = museBridgeToken();
  } catch {}
  if (!expected || token !== expected)
    return res.status(401).json({ error: "token da ponte invalido" });
  return next();
};

app.get("/api/muse/queue", museAuth, async (req, res) => {
  const jobs = await museQueue().list(req.query.status || undefined);
  res.json({ jobs });
});

app.post("/api/muse/queue/:id/claim", museAuth, async (req, res) => {
  const job = await museQueue().claim(req.params.id);
  if (!job) return res.status(404).json({ error: "pedido nao encontrado" });
  if (job.conflict)
    return res.status(409).json({ error: `pedido ja ${job.status}`, job });
  return res.json({ job });
});

app.post("/api/muse/queue/:id/complete", museAuth, async (req, res) => {
  const queue = museQueue();
  const job = await queue.claim(req.params.id);
  if (!job) return res.status(404).json({ error: "pedido nao encontrado" });
  if (job.conflict)
    return res.status(409).json({ error: `pedido ja ${job.status}`, job });
  if (!ApexSocket || status !== "open") {
    await queue.requeue(job.id, "bot desconectado na entrega");
    return res.status(503).json({ error: "bot nao conectado; pedido voltou pra fila" });
  }
  const { mediaUrl, text, caption } = req.body || {};
  try {
    if (mediaUrl) {
      if (!isPublicHttpsUrl(mediaUrl))
        throw new Error("mediaUrl precisa ser https publica");
      const { buffer, sniff } = await fetchMediaBuffer(mediaUrl);
      if (!sniff || sniff.kind !== job.kind)
        throw new Error(
          `midia gerada nao bate com o pedido (${job.kind}); recebido: ${sniff?.kind || "desconhecido"}`,
        );
      const cap =
        caption ||
        `🧠 *Muse* ${job.kind === "video" ? "🎬" : "🖼️"} ${job.prompt}\n_— A.P.E.X_`;
      await ApexSocket.sendMessage(
        job.chatJid,
        await mediaContent({ buffer, sniff, caption: cap }),
      );
    } else if (text) {
      await ApexSocket.sendMessage(job.chatJid, { text: String(text).slice(0, 4000) });
    } else {
      throw new Error("manda mediaUrl ou text");
    }
  } catch (err) {
    await queue.requeue(job.id, err.message);
    return res
      .status(502)
      .json({ error: `entrega falhou, pedido voltou pra fila: ${err.message}` });
  }
  const done = await queue.finish(job.id, "done");
  console.log(`[MUSE_QUEUE] entregue id=${job.id} kind=${job.kind} chat=${job.chatJid}`);
  return res.json({ job: done });
});

app.post("/api/muse/queue/:id/fail", museAuth, async (req, res) => {
  const queue = museQueue();
  const job = (await queue.list()).find((j) => j.id === req.params.id);
  if (!job) return res.status(404).json({ error: "pedido nao encontrado" });
  const reason = String(req.body?.error || "a Muse nao conseguiu gerar").slice(0, 300);
  if (ApexSocket && status === "open") {
    await ApexSocket.sendMessage(job.chatJid, {
      text: `🧠❌ Não consegui ${job.kind === "voice-clone" ? "clonar a voz do áudio" : `gerar ${job.kind === "video" ? "o vídeo" : "a foto"}`} *${job.prompt}*: ${reason}`,
    }).catch(() => {});
  }
  const failed = await queue.finish(job.id, "failed", { error: reason });
  return res.json({ job: failed });
});

// --- Painel Base44 (clone muse-bot-painel-copy) ---
// Mesma API do painel antigo: status/pending/messages/persona/commands/
// reply/send-media/react/mode + config dos slots /muse1 /muse2.
// Tudo com token (campo API KEY do painel = token da ponte,
// data/muse-bridge-token.txt ou MUSE_BRIDGE_TOKEN no .env).
import {
  panelConfig,
  updatePanelConfig,
  listInbox,
  publicSlot,
} from "./System/PanelBridge.js";
import { sniffMedia } from "./System/MediaDl.js";

const panelStatus = async () => {
  const cfg = await panelConfig();
  return {
    ok: true,
    status,
    connected: status === "open",
    version: global.botVersion || "",
    autoReply: cfg.autoReply,
    slots: {
      muse1: publicSlot(cfg.slots.muse1),
      muse2: publicSlot(cfg.slots.muse2),
    },
  };
};
app.get("/api/panel/status", museAuth, async (req, res) =>
  res.json(await panelStatus()),
);
app.get("/api/pending", museAuth, async (req, res) => {
  const messages = await listInbox(Number(req.query.since || 0));
  res.json({ ok: true, messages });
});
app.get("/api/messages", museAuth, async (req, res) => {
  const messages = await listInbox(Number(req.query.since || 0));
  res.json({ ok: true, messages });
});
app.get("/api/conversations", museAuth, async (req, res) => {
  const messages = await listInbox(0);
  const byJid = {};
  for (const m of messages) byJid[m.jid] = m;
  res.json({ ok: true, conversations: Object.values(byJid) });
});
app.get("/api/contacts", museAuth, (req, res) =>
  res.json({ ok: true, contacts: Object.values(store.contacts || {}) }),
);
app.get("/api/persona", museAuth, async (req, res) => {
  const cfg = await panelConfig();
  res.json({ ok: true, persona: cfg.persona, global: cfg.persona, byJid: {} });
});
app.post("/api/persona", museAuth, async (req, res) => {
  const persona = String(req.body?.persona ?? req.body?.global ?? "").slice(0, 4000);
  await updatePanelConfig((c) => (c.persona = persona));
  res.json({ ok: true, persona });
});
app.get("/api/commands", museAuth, (req, res) => {
  const list = [...commands.values()].map((c) => ({
    name: c.name,
    alias: c.alias || [],
    uniquecommands: c.uniquecommands || [],
    description: c.description || "",
  }));
  res.json({ ok: true, commands: list });
});
app.post("/api/mode", museAuth, async (req, res) => {
  const autoReply = Boolean(req.body?.autoReply);
  await updatePanelConfig((c) => (c.autoReply = autoReply));
  res.json({ ok: true, autoReply });
});
// Config dos slots de IA: chave entra, nunca sai (so mascara).
app.get("/api/ai/config", museAuth, async (req, res) => {
  const cfg = await panelConfig();
  res.json({
    ok: true,
    slots: {
      muse1: publicSlot(cfg.slots.muse1),
      muse2: publicSlot(cfg.slots.muse2),
    },
  });
});
app.post("/api/ai/config", museAuth, async (req, res) => {
  const { slot, name, provider, model, baseUrl, apiKey, autoChats } = req.body || {};
  if (!["muse1", "muse2"].includes(slot))
    return res.status(400).json({ ok: false, error: "slot muse1|muse2" });
  await updatePanelConfig((c) => {
    const s = c.slots[slot];
    if (name) s.name = String(name).slice(0, 40);
    if (provider) s.provider = String(provider).toLowerCase();
    if (model !== undefined) s.model = String(model);
    if (baseUrl !== undefined) s.baseUrl = String(baseUrl);
    if (apiKey) s.apiKey = String(apiKey).trim();
    if (Array.isArray(autoChats)) s.autoChats = autoChats.map(String);
  });
  const cfg = await panelConfig();
  res.json({ ok: true, slot: publicSlot(cfg.slots[slot]) });
});
// Enfileirar pedido /muse pelo painel (foto/video/mensagem).
app.post("/api/muse/queue", museAuth, async (req, res) => {
  const { kind, prompt, jid, chatJid } = req.body || {};
  const target = chatJid || jid;
  if (!target || !prompt)
    return res.status(400).json({ ok: false, error: "jid e prompt obrigatorios" });
  try {
    const { job, position } = await museQueue().enqueue({
      kind: kind === "video" ? "video" : "image",
      prompt: String(prompt),
      chatJid: target,
      requester: "painel",
      pushName: "Painel",
    });
    console.log(
      `[MUSE_QUEUE] id=${job.id} kind=${job.kind} chat=${job.chatJid} prompt=${JSON.stringify(job.prompt)}`,
    );
    res.json({ ok: true, job, position });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});
// Enviar texto/foto/video pelo painel (aba Responder + Fila Muse).
async function panelSend(body) {
  const jid = body?.jid || body?.chatJid;
  if (!jid) throw new Error("jid obrigatorio");
  if (!ApexSocket || status !== "open") throw new Error("bot nao conectado");
  const text = body.text || body.caption || "";
  const mediaUrl = body.mediaUrl || body.url;
  const base64 = body.mediaBase64 || body.dataUrl || body.data;
  if (mediaUrl || base64) {
    let buffer, sniff;
    if (mediaUrl) {
      if (!isPublicHttpsUrl(mediaUrl)) throw new Error("mediaUrl precisa ser https publica");
      ({ buffer, sniff } = await fetchMediaBuffer(mediaUrl));
    } else {
      const raw = String(base64).replace(/^data:[^;]+;base64,/, "");
      buffer = Buffer.from(raw, "base64");
      if (!buffer.length || buffer.length > 16 * 1024 * 1024)
        throw new Error("arquivo vazio ou maior que 16MB");
      sniff = sniffMedia(buffer);
      if (!sniff) throw new Error("arquivo nao reconhecido como foto/video/audio");
    }
    await ApexSocket.sendMessage(
      jid,
      await mediaContent({ buffer, sniff, caption: text || undefined }),
    );
    return { sent: sniff.kind };
  }
  if (!text) throw new Error("text obrigatorio");
  await ApexSocket.sendMessage(jid, { text: String(text).slice(0, 4000) });
  return { sent: "text" };
}
app.post("/api/reply", museAuth, async (req, res) => {
  try {
    res.json({ ok: true, ...(await panelSend(req.body || {})) });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});
app.post("/api/send-media", museAuth, async (req, res) => {
  try {
    res.json({ ok: true, ...(await panelSend(req.body || {})) });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});
app.post("/api/react", museAuth, async (req, res) => {
  const { jid, id, emoji } = req.body || {};
  if (!jid || !id) return res.status(400).json({ ok: false, error: "jid e id obrigatorios" });
  if (!ApexSocket || status !== "open")
    return res.status(503).json({ ok: false, error: "bot nao conectado" });
  await ApexSocket.sendMessage(jid, {
    react: { text: emoji || "❤️", key: { remoteJid: jid, id, fromMe: false } },
  });
  res.json({ ok: true });
});

app.listen(PORT);
