import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PRIMARY_OWNER,
  normalizeOwnerId,
  isPrimaryOwnerId,
  loadExtraOwners,
  addExtraOwner,
  removeExtraOwner,
  listOwners,
} from "../System/Owners.js";

// Arquivo temporario por teste: nunca toca o data/owners.json real.
function tmpFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-owners-"));
  const prevOwner = global.owner;
  global.owner = [PRIMARY_OWNER];
  t.after(() => {
    global.owner = prevOwner;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return path.join(dir, "data", "owners.json");
}

const EXTRA = "5511999998888";
const EXTRA2 = "123456789012345"; // forma de LID

test("normalizeOwnerId aceita JID, LID, numero e sufixo de aparelho", () => {
  assert.equal(normalizeOwnerId(`${EXTRA}@s.whatsapp.net`), EXTRA);
  assert.equal(normalizeOwnerId(`${EXTRA2}@lid`), EXTRA2);
  assert.equal(normalizeOwnerId(`${EXTRA}:12@s.whatsapp.net`), EXTRA);
  assert.equal(normalizeOwnerId("+55 11 99999-8888"), EXTRA);
  assert.equal(normalizeOwnerId("123"), "");
  assert.equal(normalizeOwnerId(""), "");
  assert.equal(normalizeOwnerId(null), "");
});

test("isPrimaryOwnerId so reconhece o Ikaro", () => {
  assert.equal(isPrimaryOwnerId(`${PRIMARY_OWNER}@lid`), true);
  assert.equal(isPrimaryOwnerId(PRIMARY_OWNER), true);
  assert.equal(isPrimaryOwnerId(`${EXTRA}@s.whatsapp.net`), false);
});

test("addoslt adiciona, persiste e ja vale no global.owner", (t) => {
  const file = tmpFile(t);
  const res = addExtraOwner(`${EXTRA}@s.whatsapp.net`, file);
  assert.equal(res.ok, true);
  assert.equal(res.reason, "added");
  assert.deepEqual(loadExtraOwners(file), [EXTRA]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { owners: [EXTRA] });
  assert.ok(global.owner.includes(EXTRA)); // sem reiniciar
  assert.deepEqual(listOwners(file), [PRIMARY_OWNER, EXTRA]);
});

test("addoslt de novo nao duplica; principal e invalido sao recusados", (t) => {
  const file = tmpFile(t);
  addExtraOwner(EXTRA, file);
  assert.equal(addExtraOwner(EXTRA, file).reason, "already");
  assert.deepEqual(loadExtraOwners(file), [EXTRA]);
  assert.equal(addExtraOwner(PRIMARY_OWNER, file).reason, "primary");
  assert.equal(addExtraOwner("abc", file).reason, "invalid");
  assert.deepEqual(loadExtraOwners(file), [EXTRA]);
});

test("deloslt remove do arquivo e do global.owner", (t) => {
  const file = tmpFile(t);
  addExtraOwner(EXTRA, file);
  addExtraOwner(`${EXTRA2}@lid`, file);
  const res = removeExtraOwner(`${EXTRA}@s.whatsapp.net`, file);
  assert.equal(res.ok, true);
  assert.equal(res.reason, "removed");
  assert.deepEqual(loadExtraOwners(file), [EXTRA2]);
  assert.ok(!global.owner.includes(EXTRA));
  assert.ok(global.owner.includes(EXTRA2));
  assert.equal(removeExtraOwner(EXTRA, file).reason, "not-found");
});

test("deloslt nunca remove o dono principal", (t) => {
  const file = tmpFile(t);
  addExtraOwner(EXTRA, file);
  const res = removeExtraOwner(`${PRIMARY_OWNER}@lid`, file);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "primary");
  assert.ok(global.owner.includes(PRIMARY_OWNER));
  assert.deepEqual(listOwners(file), [PRIMARY_OWNER, EXTRA]);
});

test("arquivo ausente/corrompido = sem extras, sem derrubar", (t) => {
  const file = tmpFile(t);
  assert.deepEqual(loadExtraOwners(file), []);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "nao e json");
  assert.deepEqual(loadExtraOwners(file), []);
  // principal gravado no arquivo por engano e ignorado na leitura
  fs.writeFileSync(file, JSON.stringify({ owners: [PRIMARY_OWNER, EXTRA, EXTRA] }));
  assert.deepEqual(loadExtraOwners(file), [EXTRA]);
});
