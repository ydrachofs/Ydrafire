import test from "node:test";
import assert from "node:assert/strict";
import { renderMiniQr } from "../System/QrConsole.js";

const modulesFrom = (rows) => ({
  size: rows.length,
  data: rows.flatMap((row) => [...row].map((c) => (c === "#" ? 1 : 0))),
});

test("quadrantes 2x2 mapeiam os 4 modulos num caractere so", () => {
  const out = renderMiniQr(modulesFrom(["#.", ".#"]), { quietZone: 0 });
  assert.equal(out, "▚");
  assert.equal(
    renderMiniQr(modulesFrom(["##", "##"]), { quietZone: 0 }),
    "█",
  );
  assert.equal(
    renderMiniQr(modulesFrom(["..", ".."]), { quietZone: 0 }),
    " ",
  );
});

test("QR grande sai com metade da largura (cabe em console estreito)", () => {
  const size = 57; // QR tipico do WhatsApp
  const data = new Array(size * size).fill(0);
  // cantos pretos para nao ser um desenho vazio
  data[0] = data[size - 1] = data[size * (size - 1)] = 1;
  const lines = renderMiniQr({ size, data }).split("\n");
  // (57 + 2*2 de quiet zone) / 2 arredondado p/ cima = 31 colunas/linhas,
  // contra 61 colunas do qrcode-terminal small.
  assert.equal(lines.length, 31);
  for (const line of lines) assert.equal([...line].length, 31);
});

test("quiet zone branca em volta do desenho", () => {
  const lines = renderMiniQr(modulesFrom(["##", "##"])).split("\n");
  assert.equal(lines[0].trim(), "");
  assert.ok(lines.some((l) => l.includes("█")));
});

test("modules invalido lanca erro (fallback p/ qrcode-terminal)", () => {
  assert.throws(() => renderMiniQr(null));
  assert.throws(() => renderMiniQr({ size: 0, data: [] }));
});
