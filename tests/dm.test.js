import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { shouldBlockDmOnly, parseDmAction } from "../System/DmOnly.js";

const base = { isGroup: true, isCmd: true, dmOnlyOn: true };

test("/dm ligado barra comando de membro comum", () => {
  assert.equal(shouldBlockDmOnly({ ...base }), true);
});

test("/dm nao barra adm, dono, mod nem o proprio bot", () => {
  assert.equal(shouldBlockDmOnly({ ...base, isAdmin: true }), false);
  assert.equal(shouldBlockDmOnly({ ...base, isCreator: true }), false);
  assert.equal(shouldBlockDmOnly({ ...base, modcheck: true }), false);
  assert.equal(shouldBlockDmOnly({ ...base, itsMe: true }), false);
});

test("/dm desligado, no privado ou sem comando nao barra", () => {
  assert.equal(shouldBlockDmOnly({ ...base, dmOnlyOn: false }), false);
  assert.equal(shouldBlockDmOnly({ ...base, isGroup: false }), false);
  assert.equal(shouldBlockDmOnly({ ...base, isCmd: false }), false);
  assert.equal(shouldBlockDmOnly({}), false);
});

test("parseDmAction: on/off/status, sem argumento alterna", () => {
  assert.equal(parseDmAction("on"), "on");
  assert.equal(parseDmAction("OFF"), "off");
  assert.equal(parseDmAction(" status "), "status");
  assert.equal(parseDmAction(""), "toggle");
  assert.equal(parseDmAction(undefined), "toggle");
  assert.equal(parseDmAction("banana"), "invalid");
});

test("persistencia por grupo no banco local (data/apex-db.json)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-dm-"));
  process.env.LOCAL_DB_PATH = path.join(dir, "apex-db.json");
  try {
    const db = await import("../System/Database_Core.js");
    const g1 = "120363000000000001@g.us";
    const g2 = "120363000000000002@g.us";
    assert.equal(await db.checkDmOnly(g1), false);
    await db.setDmOnly(g1);
    assert.equal(await db.checkDmOnly(g1), true);
    assert.equal(await db.checkDmOnly(g2), false); // outro grupo intacto
    const saved = JSON.parse(fs.readFileSync(process.env.LOCAL_DB_PATH, "utf8"));
    assert.equal(saved.groups.find((g) => g.id === g1)?.dmOnly, true);
    await db.delDmOnly(g1);
    assert.equal(await db.checkDmOnly(g1), false);
  } finally {
    delete process.env.LOCAL_DB_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
