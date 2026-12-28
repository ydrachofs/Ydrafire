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

  async enqueue({ kind, prompt, chatJid, requester, pushName }) {
    const clean = String(prompt || "").trim().slice(0, MUSE_PROMPT_MAX);
    if (!clean) throw new Error("prompt vazio");
    if (!["image", "video"].includes(kind)) throw new Error("tipo invalido");
    return this.mutate((jobs) => {
      const active = jobs.filter(
        (j) => j.status === "pending" || j.status === "processing",
      );
      if (active.length >= MUSE_QUEUE_MAX_PENDING)
        throw new Error(
          `fila cheia (${MUSE_QUEUE_MAX_PENDING} pedidos) — espera a Muse entregar os anteriores`,
        );
      if (
        active.filter((j) => j.requester === requester).length >=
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
        status: "pending",
        attempts: 0,
        createdAt: Date.now(),
      };
      jobs.push(job);
      const position =
        jobs.filter((j) => j.status === "pending").findIndex(
          (j) => j.id === job.id,
        ) + 1;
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
