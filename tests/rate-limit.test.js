import test from "node:test";
import assert from "node:assert/strict";
import { SlidingWindowLimiter } from "../System/RateLimit.js";

test("permite ate o maximo e bloqueia o excesso uma vez", () => {
  const limiter = new SlidingWindowLimiter({ max: 3, windowMs: 10_000 });
  const t = 1_000_000;
  assert.equal(limiter.hit("a", t).allowed, true);
  assert.equal(limiter.hit("a", t + 1).allowed, true);
  assert.equal(limiter.hit("a", t + 2).allowed, true);
  const blocked = limiter.hit("a", t + 3);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.firstExceeded, true);
  assert.ok(blocked.retryAfterMs > 0);
  const blockedAgain = limiter.hit("a", t + 4);
  assert.equal(blockedAgain.allowed, false);
  assert.equal(blockedAgain.firstExceeded, false);
});

test("janela desliza e libera de novo", () => {
  const limiter = new SlidingWindowLimiter({ max: 2, windowMs: 10_000 });
  const t = 1_000_000;
  limiter.hit("a", t);
  limiter.hit("a", t + 100);
  assert.equal(limiter.hit("a", t + 200).allowed, false);
  assert.equal(limiter.hit("a", t + 10_001).allowed, true);
});

test("chaves sao independentes e max 0 desliga", () => {
  const limiter = new SlidingWindowLimiter({ max: 1, windowMs: 10_000 });
  const t = 1_000_000;
  assert.equal(limiter.hit("a", t).allowed, true);
  assert.equal(limiter.hit("b", t).allowed, true);
  assert.equal(limiter.hit("a", t).allowed, false);

  const off = new SlidingWindowLimiter({ max: 0, windowMs: 10_000 });
  for (let i = 0; i < 20; i++) assert.equal(off.hit("a", t + i).allowed, true);
});
