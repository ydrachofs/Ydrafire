// Biblioteca de figurinhas da persona (/muse1 fig): o dono adiciona
// respondendo uma figurinha; a IA do slot "ve" a imagem (visao do
// provedor) e cataloga com descricao + tags de situacao. Na conversa,
// o catalogo entra no prompt e a persona pode terminar a resposta com
// [fig:tag] — o bot tira o marcador e manda a figurinha no contexto.
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

const DATA_DIR = path.join(process.cwd(), "data");
const FIG_DIR = path.join(DATA_DIR, "stickers");
const INDEX = path.join(DATA_DIR, "stickers.json");
const MAX_FIGS = 200;
const MAX_BYTES = 2 * 1024 * 1024;

async function readIndex() {
  try {
    const raw = JSON.parse(await fs.readFile(INDEX, "utf8"));
    return Array.isArray(raw?.stickers) ? { stickers: raw.stickers } : { stickers: [] };
  } catch {
    return { stickers: [] };
  }
}
async function writeIndex(idx) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${INDEX}.tmp-${crypto.randomBytes(4).toString("hex")}`;
  await fs.writeFile(tmp, JSON.stringify(idx, null, 2), { mode: 0o600 });
  await fs.rename(tmp, INDEX);
}

export const slugTag = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);

export async function listStickers() {
  return (await readIndex()).stickers;
}

// Figurinha salva sem a IA ver (ex.: antes da chave): redescreve agora
// que da, pra ela saber o que esta mandando e nao inventar o conteudo.
export async function redescribeMissing(slot, force = false) {
  const idx = await readIndex();
  let changed = 0;
  for (const s of idx.stickers) {
    if (s.desc && !force) continue;
    try {
      const buf = await fs.readFile(path.join(FIG_DIR, s.file));
      const seen = await describeSticker(slot, buf);
      if (seen?.desc) {
        s.desc = seen.desc;
        if (seen.tags?.length) s.tags = seen.tags;
        changed++;
      }
    } catch {}
  }
  if (changed) await writeIndex(idx);
  return changed;
}

export async function addSticker(buffer, { desc = "", tags = [], addedBy = "" } = {}) {
  if (!buffer?.length) throw new Error("figurinha vazia");
  if (buffer.length > MAX_BYTES) throw new Error("figurinha grande demais (max 2 MB)");
  const idx = await readIndex();
  if (idx.stickers.length >= MAX_FIGS) throw new Error(`biblioteca cheia (${MAX_FIGS})`);
  const id = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 12);
  const existing = idx.stickers.find((s) => s.id === id);
  if (existing) return { sticker: existing, duplicate: true };
  await fs.mkdir(FIG_DIR, { recursive: true });
  const file = `${id}.webp`;
  await fs.writeFile(path.join(FIG_DIR, file), buffer);
  const cleanTags = [...new Set(tags.map(slugTag).filter(Boolean))].slice(0, 6);
  const sticker = {
    id,
    file,
    desc: String(desc || "").slice(0, 200),
    tags: cleanTags.length ? cleanTags : [slugTag(desc) || `fig-${id.slice(0, 6)}`],
    addedBy,
    at: Date.now(),
  };
  idx.stickers.push(sticker);
  await writeIndex(idx);
  return { sticker, duplicate: false };
}

export async function removeSticker(idOrTag) {
  const idx = await readIndex();
  const q = slugTag(idOrTag);
  const i = idx.stickers.findIndex((s) => s.id === idOrTag || s.tags.includes(q));
  if (i < 0) return null;
  const [gone] = idx.stickers.splice(i, 1);
  await writeIndex(idx);
  await fs.unlink(path.join(FIG_DIR, gone.file)).catch(() => {});
  return gone;
}

export async function stickerBuffer(sticker) {
  return fs.readFile(path.join(FIG_DIR, sticker.file));
}

export function findSticker(stickers, tag) {
  const q = slugTag(tag);
  if (!q) return null;
  return (
    stickers.find((s) => s.tags.includes(q)) ||
    stickers.find((s) => s.tags.some((t) => t.includes(q) || q.includes(t))) ||
    null
  );
}

// Catalogo pro prompt: so tag + descricao curta (nunca o arquivo).
// Realismo (ideia do Claude, 2026-12-30): o CODIGO decide quando pode
// haver figurinha; a IA so escolhe qual. "1 em cada 4" no prompt nao
// funciona porque o modelo nao conta.
const figState = new Map(); // chat -> { sem, ultimo, usos: [{tag, at}] }
const SERIO = /(morr|faleceu|luto|hospital|doen[çc]|chorando|triste|ansiedade|demiti|terminei|briga|socorro|me matar|suicid)/i;
export function offerStickers(chatJid, stickers, { texto = "", recebeuFig = false } = {}) {
  const all = (stickers || []).filter((s) => s.desc);
  if (!all.length || !chatJid) return [];
  if (SERIO.test(texto)) return [];
  const st = figState.get(chatJid) || { sem: 99, ultimo: 0, usos: [] };
  figState.set(chatJid, st);
  const agora = Date.now();
  const cooldown = recebeuFig ? 45_000 : 120_000;
  if (agora - st.ultimo < cooldown) return [];
  if (!recebeuFig && st.sem < 3) return [];
  if (Math.random() > (recebeuFig ? 0.5 : 0.4)) return [];
  const recentes = new Set(st.usos.filter((u) => agora - u.at < 2 * 3600_000).map((u) => u.tags?.[0] || u.tag));
  const livres = all.filter((s) => !recentes.has(s.tags[0]));
  const oferta = (livres.length ? livres : all).sort(() => Math.random() - 0.5).slice(0, 6);
  st.oferta = new Set(oferta.map((s) => s.tags[0]));
  return oferta;
}
export function noteStickerReply(chatJid, sticker) {
  if (!chatJid) return;
  const st = figState.get(chatJid) || { sem: 99, ultimo: 0, usos: [] };
  if (sticker) {
    st.sem = 0; st.ultimo = Date.now();
    st.usos = [...st.usos.slice(-20), { tag: sticker.tags[0], at: Date.now() }];
  } else st.sem += 1;
  figState.set(chatJid, st);
}
export function stickerCatalogPrompt(stickers) {
  if (!stickers?.length) return "";
  const lines = stickers.map((s) => `- [fig:${s.tags[0]}] ${s.desc} (situacoes: ${s.tags.join(", ")})`);
  return [
    "",
    "FIGURINHAS: as opcoes abaixo sao as UNICAS que voce pode mandar agora. Se uma combinar MUITO com a emocao da sua resposta, termine com o marcador dela, ex.: \"kkkkk para [fig:risada]\". O normal e NAO mandar. A figurinha tem que expressar a MESMA emocao do seu texto (depois de carinho, nada de bronca/apaga). Na duvida, nao use. Nunca em assunto serio. Se a mensagem for so risada ou figurinha, pode responder so com o marcador, sem texto. Nunca invente marcador fora da lista nem explique o marcador. NUNCA anuncie figurinha no texto ('toma aqui sua figurinha', 'vou te mandar uma figurinha', 'mandei a figurinha'): o marcador sozinho ja envia, seu texto e so a fala; sem marcador, nao fale de enviar figurinha. NUNCA escreva o registro interno de figurinha no texto — isso e so registro interno do historico, nao e pra voce falar. Voce SABE o que cada figurinha sua mostra (a descricao): se perguntarem o que mandou ou o que esta escrito, responda pela descricao, sem inventar.",
    ...lines,
  ].join("\n");
}

// Tira [fig:tag] da resposta e devolve { text, sticker }.
export function extractStickerMarker(answer, stickers, chatJid = "") {
  const text = String(answer || "");
  const m = text.match(/\[fig:([a-z0-9-]+)\]/i);
  if (!m) return { text: text.replace(/\[(?:mandei (?:uma|a) figurinha|figurinha enviada pelo sistema):[^\]]*\]/gi, "").replace(/\s{2,}/g, " ").trim(), sticker: null };
  const clean = text
    .replace(/\[fig:[a-z0-9-]+\]/gi, "")
    .replace(/\[(?:mandei (?:uma|a) figurinha|figurinha enviada pelo sistema):[^\]]*\]/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const sticker = findSticker(stickers, m[1]);
  // So vale figurinha que estava na oferta deste chat (fora = descarta).
  const oferta = chatJid ? figState.get(chatJid)?.oferta : null;
  if (oferta && sticker && !oferta.has(sticker.tags[0])) return { text: clean, sticker: null };
  return { text: clean, sticker };
}

// Cooldown por chat: nao vira spam de figurinha.
const lastFigAt = new Map();
export function stickerCooldownOk(chatJid, minMs = 45_000) {
  const now = Date.now();
  if (now - (lastFigAt.get(chatJid) || 0) < minMs) return false;
  lastFigAt.set(chatJid, now);
  return true;
}

// Visao: descreve a figurinha com a IA do slot (Gemini/OpenAI/Anthropic).
// Retorna { desc, tags } ou null se nao der (sem chave/erro) — ai o dono
// passa a tag na mao: /muse1 fig add risada
export async function describeSticker(slot, buffer) {
  if (!slot?.apiKey || !buffer?.length) return null;
  const provider = String(slot.provider || "gemini").toLowerCase();
  const b64 = buffer.toString("base64");
  const ask =
    "Descreva esta figurinha de WhatsApp em portugues, bem curto: o que aparece, o TEXTO escrito nela exatamente (se tiver) e qual emocao/situacao ela expressa. Responda SO um JSON: {\"desc\":\"...\",\"tags\":[\"risada\",\"zoeira\"]} com 2 a 5 tags curtas de situacao (ex.: risada, ciume, carinho, vergonha, raiva, triste, surpresa, deboche, amor, sono).";
  try {
    let raw = "";
    if (provider === "gemini") {
      const model = slot.model || "gemini-3.5-flash-lite";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(slot.apiKey)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(45_000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: ask }, { inlineData: { mimeType: "image/webp", data: b64 } }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 200 },
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.candidates?.[0]?.content?.parts?.map((x) => x.text).join("") || "";
    } else if (provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(45_000),
        headers: { "Content-Type": "application/json", "x-api-key": slot.apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: slot.model || "claude-3-5-haiku-latest",
          max_tokens: 200,
          messages: [{ role: "user", content: [
            { type: "image", source: { type: "base64", media_type: "image/webp", data: b64 } },
            { type: "text", text: ask },
          ] }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.content?.map((c) => c.text || "").join("") || "";
    } else {
      const base = (slot.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(45_000),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${slot.apiKey}` },
        body: JSON.stringify({
          model: slot.model || "gpt-4o-mini",
          max_tokens: 200,
          messages: [{ role: "user", content: [
            { type: "text", text: ask },
            { type: "image_url", image_url: { url: `data:image/webp;base64,${b64}` } },
          ] }],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return null;
      raw = data?.choices?.[0]?.message?.content || "";
    }
    const json = raw.match(/\{[\s\S]*\}/);
    if (!json) return null;
    const parsed = JSON.parse(json[0]);
    const desc = String(parsed.desc || "").slice(0, 200);
    const tags = (Array.isArray(parsed.tags) ? parsed.tags : []).map(slugTag).filter(Boolean).slice(0, 6);
    if (!desc && !tags.length) return null;
    return { desc, tags };
  } catch {
    return null;
  }
}
