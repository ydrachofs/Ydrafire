import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "panel-"));
process.env.PANEL_CONFIG_FILE = path.join(dir, "panel-config.json");
process.env.PANEL_INBOX_FILE = path.join(dir, "panel-inbox.json");
const { panelConfig, updatePanelConfig, publicSlot, recordInbox, listInbox, askSlot } =
  await import("../System/PanelBridge.js");

test("slots muse1/muse2 padrao e chave mascarada", async () => {
  const cfg = await panelConfig();
  assert.equal(cfg.slots.muse1.name, "Muse 1");
  await updatePanelConfig((c) => {
    c.slots.muse1.apiKey = "sk-segredo123";
    c.slots.muse1.name = "Apex IA";
    c.slots.muse1.autoChats.push("123@g.us");
  });
  const pub = publicSlot((await panelConfig()).slots.muse1);
  assert.equal(pub.hasKey, true);
  assert.ok(!JSON.stringify(pub).includes("segredo"));
  assert.equal(pub.name, "Apex IA");
  const saved = JSON.parse(await fs.promises.readFile(process.env.PANEL_CONFIG_FILE, "utf8"));
  assert.equal(saved.slots.muse1.autoChats[0], "123@g.us");
});

test("inbox registra e lista por since", async () => {
  await recordInbox({ id: "1", jid: "123@g.us", text: "oi" });
  const all = await listInbox(0);
  assert.equal(all.length, 1);
  assert.equal((await listInbox(Date.now() + 1000)).length, 0);
});

test("askSlot sem chave da erro claro", async () => {
  await assert.rejects(askSlot({ name: "Muse 2", apiKey: "" }, "oi"), /sem chave/);
});
