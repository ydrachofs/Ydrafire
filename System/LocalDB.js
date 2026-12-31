// Persistencia local em JSON (sem MongoDB, sem URI/senha).
// Guarda configs de grupo, bans, mods, personagem/modo do bot e plugins
// instalados num unico arquivo no aparelho: data/apex-db.json
// (sobrescreva o caminho com LOCAL_DB_PATH no .env, se quiser).
// Escrita atomica (tmp + rename) e serializada: queda de energia no meio
// da gravacao nao corrompe o banco; arquivo corrompido vira .bak e o bot
// sobe com os padroes em vez de travar.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.LOCAL_DB_PATH
  ? path.resolve(process.env.LOCAL_DB_PATH)
  : path.join(__dirname, "..", "data", "apex-db.json");
// Migracao rebrand: banco antigo (atlas-db.json) vira apex-db.json sem perder configs
if (!process.env.LOCAL_DB_PATH && !fs.existsSync(DB_PATH)) {
  const legacy = path.join(__dirname, "..", "data", "atlas-db.json");
  try { if (fs.existsSync(legacy)) fs.renameSync(legacy, DB_PATH); } catch {}
}

const DEFAULTS = {
  users: { ban: false, addedMods: false },
  groups: {
    antilink: false,
    antispam: false,
    antibot: false,
    dmOnly: false,
    antiporn: false,
    gameMode: false,
    guildInfo: "",
    conv: false,
    antigifu: false,
    infinito: false,
    antidelete: false,
    nsfw: false,
    bangroup: false,
    chatBot: false,
    botSwitch: true,
    switchNSFW: false,
    switchWelcome: false,
  },
  system: { seletedCharacter: "0", PMchatBot: false, botMode: "public" },
  plugins: {},
};

const emptyDb = () => ({ users: [], groups: [], system: [], plugins: [] });

function loadDb() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    const db = emptyDb();
    for (const key of Object.keys(db)) {
      if (Array.isArray(parsed?.[key])) db[key] = parsed[key];
    }
    return db;
  } catch (err) {
    if (err.code !== "ENOENT") {
      // Arquivo existe mas nao le/parseia: guarda copia e recomeca limpo.
      try {
        fs.renameSync(DB_PATH, `${DB_PATH}.bak-${Date.now()}`);
        console.error(
          `[ A.P.E.X ] Banco local ilegivel (${err.message}); copia .bak guardada, recomecando limpo.`,
        );
      } catch {}
    }
    return emptyDb();
  }
}

const db = loadDb();
let writeQueue = Promise.resolve();

function persist() {
  const snapshot = JSON.stringify(db, null, 2);
  writeQueue = writeQueue.then(async () => {
    await fs.promises.mkdir(path.dirname(DB_PATH), { recursive: true });
    const tmp = `${DB_PATH}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, snapshot, { mode: 0o600 });
    await fs.promises.rename(tmp, DB_PATH);
  });
  // Erro de escrita nao derruba o bot; a proxima mutacao tenta de novo.
  return writeQueue.catch((err) =>
    console.error(`[ A.P.E.X ] Erro ao salvar banco local: ${err.message}`),
  );
}

// Igualdade tolerante: o codigo original as vezes consulta boolean como
// string (ex.: find({ addedMods: "true" })).
const eq = (a, b) =>
  a === b ||
  (typeof a === "boolean" && String(a) === b) ||
  (typeof b === "boolean" && a === String(b));

const matches = (doc, query = {}) =>
  Object.entries(query).every(([key, value]) => eq(doc[key], value));

function project(doc, projection) {
  if (!projection) return { ...doc };
  const fields =
    typeof projection === "string"
      ? projection.split(/\s+/).filter(Boolean)
      : Object.entries(projection)
          .filter(([, v]) => v)
          .map(([k]) => k);
  if (!fields.length) return { ...doc };
  const out = {};
  for (const field of fields) if (field in doc) out[field] = doc[field];
  return out;
}

// Modelo compativel com o subconjunto do Mongoose que o bot usa:
// findOne / find / create / findOneAndUpdate / deleteOne / new + save().
function makeModel(collection, keyField) {
  const rows = () => db[collection];
  const withDefaults = (doc) => ({ ...DEFAULTS[collection], ...doc });

  class Model {
    constructor(doc = {}) {
      Object.assign(this, withDefaults(doc));
    }

    async save() {
      const doc = withDefaults({ ...this });
      const idx = rows().findIndex((r) => eq(r[keyField], doc[keyField]));
      if (idx >= 0) rows()[idx] = { ...rows()[idx], ...doc };
      else rows().push(doc);
      await persist();
      return this;
    }

    static async findOne(query = {}) {
      const found = rows().find((r) => matches(r, query));
      return found ? withDefaults({ ...found }) : null;
    }

    static async find(query = {}, projection) {
      return rows()
        .filter((r) => matches(r, query))
        .map((r) => project(withDefaults({ ...r }), projection));
    }

    static async create(doc) {
      const created = withDefaults({ ...doc });
      const idx = rows().findIndex((r) => eq(r[keyField], created[keyField]));
      if (idx >= 0) rows()[idx] = { ...rows()[idx], ...created };
      else rows().push(created);
      await persist();
      return { ...created };
    }

    static async findOneAndUpdate(query, update, options = {}) {
      const changes = update?.$set ? { ...update.$set } : { ...update };
      let idx = rows().findIndex((r) => matches(r, query));
      if (idx < 0) {
        if (!options.upsert) return null;
        rows().push(withDefaults({ ...query, ...changes }));
        idx = rows().length - 1;
      } else {
        rows()[idx] = { ...rows()[idx], ...changes };
      }
      await persist();
      return withDefaults({ ...rows()[idx] });
    }

    static async deleteOne(query = {}) {
      const idx = rows().findIndex((r) => matches(r, query));
      if (idx < 0) return { deletedCount: 0 };
      rows().splice(idx, 1);
      await persist();
      return { deletedCount: 1 };
    }
  }
  return Model;
}

const userData = makeModel("users", "id");
const groupData = makeModel("groups", "id");
const systemData = makeModel("system", "id");
const pluginData = makeModel("plugins", "plugin");

export { userData, groupData, systemData, pluginData, DB_PATH };
