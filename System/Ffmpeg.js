// Resolve um ffmpeg utilizavel sem quebrar no Termux.
// ffmpeg-static costuma nao baixar o binario no Android (install script
// bloqueado/sem build android), entao preferimos o ffmpeg do sistema
// (pkg install ffmpeg) e so caimos pro estatico se ele existir de verdade.
import fs from "fs";
import { execFileSync } from "child_process";

let cached;

function works(cmd) {
  try {
    execFileSync(cmd, ["-version"], { stdio: "ignore", timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export function ffmpegPath() {
  if (cached !== undefined) return cached;
  const candidates = [];
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  candidates.push("ffmpeg"); // sistema (Termux: pkg install ffmpeg)
  try {
    // lazy: pacote pode nem estar instalado
    candidates.push(new URL("../node_modules/ffmpeg-static/ffmpeg", import.meta.url).pathname);
  } catch {}
  for (const c of candidates) {
    if (c !== "ffmpeg" && !fs.existsSync(c)) continue;
    if (works(c)) return (cached = c);
  }
  return (cached = null);
}

export default ffmpegPath;
