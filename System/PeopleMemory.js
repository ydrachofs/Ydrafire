// Memoria por pessoa: a IA lembra com quem ja conversou e o que rolou,
// pra reagir diferente com cada um. Salva em data/people-memory.json
// (sincroniza pro Supabase via CloudSync).
import fs from "fs";
import path from "path";

const FILE = path.join(process.cwd(), "data", "people-memory.json");
let cache = null;
let chain = Promise.resolve();

function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    cache = {};
  }
  return cache;
}
function save() {
  const data = JSON.stringify(cache, null, 2);
  chain = chain.then(async () => {
    await fs.promises.mkdir(path.dirname(FILE), { recursive: true });
    const tmp = FILE + ".tmp";
    await fs.promises.writeFile(tmp, data, { mode: 0o600 });
    await fs.promises.rename(tmp, FILE);
  }).catch(() => {});
  return chain;
}

const cleanId = (id) => String(id || "").replace(/[^0-9a-zA-Z@._-]/g, "").slice(0, 80);

// Registra uma troca com a pessoa (o que ela disse + o que a IA respondeu).
export function rememberPerson(slotId, senderId, senderName, userText, aiText) {
  const id = cleanId(senderId);
  if (!id || !userText) return;
  const db = load();
  const key = `${slotId}:${id}`;
  const p = db[key] || { name: "", firstAt: Date.now(), lastAt: 0, talks: 0, turns: [] };
  if (senderName) p.name = String(senderName).slice(0, 40);
  p.lastAt = Date.now();
  p.talks += 1;
  p.turns.push({ at: Date.now(), user: String(userText).slice(0, 300), ai: String(aiText || "").slice(0, 300) });
  p.turns = p.turns.slice(-30);
  db[key] = p;
  // Nao deixa crescer infinito: mantem as 500 pessoas mais recentes.
  const keys = Object.keys(db);
  if (keys.length > 500) {
    keys.sort((a, b) => (db[a].lastAt || 0) - (db[b].lastAt || 0));
    for (const k of keys.slice(0, keys.length - 500)) delete db[k];
  }
  save();
}

// Texto pro prompt: quem e a pessoa e o resumo das conversas anteriores.
export function personMemoryPrompt(slotId, senderId, senderName) {
  const id = cleanId(senderId);
  if (!id) return "";
  const p = load()[`${slotId}:${id}`];
  if (!p || !p.turns.length) {
    return senderName ? `\nVoce ainda nao conversou com ${senderName} antes (ou nao lembra).` : "";
  }
  const dias = Math.floor((Date.now() - p.firstAt) / 86400000);
  const linhas = p.turns.slice(-8).map((t) => `- ele(a): "${t.user}" / voce: "${t.ai}"`);
  return [
    "",
    `MEMORIA DESSA PESSOA: voce ja conversou com ${p.name || senderName || "essa pessoa"} ${p.talks} vez(es)${dias > 0 ? `, desde ha ${dias} dia(s)` : " hoje"}. Reaja como quem lembra dela: use o que ja rolou, apelidos, zoacoes e assuntos anteriores quando fizer sentido, sem ficar recitando a lista.`,
    "Ultimas trocas com ela:",
    ...linhas,
  ].join("\n");
}

export function knownPeople(slotId) {
  const db = load();
  return Object.entries(db)
    .filter(([k]) => k.startsWith(`${slotId}:`))
    .map(([, p]) => p)
    .sort((a, b) => b.lastAt - a.lastAt);
}
