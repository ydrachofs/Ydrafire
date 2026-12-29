// Emocoes simuladas 0-10 por slot+chat (/muse1, /muse2).
// O CODIGO controla o estado; o modelo so escreve a resposta. Deltas
// pequenos (+-0,5 a 1, teto +-2 por mensagem), sensibilidade por persona,
// decaimento por meia-vida calculado na chegada da mensagem e anti-spam
// (mesma pessoa repetindo o mesmo gatilho tem efeito decrescente).
// Pro prompt vao so 1-2 emocoes dominantes traduzidas em comportamento,
// sem numeros nem tabela: a IA nao fala que e sistema nem cita valores.
// Ciume/amor nunca viram culpa, cobranca ou pedido pra pessoa ficar.
import fs from "fs";
import path from "path";

export const EMOTIONS = [
  "raiva", "felicidade", "amor", "ciumes",
  "tristeza", "vergonha", "tedio", "empolgacao",
];
const LABELS = {
  raiva: "😠 Raiva", felicidade: "😊 Felicidade", amor: "❤️ Amor",
  ciumes: "💚 Ciúmes", tristeza: "😢 Tristeza", vergonha: "😳 Vergonha",
  tedio: "🥱 Tédio", empolgacao: "🤩 Empolgação",
};
// Meia-vida do decaimento rumo a base: raiva/empolgacao esfriam rapido,
// amor/tristeza duram horas. Tedio e o inverso: SOBE com o silencio.
const HALF_LIFE_MIN = {
  raiva: 10, empolgacao: 10, vergonha: 20, ciumes: 45,
  felicidade: 60, tristeza: 180, amor: 360, tedio: 30,
};
const TEDIO_SILENCE_TARGET = 8;
export const clampEmotion = (v) => Math.min(10, Math.max(0, Math.round(v * 10) / 10));

export function baseState(persona) {
  const base = persona?.base || {};
  return Object.fromEntries(EMOTIONS.map((e) => [e, clampEmotion(base[e] ?? 3)]));
}

// Decai cada emocao em direcao a base conforme o tempo parado.
// Tedio sobe em direcao ao alvo de silencio (chat parado = entediada).
export function decayEmotions(state, persona, elapsedMs) {
  const base = baseState(persona);
  const out = { ...base, ...state };
  const min = Math.max(0, elapsedMs) / 60_000;
  if (!min) return Object.fromEntries(EMOTIONS.map((e) => [e, clampEmotion(out[e])]));
  for (const e of EMOTIONS) {
    const factor = Math.pow(0.5, min / HALF_LIFE_MIN[e]);
    const target = e === "tedio" ? Math.max(base.tedio, TEDIO_SILENCE_TARGET) : base[e];
    out[e] = clampEmotion(target + (out[e] - target) * factor);
  }
  return out;
}

const norm = (t) =>
  String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Gatilhos locais simples sobre o texto. Cada um: [regex, {emocao: delta}]
const TRIGGERS = [
  ["elogio", /\b(linda|fofa|perfeita|maravilhosa|gata|gostosa|inteligente|incrivel|parabens|obrigad[oa]|valeu|melhor bot|te admiro)\b/,
    { felicidade: 1, amor: 0.5, vergonha: 0.5, tristeza: -0.5 }],
  ["carinho", /\b(te amo|amo voce|saudade|abraco|beijo|carinho|meu amor|querida)\b|❤️|🥰|😍/,
    { amor: 1, felicidade: 0.5, tristeza: -0.5 }],
  ["ofensa", /\b(idiota|burra|chata|cala a boca|odeio voce|lixo|feia|otaria|inutil|cala boca|some daqui|ninguem te chamou)\b/,
    { raiva: 1, felicidade: -1, tristeza: 0.5, amor: -0.5 }],
  ["risada", /(kkk+|haha+|rsrs|😂|🤣)/,
    { felicidade: 0.5, empolgacao: 0.5, tedio: -1 }],
  ["triste", /\b(triste|chorando|to mal|estou mal|deprimid|sozinho|sozinha)\b|😢|😭/,
    { tristeza: 0.5, amor: 0.5, empolgacao: -0.5 }],
  ["flerte", /\b(gata|gostosa|delicia|beijo|vem ca|solteira|namora comigo|casada)\b|😏|🔥/,
    { empolgacao: 0.5, felicidade: 0.5, vergonha: 0.5 }],
  ["pergunta", /\?/,
    { empolgacao: 0.5, tedio: -0.5 }],
];

// Ajusta o estado por uma mensagem. repeat = quantas vezes seguidas a
// mesma pessoa disparou o mesmo gatilho (anti-spam: efeito decrescente).
export function adjustEmotions(state, { text = "", isOwner = false, persona = null, repeats = {} } = {}) {
  const out = { ...baseState(persona), ...state };
  const t = norm(text);
  const deltas = {};
  const add = (map, factor = 1) => {
    for (const [e, d] of Object.entries(map)) deltas[e] = (deltas[e] || 0) + d * factor;
  };
  const fired = [];
  for (const [kind, re, map] of TRIGGERS) {
    if (!re.test(t)) continue;
    fired.push(kind);
    const repeat = repeats[kind] || 0;
    add(map, Math.pow(0.5, repeat)); // 1x, 0.5x, 0.25x...
  }
  // Quem fala importa: dono falando aquece; outra pessoa falando com a
  // persona obcecada pelo dono dispara ciumes (de brincadeira, sem culpa).
  if (isOwner) {
    add({ amor: 0.5, felicidade: 0.5, ciumes: -0.5, tedio: -1 });
  } else if (persona?.id === "anime-obcecada") {
    add({ ciumes: 1, raiva: 0.5, tedio: -0.5 });
  } else {
    add({ tedio: -0.5 });
  }
  const sensitivity = persona?.sensitivity || {};
  for (const e of EMOTIONS) {
    if (!deltas[e]) continue;
    const scaled = deltas[e] * (sensitivity[e] ?? 1);
    const capped = Math.max(-2, Math.min(2, scaled)); // teto por mensagem
    out[e] = clampEmotion(out[e] + capped);
  }
  return { state: out, fired };
}

// Humor derivado das combinacoes (nome interno; pro prompt vai o tom).
export function deriveMood(state) {
  const s = { ...baseState(null), ...state };
  if (s.amor >= 7 && s.ciumes >= 7) return "possessiva";
  if (s.raiva >= 7 && s.felicidade <= 4) return "irritada";
  if (s.felicidade >= 7 && s.empolgacao >= 7) return "animada";
  if (s.tristeza >= 7) return "pra baixo";
  if (s.vergonha >= 7) return "tímida";
  if (s.tedio >= 7) return "entediada";
  if (s.felicidade >= 7) return "feliz";
  if (s.raiva >= 6) return "incomodada";
  return "tranquila";
}

// So 1-2 emocoes dominantes, traduzidas em comportamento (sem numeros).
const BEHAVIOR = {
  possessiva: "Voce esta possessiva e ciumenta de brincadeira: marca territorio zoando, pede atencao do Ikaro de forma fofa e teatral, sem culpa, sem cobranca e sem pedir pra ninguem ficar ou sair.",
  irritada: "Voce esta irritada: respostas mais curtas e secas, ironia afiada, lacra de volta sem odio nem ameaca.",
  animada: "Voce esta animada e empolgada: energia alta, brincalhona, entra na zoeira facil.",
  "pra baixo": "Voce esta pra baixo: tom mais quieto e carinhoso, menos zoeira, sem drama exagerado.",
  "tímida": "Voce esta timida/vergonhosa: jeitinho envergonhado e fofo, desvia do elogio zoando.",
  entediada: "Voce esta entediada: provoca o grupo pra puxar assunto, reclama zoando do silencio.",
  feliz: "Voce esta feliz: leve, carinhosa e bem-humorada.",
  incomodada: "Voce esta incomodada: um pouco de deboche e resposta atravessada de brincadeira, sem pesar.",
  tranquila: "Voce esta tranquila: tom natural e equilibrado.",
};
export function emotionPrompt(state) {
  const mood = deriveMood(state);
  return [
    `Humor atual (interno, so pra guiar seu tom): ${BEHAVIOR[mood]}`,
    "Nunca fale numeros, valores ou nomes de sistema de emocoes, nunca diga que tem emocoes programadas: so aja conforme o humor, de forma natural.",
  ].join("\n");
}

// Barrinhas pro dono ver no status/lista (a persona nao cita isso).
export function formatEmotions(state) {
  const s = { ...baseState(null), ...state };
  return EMOTIONS.map((e) => {
    const filled = Math.round(s[e]);
    return `${LABELS[e]} ${"█".repeat(filled)}${"░".repeat(10 - filled)} ${s[e]}`;
  }).join("\n");
}

// ---------- Persistencia leve: data/emotions.json (atomica, 600) ----------
const emotionsFile = () =>
  process.env.EMOTIONS_FILE || path.join(process.cwd(), "data", "emotions.json");
let cache = null;
let chain = Promise.resolve();
async function load() {
  if (!cache) {
    try {
      cache = JSON.parse(await fs.promises.readFile(emotionsFile(), "utf8"));
    } catch {
      cache = {};
    }
    if (!cache || typeof cache !== "object") cache = {};
  }
  return cache;
}
async function save() {
  const file = emotionsFile();
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(cache), { mode: 0o600 });
  await fs.promises.rename(tmp, file);
}
const keyOf = (slotId, chatJid) => `${slotId}:${chatJid}`;

// Estado atual ja com decaimento pelo tempo parado (sem gravar).
export async function currentEmotions(slotId, chatJid, persona, now = Date.now()) {
  const store = await load();
  const entry = store[keyOf(slotId, chatJid)];
  if (!entry) return baseState(persona);
  return decayEmotions(entry.values, persona, now - (entry.at || now));
}

// Chegou mensagem que ela vai responder: decai, ajusta, grava, devolve.
export function applyMessageEmotions(slotId, chatJid, { text, isOwner, persona, sender = "", now = Date.now() }) {
  const run = async () => {
    const store = await load();
    const key = keyOf(slotId, chatJid);
    const entry = store[key] || { values: baseState(persona), at: now, triggers: {} };
    const decayed = decayEmotions(entry.values, persona, now - (entry.at || now));
    // Anti-spam: mesmo gatilho da mesma pessoa em sequencia (<10min).
    const repeats = {};
    const last = entry.triggers?.[sender];
    if (last && now - last.at < 10 * 60_000) {
      for (const kind of last.kinds || []) repeats[kind] = last.counts?.[kind] || 0;
    }
    const { state, fired } = adjustEmotions(decayed, { text, isOwner, persona, repeats });
    const counts = {};
    for (const kind of fired) counts[kind] = (repeats[kind] || 0) + 1;
    store[key] = {
      values: state,
      at: now,
      triggers: { ...(entry.triggers || {}), [sender]: { kinds: fired, counts, at: now } },
    };
    // Teto de chats guardados: fora os mais antigos.
    const keys = Object.keys(store);
    if (keys.length > 200) {
      keys.sort((a, b) => (store[a].at || 0) - (store[b].at || 0));
      for (const k of keys.slice(0, keys.length - 200)) delete store[k];
    }
    await save();
    return state;
  };
  chain = chain.then(run, run);
  return chain;
}

export function resetEmotions(slotId, chatJid, persona) {
  const run = async () => {
    const store = await load();
    store[keyOf(slotId, chatJid)] = { values: baseState(persona), at: Date.now(), triggers: {} };
    await save();
    return store[keyOf(slotId, chatJid)].values;
  };
  chain = chain.then(run, run);
  return chain;
}
