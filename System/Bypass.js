// /by bypass antibot: faz a IA responder que nem gente.
// Antibots detectam resposta instantanea, tempo fixo e presenca
// ("digitando...") que some no meio. Aqui: pausa de leitura,
// digitacao proporcional ao tamanho com velocidade sorteada por
// mensagem, presenca renovada a cada ~4s (ela expira sozinha),
// e as vezes uma pausa no meio, como quem para pra pensar.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (min, max) => min + Math.random() * (max - min);

// Tempo total de "digitacao" pra um texto, em ms.
export function typingMs(text = "") {
  const len = String(text).length;
  const perChar = rand(35, 75); // velocidade muda a cada mensagem
  const base = 1200 + len * perChar;
  // Jitter multiplicativo: nunca o mesmo tempo duas vezes.
  const jitter = rand(0.85, 1.3);
  return Math.round(Math.min(14000, Math.max(2500, base * jitter)));
}

// Espera humana com presenca ativa. kind: "composing" | "recording".
export async function humanWait(Apex, jid, text, kind = "composing") {
  // Pausa de leitura antes de comecar a digitar.
  await sleep(rand(700, 2200));
  let restante = typingMs(text);
  const pausaNoMeio = Math.random() < 0.3 && restante > 5000;
  while (restante > 0) {
    await Apex.sendPresenceUpdate(kind, jid).catch(() => {});
    const fatia = Math.min(restante, rand(3000, 4500));
    await sleep(fatia);
    restante -= fatia;
    if (pausaNoMeio && restante > 2000 && Math.random() < 0.5) {
      // Para de digitar um pouco, depois volta.
      await Apex.sendPresenceUpdate("paused", jid).catch(() => {});
      await sleep(rand(900, 2400));
    }
  }
}
