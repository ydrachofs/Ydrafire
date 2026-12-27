import fs from "fs";
import path from "path";
import zlib from "zlib";

// /base: zip do codigo do bot SEM segredos/sessao/dados.
// Zip montado na mao (store/deflate) p/ nao depender de pacote novo no Termux.

const SKIP_DIRS = new Set([
  ".git", "node_modules", "data", "auth", "session", "sessions",
  "ExtraPlugins", "ExtraPlugins_", "Cache", ".claude", "Test", "readmes",
]);

// Arquivos que NUNCA entram (segredo, sessao, estado, log, chave).
export function isSecretPath(rel) {
  const parts = rel.split(/[\\/]/);
  const base = parts[parts.length - 1].toLowerCase();
  if (parts.some((p) => SKIP_DIRS.has(p))) return true;
  if (parts.some((p) => /^session_/i.test(p))) return true;
  if (base === ".env.example") return false;
  if (base === ".env" || base.startsWith(".env.")) return true;
  if (/(^|[-_.])(key|token|secret|credential|credentials|password|passwd)([-_.]|$)/i.test(base)) return true;
  if (/^(owner-key|ngrok|auth|session|creds)/i.test(base)) return true;
  if (/\.(pem|key|p12|pfx|log|pid)$/i.test(base)) return true;
  if (/^(quickdb|data|antibot-state|antilink-state|moderacao|persona-state)\.json$/i.test(base)) return true;
  if (/\.muse-github-snapshot-sync\.json(\.tmp-.*)?$/i.test(base)) return true;
  // Binario pesado fora: Assets/*.b64 (3,6MB) fazia o zip ter 2,8MB e o
  // upload no WhatsApp travava/carregava sem enviar. Base = codigo.
  if (/\.b64$/i.test(base)) return true;
  return false;
}

export function collectBaseFiles(root = process.cwd(), { maxFiles = 2000, maxBytes = 32 * 1024 * 1024 } = {}) {
  const files = [];
  let total = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (isSecretPath(rel)) continue;
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const size = fs.statSync(full).size;
        if (size > 512 * 1024) continue; // imagem/binario grande: fora do zip
        total += size;
        if (files.length >= maxFiles || total > maxBytes) {
          throw new Error("codigo grande demais para enviar pelo WhatsApp");
        }
        files.push({ rel, full, size });
      }
    }
  };
  walk(root);
  return files.sort((a, b) => a.rel.localeCompare(b.rel));
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZip(entries) {
  // entries: [{ name, data:Buffer }]
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const deflated = zlib.deflateRawSync(data, { level: 6 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

export function makeBaseZip(root = process.cwd()) {
  const files = collectBaseFiles(root);
  const entries = files.map((f) => ({ name: f.rel, data: fs.readFileSync(f.full) }));
  return { zip: buildZip(entries), files: files.map((f) => f.rel) };
}
