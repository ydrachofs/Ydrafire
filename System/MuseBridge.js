// Ponte /muse: fila persistente de pedidos de imagem/video para a Muse
// (assistente do Ikaro) processar fora do bot e devolver a midia pronta.
//
// Fluxo:
//  1. Ikaro manda "/muse foto ..." ou "/muse video ..." no WhatsApp.
//  2. O pedido entra na fila (data/muse-queue.json, sobrevive a restart)
//     e o bot loga "[MUSE_QUEUE] ..." no terminal.
//  3. A Muse le a fila pela API local (GET /api/muse/queue), gera a
//     midia e chama POST /api/muse/queue/:id/complete com a URL publica
//     do arquivo; o bot baixa o buffer validado e envia no chat de origem.
//  4. Se nao der, POST .../fail avisa o chat com o motivo.
//
// /cl (clonar voz): dono/mod responde um audio com /cl, o bot baixa e
// salva em data/voice-clone/ e enfileira kind "voice-clone" com o
// caminho do arquivo, pra Muse pegar a amostra depois (a fila e o
// audio sincronizam com o Supabase quando o CloudSync esta ligado).
//
// Seguranca: endpoints so localhost + token (env MUSE_BRIDGE_TOKEN ou
// arquivo data/muse-bridge-token.txt gerado 1x, permissao 600). Nada de
// segredo no repo. So dono/mod cria pedido (checado no plugin).
import fs from "fs";
import path from "path";
import crypto from "crypto";

export const MUSE_QUEUE_MAX_PENDING = 10;
export const MUSE_QUEUE_MAX_PER_USER = 3;
export const MUSE_PROMPT_MAX = 1000;
const JOB_TTL_MS = 24 * 60 * 60 * 1000;
const KEEP_FINISHED = 50;

export function defaultQueueFile() {
  return (
    process.env.MUSE_QUEUE_FILE ||
    path.join(process.cwd(), "data", "muse-queue.json")
  );
}

export const VOICE_CLONE_MAX_BYTES = 32 * 1024 * 1024;

export function voiceCloneDir() {
  return (
    process.env.VOICE_CLONE_DIR ||
    path.join(process.cwd(), "data", "voice-clone")
  );
}

// Extensao pelo mimetype do WhatsApp (nota de voz = ogg/opus).
export function audioExtension(mimetype = "") {
  const mime = String(mimetype).toLowerCase();
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac"))
    return "m4a";
  if (mime.includes("wav")) return "wav";
  return "ogg";
}

// A mensagem marcada e um audio? Aceita nota de voz/audio e documento
// de audio (arquivo .mp3 mandado como documento). Retorna infos ou null.
export function quotedAudioInfo(quoted) {
  if (!quoted) return null;
  const msg = quoted.msg || {};
  const mimetype = String(msg.mimetype || "");
  const isAudio =
    quoted.type === "audioMessage" ||
    (quoted.type === "documentMessage" && mimetype.startsWith("audio/"));
  if (!isAudio) return null;
  return {
    mimetype: mimetype || "audio/ogg; codecs=opus",
    seconds: Number(msg.seconds) || 0,
    ptt: Boolean(msg.ptt),
  };
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

// Salva a amostra em data/voice-clone/voice-<timestamp>-<rand>.<ext>
// (permissao 600) e devolve o caminho relativo, que e o que vai na fila.
export async function saveVoiceCloneAudio(
  buffer,
  { mimetype = "", dir = voiceCloneDir(), now = new Date() } = {},
) {
  if (!buffer?.length) throw new Error("audio vazio");
  if (buffer.length > VOICE_CLONE_MAX_BYTES)
    throw new Error(
      `audio maior que ${formatBytes(VOICE_CLONE_MAX_BYTES)} — manda um mais curto`,
    );
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const fileName = `voice-${stamp}-${crypto.randomBytes(3).toString("hex")}.${audioExtension(mimetype)}`;
  await fs.promises.mkdir(dir, { recursive: true });
  const absPath = path.join(dir, fileName);
  await fs.promises.writeFile(absPath, buffer, { mode: 0o600 });
  const rel = path.relative(process.cwd(), absPath).split(path.sep).join("/");
  return {
    fileName,
    filePath: rel.startsWith("..") ? absPath : rel,
    sizeBytes: buffer.length,
  };
}

export function parseMuseRequest(inputCMD, text) {
  const raw = String(text || "").trim();
  if (inputCMD === "musevideo") return { kind: "video", prompt: raw };
  if (inputCMD === "musefoto" || inputCMD === "museimagem")
    return { kind: "image", prompt: raw };
  const m = raw.match(/^(video|vídeo|foto|imagem|img)\b[:\s-]*/i);
  if (m) {
    const kind = /^(video|vídeo)$/i.test(m[1]) ? "video" : "image";
    return { kind, prompt: raw.slice(m[0].length).trim() };
  }
  return { kind: "image", prompt: raw };
}

export class MuseQueue {
  constructor(file = defaultQueueFile()) {
    this.file = file;
    this.jobs = null;
    this.chain = Promise.resolve();
  }

  async load() {
    if (this.jobs) return this.jobs;
    try {
      const parsed = JSON.parse(await fs.promises.readFile(this.file, "utf8"));
      this.jobs = Array.isArray(parsed?.jobs) ? parsed.jobs : [];
    } catch {
      this.jobs = [];
    }
    return this.jobs;
  }

  // Serializa leitura+escrita: dois comandos ao mesmo tempo nao se apagam.
  mutate(fn) {
    const run = async () => {
      const jobs = await this.load();
      const result = fn(jobs);
      this.prune(jobs);
      await this.save(jobs);
      return result;
    };
    this.chain = this.chain.then(run, run);
    return this.chain;
  }

  prune(jobs, now = Date.now()) {
    for (const job of jobs) {
      if (
        (job.status === "pending" || job.status === "processing") &&
        now - job.createdAt > JOB_TTL_MS
      ) {
        job.status = "failed";
        job.error = "pedido expirou na fila (24h sem processamento)";
        job.finishedAt = now;
      }
    }
    const finished = jobs.filter(
      (j) => j.status === "done" || j.status === "failed",
    );
    if (finished.length > KEEP_FINISHED) {
      const drop = new Set(
        finished
          .sort((a, b) => (a.finishedAt || 0) - (b.finishedAt || 0))
          .slice(0, finished.length - KEEP_FINISHED)
          .map((j) => j.id),
      );
      this.jobs = jobs.filter((j) => !drop.has(j.id));
    }
  }

  async save(jobs) {
    await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fs.promises.writeFile(
      tmp,
      JSON.stringify({ jobs: this.jobs ?? jobs }, null, 2),
      { mode: 0o600 },
    );
    await fs.promises.rename(tmp, this.file);
  }

  async enqueue({
    kind,
    prompt,
    chatJid,
    requester,
    pushName,
    filePath,
    fileName,
    seconds,
    sizeBytes,
    mimetype,
  }) {
    const isVoiceClone = kind === "voice-clone";
    const clean =
      String(prompt || "").trim().slice(0, MUSE_PROMPT_MAX) ||
      (isVoiceClone ? "amostra de voz pra clonar (/cl)" : "");
    if (!clean) throw new Error("prompt vazio");
    if (!["image", "video", "voice-clone"].includes(kind))
      throw new Error("tipo invalido");
    if (isVoiceClone && !filePath)
      throw new Error("voice-clone sem caminho do arquivo");
    return this.mutate((jobs) => {
      const active = jobs.filter(
        (j) => j.status === "pending" || j.status === "processing",
      );
      // Amostra de voz nao disputa com foto/video: o dono pode mandar
      // varias seguidas sem travar a fila de geracao (e vice-versa).
      const sameKind = active.filter((j) =>
        isVoiceClone ? j.kind === "voice-clone" : j.kind !== "voice-clone",
      );
      if (sameKind.length >= MUSE_QUEUE_MAX_PENDING)
        throw new Error(
          `fila cheia (${MUSE_QUEUE_MAX_PENDING} pedidos) — espera a Muse entregar os anteriores`,
        );
      if (
        !isVoiceClone &&
        sameKind.filter((j) => j.requester === requester).length >=
          MUSE_QUEUE_MAX_PER_USER
      )
        throw new Error(
          `voce ja tem ${MUSE_QUEUE_MAX_PER_USER} pedidos na fila — espera entregar`,
        );
      const job = {
        id: crypto.randomBytes(6).toString("hex"),
        kind,
        prompt: clean,
        chatJid,
        requester,
        pushName: pushName || "",
        ...(isVoiceClone
          ? {
              filePath,
              fileName: fileName || path.basename(filePath),
              seconds: Number(seconds) || 0,
              sizeBytes: Number(sizeBytes) || 0,
              mimetype: mimetype || "",
            }
          : {}),
        status: "pending",
        attempts: 0,
        createdAt: Date.now(),
      };
      jobs.push(job);
      const position =
        jobs
          .filter(
            (j) =>
              j.status === "pending" &&
              (isVoiceClone
                ? j.kind === "voice-clone"
                : j.kind !== "voice-clone"),
          )
          .findIndex((j) => j.id === job.id) + 1;
      return { job, position };
    });
  }

  async list(status) {
    return this.mutate((jobs) =>
      jobs
        .filter((j) => !status || j.status === status)
        .map((j) => ({ ...j })),
    );
  }

  async claim(id) {
    return this.mutate((jobs) => {
      const job = jobs.find((j) => j.id === id);
      if (!job) return null;
      if (job.status !== "pending" && job.status !== "processing")
        return { ...job, conflict: true };
      job.status = "processing";
      job.claimedAt = Date.now();
      job.attempts += 1;
      return { ...job };
    });
  }

  async finish(id, status, extra = {}) {
    return this.mutate((jobs) => {
      const job = jobs.find((j) => j.id === id);
      if (!job) return null;
      job.status = status;
      job.finishedAt = Date.now();
      Object.assign(job, extra);
      return { ...job };
    });
  }

  // Envio falhou depois de gerar: volta pra fila pra tentar de novo.
  async requeue(id, error) {
    return this.mutate((jobs) => {
      const job = jobs.find((j) => j.id === id);
      if (!job) return null;
      job.status = "pending";
      job.error = String(error || "").slice(0, 300);
      return { ...job };
    });
  }
}

let shared = null;
export function museQueue() {
  if (!shared) shared = new MuseQueue();
  return shared;
}

// Token da API local: env ou arquivo gerado 1x em data/ (fora do repo).
export function museBridgeToken() {
  if (process.env.MUSE_BRIDGE_TOKEN) return process.env.MUSE_BRIDGE_TOKEN;
  const file = path.join(process.cwd(), "data", "muse-bridge-token.txt");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing) return existing;
  } catch {}
  const token = crypto.randomBytes(24).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, token + "\n", { mode: 0o600 });
  return token;
}

export function isPublicHttpsUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(host) ||
    host === "::1"
  )
    return false;
  return true;
}
