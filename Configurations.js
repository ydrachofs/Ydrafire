import dotenv from "dotenv";
import { PRIMARY_OWNER, loadExtraOwners } from "./System/Owners.js";
import axios from "axios";
// Timeout global: nenhuma chamada de API pode travar comando pra sempre
axios.defaults.timeout = 30000;
dotenv.config({ override: true });

// Strip inline # comments that some env injectors (e.g. vestauth) leave in the value,
// then trim surrounding whitespace.
// Example: "mykey     #old-key  # note" → "mykey"
const stripEnv = (val, fallback = "") => {
  if (!val) return fallback;
  return val.split("#")[0].trim() || fallback;
};

// Parse a comma-separated env value into a cleaned array, dropping known placeholders
const parseKeys = (envVal, ...placeholders) => {
  if (!envVal) return [];
  return envVal
    .split(",")
    .map((k) => k.split('#')[0].trim())
    .filter((k) => k && !placeholders.includes(k));
};

// Pick a random key from a pool; returns null when pool is empty
global.pickKey = (keys) => {
  if (!keys || keys.length === 0) return null;
  return keys[Math.floor(Math.random() * keys.length)];
};

// Dono principal: Ikaro. MODS no .env pode ADICIONAR outros donos/mods,
// mas nunca remove o Ikaro.
global.ownerName = "A.P.E.X";
global.creatorName = "A.P.E.X";
const IKARO_LID = PRIMARY_OWNER;
global.primaryOwner = IKARO_LID;
// Donos extras: MODS do .env + quem o Ikaro deu dono com /addoslt
// (data/owners.json, sincronizado pelo CloudSync).
const extraOwners = parseKeys(process.env.MODS).map((v) => v.replace(/[^0-9]/g, "")).filter(Boolean);
global.owner = [...new Set([IKARO_LID, ...extraOwners, ...loadExtraOwners()])];
// Aceita JID, LID, numero com/sem DDI, com sufixo de aparelho (:12)
global.isOwnerId = (id) => {
  const digits = String(id || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
  return !!digits && global.owner.includes(digits);
};
global.sessionId = stripEnv(process.env.SESSION_ID, "ok");
// Prefixo fixo "/": .env antigo do bot anterior tinha PREFIX=! e fazia
// /menu (e todo comando com /) ser ignorado em silencio. "!" e de outro bot.
global.prefa = "/";
global.packname = /atlas/i.test(process.env.PACKNAME || "") ? "A.P.E.X Bot" : stripEnv(process.env.PACKNAME, `A.P.E.X Bot`); // rebrand: ignora PACKNAME antigo
// Criador fixo nos textos/figurinhas: A.P.E.X (ignora AUTHOR antigo do .env)
global.author = "by: A.P.E.X";
global.port = stripEnv(process.env.PORT, "10000");
// Login sem QR: numero do bot com DDI (so digitos). Se definido e a sessao
// ainda nao estiver registrada, o codigo de pareamento aparece no terminal.
global.pairNumber = stripEnv(process.env.PAIR_NUMBER, "").replace(/[^0-9]/g, "");

// Multi-key pools — comma-separate as many keys as you want in .env
global.geminiAPIKeys = parseKeys(
  process.env.GEMINI_API,
  "Put your gemini API key here",
  "your-gemini-api-key-here",
);
global.openAiAPIKeys = parseKeys(
  process.env.OPENAI_API,
  "Put your openai API key here",
  "sk-...put your OpenAI API key",
);
global.claudeAPIKeys = parseKeys(
  process.env.CLAUDE_API,
  "Put your claude API key here",
  "your-anthropic-api-key-here",
);
global.tenorAPIKeys = parseKeys(
  process.env.TENOR_API_KEY || "",
);

// Dynamic getter — every access to `tenorApiKey` (used in Plugins) returns a random key from the pool
Object.defineProperty(global, "tenorApiKey", {
  get() {
    return global.pickKey(global.tenorAPIKeys) || "";
  },
  configurable: true,
});

export default {};
