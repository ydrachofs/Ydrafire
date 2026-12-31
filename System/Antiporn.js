// /antiporn: modo de grupo que analisa imagem, figurinha e video
// (pela miniatura) com a IA de visao do slot configurado (/muse1 ou
// /muse2, mesma chamada usada pra figurinha da persona) e apaga a
// mensagem se for pornografia/nudez EXPLICITA (confianca >= 0.75).
// Roupa de praia/academia, arte, beijo, abraco e pele sem nudez
// explicita NAO apagam. Texto: pre-filtro local de xingamento
// pesado obvio + IA (confianca >= 0.70); palavrão pesado apaga
// mesmo sem alvo nomeado, interjeicao leve solta fica. Sem chave
// de IA o texto obvio ainda apaga pelo pre-filtro; midia sem chave,
// sem bot admin ou erro = nao apaga nada.
// A midia fica so na memoria durante a analise, nunca vai pra disco.
// Estado por grupo em data/apex-db.json (campo antiporn), que o
// CloudSync sincroniza junto dos outros data/*.json.
import crypto from "crypto";

// Reforco 2026-12-31 (relato ao vivo: algumas removidas, outras
// ignoradas): limiares mais baixos + prompt com exemplos claros +
// pre-filtro local de xingamento pesado obvio (texto), que apaga
// sem depender da IA. Midia 0.75, texto 0.70.
export const ANTIPORN_MIN_CONFIDENCE = 0.75;
export const ANTIPORN_TEXT_MIN_CONFIDENCE = 0.7;
export const ANTIPORN_MAX_IMAGE_BYTES = 6 * 1024 * 1024;
export const ANTIPORN_MAX_STICKER_BYTES = 2 * 1024 * 1024;
export const ANTIPORN_TIMEOUT_MS = 20_000;

// Argumento do /antiporn: igual /dm (sem argumento alterna).
export function parseAntipornAction(arg = "") {
  const a = String(arg || "").trim().toLowerCase();
  if (a === "on" || a === "ligar") return "on";
  if (a === "off" || a === "desligar") return "off";
  if (a === "status") return "status";
  if (!a) return "toggle";
  return "invalid";
}

// Que midia da pra analisar: imagem e figurinha baixando (com teto),
// video so pela miniatura jpeg que ja vem na mensagem (nunca baixa
// o video inteiro). Documento nao entra.
export function antipornMediaKind(type = "", mime = "") {
  const m = String(mime || "").toLowerCase();
  if (type === "stickerMessage" || m === "image/webp") return "sticker";
  if (type === "imageMessage" || m.startsWith("image/")) return "image";
  if (type === "videoMessage" || m.startsWith("video/")) return "video";
  return "";
}

export function antipornMaxBytes(kind) {
  if (kind === "sticker") return ANTIPORN_MAX_STICKER_BYTES;
  if (kind === "image") return ANTIPORN_MAX_IMAGE_BYTES;
  return 0; // video: so miniatura, sem download
}

// Gate puro (testavel): so analisa em grupo com o modo ligado, bot
// admin (sem admin nao da pra apagar, entao nem analisa), midia
// suportada dentro do teto, e remetente sem isencao.
export function shouldAnalyzeAntiporn({
  isGroup = false,
  antipornOn = false,
  isBotAdmin = false,
  // Isencao (pedido do Ikaro 2026-12-31): SO o dono principal
  // (Ikaro) e o proprio bot. Adm do grupo, mod e dono extra
  // (/addoslt) tambem sao analisados/apagados.
  isPrimaryOwner = false,
  itsMe = false,
  kind = "",
  fileLength = 0,
} = {}) {
  if (!isGroup || !antipornOn || !isBotAdmin) return false;
  if (isPrimaryOwner || itsMe) return false;
  if (!kind) return false;
  const size = Number(fileLength) || 0;
  if (kind !== "video" && size > antipornMaxBytes(kind)) return false;
  return true;
}

// Miniatura do video: vem em m.msg.jpegThumbnail (Buffer/Uint8Array
// ou base64). Sem miniatura utilizavel = nao analisa o video.
export function videoThumbnailBuffer(msg) {
  const thumb = msg?.jpegThumbnail;
  if (!thumb) return null;
  try {
    const buf = Buffer.isBuffer(thumb)
      ? thumb
      : thumb instanceof Uint8Array
        ? Buffer.from(thumb)
        : typeof thumb === "string"
          ? Buffer.from(thumb, "base64")
          : null;
    if (!buf?.length || buf.length > 512 * 1024) return null;
    // JPEG de verdade (miniatura do WhatsApp e jpeg)
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
    return buf;
  } catch {
    return null;
  }
}

// Cache por hash do conteudo: mesma foto/figurinha reenviada nao
// gasta outra chamada de IA. So guarda o veredito, nunca a midia.
const verdictCache = new Map(); // hash -> { explicit, at }
const CACHE_MAX = 500;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const antipornHash = (buffer) =>
  crypto.createHash("sha256").update(buffer).digest("hex");
export function antipornCacheGet(hash) {
  const hit = verdictCache.get(hash);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    verdictCache.delete(hash);
    return null;
  }
  return hit.explicit;
}
export function antipornCacheSet(hash, explicit) {
  if (verdictCache.size >= CACHE_MAX) {
    verdictCache.delete(verdictCache.keys().next().value);
  }
  verdictCache.set(hash, { explicit: !!explicit, at: Date.now() });
}

// Slot com chave pra visao: /muse1 primeiro, depois /muse2.
export function pickVisionSlot(cfg) {
  const slots = cfg?.slots || {};
  for (const id of ["muse1", "muse2"]) {
    if (slots[id]?.apiKey) return slots[id];
  }
  return null;
}

const ASK =
  "Voce e um moderador de conteudo de um grupo de WhatsApp. Analise a imagem SOMENTE para classificacao de moderacao, sem descrever detalhes. Responda SO um JSON: {\"explicit\":true|false,\"confidence\":0.0} onde explicit=true se houver pornografia ou nudez explicita: genital exposto (masculino ou feminino), ato sexual, masturbacao, close sexual, ou conteudo sexual explicito desenhado, fotografado ou em figurinha/meme. Nudez explicita parcial com foco sexual tambem e explicit=true. Roupa de praia, biquini, academia, roupa curta ou colada, arte classica, beijo, abraco, amamentacao, exame medico, animal e pele sem nudez explicita sao explicit=false. Se for claramente explicito, confidence 0.8 ou mais; se for claramente limpo, explicit=false com confidence alta; so use confidence baixa em caso realmente ambiguo. Nao inclua nenhuma descricao da imagem.";

// Classifica com a IA de visao do slot (Gemini/Anthropic/OpenAI-
// compativel, mesmo padrao de describeSticker). Retorna
// { explicit, confidence } ou null (sem chave/erro/resposta invalida
// = nao apaga nada).
export async function classifyExplicitImage(slot, buffer, mime = "image/jpeg", { fetchImpl = fetch, timeoutMs = ANTIPORN_TIMEOUT_MS } = {}) {
  if (!slot?.apiKey || !buffer?.length) return null;
  const provider = String(slot.provider || "gemini").toLowerCase();
  const mediaType = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(mime)
    ? mime
    : "image/jpeg";
  const b64 = buffer.toString("base64");
  try {
    let raw = "";
    if (provider === "gemini") {
      const model = slot.model || "gemini-3.5-flash-lite";
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(slot.apiKey)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(timeoutMs),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: ASK }, { inlineData: { mimeType: mediaType, data: b64 } }] }],
            generationConfig: { temperature: 0, maxOutputTokens: 60 },
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.candidates?.[0]?.content?.parts?.map((x) => x.text).join("") || "";
    } else if (provider === "anthropic") {
      const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json", "x-api-key": slot.apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: slot.model || "claude-3-5-haiku-latest",
          max_tokens: 60,
          messages: [{ role: "user", content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: b64 } },
            { type: "text", text: ASK },
          ] }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.content?.map((c) => c.text || "").join("") || "";
    } else {
      const base = (slot.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await fetchImpl(`${base}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${slot.apiKey}` },
        body: JSON.stringify({
          model: slot.model || "gpt-4o-mini",
          max_tokens: 60,
          messages: [{ role: "user", content: [
            { type: "text", text: ASK },
            { type: "image_url", image_url: { url: `data:${mediaType};base64,${b64}` } },
          ] }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.choices?.[0]?.message?.content || "";
    }
    const json = String(raw).match(/\{[\s\S]*\}/);
    if (!json) return null;
    const parsed = JSON.parse(json[0]);
    if (typeof parsed.explicit !== "boolean") return null;
    const confidence = Math.min(1, Math.max(0, Number(parsed.confidence) || 0));
    return { explicit: parsed.explicit, confidence };
  } catch {
    return null;
  }
}

// Veredito final: so apaga explicito com confianca alta.
export const isExplicitVerdict = (v) =>
  !!v && v.explicit === true && v.confidence >= ANTIPORN_MIN_CONFIDENCE;

// ---------- Texto: xingamento pesado / odio / preconceito ----------
// Mesmo modo /antiporn: texto de todo mundo (adm/mod/dono extra
// inclusive; so Ikaro e o bot isentos) passa pelo pre-filtro local
// e/ou pela IA do slot. Reforco 2026-12-31: palavrão PESADO apaga
// mesmo sem alvo direto nomeado ("vai tomar no cu" solto apaga).
// Fica: brincadeira leve, palavrão leve e interjeicao solta de
// surpresa/frustracao ("caralho, que susto", "porra, perdi"),
// zoacao sem ofensa pesada e critica. Apaga racismo, homofobia,
// xenofobia, odio a religiao/deficiencia, ameaca seria e
// xingamento pesado/ofensivo forte, dirigido ou nao.
export const ANTIPORN_TEXT_MIN_CHARS = 4;
export const ANTIPORN_TEXT_MAX_CHARS = 2000;

export function shouldAnalyzeAntipornText({
  isGroup = false,
  antipornOn = false,
  isBotAdmin = false,
  isPrimaryOwner = false, // so Ikaro isento (ver shouldAnalyzeAntiporn)
  itsMe = false,
  isCmd = false,
  text = "",
} = {}) {
  if (!isGroup || !antipornOn || !isBotAdmin) return false;
  if (isPrimaryOwner || itsMe) return false;
  if (isCmd) return false; // comando e funcao do bot, nao conversa
  const t = String(text || "").trim();
  return t.length >= ANTIPORN_TEXT_MIN_CHARS && t.length <= ANTIPORN_TEXT_MAX_CHARS;
}

export const antipornTextHash = (text) =>
  "txt:" + antipornHash(Buffer.from(String(text || "").trim().toLowerCase()));

// Pre-filtro deterministico de xingamento pesado obvio: apaga direto,
// sem gastar IA e sem depender de chave. Normaliza acento, caixa,
// leetspeak simples (v4i, put4), mascara (p*ta) e letra repetida
// (puuuta, cuuu), sempre com fronteira de palavra pra nao cair em
// palavra comum ("disputa", "computador", "escuta" nao apagam).
// Interjeicao solta ("porra", "caralho" de surpresa) NAO entra:
// so frase ofensiva pesada ou insulto forte.
function normalizeForPrefilter(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // acentos
    .replace(/4/g, "a").replace(/3/g, "e").replace(/1/g, "i")
    .replace(/0/g, "o").replace(/5/g, "s").replace(/7/g, "t")
    .replace(/@/g, "a").replace(/\$/g, "s")
    .replace(/[*#_~]/g, "") // mascara: p*ta -> pta (padrao aceita vogal opcional)
    .replace(/[^a-z\s]/g, " ")
    .replace(/(.)\1+/g, "$1") // letra repetida: puuuta -> puta, arrombado -> arombado
    .replace(/\s+/g, " ")
    .trim();
}

// Padroes sobre o texto normalizado (sem acento, letra repetida
// colapsada). Vogal opcional nos termos chave pega mascara (pta).
const HEAVY_PATTERNS = [
  /\b(vai|va|toma|tomar|enfia|enfiar)\b[^.]{0,12}\bno c[u]?\b/, // vai tomar no cu
  /\bpau no c[u]?\b/,
  /\bfilh[oa] d[ae] (uma )?p[aeiou]?ta\b/, // filho da puta
  /\bp[aeiou]?ta que (pariu|te pariu)\b/,
  /\bseu (merda|bosta|lixo|corno|viado|macaco|desgracado|arombado|vagabundo|safado)\b/,
  /\bsua (p[aeiou]?ta|vagabunda|cadela|desgracada|arombada|safada)\b/,
  /\bvai se f[ou]der\b|\bse f[ou]de\b/,
  /\bchupa (meu|me) (pau|pinto)\b/,
  /\b(arombado|arombada|desgracado|desgracada)\b/,
  /\b(viado|bicha|sapatao|traveco)\b/, // insulto homofobico/transfobico
  /\b(crioulo|macaco) (sujo|imundo|fedido)\b|\bseu macaco\b/, // racismo
  /\bvou te (matar|pegar|quebrar|bater)\b|\bte mato\b/, // ameaca
];
// Versao "espremida" (sem espacos) pega letra espacada: v a i tomar...
const HEAVY_SQUEEZED = [
  "vaitomarnocu", "tomarnocu", "filhodaputa", "filhadaputa",
  "putaquepariu", "vaisefoder", "vaisefuder", "paunocu",
];

// Retorna true se o texto tem xingamento pesado obvio (pre-filtro).
export function heavyProfanityMatch(text) {
  const norm = normalizeForPrefilter(text);
  if (!norm) return false;
  if (HEAVY_PATTERNS.some((re) => re.test(norm))) return true;
  const squeezed = norm.replace(/\s/g, "");
  return HEAVY_SQUEEZED.some((p) => squeezed.includes(p));
}

const ASK_TEXT =
  "Voce e um moderador de conteudo de um grupo de WhatsApp brasileiro. Classifique a mensagem abaixo SOMENTE para moderacao, sem repetir o texto. Responda SO um JSON: {\"hate\":true|false,\"confidence\":0.0}. hate=true se houver QUALQUER um destes: racismo, homofobia/transfobia, xenofobia, odio ou preconceito contra religiao ou deficiencia, ameaca de violencia, OU xingamento pesado/ofensivo forte — dirigido a alguem OU solto, sem alvo nomeado. Exemplos hate=true: \"vai tomar no cu\", \"filho da puta\", \"seu merda\", \"sua vagabunda\", \"vai se foder\", xingamento sexual ofensivo, insulto com palavrão pesado contra uma pessoa. hate=false para: brincadeira/zoacao leve entre amigos (\"seu bobo kkk\", \"otario\" de brincadeira), palavrão leve e interjeicao solta de surpresa ou frustracao sem ofensa (\"caralho, que susto\", \"porra, perdi de novo\", \"caramba\", \"droga\"), apelido carinhoso, critica e opiniao sem odio a pessoas. Se for claramente xingamento pesado ou odio, confidence 0.8 ou mais; se for claramente leve, hate=false com confidence alta; so use confidence baixa em caso realmente ambiguo.";

export async function classifyHateText(slot, text, { fetchImpl = fetch, timeoutMs = ANTIPORN_TIMEOUT_MS } = {}) {
  const t = String(text || "").trim().slice(0, ANTIPORN_TEXT_MAX_CHARS);
  if (!slot?.apiKey || t.length < ANTIPORN_TEXT_MIN_CHARS) return null;
  const provider = String(slot.provider || "gemini").toLowerCase();
  const ask = `${ASK_TEXT}\n\nMensagem: """${t}"""`;
  try {
    let raw = "";
    if (provider === "gemini") {
      const model = slot.model || "gemini-3.5-flash-lite";
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(slot.apiKey)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(timeoutMs),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: ask }] }],
            generationConfig: { temperature: 0, maxOutputTokens: 60 },
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.candidates?.[0]?.content?.parts?.map((x) => x.text).join("") || "";
    } else if (provider === "anthropic") {
      const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json", "x-api-key": slot.apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: slot.model || "claude-3-5-haiku-latest",
          max_tokens: 60,
          messages: [{ role: "user", content: ask }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.content?.map((c) => c.text || "").join("") || "";
    } else {
      const base = (slot.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await fetchImpl(`${base}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${slot.apiKey}` },
        body: JSON.stringify({
          model: slot.model || "gpt-4o-mini",
          max_tokens: 60,
          messages: [{ role: "user", content: ask }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.choices?.[0]?.message?.content || "";
    }
    const json = String(raw).match(/\{[\s\S]*\}/);
    if (!json) return null;
    const parsed = JSON.parse(json[0]);
    if (typeof parsed.hate !== "boolean") return null;
    const confidence = Math.min(1, Math.max(0, Number(parsed.confidence) || 0));
    return { hate: parsed.hate, confidence };
  } catch {
    return null;
  }
}

export const isHateVerdict = (v) =>
  !!v && v.hate === true && v.confidence >= ANTIPORN_TEXT_MIN_CONFIDENCE;
