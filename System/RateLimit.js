// Limitador simples de janela deslizante (antispam / anti-flood de comandos).
// Sem dependencias, estado so em memoria: reiniciar o bot zera as contagens,
// o que e aceitavel para spam (janela curta) e evita gravar no banco a cada
// mensagem. Codigo original nosso.

export class SlidingWindowLimiter {
  constructor({ max, windowMs, maxKeys = 5000 }) {
    this.max = max;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
    this.hits = new Map(); // key -> number[] (timestamps, crescente)
    this.warnedUntil = new Map(); // key -> ate quando ja avisou
  }

  // Registra um evento e diz se ele esta dentro do limite.
  // firstExceeded = true so na primeira vez que estoura na janela
  // (para avisar uma vez so, sem virar spam do proprio bot).
  hit(key, now = Date.now()) {
    if (!key || this.max <= 0) return { allowed: true, count: 0 };
    const cutoff = now - this.windowMs;
    let arr = this.hits.get(key);
    if (!arr) {
      if (this.hits.size >= this.maxKeys) {
        // Evita crescimento sem limite: descarta a chave mais antiga.
        const oldest = this.hits.keys().next().value;
        this.hits.delete(oldest);
        this.warnedUntil.delete(oldest);
      }
      arr = [];
      this.hits.set(key, arr);
    }
    while (arr.length && arr[0] <= cutoff) arr.shift();
    if (arr.length >= this.max) {
      // Excesso nao entra na janela: insistir nao estende o bloqueio.
      const warnedUntil = this.warnedUntil.get(key) || 0;
      const firstExceeded = now > warnedUntil;
      if (firstExceeded) this.warnedUntil.set(key, arr[0] + this.windowMs);
      return {
        allowed: false,
        count: arr.length,
        firstExceeded,
        retryAfterMs: arr[0] + this.windowMs - now,
      };
    }
    arr.push(now);
    return { allowed: true, count: arr.length, firstExceeded: false, retryAfterMs: 0 };
  }

  reset(key) {
    if (key) this.hits.delete(key);
    else this.hits.clear();
  }
}

// Le um inteiro positivo do ambiente, com fallback.
export function envPositiveInt(name, fallback) {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function envEnabled(name, fallback = true) {
  const value = (process.env[name] || "").trim().toLowerCase();
  if (!value) return fallback;
  return !["off", "0", "false", "no", "nao"].includes(value);
}
