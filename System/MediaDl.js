// Download de midia generico p/ /dl, /tt, /mp3, /mp4 etc.
//
// Lições dos bugs ao vivo:
// - Mandar {video:{url}}/{audio:{url}} deixa o fetch pro Baileys, sem
//   User-Agent: CDN de TikTok/IG/FB responde 403 e o envio morre ou
//   vira mensagem fantasma. Aqui baixa o buffer antes, com UA de
//   navegador, timeout, teto de tamanho e validacao do container.
// - Mimetype tem que bater com os bytes: mp3 declarado audio/mpeg com
//   externalAdReply quebrado aparecia na tela do bot e nao chegava no
//   usuario. Audio de musica vai em m4a (AAC, audio/mp4), formato que
//   o proprio WhatsApp usa, ptt:false e sem contextInfo.
// - API externa fora do ar nao pode ser beco sem saida: yt-dlp local
//   baixa TikTok/IG/FB/X/Threads/SoundCloud/Pinterest direto.
import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { ffmpegPath } from "./Ffmpeg.js";
import { resolveYtDlp } from "./YouTubeDl.js";

export const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
const UA =
  "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

// Detecta o container pelos magic bytes. Retorna {ext, mimetype, kind}.
export function sniffMedia(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const head = buffer.subarray(0, 16);
  const ascii = head.toString("latin1");
  if (ascii.startsWith("\xff\xd8\xff")) return { ext: "jpg", mimetype: "image/jpeg", kind: "image" };
  if (ascii.startsWith("\x89PNG")) return { ext: "png", mimetype: "image/png", kind: "image" };
  if (ascii.startsWith("GIF8")) return { ext: "gif", mimetype: "image/gif", kind: "image" };
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP")
    return { ext: "webp", mimetype: "image/webp", kind: "image" };
  if (ascii.slice(4, 8) === "ftyp") {
    const brand = ascii.slice(8, 12);
    if (/M4A|M4B|mp42|isom|iso2|avc1/.test(brand) && /M4A|M4B/.test(brand))
      return { ext: "m4a", mimetype: "audio/mp4", kind: "audio" };
    return { ext: "mp4", mimetype: "video/mp4", kind: "video" };
  }
  if (ascii.startsWith("ID3") || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))
    return { ext: "mp3", mimetype: "audio/mpeg", kind: "audio" };
  if (ascii.startsWith("OggS")) return { ext: "ogg", mimetype: "audio/ogg; codecs=opus", kind: "audio" };
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3)
    return { ext: "webm", mimetype: "video/webm", kind: "video" };
  return null;
}

export async function fetchMediaBuffer(url, opts = {}) {
  const max = opts.maxBytes || MAX_MEDIA_BYTES;
  const fetchFn = opts.fetchFn || fetch;
  const res = await fetchFn(url, {
    headers: { "User-Agent": UA, Accept: "*/*" },
    signal: AbortSignal.timeout(opts.timeoutMs || 60000),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`CDN respondeu HTTP ${res.status} ao baixar a midia`);
  const len = Number(res.headers?.get?.("content-length") || 0);
  if (len > max) throw new Error("Arquivo grande demais pro WhatsApp (limite ~64MB).");
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error("CDN devolveu arquivo vazio");
  if (buffer.length > max) throw new Error("Arquivo grande demais pro WhatsApp (limite ~64MB).");
  const sniff = sniffMedia(buffer);
  if (!sniff) {
    const ct = res.headers?.get?.("content-type") || "";
    if (/text\/html|application\/json/.test(ct))
      throw new Error("CDN devolveu pagina/erro em vez da midia (link expirado?)");
  }
  return { buffer, sniff, contentType: res.headers?.get?.("content-type") || "" };
}

function run(cmd, args, timeout = 180000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) { err.stderr = stderr; reject(err); }
        else resolve({ stdout, stderr });
      });
  });
}

export function buildGenericArgs(kind, url, outTemplate, ffmpeg) {
  const args = [
    "--no-playlist", "--no-warnings", "--no-progress",
    "--socket-timeout", "30", "--retries", "3", "--fragment-retries", "3",
    "--max-filesize", String(MAX_MEDIA_BYTES),
    "--write-info-json", "-o", outTemplate,
  ];
  if (ffmpeg && ffmpeg !== "ffmpeg") args.push("--ffmpeg-location", path.dirname(ffmpeg));
  if (kind === "audio") {
    args.push("-f", "bestaudio/best", "-x", "--audio-format", "m4a", "--audio-quality", "5");
  } else {
    args.push(
      "-f",
      "bv*[height<=720][ext=mp4][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=720][ext=mp4]+ba/b[height<=720][ext=mp4]/b[height<=720]/best",
      "--merge-output-format", "mp4",
    );
  }
  args.push("--", url);
  return args;
}

// Baixa qualquer URL que o yt-dlp entende. kind: "video" | "audio".
export async function downloadWithYtDlp(url, kind = "video", opts = {}) {
  const runner = opts.runner || run;
  const bin = opts.bin || (await resolveYtDlp());
  if (!bin) throw new Error("yt-dlp nao instalado (Termux: pkg install yt-dlp | Colab: pip install -U yt-dlp)");
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "apex-dl-"));
  try {
    const template = path.join(dir, "media.%(ext)s");
    const ffmpeg = opts.ffmpeg ?? ffmpegPath();
    try {
      await runner(bin.cmd, [...bin.prefixArgs, ...buildGenericArgs(kind, url, template, ffmpeg)]);
    } catch (err) {
      const raw = `${err?.stderr || ""}\n${err?.message || ""}`;
      if (/login|cookies|private|not available|Sign in/i.test(raw))
        throw new Error("Conteudo privado ou exigindo login — nao da pra baixar.");
      if (/max-filesize|File is larger/i.test(raw))
        throw new Error("Arquivo grande demais pro WhatsApp (limite ~64MB).");
      const line = raw.split("\n").find((l) => /ERROR/i.test(l)) || err.message;
      throw new Error(`yt-dlp falhou: ${String(line).replace(/^ERROR:\s*/i, "").slice(0, 180)}`);
    }
    const files = await fs.promises.readdir(dir);
    const media = files.find((f) => f.startsWith("media.") && !f.endsWith(".info.json"));
    if (!media) throw new Error("yt-dlp nao gerou arquivo (grande demais ou indisponivel?)");
    const buffer = await fs.promises.readFile(path.join(dir, media));
    if (!buffer.length || buffer.length > MAX_MEDIA_BYTES)
      throw new Error("Arquivo grande demais pro WhatsApp (limite ~64MB).");
    let title = "media", seconds;
    try {
      const info = JSON.parse(await fs.promises.readFile(path.join(dir, "media.info.json"), "utf8"));
      if (info?.title) title = String(info.title);
      if (info?.duration > 0) seconds = Math.round(info.duration);
    } catch {}
    const sniff = sniffMedia(buffer);
    const ext = (path.extname(media).slice(1) || sniff?.ext || (kind === "audio" ? "m4a" : "mp4")).toLowerCase();
    return {
      buffer, title, seconds, ext,
      fileName: `${title.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 80) || "media"}.${ext}`,
      mimetype: sniff?.mimetype || (kind === "audio" ? "audio/mp4" : "video/mp4"),
      kind: sniff?.kind || kind,
    };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// Converte audio qualquer (mp3 da API, musica do TikTok) pra m4a AAC.
export async function convertToM4a(buffer, opts = {}) {
  const ffmpeg = opts.ffmpeg ?? ffmpegPath();
  if (!ffmpeg) return null;
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "apex-aud-"));
  try {
    const inp = path.join(dir, "in.bin");
    const out = path.join(dir, "out.m4a");
    await fs.promises.writeFile(inp, buffer);
    await run(ffmpeg, ["-y", "-i", inp, "-vn", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out], 120000);
    const converted = await fs.promises.readFile(out);
    return converted.length ? converted : null;
  } catch {
    return null;
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// Conteudo pronto pro sendMessage a partir de buffer baixado.
// Audio sempre m4a quando possivel; imagem webp vai como documento
// (imageMessage webp nao renderiza no Android).
export async function mediaContent({ buffer, sniff, title, seconds, caption }) {
  const s = sniff || sniffMedia(buffer);
  if (!s) throw new Error("Formato de midia nao reconhecido");
  if (s.kind === "audio") {
    if (s.ext !== "m4a") {
      const m4a = await convertToM4a(buffer);
      if (m4a) buffer = m4a;
    }
    const content = { audio: buffer, mimetype: "audio/mp4", ptt: false };
    if (seconds > 0) content.seconds = Math.round(seconds);
    return content;
  }
  if (s.kind === "video") {
    if (s.ext === "webm") throw new Error("Video em webm nao toca no WhatsApp; tenta outro link");
    return { video: buffer, mimetype: "video/mp4", ...(caption ? { caption } : {}) };
  }
  if (s.ext === "webp")
    return { document: buffer, mimetype: "image/webp", fileName: `${title || "imagem"}.webp` };
  return { image: buffer, ...(caption ? { caption } : {}) };
}

// Baixa URL da API/CDN e ja devolve conteudo; se o CDN recusar, yt-dlp.
export async function sendUrlOrFallback(Apex, m, url, { kind = "video", caption, fallbackUrl } = {}) {
  try {
    const { buffer, sniff } = await fetchMediaBuffer(url);
    await Apex.sendMessage(m.from, await mediaContent({ buffer, sniff, caption }), { quoted: m });
    return "cdn";
  } catch (err) {
    console.log(`[ A.P.E.X ] CDN falhou (${err.message}), usando yt-dlp...`);
    const file = await downloadWithYtDlp(fallbackUrl || url, kind);
    await Apex.sendMessage(m.from, await mediaContent({ ...file, caption }), { quoted: m });
    return "yt-dlp";
  }
}
