import { test } from "node:test";
import assert from "node:assert/strict";
import { randomReplyDelayMs, scheduleReply } from "../System/ReplyDelay.js";

test("delay sempre entre 1000 e 2000ms", () => {
  assert.equal(randomReplyDelayMs(() => 0), 1000);
  assert.equal(randomReplyDelayMs(() => 0.999999), 2000);
  for (let i = 0; i < 1000; i++) {
    const ms = randomReplyDelayMs();
    assert.ok(ms >= 1000 && ms <= 2000, String(ms));
  }
});

test("scheduleReply nao bloqueia e executa apos o delay", async () => {
  let ran = false;
  const ms = scheduleReply(() => { ran = true; }, {
    random: () => 0,
    setTimeoutFn: (fn, delay) => { assert.equal(delay, 1000); return setTimeout(fn, 5); },
  });
  assert.equal(ms, 1000);
  assert.equal(ran, false);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ran, true);
});
