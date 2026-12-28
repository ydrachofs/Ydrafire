// /anime: gera imagem estilo anime via Pollinations (gratis, sem chave).
// Tier anonimo: 1 imagem/45s por IP, ate 768x768. Fila serializa pedidos.
// 402/429 espera o Retry-After (teto 50s) uma vez. 5xx (ex.: 503, comum
// quando o modelo padrao esta sobrecarregado/filtra o prompt) tenta de
// novo com seed nova e backoff; so desiste depois de 3 tentativas.
const API_BASE = "https://image.pollinations.ai/prompt/";
const TIMEOUT_MS = Number(process.env.ANIME_TIMEOUT_MS) || 90_000;
const RETRY_DELAYS_MS = [3_000, 8_000];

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
  if (!res.ok) {
    const err = new Error(`API respondeu HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const type = res.headers?.get?.("content-type") || "";
  if (!type.startsWith("image/")) {
    throw new Error(`API nao devolveu imagem (${type || "sem tipo"})`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) throw new Error("imagem gerada veio vazia");
  return buffer;
}

let queue = Promise.resolve();

export function generateAnime(prompt, fetchImpl = fetch, opts = {}) {
  const delays = opts.retryDelaysMs ?? RETRY_DELAYS_MS;
  const run = async () => {
    let waitedLimit = false;
    let lastErr;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await fetchImage(buildAnimeUrl(prompt), fetchImpl);
      } catch (err) {
        lastErr = err;
        if (err.retryAfterSec && !waitedLimit) {
          waitedLimit = true;
          console.log(
            `[ A.P.E.X ] /anime no limite gratis, aguardando ${err.retryAfterSec}s...`,
          );
          await sleep(err.retryAfterSec * 1000);
          attempt--; // espera de limite nao consome tentativa de 5xx
          continue;
        }
        const retryable = err.status >= 500 || err.name === "TimeoutError";
        if (!retryable || attempt === delays.length) break;
        console.log(
          `[ A.P.E.X ] /anime falhou (${err.message}), nova tentativa em ${delays[attempt] / 1000}s...`,
        );
        await sleep(delays[attempt]);
      }
    }
    if (lastErr?.status >= 500) {
      throw new Error(
        `API de imagem fora do ar agora (HTTP ${lastErr.status}), tenta de novo em 1 min`,
      );
    }
    throw lastErr;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}
