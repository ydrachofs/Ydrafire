import test from "node:test";
import assert from "node:assert/strict";
import { fetchReactionGif, reactionProviders, REACTION_UA } from "../System/Reactions.js";

const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(200, 1)]);
const jsonRes = (body, ok = true, status = 200) => ({
  ok, status, headers: new Map(),
  json: async () => body,
  arrayBuffer: async () => gif.buffer.slice(gif.byteOffset, gif.byteOffset + gif.length),
});

test("nekos.best primeiro, com UA proprio (Mozilla toma 403 la)", async () => {
  const seen = [];
  const out = await fetchReactionGif("bite", {
    fetchFn: async (url, opts) => {
      seen.push([url, opts.headers["User-Agent"]]);
      if (url.includes("nekos.best/api/v2/bite"))
        return jsonRes({ results: [{ url: "https://nekos.best/api/v2/bite/x.gif" }] });
      return jsonRes({});
    },
  });
  assert.equal(out.provider, "nekos.best");
  assert.ok(Buffer.isBuffer(out.buffer));
  assert.equal(seen[0][1], REACTION_UA);
  assert.ok(!/Mozilla/.test(seen[0][1]));
});

test("categorias sem nekos mapeiam pra equivalente", () => {
  assert.match(reactionProviders("bully")[0].apiUrl, /\/baka$/);
  assert.match(reactionProviders("cringe")[0].apiUrl, /\/facepalm$/);
  assert.match(reactionProviders("glomp")[0].apiUrl, /\/hug$/);
  assert.match(reactionProviders("kill")[0].apiUrl, /\/shoot$/);
  assert.equal(reactionProviders("lick")[0].name, "otakugifs");
});

test("provedor caido cai pro proximo, sem AxiosError cru", async () => {
  const out = await fetchReactionGif("hug", {
    fetchFn: async (url) => {
      if (url.includes("nekos.best")) throw new Error("socket hang up");
      if (url.includes("otakugifs")) return jsonRes({ url: "https://cdn.otakugifs.xyz/gifs/hug/x.gif" });
      return jsonRes({});
    },
  });
  assert.equal(out.provider, "otakugifs");
});

test("CDN devolvendo HTML nao vira GIF, tenta proximo", async () => {
  const out = await fetchReactionGif("pat", {
    fetchFn: async (url) => {
      if (url === "https://nekos.best/api/v2/pat")
        return jsonRes({ results: [{ url: "https://nekos.best/api/v2/pat/x.gif" }] });
      if (url.includes("nekos.best")) {
        const html = Buffer.from("<html>blocked</html>" + "x".repeat(200));
        return { ok: true, status: 200, headers: new Map(),
          arrayBuffer: async () => html.buffer.slice(html.byteOffset, html.byteOffset + html.length) };
      }
      if (url.includes("otakugifs")) return jsonRes({ url: "https://cdn.otakugifs.xyz/gifs/pat/x.gif" });
      return jsonRes({});
    },
  });
  assert.equal(out.provider, "otakugifs");
});

test("tudo fora do ar: erro amigavel listando provedores", async () => {
  await assert.rejects(
    fetchReactionGif("bite", {
      fetchFn: async () => { throw new Error("connect ECONNREFUSED"); },
    }),
    (err) => {
      assert.match(err.message, /Nenhum provedor de GIF respondeu/);
      assert.match(err.message, /nekos\.best/);
      assert.doesNotMatch(err.message, /AxiosError|Buffer/);
      return true;
    },
  );
});
