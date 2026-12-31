// /game: modo de grupo pedido pelo Ikaro. Ligado, comando de membro
// comum e ignorado em silencio total (igual /dm) e a IA automatica
// nao responde membro comum; adm do grupo, dono e mod usam tudo
// normalmente (todas as funcoes de administrador continuam). O menu
// passa a mostrar SO as categorias de administracao (group +
// moderator, onde vivem os extras /conv e /antgifu). Conversa normal
// nao e barrada e a moderacao (antibot/antilink/antiporn/antgifu)
// continua rodando. Estado por grupo em data/apex-db.json (campo
// gameMode), sincronizado pelo CloudSync.

// Argumento dos comandos do modo: "on" liga, "off" desliga,
// "status" so mostra e sem argumento alterna (igual /dm e /by).
export function parseToggleAction(arg = "") {
  const a = String(arg || "").trim().toLowerCase();
  if (a === "on" || a === "ligar") return "on";
  if (a === "off" || a === "desligar") return "off";
  if (a === "status") return "status";
  if (!a) return "toggle";
  return "invalid";
}

// Gate de comando (puro/testavel): so barra comando (prefixo ou
// clique no menu interativo, que vira comando) em grupo com /game
// ligado, vindo de quem nao e adm/dono/mod nem o proprio bot.
export function shouldBlockGameMode({
  isGroup = false,
  isCmd = false,
  gameOn = false,
  isAdmin = false,
  isCreator = false,
  modcheck = false,
  itsMe = false,
} = {}) {
  if (!isGroup || !isCmd || !gameOn) return false;
  if (isAdmin || isCreator || modcheck || itsMe) return false;
  return true;
}

// Gate da IA automatica: com /game ligado ela nao responde membro
// comum (funcao nao-admin); adm/dono/mod continuam sendo atendidos.
export function shouldBlockGameAutoAi({
  isGroup = false,
  gameOn = false,
  isAdmin = false,
  isCreator = false,
  modcheck = false,
  itsMe = false,
} = {}) {
  if (!isGroup || !gameOn) return false;
  if (isAdmin || isCreator || modcheck || itsMe) return false;
  return true;
}

// Categorias (arquivos de plugin) que continuam no menu com /game
// ligado: administracao do grupo + moderacao/dono. Os extras do
// modo (/game, /conv, /antgifu) vivem em group.js, entao aparecem.
export const GAME_ADMIN_MENU_FILES = ["group", "moderator"];
export const GAME_EXTRA_COMMANDS = ["game", "conv", "antgifu"];

export function isGameAdminMenuFile(file = "") {
  return GAME_ADMIN_MENU_FILES.includes(
    String(file || "").replace(/\.js$/i, "").toLowerCase(),
  );
}

// Filtro do menu: desligado devolve tudo; ligado, so administracao.
// Aceita tanto o formato do menu em texto ([file, ...cmds]) quanto
// o interativo ({ file, commands }).
export function filterMenuForGameMode(entries = [], gameOn = false) {
  const list = Array.isArray(entries) ? entries : [];
  if (!gameOn) return list;
  return list.filter((entry) =>
    isGameAdminMenuFile(Array.isArray(entry) ? entry[0] : entry?.file),
  );
}

// Texto de boas-vindas do /conv: nome real do grupo (subject) e
// mencao a quem entrou; sem nome do grupo, cai no "RAULSZ" que o
// Ikaro pediu. A foto de perfil vai em cima (imagem com legenda),
// quem monta o envio e o System/Welcome.js.
export function convWelcomeText({ groupName = "", participant = "" } = {}) {
  const nome = String(groupName || "").trim() || "RAULSZ";
  const quem = String(participant || "").split("@")[0].split(":")[0];
  const mencao = quem ? `@${quem}` : "novo membro";
  return (
    `👋 Bem-vindo(a) ao grupo *${nome}*, ${mencao}!\n\n` +
    `📜 Olha as regras do grupo, respeita a galera e aproveita! 🎮`
  );
}
