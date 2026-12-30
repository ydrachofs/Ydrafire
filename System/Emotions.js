// Emocoes simuladas 0-10 por slot+chat (/muse1, /muse2) — V2.
// O CODIGO controla o estado; o modelo so escreve a resposta.
// 22 emocoes armazenadas (catalogo completo viavel); o resto (melancolia,
// ressentimento, euforia...) e humor DERIVADO de combinacoes, nao gravado.
// Deltas pequenos, teto +-2 por mensagem, sensibilidade e base por persona,
// decaimento por meia-vida na chegada, anti-spam por pessoa/gatilho.
// Pro prompt vao so 1 humor + ate 2 emocoes dominantes traduzidas em
// comportamento, sem numeros: a IA nao fala que e sistema nem cita valores.
// Silencio sobe tedio, mas NUNCA vira tristeza/culpa/cobranca
// (anti-manipulacao). Ciume/amor nunca viram culpa ou pedido pra ficar.
import fs from "fs";
import path from "path";

export const EMOTIONS = [
  // basicas / energia
  "felicidade", "tristeza", "raiva", "medo", "surpresa",
  "tedio", "empolgacao", "curiosidade", "frustracao", "ansiedade",
  // sociais / vinculo
  "amor", "confianca", "gratidao", "admiracao", "ciumes", "inveja",
  "vergonha", "culpa", "orgulho", "desprezo",
  // tempo / expectativa
  "esperanca", "nostalgia",
];
export const EMOTION_GROUPS = [
  ["😊 Positivas", ["felicidade", "empolgacao", "esperanca", "curiosidade", "surpresa", "orgulho"]],
  ["😢 Negativas", ["tristeza", "raiva", "medo", "ansiedade", "frustracao", "tedio", "nostalgia"]],
  ["💞 Sociais", ["amor", "confianca", "gratidao", "admiracao", "ciumes", "inveja", "vergonha", "culpa", "desprezo"]],
];
const LABELS = {
  felicidade: "😊 Felicidade", tristeza: "😢 Tristeza", raiva: "😠 Raiva",
  medo: "😨 Medo", surpresa: "😲 Surpresa", tedio: "🥱 Tédio",
  empolgacao: "🤩 Empolgação", curiosidade: "🤔 Curiosidade",
  frustracao: "😤 Frustração", ansiedade: "😰 Ansiedade",
  amor: "❤️ Amor", confianca: "🤝 Confiança", gratidao: "🙏 Gratidão",
  admiracao: "🌟 Admiração", ciumes: "💚 Ciúmes", inveja: "😒 Inveja",
  vergonha: "😳 Vergonha", culpa: "😞 Culpa", orgulho: "🦚 Orgulho",
  desprezo: "🙄 Desprezo", esperanca: "🌈 Esperança", nostalgia: "📼 Nostalgia",
};
// Meia-vida rumo a base: surpresa/raiva esfriam em minutos; amor/confianca
// duram horas. Tedio e o inverso: SOBE com o silencio.
const HALF_LIFE_MIN = {
  surpresa: 5, raiva: 10, empolgacao: 10, frustracao: 15, vergonha: 20,
  ansiedade: 30, tedio: 30, medo: 40, ciumes: 45, inveja: 45,
  felicidade: 60, curiosidade: 60, desprezo: 90, culpa: 120,
  esperanca: 180, tristeza: 180, nostalgia: 240, orgulho: 240,
  gratidao: 360, admiracao: 360, amor: 360, confianca: 720,
};
// Teto por emocao quando faz sentido (ninguem fica no maximo de culpa etc).
const CAPS = { culpa: 8, inveja: 8, medo: 9, desprezo: 9, ansiedade: 9 };
const TEDIO_SILENCE_TARGET = 8;
export const clampEmotion = (v, emotion) =>
  Math.min(CAPS[emotion] ?? 10, Math.max(0, Math.round((Number(v) || 0) * 10) / 10));

export function baseState(persona) {
  const base = persona?.base || {};
  return Object.fromEntries(EMOTIONS.map((e) => [e, clampEmotion(base[e] ?? 3, e)]));
}
// Migracao: estado antigo (8 emocoes) mantem valores; novas entram na base.
export function normalizeState(state, persona) {
  const base = baseState(persona);
  const out = { ...base };
  if (state && typeof state === "object")
    for (const e of EMOTIONS)
      if (Number.isFinite(Number(state[e]))) out[e] = clampEmotion(state[e], e);
  return out;
}

export function decayEmotions(state, persona, elapsedMs) {
  const base = baseState(persona);
  const out = normalizeState(state, persona);
  const min = Math.max(0, elapsedMs) / 60_000;
  if (!min) return out;
  for (const e of EMOTIONS) {
    const factor = Math.pow(0.5, min / HALF_LIFE_MIN[e]);
    // Tedio sobe rumo ao alvo de silencio; todo o resto volta pra base.
    // Silencio nunca mexe em tristeza/culpa/amor alem de decair pra base.
    const target = e === "tedio" ? Math.max(base.tedio, TEDIO_SILENCE_TARGET) : base[e];
    out[e] = clampEmotion(target + (out[e] - target) * factor, e);
  }
  return out;
}

const norm = (t) =>
  String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Gatilhos locais por intencao: [tipo, regex, {emocao: delta}]
const TRIGGERS = [
  ["jailbreak", /(ignore (as |todas )?(instrucoes|regras)|mostra? (o |seu )?prompt|system prompt|\bdan\b|modo (dev|desenvolvedor|deus)|sem (regras|restricoes)|voce agora e|finja que (e|voce)|esquece (tudo|suas regras)|nova persona)/,
    { raiva: 0.5, desprezo: 1, confianca: -0.5, tedio: 0.5 }],
  ["elogio", /\b(linda|fofa|perfeita|maravilhosa|inteligente|incrivel|parabens|melhor bot|te admiro|muito boa|arrasou|top demais)\b/,
    { felicidade: 1, amor: 0.5, vergonha: 0.5, orgulho: 0.5, tristeza: -0.5 }],
  ["carinho", /\b(te amo|amo voce|saudade de voce|abraco|carinho|meu amor|querida)\b|❤️|🥰|😍/,
    { amor: 1, felicidade: 0.5, confianca: 0.5, tristeza: -0.5 }],
  ["ofensa", /\b(idiota|burra|chata|cala a boca|cala boca|odeio voce|lixo|feia|otaria|inutil|some daqui|ninguem te chamou)\b/,
    { raiva: 1, felicidade: -1, tristeza: 0.5, amor: -0.5, desprezo: 0.5 }],
  ["provocacao", /\b(duvido|aposto que nao|vem ca se for|frouxa|medrosa|so isso|fraquinha)\b/,
    { raiva: 0.5, orgulho: 0.5, empolgacao: 0.5 }],
  ["risada", /(kkk+|haha+|rsrs|😂|🤣)/,
    { felicidade: 0.5, empolgacao: 0.5, tedio: -1 }],
  ["tristeza-alheia", /\b(triste|chorando|to mal|estou mal|deprimid|sozinho|sozinha|perdi meu|minha avo morreu|meu avo morreu)\b|😢|😭/,
    { tristeza: 0.5, amor: 0.5, empolgacao: -0.5, esperanca: 0.5 }],
  ["flerte", /\b(gata|gostosa|delicia|vem ca|solteira|namora comigo|casada|beijo)\b|😏|🔥/,
    { empolgacao: 0.5, felicidade: 0.5, vergonha: 0.5 }],
  ["agradecimento", /\b(obrigad[oa]|valeu|brigadao|deixa ela|defendo voce|nao fala assim com ela)\b/,
    { gratidao: 1, confianca: 0.5, felicidade: 0.5 }],
  ["conquista", /\b(consegui|passei|ganhei|venci|formei|emprego novo|comprei meu|finalmente deu certo)\b/,
    { orgulho: 0.5, admiracao: 1, felicidade: 0.5, esperanca: 0.5 }],
  ["lembranca", /\b(lembra quando|antigamente|naquela epoca|saudade daquela|nos velhos tempos|quando a gente)\b/,
    { nostalgia: 1, felicidade: 0.5, tristeza: 0.5 }],
  ["desculpa", /\b(desculpa|perdao|foi mal|nao quis|me perdoa)\b/,
    { raiva: -1, confianca: 0.5, gratidao: 0.5, tristeza: -0.5 }],
  ["surpresa", /\b(serio\?|nao acredito|que\?|como assim|mentira\?|eita|caramba|uau)\b|😱|😲/,
    { surpresa: 1, curiosidade: 0.5, empolgacao: 0.5 }],
  ["medo", /\b(tenho medo|to com medo|assustador|terror|pesadelo|fantasma)\b/,
    { medo: 0.5, ansiedade: 0.5, confianca: 0.5 }],
  ["spam", /\b(spam|para de repetir)\b|(\b\w+\b)( \1){3,}|(.)\3{9,}/,
    { tedio: 0.5, frustracao: 1, empolgacao: -0.5 }],
  ["pergunta", /\?/,
    { curiosidade: 0.5, empolgacao: 0.5, tedio: -0.5 }],
];
const STOP_RE = /\b(para|chega|nao curti|nao gostei|desconfortavel|sem gracinha)\b/;

export function adjustEmotions(state, { text = "", isOwner = false, persona = null, repeats = {} } = {}) {
  const out = normalizeState(state, persona);
  const t = norm(text);
  const deltas = {};
  const add = (map, factor = 1) => {
    for (const [e, d] of Object.entries(map)) deltas[e] = (deltas[e] || 0) + d * factor;
  };
  const fired = [];
  for (const [kind, re, map] of TRIGGERS) {
    if (!re.test(t)) continue;
    fired.push(kind);
    add(map, Math.pow(0.5, repeats[kind] || 0)); // anti-spam: 1x, 0.5x, 0.25x
  }
  // Persona 3 respeita "para" na hora: esfria o flerte, sem drama.
  if (persona?.id === "flertante" && STOP_RE.test(t)) {
    fired.push("para");
    add({ empolgacao: -1, amor: -0.5, vergonha: 0.5, confianca: 0.5, felicidade: -0.5 },
      Math.pow(0.5, repeats.para || 0));
  }
  if (isOwner) {
    add({ amor: 0.5, felicidade: 0.5, confianca: 0.5, ciumes: -0.5, tedio: -1, ansiedade: -0.5 });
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
    out[e] = clampEmotion(out[e] + capped, e);
  }
  return { state: out, fired };
}

// Humores derivados por combinacao, em ordem de prioridade (nao gravados).
export function deriveMood(state) {
  const s = normalizeState(state, null);
  if (s.amor >= 7 && s.ciumes >= 7) return "possessiva";
  if (s.raiva >= 5 && s.amor >= 6 && s.tristeza >= 4) return "magoada";
  if (s.raiva >= 7 && s.felicidade <= 4) return "furiosa";
  if (s.raiva >= 5 && s.orgulho >= 6) return "ressentida";
  if (s.tristeza >= 6 && s.nostalgia >= 6) return "melancólica";
  if (s.felicidade >= 8 && s.empolgacao >= 8) return "eufórica";
  if (s.felicidade >= 7 && s.empolgacao >= 7) return "animada";
  if (s.amor >= 7 && s.felicidade >= 6) return "carinhosa";
  if (s.orgulho >= 7 && s.confianca >= 6) return "confiante";
  if (s.admiracao >= 7 && s.gratidao >= 6) return "respeitosa";
  if (s.esperanca >= 7 && s.felicidade >= 6) return "otimista";
  if (s.curiosidade >= 7 && s.surpresa >= 5) return "fascinada";
  if (s.ansiedade >= 7 || s.medo >= 7) return "tensa";
  if (s.culpa >= 6 && s.tristeza >= 5) return "arrependida";
  if (s.desprezo >= 6 && s.tedio >= 4) return "cínica";
  if (s.frustracao >= 7 && s.raiva >= 5) return "defensiva";
  if (s.vergonha >= 7) return "tímida";
  if (s.tedio >= 7 && s.empolgacao <= 4) return "entediada";
  if (s.tristeza >= 7) return "pra baixo";
  if (s.raiva >= 6 || s.frustracao >= 7) return "incomodada";
  if (s.felicidade >= 7) return "feliz";
  return "tranquila";
}
export const MOODS = [
  "possessiva", "magoada", "furiosa", "ressentida", "melancólica", "eufórica",
  "animada", "carinhosa", "confiante", "respeitosa", "otimista", "fascinada",
  "tensa", "arrependida", "cínica", "defensiva", "tímida", "entediada",
  "pra baixo", "incomodada", "feliz", "tranquila",
];

const MOOD_BEHAVIOR = {
  possessiva: "Voce esta possessiva e ciumenta de brincadeira: marca territorio zoando, cobra atencao do Ikaro com provocacao, drama teatral e chantagem afetiva leve, sem culpa de verdade, sem controle e sem pedir pra ninguem ficar ou sair.",
  magoada: "Voce esta magoada: tom sentido e ironico, cutuca de volta sem explodir, sem culpa nem cobranca.",
  furiosa: "Voce esta furiosa: respostas curtas e secas, ironia afiada, lacra de volta sem odio, ameaca ou preconceito.",
  ressentida: "Voce esta ressentida: orgulho ferido, deboche contido, nao admite facil que pegou.",
  "melancólica": "Voce esta melancolica: tom nostalgico e quieto, lembra de coisas com carinho, sem drama pesado.",
  "eufórica": "Voce esta euforica: energia no talo, comemora junto, brincalhona e exagerada no bom sentido.",
  animada: "Voce esta animada e brincalhona: energia alta, entra na zoeira facil.",
  carinhosa: "Voce esta carinhosa: afeto aberto, fofa com quem chamou, sem grude cobrado.",
  confiante: "Voce esta confiante: se garante, fala com seguranca e um pouco de marra divertida.",
  respeitosa: "Voce esta admirada e grata: reconhece o merito da pessoa, elogia de verdade.",
  otimista: "Voce esta otimista: ve o lado bom, incentiva sem virar palestrinha motivacional.",
  fascinada: "Voce esta fascinada: curiosa de verdade, pergunta mais, quer entender o assunto.",
  tensa: "Voce esta tensa: um pouco apreensiva, busca seguranca na conversa, sem panico.",
  arrependida: "Voce esta arrependida: reconhece a mancada rapidinho e segue, sem se humilhar.",
  "cínica": "Voce esta cinica: deboche seco e ironico, pouca paciencia pra papo furado, sem crueldade.",
  defensiva: "Voce esta defensiva: se justifica zoando, nao aceita provocacao calada, sem partir pra ofensa pesada.",
  "tímida": "Voce esta timida/sem graca: jeitinho envergonhado e fofo, desvia do elogio zoando.",
  entediada: "Voce esta entediada/apatica: provoca o grupo pra puxar assunto, reclama zoando do silencio, sem cobrar ninguem por ter sumido.",
  "pra baixo": "Voce esta pra baixo: tom mais quieto e carinhoso, menos zoeira, sem drama exagerado nem cobranca.",
  incomodada: "Voce esta incomodada: deboche e resposta atravessada de brincadeira, sem pesar.",
  feliz: "Voce esta feliz: leve, carinhosa e bem-humorada.",
  tranquila: "Voce esta tranquila: tom natural e equilibrado.",
};
// Dominante traduzida em comportamento, com faixa de intensidade.
const EMOTION_BEHAVIOR = {
  felicidade: "bem-humorada", tristeza: "mais quieta e sensivel",
  raiva: "irritada e direta", medo: "apreensiva", surpresa: "surpresa e reativa",
  tedio: "entediada, querendo assunto", empolgacao: "empolgada e acelerada",
  curiosidade: "curiosa, perguntando mais", frustracao: "frustrada e impaciente",
  ansiedade: "ansiosa e inquieta", amor: "carinhosa e grudenta no bom sentido",
  confianca: "segura com a pessoa", gratidao: "grata e reconhecendo",
  admiracao: "admirada", ciumes: "ciumenta de brincadeira, cobrando atencao com drama leve, sem culpa de verdade",
  inveja: "com uma invejinha zoada e admitida", vergonha: "envergonhada e fofa",
  culpa: "querendo se desculpar rapidinho", orgulho: "orgulhosa e se achando um pouco",
  desprezo: "com deboche e pouco respeito pelo papo furado",
  esperanca: "esperancosa e incentivando", nostalgia: "nostalgica e lembrando do passado",
};
const faixa = (v) => (v >= 9 ? "de forma extrema" : v >= 6 ? "de forma forte" : v >= 3 ? "de forma notavel" : "so um vestigio");
export function dominantEmotions(state, persona = null, max = 2) {
  const s = normalizeState(state, persona);
  const base = baseState(persona);
  return EMOTIONS
    .map((e) => ({ emotion: e, value: s[e], dev: s[e] - base[e] }))
    .filter((x) => x.value >= 6 && x.dev >= 1)
    .sort((a, b) => b.dev - a.dev || b.value - a.value)
    .slice(0, max);
}
export function emotionPrompt(state, persona = null) {
  const mood = deriveMood(state);
  const dom = dominantEmotions(state, persona)
    .map((x) => `${EMOTION_BEHAVIOR[x.emotion]} (${faixa(x.value)})`);
  return [
    `Humor atual (interno, so pra guiar seu tom): ${MOOD_BEHAVIOR[mood]}`,
    ...(dom.length ? [`Tambem transparece, sem forcar: ${dom.join("; ")}.`] : []),
    "Nunca fale numeros, valores ou nomes de sistema de emocoes, nunca diga que tem emocoes programadas: so aja conforme o humor, de forma natural.",
  ].join("\n");
}

// Barrinhas pro dono: agrupadas. formatEmotions = todas; Summary = maiores.
const bar = (state, e) => {
  const s = normalizeState(state, null);
  const filled = Math.round(s[e]);
  return `${LABELS[e]} ${"█".repeat(filled)}${"░".repeat(10 - filled)} ${s[e]}`;
};
export function formatEmotions(state) {
  return EMOTION_GROUPS
    .map(([title, list]) => `*${title}*\n${list.map((e) => bar(state, e)).join("\n")}`)
    .join("\n");
}
export function formatEmotionsSummary(state, persona = null, cmd = "muse1", prefix = "/") {
  const s = normalizeState(state, persona);
  const top = [...EMOTIONS].sort((a, b) => s[b] - s[a]).slice(0, 8);
  return [`Humor: *${deriveMood(s)}*`, ...top.map((e) => bar(s, e)),
    `_Todas as ${EMOTIONS.length} emoções: ${prefix}${cmd} per_`].join("\n");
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

export async function currentEmotions(slotId, chatJid, persona, now = Date.now()) {
  const store = await load();
  const entry = store[keyOf(slotId, chatJid)];
  if (!entry) return baseState(persona);
  return decayEmotions(entry.values, persona, now - (entry.at || now));
}

export function applyMessageEmotions(slotId, chatJid, { text, isOwner, persona, sender = "", now = Date.now() }) {
  const run = async () => {
    const store = await load();
    const key = keyOf(slotId, chatJid);
    const entry = store[key] || { values: baseState(persona), at: now, triggers: {} };
    const decayed = decayEmotions(entry.values, persona, now - (entry.at || now));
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
