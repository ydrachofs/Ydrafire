import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCategorySections,
  buildCommandSections,
  parseInteractiveReply,
  quickReplyButton,
  singleSelectButton,
} from "../System/InteractiveMenu.js";
import { classifyBotMessage } from "../System/Antibot.js";

const categories = [
  { file: "core", icon: "🎐", label: "CORE", commands: ["menu", "alive"] },
  { file: "group", icon: "🏮", label: "GROUP", commands: ["antibot", "antilink"] },
];

test("secoes de categorias apontam para /menucat", () => {
  const [section] = buildCategorySections(categories, "/");
  assert.equal(section.rows.length, 2);
  assert.equal(section.rows[0].id, "/menucat core");
  assert.equal(section.rows[1].id, "/menucat group");
});

test("secoes de comandos apontam para o comando e respeitam teto", () => {
  const big = {
    file: "logo-maker",
    icon: "🎨",
    label: "LOGO",
    commands: Array.from({ length: 80 }, (_, i) => `logo${i}`),
  };
  const sections = buildCommandSections(big, "/");
  const rows = sections.flatMap((s) => s.rows);
  assert.equal(rows.length, 50);
  assert.equal(rows[0].id, "/logo0");
  assert.ok(sections.every((s) => s.rows.length <= 10));
});

test("botoes native-flow tem paramsJson valido", () => {
  const qr = quickReplyButton("⚡ Status", "/alive");
  assert.equal(qr.name, "quick_reply");
  assert.deepEqual(JSON.parse(qr.buttonParamsJson), {
    display_text: "⚡ Status",
    id: "/alive",
  });
  const ss = singleSelectButton("📂 Menu completo", buildCategorySections(categories, "/"));
  assert.equal(ss.name, "single_select");
  assert.equal(JSON.parse(ss.buttonParamsJson).sections[0].rows[0].id, "/menucat core");
});

test("clique single_select e quick_reply viram comando", () => {
  assert.equal(
    parseInteractiveReply("interactiveResponseMessage", {
      interactiveResponseMessage: {
        nativeFlowResponseMessage: { paramsJson: JSON.stringify({ id: "/menucat group" }) },
      },
    }),
    "/menucat group",
  );
  assert.equal(
    parseInteractiveReply("templateButtonReplyMessage", {
      templateButtonReplyMessage: { selectedId: "/alive" },
    }),
    "/alive",
  );
  assert.equal(parseInteractiveReply("conversation", { conversation: "/menu" }), "");
  assert.equal(
    parseInteractiveReply("interactiveResponseMessage", {
      interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: "{" } },
    }),
    "",
  );
});

test("antibot: clique de pessoa nunca apaga, interativa de bot apaga", () => {
  for (const type of [
    "interactiveResponseMessage",
    "templateButtonReplyMessage",
    "buttonsResponseMessage",
    "listResponseMessage",
  ]) {
    assert.equal(
      classifyBotMessage({ id: "BAE5A1B2C3D4E5F6", type, text: "/menu" }).isBot,
      false,
      type,
    );
  }
  const rival = classifyBotMessage({
    id: "A1B2C3D4E5F60718293A4B5C6D7E8F90",
    type: "interactiveMessage",
    text: "",
  });
  assert.equal(rival.isBot, true);
  assert.equal(rival.strong, true); // forte: apaga mesmo se rival for admin
});

import { withTimeout } from "../System/InteractiveMenu.js";

test("withTimeout corta operacao lenta (menu nao espera 1min)", async () => {
  const slow = new Promise((r) => setTimeout(() => r("tarde"), 5000));
  const t0 = Date.now();
  await assert.rejects(withTimeout(slow, 50, "menu header"), /timeout/);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(await withTimeout(Promise.resolve("ok"), 1000), "ok");
});
