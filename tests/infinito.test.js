import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

process.env.LOCAL_DB_PATH = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), "apex-infinito-")),
  "db.json",
);
const { setInfinito, checkInfinito, delInfinito, listInfinitoGroups } =
  await import("../System/Database_Core.js");
const { enforceInfinito, handleGroupsUpdate } =
  await import("../System/Infinito.js");

const GID = "120363000000000000@g.us";

test("infinito persiste on/off e lista grupos", async () => {
  assert.equal(await checkInfinito(GID), false);
  await setInfinito(GID);
  assert.equal(await checkInfinito(GID), true);
  assert.deepEqual(await listInfinitoGroups(), [GID]);
  const saved = JSON.parse(fs.readFileSync(process.env.LOCAL_DB_PATH, "utf8"));
  assert.equal(saved.groups.find((g) => g.id === GID).infinito, true);
  await delInfinito(GID);
  assert.equal(await checkInfinito(GID), false);
  assert.deepEqual(await listInfinitoGroups(), []);
});

test("fiscalizacao fecha grupo aberto so com infinito ligado", async () => {
  const calls = [];
  const sock = {
    groupSettingUpdate: async (jid, setting) => calls.push([jid, setting]),
  };
  await handleGroupsUpdate(sock, [{ id: GID, announce: false }]);
  assert.deepEqual(calls, []); // desligado: nao mexe
  await setInfinito(GID);
  await handleGroupsUpdate(sock, [{ id: GID, announce: true }]);
  assert.deepEqual(calls, []); // ja fechado: nao mexe
  await handleGroupsUpdate(sock, [{ id: GID, announce: false }]);
  assert.deepEqual(calls, [[GID, "announcement"]]); // abriu: refechou
  await delInfinito(GID);
});
