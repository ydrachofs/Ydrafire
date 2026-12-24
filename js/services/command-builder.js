// Gera bloco único de comando shell p/ Termux: valida URL HTTPS do GitHub,
// escapa argumentos e faz clone idempotente (clona ou atualiza se já existe).
const shQuote = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;

export function parseGithubUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com') return null;
  const parts = u.pathname.replace(/\.git$/, '').split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { owner, repo, url: `https://github.com/${owner}/${repo}.git` };
}

export function buildCloneCommand(rawUrl, { dir } = {}) {
  const parsed = parseGithubUrl(rawUrl);
  if (!parsed) throw new Error('URL inválida: use https://github.com/usuario/repositorio');
  const target = dir && /^[\w.-]+$/.test(dir) ? dir : parsed.repo;
  return [
    `pkg install -y git python`,
    `if [ -d ${shQuote(target + '/.git')} ]; then cd ${shQuote(target)} && git pull;`,
    `else git clone ${shQuote(parsed.url)} ${shQuote(target)} && cd ${shQuote(target)}; fi`,
    `ls -la`,
  ].join('\n');
}
