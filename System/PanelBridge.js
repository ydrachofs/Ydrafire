// Ponte do painel Base44 + slots de IA (/muse1, /muse2).
// Config e inbox ficam em data/ (fora do repo, permissao 600):
//  - data/panel-config.json: persona, autoReply e slots de IA
//    (nome, provedor, modelo, baseUrl, chave, chats com auto ligado).
//    A chave NUNCA volta pela API (so mascara) e nunca vai pro repo.
//  - data/panel-inbox.json: ultimas mensagens recebidas pro painel ler.
import fs from "fs";
import path from "path";

const dataFile = (name) =>
  process.env[name === "panel-config.json" ? "PANEL_CONFIG_FILE" : "PANEL_INBOX_FILE"] ||
  path.join(process.cwd(), "data", name);

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.promises.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}
async function writeJson(file, obj) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  await fs.promises.rename(tmp, file);
}

// ---------- Config (persona + slots de IA) ----------
const defaultSlot = (n) => ({
  name: n === 1 ? "Muse 1" : "Muse 2",
  provider: "openai", // openai (compativel) | gemini | anthropic
  model: "",
  baseUrl: "",
  apiKey: "",
  autoChats: [], // JIDs onde responde automatico quando chamada
});
const defaultConfig = () => ({
  persona: "",
  autoReply: false,
  slots: { muse1: defaultSlot(1), muse2: defaultSlot(2) },
});

let configCache = null;
let configChain = Promise.resolve();
export async function panelConfig() {
  if (!configCache) {
    const saved = await readJson(dataFile("panel-config.json"), {});
    configCache = {
      ...defaultConfig(),
      ...saved,
      slots: {
        muse1: { ...defaultSlot(1), ...(saved.slots?.muse1 || {}) },
        muse2: { ...defaultSlot(2), ...(saved.slots?.muse2 || {}) },
      },
    };
    // Chave tambem pode vir do .env (AI1_API_KEY / AI2_API_KEY etc.).
    for (const [slot, n] of [["muse1", 1], ["muse2", 2]]) {
      const envKey = process.env[`AI${n}_API_KEY`];
      if (envKey) configCache.slots[slot].apiKey = envKey;
      if (process.env[`AI${n}_NAME`]) configCache.slots[slot].name = process.env[`AI${n}_NAME`];
      if (process.env[`AI${n}_PROVIDER`]) configCache.slots[slot].provider = process.env[`AI${n}_PROVIDER`];
      if (process.env[`AI${n}_MODEL`]) configCache.slots[slot].model = process.env[`AI${n}_MODEL`];
      if (process.env[`AI${n}_BASE_URL`]) configCache.slots[slot].baseUrl = process.env[`AI${n}_BASE_URL`];
    }
  }
  return configCache;
}
export function updatePanelConfig(fn) {
  const run = async () => {
    const cfg = await panelConfig();
    const result = fn(cfg);
    await writeJson(dataFile("panel-config.json"), cfg);
    return result;
  };
  configChain = configChain.then(run, run);
  return configChain;
}
export const maskKey = (k) => (k ? `${String(k).slice(0, 3)}…${String(k).slice(-2)}` : "");
export function publicSlot(slot) {
  const { apiKey, ...rest } = slot;
  return { ...rest, hasKey: !!apiKey, keyMask: maskKey(apiKey) };
}

// ---------- Inbox pro painel ----------
const INBOX_MAX = 300;
let inboxCache = null;
let inboxChain = Promise.resolve();
export function recordInbox(entry) {
  const run = async () => {
    if (!inboxCache) inboxCache = await readJson(dataFile("panel-inbox.json"), []);
    if (!Array.isArray(inboxCache)) inboxCache = [];
    inboxCache.push({ at: Date.now(), ...entry });
    if (inboxCache.length > INBOX_MAX) inboxCache = inboxCache.slice(-INBOX_MAX);
    await writeJson(dataFile("panel-inbox.json"), inboxCache);
  };
  inboxChain = inboxChain.then(run, run).catch(() => {});
  return inboxChain;
}
export async function listInbox(since = 0) {
  if (!inboxCache) inboxCache = await readJson(dataFile("panel-inbox.json"), []);
  return (Array.isArray(inboxCache) ? inboxCache : []).filter((m) => m.at > since);
}

// ---------- Chamada de IA do slot ----------
const DEFAULT_MODELS = {
  openai: "gpt-4o-mini",
  gemini: "gemini-2.0-flash",
  anthropic: "claude-3-5-haiku-latest",
};
export async function askSlot(slot, prompt, persona = "") {
  if (!slot?.apiKey)
    throw new Error(
      `sem chave de API no ${slot?.name || "slot"} — coloca no painel Base44 (aba Fila Muse / API key) ou AI${slot === undefined ? "" : ""}_API_KEY no .env`,
    );
  const provider = String(slot.provider || "openai").toLowerCase();
  const model = slot.model || DEFAULT_MODELS[provider] || DEFAULT_MODELS.openai;
  const system =
    persona ||
    `Voce e ${slot.name}, assistente no WhatsApp do Ikaro. Responda em portugues brasileiro, direto e natural, como pessoa no grupo. Sem citar que e API.`;
  const timeout = AbortSignal.timeout(60_000);
  let res, data;
  if (provider === "gemini") {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(slot.apiKey)}`,
      {
        method: "POST",
        signal: timeout,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
        }),
      },
    );
    data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${data?.error?.message || ""}`.slice(0, 200));
    return data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("")?.trim() || "";
  }
  if (provider === "anthropic") {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: timeout,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": slot.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        system,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${data?.error?.message || ""}`.slice(0, 200));
    return data?.content?.map((c) => c.text || "").join("")?.trim() || "";
  }
  // OpenAI e compativeis (OpenRouter, Groq, DeepSeek etc. via baseUrl)
  const base = (slot.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
  res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    signal: timeout,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${slot.apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    }),
  });
  data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`IA HTTP ${res.status}: ${data?.error?.message || ""}`.slice(0, 200));
  return data?.choices?.[0]?.message?.content?.trim() || "";
}
