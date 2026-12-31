// Donos extras do bot (/addoslt): alem do Ikaro (dono principal,
// fixo no codigo), ele pode dar dono pra outra pessoa. Os extras
// ficam em data/owners.json, que o CloudSync sincroniza junto dos
// outros data/*.json. So o dono principal adiciona/remove dono;
// dono extra e mod NAO dao dono pra ninguem e ninguem remove o Ikaro.
import fs from "fs";
import path from "path";

// LID do Ikaro, dono principal. Nunca sai da lista.
export const PRIMARY_OWNER = "174672746430610";

// Aceita JID (@s.whatsapp.net), LID (@lid), numero com/sem DDI e
// sufixo de aparelho (:12). Retorna so os digitos, ou "" se invalido.
export function normalizeOwnerId(id) {
  const digits = String(id || "")
    .split("@")[0]
    .split(":")[0]
    .replace(/[^0-9]/g, "");
  if (digits.length < 8 || digits.length > 16) return "";
  return digits;
}

export const isPrimaryOwnerId = (id) =>
  normalizeOwnerId(id) === PRIMARY_OWNER;

export function ownersFilePath() {
  return (
    process.env.OWNERS_PATH ||
    path.join(process.cwd(), "data", "owners.json")
  );
}

// Le os donos extras do arquivo (sem o principal, sem duplicados).
// Arquivo ausente/corrompido = lista vazia, nunca derruba o bot.
export function loadExtraOwners(file = ownersFilePath()) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const list = Array.isArray(raw) ? raw : raw?.owners;
    if (!Array.isArray(list)) return [];
    return [
      ...new Set(
        list
          .map(normalizeOwnerId)
          .filter((id) => id && id !== PRIMARY_OWNER),
      ),
    ];
  } catch {
    return [];
  }
}

// Escrita atomica (tmp + rename), igual aos outros dados do bot.
export function saveExtraOwners(owners, file = ownersFilePath()) {
  const clean = [
    ...new Set(
      (owners || [])
        .map(normalizeOwnerId)
        .filter((id) => id && id !== PRIMARY_OWNER),
    ),
  ];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ owners: clean }, null, 2));
  fs.renameSync(tmp, file);
  return clean;
}

function syncGlobalOwner(id, present) {
  if (!Array.isArray(global.owner)) return;
  if (present && !global.owner.includes(id)) global.owner.push(id);
  if (!present && id !== PRIMARY_OWNER)
    global.owner = global.owner.filter((o) => o !== id);
}

// Adiciona dono extra e ja vale na hora (global.owner), sem reiniciar.
// Retorna { ok, reason: "added"|"already"|"primary"|"invalid", id, owners }
export function addExtraOwner(id, file = ownersFilePath()) {
  const digits = normalizeOwnerId(id);
  if (!digits) return { ok: false, reason: "invalid", id: "", owners: loadExtraOwners(file) };
  if (digits === PRIMARY_OWNER)
    return { ok: false, reason: "primary", id: digits, owners: loadExtraOwners(file) };
  const owners = loadExtraOwners(file);
  if (owners.includes(digits)) {
    syncGlobalOwner(digits, true);
    return { ok: false, reason: "already", id: digits, owners };
  }
  const saved = saveExtraOwners([...owners, digits], file);
  syncGlobalOwner(digits, true);
  return { ok: true, reason: "added", id: digits, owners: saved };
}

// Remove dono extra. O principal nunca sai. Se a pessoa era dono so
// pelo MODS do .env (nao esta no arquivo), sai do global.owner da
// sessao atual; no proximo restart o .env manda de novo.
export function removeExtraOwner(id, file = ownersFilePath()) {
  const digits = normalizeOwnerId(id);
  if (!digits) return { ok: false, reason: "invalid", id: "", owners: loadExtraOwners(file) };
  if (digits === PRIMARY_OWNER)
    return { ok: false, reason: "primary", id: digits, owners: loadExtraOwners(file) };
  const owners = loadExtraOwners(file);
  const inFile = owners.includes(digits);
  const inGlobal = Array.isArray(global.owner) && global.owner.includes(digits);
  if (!inFile && !inGlobal)
    return { ok: false, reason: "not-found", id: digits, owners };
  const saved = inFile
    ? saveExtraOwners(owners.filter((o) => o !== digits), file)
    : owners;
  syncGlobalOwner(digits, false);
  return { ok: true, reason: "removed", id: digits, owners: saved };
}

// Lista completa: principal primeiro, depois os extras do arquivo.
export function listOwners(file = ownersFilePath()) {
  return [PRIMARY_OWNER, ...loadExtraOwners(file)];
}
