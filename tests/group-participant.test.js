import test from "node:test";
import assert from "node:assert/strict";
import {
  findParticipant,
  removalCandidates,
  removeFromGroup,
  targetIds,
} from "../System/GroupParticipant.js";

const LID = "123456789012345@lid";
const PN = "5511999999999@s.whatsapp.net";
const lidGroup = [
  { id: LID, phoneNumber: PN, admin: null },
  { id: "999@lid", phoneNumber: "5511888888888@s.whatsapp.net", admin: "admin" },
];
const pnGroup = [{ id: PN, lid: LID, admin: null }];

test("alvo PN encontra participante em grupo LID e vice-versa", () => {
  assert.equal(findParticipant(PN, lidGroup, new Map())?.id, LID);
  assert.equal(findParticipant(LID, pnGroup, new Map())?.id, PN);
  assert.deepEqual(new Set(targetIds(PN, lidGroup, new Map())), new Set([PN, LID]));
});

test("candidato principal e o id canonico do grupo", () => {
  assert.equal(removalCandidates(PN, lidGroup, new Map()).candidates[0], LID);
  assert.equal(removalCandidates(LID, pnGroup, new Map()).candidates[0], PN);
});

test("remove com LID mesmo marcando pelo numero, status 200 confirma", async () => {
  const calls = [];
  let members = [...lidGroup];
  const Atlas = {
    groupMetadata: async () => ({ participants: members }),
    groupParticipantsUpdate: async (_g, [jid], action) => {
      calls.push([jid, action]);
      if (jid !== LID) return [{ status: "401", jid }];
      members = members.filter((p) => p.id !== LID);
      return [{ status: "200", jid, phoneNumber: PN }];
    },
  };
  const r = await removeFromGroup(Atlas, "1@g.us", PN, []);
  assert.equal(r.removed, true);
  assert.deepEqual(calls, [[LID, "remove"]]);
});

test("status != 200 nao anuncia removido e tenta outra forma", async () => {
  const Atlas = {
    groupMetadata: async () => ({ participants: lidGroup }),
    groupParticipantsUpdate: async (_g, [jid]) => [{ status: "403", jid }],
  };
  const r = await removeFromGroup(Atlas, "1@g.us", PN, []);
  assert.equal(r.removed, false);
  assert.ok(r.attempts.length >= 2);
  assert.ok(r.attempts.every((a) => a.status === "403"));
});

test("quem nao esta no grupo nao e dado como removido", async () => {
  const Atlas = {
    groupMetadata: async () => ({ participants: lidGroup }),
    groupParticipantsUpdate: async (_g, [jid]) => [{ status: "404", jid }],
  };
  const r = await removeFromGroup(Atlas, "1@g.us", "5500000000000@s.whatsapp.net", []);
  assert.equal(r.removed, false);
  assert.equal(r.notInGroup, true);
});
