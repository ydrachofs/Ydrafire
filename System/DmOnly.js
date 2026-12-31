// /dm: modo "so adm" do grupo. Com ele ligado, comando de membro
// comum e ignorado em silencio (sem resposta nem reacao, igual
// comando invalido); adm do grupo, dono e mod usam normalmente.
// O estado fica no banco do grupo (data/apex-db.json, campo dmOnly),
// que o CloudSync sincroniza junto dos outros data/*.json.

// Decide se a mensagem deve ser barrada pelo /dm. So barra comando
// (prefixo ou clique no menu interativo, que vira comando) em grupo
// com o modo ligado, vindo de quem nao e adm/dono/mod nem o bot.
export function shouldBlockDmOnly({
  isGroup = false,
  isCmd = false,
  dmOnlyOn = false,
  isAdmin = false,
  isCreator = false,
  modcheck = false,
  itsMe = false,
} = {}) {
  if (!isGroup || !isCmd || !dmOnlyOn) return false;
  if (isAdmin || isCreator || modcheck || itsMe) return false;
  return true;
}

// Argumento do /dm: "on" liga, "off" desliga, "status" so mostra e
// sem argumento alterna (igual /by). Qualquer outra coisa e invalido.
export function parseDmAction(arg = "") {
  const a = String(arg || "").trim().toLowerCase();
  if (a === "on" || a === "ligar") return "on";
  if (a === "off" || a === "desligar") return "off";
  if (a === "status") return "status";
  if (!a) return "toggle";
  return "invalid";
}
