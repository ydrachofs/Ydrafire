import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { isSecretPath, makeBaseZip } from "../System/BaseZip.js";

test("segredos/sessao fora, codigo e .env.example dentro", () => {
  for (const p of [".env", ".env.local", "System/session/creds.json", "data/apex-db.json", "node_modules/x/index.js", "owner-key.txt", "ngrok-ssh-key", "x.pem", "apex.log", "Assets/Atlas.jpg.b64"])
    assert.equal(isSecretPath(p), true, p);
  for (const p of ["index.js", ".env.example", "Plugins/core.js", "System/BaseZip.js"])
    assert.equal(isSecretPath(p), false, p);
});

test("zip gerado sem segredos e legivel (assinatura PK)", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "base-"));
  fs.writeFileSync(path.join(root, "index.js"), "console.log(1)");
  fs.writeFileSync(path.join(root, ".env"), "SECRET=1");
  fs.mkdirSync(path.join(root, "System/session"), { recursive: true });
  fs.writeFileSync(path.join(root, "System/session/creds.json"), "{}");
  const { zip, files } = makeBaseZip(root);
  assert.deepEqual(files, ["index.js"]);
  assert.equal(zip.subarray(0, 2).toString(), "PK");
  assert.equal(zip.includes("SECRET"), false);
});
