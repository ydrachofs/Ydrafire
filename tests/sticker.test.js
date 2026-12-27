import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { execFileSync } from "child_process";
import { ffmpegPath } from "../System/Ffmpeg.js";
import { makeSticker } from "../System/Sticker.js";

test("ffmpeg resolve sem ffmpeg-static", () => {
  assert.ok(ffmpegPath(), "ffmpeg do sistema esperado no ambiente de teste");
});

test("makeSticker gera webp via fallback ffmpeg", async () => {
  execFileSync(ffmpegPath(), ["-y", "-f", "lavfi", "-i", "color=blue:s=120x80", "-frames:v", "1", "/tmp/sticker-test.png"], { stdio: "ignore" });
  const out = await makeSticker(fs.readFileSync("/tmp/sticker-test.png"), { type: "crop" });
  assert.equal(out.subarray(0, 4).toString(), "RIFF");
  assert.equal(out.subarray(8, 12).toString(), "WEBP");
});
