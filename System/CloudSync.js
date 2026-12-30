// Sincroniza os dados do bot com o Supabase (plano free), pra nao perder
// nada quando o Colab/host cai. Sem SUPABASE_URL/SUPABASE_KEY no .env,
// nao faz nada (continua 100% local).
// Tabela: apex_kv (key text primary key, value jsonb, updated_at timestamptz)
// Arquivos sincronizados: data/*.json (banco, emocoes, figurinhas-index,
// painel, fila) + data/stickers/*.webp e data/voice-clone/* (amostras
// do /cl) em base64. Sessao do WhatsApp NAO vai pra nuvem (credencial
// fica no aparelho).
import fs from "fs";
import path from "path";

const URL_ = () => (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = () => process.env.SUPABASE_KEY || "";
export const cloudEnabled = () => !!(URL_() && KEY());

const headers = () => ({
  apikey: KEY(),
  Authorization: `Bearer ${KEY()}`,
  "Content-Type": "application/json",
});

async function kvGet(key) {
  const r = await fetch(`${URL_()}/rest/v1/apex_kv?key=eq.${encodeURIComponent(key)}&select=value,updated_at`, {
    headers: headers(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`supabase get ${r.status}`);
  const rows = await r.json();
  return rows?.[0] || null;
}

async function kvSet(key, value) {
  const r = await fetch(`${URL_()}/rest/v1/apex_kv`, {
    method: "POST",
    headers: { ...headers(), Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ key, value, updated_at: new Date().toISOString() }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`supabase set ${r.status}: ${(await r.text()).slice(0, 120)}`);
}

const DATA = path.join(process.cwd(), "data");
function localFiles() {
  const out = [];
  try {
    for (const f of fs.readdirSync(DATA)) {
      if (f.endsWith(".json")) out.push(path.join(DATA, f));
    }
    const figDir = path.join(DATA, "stickers");
    if (fs.existsSync(figDir)) {
      for (const f of fs.readdirSync(figDir)) {
        if (f.endsWith(".webp")) out.push(path.join(figDir, f));
      }
    }
    const voiceDir = path.join(DATA, "voice-clone");
    if (fs.existsSync(voiceDir)) {
      for (const f of fs.readdirSync(voiceDir)) {
        if (/\.(ogg|mp3|m4a|wav)$/i.test(f)) out.push(path.join(voiceDir, f));
      }
    }
  } catch {}
  return out;
}
const relKey = (file) => "file:" + path.relative(process.cwd(), file).split(path.sep).join("/");

// Restaura da nuvem o que nao existe local (host novo/Colab que caiu).
export async function cloudRestore() {
  if (!cloudEnabled()) return 0;
  let n = 0;
  try {
    const r = await fetch(`${URL_()}/rest/v1/apex_kv?key=like.file:*&select=key,value`, {
      headers: headers(),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`supabase list ${r.status}`);
    for (const row of await r.json()) {
      const rel = row.key.slice(5);
      if (!rel.startsWith("data/") || rel.includes("..")) continue;
      const dest = path.join(process.cwd(), rel);
      if (fs.existsSync(dest)) continue; // local manda
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (row.value?.b64) fs.writeFileSync(dest, Buffer.from(row.value.b64, "base64"));
      else fs.writeFileSync(dest, JSON.stringify(row.value?.json ?? {}, null, 2));
      n++;
    }
    if (n) console.log(`[ A.P.E.X ] Supabase: restaurei ${n} arquivo(s) de dados da nuvem`);
  } catch (e) {
    console.error("[ A.P.E.X ] Supabase restore falhou:", e.message);
  }
  return n;
}

// Sobe o que mudou (por mtime+tamanho) a cada minuto.
const seen = new Map();
export async function cloudPush() {
  if (!cloudEnabled()) return 0;
  let n = 0;
  for (const file of localFiles()) {
    try {
      const st = fs.statSync(file);
      const sig = `${st.mtimeMs}:${st.size}`;
      if (seen.get(file) === sig) continue;
      if (st.size > 16 * 1024 * 1024) continue; // nao entope o Supabase
      const value = file.endsWith(".json")
        ? { json: JSON.parse(fs.readFileSync(file, "utf8")) }
        : { b64: fs.readFileSync(file).toString("base64") };
      await kvSet(relKey(file), value);
      seen.set(file, sig);
      n++;
    } catch (e) {
      console.error("[ A.P.E.X ] Supabase push falhou:", path.basename(file), e.message);
    }
  }
  if (n) console.log(`[ A.P.E.X ] Supabase: subi ${n} arquivo(s) de dados`);
  return n;
}

export function startCloudSync() {
  if (!cloudEnabled()) return;
  console.log("[ A.P.E.X ] Supabase ligado: dados sincronizando com a nuvem");
  cloudRestore().then(() => cloudPush()).catch(() => {});
  setInterval(() => cloudPush().catch(() => {}), 60_000).unref?.();
}
