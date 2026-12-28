// Modo Infinito A.P.E.X: mantem o grupo fechado (so admins enviam).
// Estado persistente no banco local (Database_Core); aqui fica a
// fiscalizacao: reaplica o fechamento ao reconectar e se alguem abrir
// o grupo com o modo ligado.
import { checkInfinito, listInfinitoGroups } from "./Database_Core.js";

const closing = new Set(); // evita loop/duplo fechamento por grupo

export async function enforceInfinito(sock, groupId) {
  if (!groupId?.endsWith("@g.us") || closing.has(groupId)) return false;
  if (!(await checkInfinito(groupId))) return false;
  closing.add(groupId);
  try {
    await sock.groupSettingUpdate(groupId, "announcement");
    console.log(`[ A.P.E.X ] Modo Infinito: grupo ${groupId} (re)fechado.`);
    return true;
  } catch (err) {
    console.error(
      `[ A.P.E.X ] Modo Infinito: nao consegui fechar ${groupId} (${err.message}). Bot e admin?`,
    );
    return false;
  } finally {
    // Segura um pouco pra absorver o groups.update do proprio fechamento.
    setTimeout(() => closing.delete(groupId), 3000).unref?.();
  }
}

export async function enforceAllInfinito(sock) {
  const groups = await listInfinitoGroups();
  for (const groupId of groups) await enforceInfinito(sock, groupId);
  return groups.length;
}

// Handler do evento groups.update: se o grupo foi aberto
// (announce === false) com o Infinito ligado, fecha de novo.
export async function handleGroupsUpdate(sock, updates = []) {
  for (const update of updates) {
    if (update?.announce === false && update?.id) {
      await enforceInfinito(sock, update.id);
    }
  }
}
