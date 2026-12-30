import assert from "node:assert";
import { typingMs, humanWait } from "../System/Bypass.js";

// typingMs: limites e proporcionalidade
for (let i = 0; i < 200; i++) {
  assert.ok(typingMs("oi") >= 2500 && typingMs("oi") <= 14000);
  assert.ok(typingMs("x".repeat(500)) <= 14000);
}
const curto = Array.from({length:50},()=>typingMs("oi")).reduce((a,b)=>a+b)/50;
const longo = Array.from({length:50},()=>typingMs("x".repeat(200))).reduce((a,b)=>a+b)/50;
assert.ok(longo > curto, "texto longo demora mais");
// variacao: nao e tempo fixo
assert.ok(new Set(Array.from({length:20},()=>typingMs("mesmo texto aqui pra testar variacao de tempo"))).size > 5);

// humanWait renova presenca e termina
let presencas = 0;
const fake = { sendPresenceUpdate: async () => { presencas++; } };
const t0 = Date.now();
await humanWait(fake, "123@g.us", "oi", "composing");
assert.ok(Date.now() - t0 >= 2500);
assert.ok(presencas >= 1);
console.log("bypass.test.js OK");
