// Fallback local (yt-dlp) para /mp3, /mp4, /play e /dl do YouTube.
//
// A API externa (api-faa) responde 403 dependendo do IP de onde o bot
// roda (ex.: Colab) e o CDN dela tambem pode recusar o fetch do Baileys.
// Aqui o download acontece na propria maquina com yt-dlp e o arquivo vai
// como buffer, sem depender de URL externa.
//
// Requer yt-dlp instalado: Termux `pkg install yt-dlp`, Colab/Linux
// `pip install -U yt-dlp` (o bot tenta instalar via pip se faltar).
// mp3/merge de mp4 usam o ffmpeg do sistema (System/Ffmpeg.js).
import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { ffmpegPath } from "./Ffmpeg.js";

const YT_URL =
  /^https?:\/\/((www|m|music)\.)?(youtube(-nocookie)?\.com\/(watch\?|shorts\/|live\/|embed\/)|youtu\.be\/)[^\s]+$/i;

const MAX_BYTES = 64 * 1024 * 1024; // limite pratico de midia do WhatsApp
const TIMEOUT_MS = Number(process.env.YTDLP_TIMEOUT_MS) || 180000;

export function isYouTubeUrl(url) {
  return typeof url === "string" && YT_URL.test(url.trim());
}

const AUDIO_MIME = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  opus: "audio/ogg; codecs=opus",
  ogg: "audio/ogg; codecs=opus",
  webm: "audio/webm",
};

export function audioMimeForExt(ext) {
  return AUDIO_MIME[String(ext || "").toLowerCase()] || "audio/mpeg";
}

// Conteudo de audio pro Baileys. Sem externalAdReply: com mediaType 2 e
// sem thumbnail/sourceUrl o cliente Android descarta a mensagem em
// silencio (sendMessage resolve, log mostra audioMessage, nada chega).
// ptt:false + seconds explicito = anexo de audio normal, nao nota de voz.
export function audioMessageContent(file) {
  const content = {
    audio: file.buffer,
    mimetype: file.mimetype || audioMimeForExt(file.ext),
    ptt: false,
  };
  if (file.seconds > 0) content.seconds = Math.round(file.seconds);
  return content;
}

// MP3 de verdade comeca com tag ID3 ou sync de frame MPEG (0xFFEx).
// Se o yt-dlp entregar outro container com nome .mp3, o WhatsApp aceita
// o envio mas o cliente nao renderiza — melhor falhar aqui com erro claro.
export function looksLikeMp3(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 3) return false;
  if (buffer.subarray(0, 3).toString("latin1") === "ID3") return true;
  return buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
}

function run(cmd, args, timeout = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          err.stdout = stdout;
          err.stderr = stderr;
          reject(err);
        } else resolve({ stdout, stderr });
      },
    );
  });
}

let cachedBin; // { cmd, prefixArgs } | null
export async function resolveYtDlp(runner = run) {
  if (cachedBin !== undefined && runner === run) return cachedBin;
  const candidates = [];
  if (process.env.YTDLP_PATH) candidates.push({ cmd: process.env.YTDLP_PATH, prefixArgs: [] });
  candidates.push({ cmd: "yt-dlp", prefixArgs: [] });
  candidates.push({ cmd: "python3", prefixArgs: ["-m", "yt_dlp"] });
  candidates.push({ cmd: "python", prefixArgs: ["-m", "yt_dlp"] });
  for (const c of candidates) {
    try {
      await runner(c.cmd, [...c.prefixArgs, "--version"], 15000);
      if (runner === run) cachedBin = c;
      return c;
    } catch {}
  }
  if (runner === run) cachedBin = null;
  return null;
}

export function buildYtDlpArgs(kind, target, outTemplate, ffmpeg, extra = []) {
  const args = [
    "--no-playlist",
    "--no-warnings",
    "--no-progress",
    "--socket-timeout", "30",
    "--retries", "3",
    "--fragment-retries", "3",
    "--max-filesize", String(MAX_BYTES),
    "--write-info-json",
    "-o", outTemplate,
  ];
  if (ffmpeg && ffmpeg !== "ffmpeg") {
    args.push("--ffmpeg-location", path.dirname(ffmpeg));
  }
  if (kind === "mp3") {
    args.push(
      "-f", "bestaudio/best",
      "-x", "--audio-format", "m4a", "--audio-quality", "5",
    );
  } else {
    // 480p no maximo: qualidade boa sem estourar o limite do WhatsApp.
    // Prefere avc1+https: o formato "melhor" generico cai no m3u8/vp9,
    // que responde 403 no download (testado ao vivo). Merge via ffmpeg.
    args.push(
      "-f",
      "bv*[height<=480][ext=mp4][vcodec^=avc1][protocol=https]+ba[ext=m4a][protocol=https]" +
        "/bv*[height<=480][ext=mp4][protocol=https]+ba[ext=m4a]" +
        "/b[height<=480][ext=mp4]/bv*[height<=480]+ba/b[height<=480]/best",
      "--merge-output-format", "mp4",
    );
  }
  args.push(...extra, "--", target);
  return args;
}

function friendlyError(err, kind) {
  const raw = `${err?.stderr || ""}\n${err?.message || ""}`;
  if (/Sign in to confirm|not a bot|LOGIN_REQUIRED/i.test(raw)) {
    return new Error(
      "YouTube pediu login/captcha neste IP (yt-dlp). Tenta de novo mais tarde ou outro video.",
    );
  }
  if (/HTTP Error 403|403: Forbidden/i.test(raw)) {
    return new Error(
      "YouTube respondeu 403 pro yt-dlp tambem. Atualiza o yt-dlp (pip install -U yt-dlp / pkg upgrade yt-dlp) e tenta de novo.",
    );
  }
  if (/Video unavailable|Private video|removed/i.test(raw)) {
    return new Error("Video indisponivel, privado ou removido.");
  }
  if (/max-filesize|File is larger/i.test(raw)) {
    return new Error("Arquivo grande demais pro WhatsApp (limite ~64MB).");
  }
  if (err?.killed || /timed out|ETIMEDOUT/i.test(raw)) {
    return new Error(`Download do ${kind} demorou demais e foi cancelado. Tenta de novo.`);
  }
  const line = raw.split("\n").find((l) => /ERROR/i.test(l)) || err?.message || "erro desconhecido";
  return new Error(`yt-dlp falhou: ${line.replace(/^ERROR:\s*/i, "").slice(0, 200)}`);
}

// Baixa `target` (URL do YouTube ou "ytsearch1:<termo>") como mp3/mp4.
// Retorna { buffer, title, fileName, ext }. runner/bin sao injetaveis p/ teste.
export async function downloadYouTube(kind, target, opts = {}) {
  if (kind !== "mp3" && kind !== "mp4") throw new Error(`kind invalido: ${kind}`);
  const isSearch = typeof target === "string" && target.startsWith("ytsearch");
  if (!isSearch && !isYouTubeUrl(target)) {
    throw new Error("Link do YouTube invalido.");
  }
  const runner = opts.runner || run;
  let bin = opts.bin || (await resolveYtDlp(runner));
  if (!bin && runner === run && opts.autoInstall !== false) {
    // Sem etapa manual: Colab/Linux/Termux com python ganham o yt-dlp
    // na primeira vez que o fallback e necessario.
    console.log("[ A.P.E.X ] yt-dlp nao encontrado, instalando via pip...");
    try {
      await run("python3", ["-m", "pip", "install", "-q", "-U", "yt-dlp"], 240000);
      cachedBin = undefined;
      bin = await resolveYtDlp(runner);
    } catch (err) {
      console.log(`[ A.P.E.X ] pip install yt-dlp falhou: ${err.message}`);
    }
  }
  if (!bin) {
    throw new Error(
      "API de download recusou (403) e o yt-dlp nao esta instalado. " +
        "Termux: pkg install yt-dlp | Colab/Linux: pip install -U yt-dlp",
    );
  }

  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "apex-yt-"));
  try {
    const template = path.join(dir, "media.%(ext)s");
    const ffmpeg = opts.ffmpeg ?? ffmpegPath();
    // 403/captcha costuma ser do player client: tenta de novo com outro.
    const attempts = [
      [],
      ["--extractor-args", "youtube:player_client=android_vr,web"],
      ["--extractor-args", "youtube:player_client=tv,web_safari"],
    ];
    let lastErr;
    for (const [i, extra] of attempts.entries()) {
      if (i) await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 3000));
      const args = buildYtDlpArgs(kind, target.trim(), template, ffmpeg, extra);
      try {
        await runner(bin.cmd, [...bin.prefixArgs, ...args], TIMEOUT_MS);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const raw = `${err?.stderr || ""}\n${err?.message || ""}`;
        if (!/403|Sign in to confirm|not a bot/i.test(raw)) break;
        console.log(`[ A.P.E.X ] yt-dlp ${kind} recusado, tentando outro player client...`);
      }
    }
    if (lastErr) throw friendlyError(lastErr, kind);

    const files = await fs.promises.readdir(dir);
    const media = files.find((f) => f.startsWith("media.") && !f.endsWith(".info.json"));
    if (!media) throw new Error("yt-dlp nao gerou arquivo (video grande demais ou indisponivel?).");
    const filePath = path.join(dir, media);
    const stat = await fs.promises.stat(filePath);
    if (!stat.size) throw new Error("yt-dlp gerou arquivo vazio.");
    if (stat.size > MAX_BYTES) {
      throw new Error("Arquivo grande demais pro WhatsApp (limite ~64MB).");
    }

    let title = "audio";
    let seconds;
    try {
      const info = JSON.parse(
        await fs.promises.readFile(path.join(dir, "media.info.json"), "utf8"),
      );
      if (info?.title) title = String(info.title);
      if (info?.duration > 0) seconds = Math.round(info.duration);
    } catch {}

    const ext = (path.extname(media).slice(1) || kind).toLowerCase();
    const buffer = await fs.promises.readFile(filePath);
    if (kind === "mp3" && ext === "m4a" && buffer.subarray(4, 8).toString("latin1") !== "ftyp") {
      throw new Error(
        "yt-dlp gerou audio invalido (container errado). Atualiza o yt-dlp/ffmpeg e tenta de novo.",
      );
    }
    if (kind === "mp3" && ext === "mp3" && !looksLikeMp3(buffer)) {
      throw new Error(
        "yt-dlp gerou arquivo .mp3 invalido (container errado). Atualiza o yt-dlp/ffmpeg e tenta de novo.",
      );
    }
    const safeTitle = title.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 80) || "media";
    return {
      buffer,
      title,
      fileName: `${safeTitle}.${ext}`,
      ext,
      seconds,
      mimetype: kind === "mp3" ? audioMimeForExt(ext) : "video/mp4",
    };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export default downloadYouTube;
