// Figurinha sem depender do sharp (wa-sticker-formatter quebra no Termux:
// nao existe build sharp-android-arm64v8 e o import no topo derrubava o bot).
// Tenta o formatter de forma lazy; se falhar, converte com ffmpeg do sistema.
import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { ffmpegPath } from "./Ffmpeg.js";

let formatterPromise;
function loadFormatter() {
  if (!formatterPromise) {
    formatterPromise = import("wa-sticker-formatter").catch((e) => {
      console.log("[ A.P.E.X ] wa-sticker-formatter indisponivel, usando ffmpeg:", e.message.split("\n")[0]);
      return null;
    });
  }
  return formatterPromise;
}

async function toBufferInput(input) {
  if (Buffer.isBuffer(input)) return input;
  if (typeof input === "string" && /^https?:\/\//.test(input)) {
    const res = await fetch(input);
    if (!res.ok) throw new Error(`download falhou: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  return fs.promises.readFile(input); // caminho local
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const bin = ffmpegPath();
    if (!bin) return reject(new Error("ffmpeg nao encontrado (rode: pkg install ffmpeg)"));
    execFile(bin, args, { timeout: 60_000 }, (err, _out, stderr) => {
      if (err) reject(new Error(`ffmpeg: ${String(stderr).split("\n").filter(Boolean).pop() || err.message}`));
      else resolve();
    });
  });
}

async function ffmpegSticker(input, { type = "full", quality = 70 } = {}) {
  const buf = await toBufferInput(input);
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sticker-"));
  const inFile = path.join(dir, "in");
  const outFile = path.join(dir, "out.webp");
  try {
    await fs.promises.writeFile(inFile, buf);
    const vf =
      type === "crop"
        ? "scale=512:512:force_original_aspect_ratio=increase,crop=512:512,fps=15,format=rgba"
        : "scale=512:512:force_original_aspect_ratio=decrease,fps=15,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000";
    await runFfmpeg([
      "-y", "-i", inFile,
      "-vf", vf,
      "-c:v", "libwebp", "-lossless", "0", "-q:v", String(quality),
      "-loop", "0", "-preset", "default", "-an",
      "-t", "10", outFile,
    ]);
    return await fs.promises.readFile(outFile);
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// input: Buffer | caminho | URL. Retorna Buffer webp 512x512.
export async function makeSticker(input, opts = {}) {
  const fmt = await loadFormatter();
  if (fmt?.Sticker) {
    try {
      const sticker = new fmt.Sticker(input, {
        pack: opts.pack,
        author: opts.author,
        type: opts.type === "crop" ? fmt.StickerTypes.CROPPED : fmt.StickerTypes.FULL,
        categories: ["🤩", "🎉"],
        id: "12345",
        quality: opts.quality ?? 70,
        background: "transparent",
      });
      return await sticker.toBuffer();
    } catch (e) {
      console.log("[ A.P.E.X ] formatter falhou, fallback ffmpeg:", e.message.split("\n")[0]);
    }
  }
  return ffmpegSticker(input, opts);
}

export default makeSticker;
