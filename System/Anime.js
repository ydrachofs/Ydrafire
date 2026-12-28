// /anime: gera imagem estilo anime via Pollinations (gratis, sem chave).
// Tier anonimo: 1 imagem/45s por IP, modelo sana, ate 768x768.
// Fila serializa pedidos pra nao bater no limite; 402/429 espera o
// Retry-After (teto 50s) e tenta mais uma vez.
const API_BASE = "https://image.pollinations.ai/prompt/";
const TIMEOUT_MS = Number(process.env.ANIME_TIMEOUT_MS) || 90_000;

export function buildAnimeUrl(prompt, seed = Math.floor(Math.random() * 1e9)) {
  const styled =
    `${prompt}, anime style, vibrant colors, detailed, ` +
    `high quality anime illustration, cel shading`;
  const params = new URLSearchParams({
    width: "768",
    height: "768",
    seed: String(seed),
    safe: "true",
  });
  return `${API_BASE}${encodeURIComponent(styled)}?${params}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchImage(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { "User-Agent": "A.P.E.X-Bot/1.0" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 402 || res.status === 429) {
    const retryAfter = Number(res.headers?.get?.("retry-after")) || 45;
    const err = new Error(`limite gratis da API, tenta em ${retryAfter}s`);
    err.retryAfterSec = Math.min(retryAfter, 50);
    throw err;
  }
  if (!res.ok) throw new Error(`API respondeu HTTP ${res.status}`);
  const type = res.headers?.get?.("content-type") || "";
  if (!type.startsWith("image/")) {
    throw new Error(`API nao devolveu imagem (${type || "sem tipo"})`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) throw new Error("imagem gerada veio vazia");
  return buffer;
}

let queue = Promise.resolve();

export function generateAnime(prompt, fetchImpl = fetch) {
  const run = async () => {
    const url = buildAnimeUrl(prompt);
    try {
      return await fetchImage(url, fetchImpl);
    } catch (err) {
      if (!err.retryAfterSec) throw err;
      console.log(
        `[ A.P.E.X ] /anime no limite gratis, aguardando ${err.retryAfterSec}s...`,
      );
      await sleep(err.retryAfterSec * 1000);
      return fetchImage(buildAnimeUrl(prompt), fetchImpl);
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}
