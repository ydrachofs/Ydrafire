// Resolucao de participante LID <-> PN (Baileys v7).
//
// Em grupo enderecado por LID, groupParticipantsUpdate com o JID de
// telefone (@s.whatsapp.net) falha (status != 200) e a pessoa continua
// no grupo; em grupo PN acontece o inverso com @lid. O metadata traz
// participants[].id na forma canonica do grupo, com lid/phoneNumber
// como forma alternativa. Sempre remover usando participant.id, com
// as outras formas como fallback, e conferir o status retornado —
// anunciar "banido/removido" sem status 200 foi o bug do /ban.

export function normalizeJid(jid) {
  if (!jid || typeof jid !== "string") return "";
  const [user, server] = jid.split("@");
  if (!user || !server) return "";
  return `${user.split(":")[0]}@${server}`;
}

export function participantIds(participant) {
  if (!participant) return [];
  return [
    ...new Set(
      [participant.id, participant.lid, participant.phoneNumber]
        .map(normalizeJid)
        .filter(Boolean),
    ),
  ];
}

// Todas as formas conhecidas de um alvo: ele mesmo, o par LID/PN do
// mapa global e os campos do participante no metadata.
export function targetIds(target, participants = [], lidMap = global.lidToJidMap) {
  const ids = new Set();
  const add = (jid) => {
    const n = normalizeJid(jid);
    if (n) ids.add(n);
  };
  add(target);
  add(lidMap?.get(normalizeJid(target)));
  const participant = findParticipant(target, participants, lidMap);
  participantIds(participant).forEach(add);
  // Pares do mapa para cada forma ja conhecida.
  [...ids].forEach((id) => add(lidMap?.get(id)));
  return [...ids];
}

export function findParticipant(target, participants = [], lidMap = global.lidToJidMap) {
  const wanted = new Set(
    [normalizeJid(target), normalizeJid(lidMap?.get(normalizeJid(target)))].filter(Boolean),
  );
  if (!wanted.size) return null;
  return (
    participants.find((p) => participantIds(p).some((id) => wanted.has(id))) ||
    null
  );
}

// Ordem de tentativa: id canonico do grupo primeiro (e o que o
// WhatsApp aceita), depois lid, phoneNumber, alvo e mapa.
export function removalCandidates(target, participants = [], lidMap = global.lidToJidMap) {
  const participant = findParticipant(target, participants, lidMap);
  const ordered = [
    participant?.id,
    participant?.lid,
    participant?.phoneNumber,
    target,
    lidMap?.get(normalizeJid(target)),
  ]
    .map(normalizeJid)
    .filter(Boolean);
  return { participant, candidates: [...new Set(ordered)] };
}

async function freshMetadata(Atlas, groupJid, fallback) {
  try {
    const metadata = await Atlas.groupMetadata(groupJid);
    if (metadata?.participants) return metadata;
  } catch {}
  return fallback || {};
}

// Resolve alvo contra metadata fresco (cache do Core pode estar velho).
export async function resolveGroupParticipant(
  Atlas,
  groupJid,
  target,
  fallbackParticipants = [],
) {
  const metadata = await freshMetadata(Atlas, groupJid, {
    participants: fallbackParticipants,
  });
  const participants = metadata.participants || fallbackParticipants || [];
  const { participant, candidates } = removalCandidates(target, participants);
  return {
    metadata,
    participants,
    participant,
    ids: targetIds(target, participants),
    candidates,
  };
}

// Remove de verdade e so retorna removed:true com status 200 do
// WhatsApp (ou participante ja ausente na conferencia final).
export async function removeFromGroup(
  Atlas,
  groupJid,
  target,
  fallbackParticipants = [],
) {
  const { participants, participant, ids, candidates } =
    await resolveGroupParticipant(Atlas, groupJid, target, fallbackParticipants);

  const attempts = [];
  for (const candidate of candidates) {
    try {
      const result = await Atlas.groupParticipantsUpdate(
        groupJid,
        [candidate],
        "remove",
      );
      const entry = Array.isArray(result) ? result[0] : result;
      const status = String(entry?.status ?? "");
      attempts.push({ candidate, status: status || "sem-status" });
      if (status === "200") {
        // Conferencia: metadata fresco nao pode mais conter a pessoa.
        let verified = null;
        try {
          const after = await Atlas.groupMetadata(groupJid);
          verified = !findParticipant(target, after?.participants || []);
          // ids do participante removido tambem nao podem sobrar.
          if (verified && participant) {
            verified = !(after?.participants || []).some((p) =>
              participantIds(p).some((id) => ids.includes(id)),
            );
          }
        } catch {
          verified = null; // status 200 basta se a conferencia falhar
        }
        return { removed: verified !== false, participant, ids, attempts, verified };
      }
    } catch (err) {
      attempts.push({ candidate, status: `erro: ${err.message}` });
    }
  }

  // Ninguem tentou com sucesso: se a pessoa nem esta no metadata,
  // ela ja esta fora do grupo.
  if (!participant) {
    return { removed: false, notInGroup: true, participant, ids, attempts };
  }
  return { removed: false, participant, ids, attempts };
}
