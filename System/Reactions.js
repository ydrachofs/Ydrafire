// GIFs de reacao (/bite, /hug, /pat...) com provedores em cascata.
//
// Bug ao vivo (2026-12-28): api.waifu.pics parou de responder (fecha a
// conexao sem resposta) e o getBuffer/fetchJson antigos devolviam o
// AxiosError como se fosse dado. O plugin fazia Buffer.from(erro) e o
// usuario via "The first argument must be of type string or an instance
// of Buffer... Received an instance of AxiosError".
//
// Correcao: nekos.best primeiro (exige User-Agent proprio do app —
// UA de navegador toma 403 "missing or invalid User-Agent"), depois
// otakugifs e purrbot, waifu.pics por ultimo caso volte. Cada etapa
// valida HTTP, URL e os magic bytes do GIF; se tudo cair, erro claro
// em pt-BR em vez de erro cru de biblioteca.

export const REACTION_UA = "ApexBot/4.1 (WhatsApp bot; +https://github.com/ydrachofs/Ydrafire)";
const MAX_GIF_BYTES = 16 * 1024 * 1024;

// Categorias que nao existem no nekos.best (404 confirmado ao vivo)
// apontam pra reacao equivalente mais proxima.
const NEKOS_CATEGORY = {
  bully: "baka",
  cringe: "facepalm",
  glomp: "hug",
  kill: "shoot",
  lick: null, // nekos nao tem; otakugifs/purrbot tem
};

export function reactionProviders(reaction) {
  const nekosCat = reaction in NEKOS_CATEGORY ? NEKOS_CATEGORY[reaction] : reaction;
  const providers = [];
  if (nekosCat) {
    providers.push({
      name: "nekos.best",
      apiUrl: `https://nekos.best/api/v2/${nekosCat}`,
      pick: (json) => json?.results?.[0]?.url,
    });
  }
  providers.push(
    {
      name: "otakugifs",
      apiUrl: `https://api.otakugifs.xyz/gif?reaction=${reaction}`,
      pick: (json) => json?.url,
    },
    {
      name: "purrbot",
      apiUrl: `https://api.purrbot.site/v2/img/sfw/${reaction}/gif`,
      pick: (json) => json?.link,
    },
    {
      name: "waifu.pics",
      apiUrl: `https://api.waifu.pics/sfw/${reaction}`,
      pick: (json) => json?.url,
    },
  );
  return providers;
}

function isGif(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length > 100 &&
    buffer.subarray(0, 4).toString("latin1") === "GIF8"
  );
}

async function fetchWithTimeout(fetchFn, url, timeoutMs) {
  return fetchFn(url, {
    headers: { "User-Agent": REACTION_UA, Accept: "application/json, image/gif, */*" },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
}

// Retorna { buffer, provider, url } com GIF validado, ou lanca erro
// amigavel listando o que cada provedor respondeu.
export async function fetchReactionGif(reaction, opts = {}) {
  const fetchFn = opts.fetchFn || fetch;
  const timeoutMs = opts.timeoutMs || 20000;
  const failures = [];

  for (const provider of reactionProviders(reaction)) {
    try {
      const apiRes = await fetchWithTimeout(fetchFn, provider.apiUrl, timeoutMs);
      if (!apiRes.ok) throw new Error(`HTTP ${apiRes.status}`);
      const json = await apiRes.json();
      const url = provider.pick(json);
      if (!url || !/^https:\/\//.test(url)) throw new Error("resposta sem URL do GIF");

      const gifRes = await fetchWithTimeout(fetchFn, url, timeoutMs);
      if (!gifRes.ok) throw new Error(`GIF HTTP ${gifRes.status}`);
      const len = Number(gifRes.headers?.get?.("content-length") || 0);
      if (len > MAX_GIF_BYTES) throw new Error("GIF grande demais");
      const buffer = Buffer.from(await gifRes.arrayBuffer());
      if (buffer.length > MAX_GIF_BYTES) throw new Error("GIF grande demais");
      if (!isGif(buffer)) throw new Error("CDN devolveu algo que nao e GIF");
      return { buffer, provider: provider.name, url };
    } catch (err) {
      const reason =
        err?.name === "TimeoutError" || err?.name === "AbortError"
          ? "timeout"
          : String(err?.message || err).slice(0, 80);
      failures.push(`${provider.name}: ${reason}`);
      console.log(`[ A.P.E.X ] reacao /${reaction} via ${provider.name} falhou (${reason}), tentando proximo...`);
    }
  }

  throw new Error(
    `Nenhum provedor de GIF respondeu agora (${failures.join("; ")}). Tenta de novo em 1 min.`,
  );
}
