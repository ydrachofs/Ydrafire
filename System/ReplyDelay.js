// Delay de resposta dos comandos: aleatorio entre 1s e 2s (pedido do
// Ikaro), sem bloquear o processamento das outras mensagens.
export const REPLY_DELAY_MIN_MS = 1_000;
export const REPLY_DELAY_MAX_MS = 2_000;

export function randomReplyDelayMs(random = Math.random) {
  const span = REPLY_DELAY_MAX_MS - REPLY_DELAY_MIN_MS;
  return REPLY_DELAY_MIN_MS + Math.floor(random() * (span + 1));
}

// Agenda fn apos o delay e retorna na hora (nao trava o handler).
// Erros de fn sao capturados para nao derrubar o bot.
export function scheduleReply(fn, { random = Math.random, setTimeoutFn = setTimeout } = {}) {
  const ms = randomReplyDelayMs(random);
  const timer = setTimeoutFn(() => {
    Promise.resolve()
      .then(fn)
      .catch((e) => console.error("[ A.P.E.X ] Erro no comando:", e));
  }, ms);
  timer?.unref?.();
  return ms;
}
