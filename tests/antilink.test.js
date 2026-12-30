import { test } from "node:test";
import assert from "node:assert/strict";
import { findLinks, scanMessageForLinks, normalizeForLinkScan } from "../System/Antilink.js";

test("link normal e sem esquema", () => {
  assert.ok(findLinks("entra https://chat.whatsapp.com/AbC123").length);
  assert.ok(findLinks("chat.whatsapp.com/AbC123").length);
  assert.ok(findLinks("bit.ly/xyz").length);
});

test("disfarces: espacos, [dot], hxxp, zero-width, homoglifo", () => {
  assert.ok(findLinks("chat . whatsapp . com/AbC").length);
  assert.ok(findLinks("chat[dot]whatsapp[dot]com/AbC").length);
  assert.ok(findLinks("hxxps://exemplo.com/x").length);
  assert.ok(findLinks("ch\u200bat.whatsapp.com/AbC").length);
  assert.ok(findLinks("chаt.whatsapp.com/AbC").length); // а cirilico
  assert.ok(findLinks("exemplo ponto com").length);
});

test("sem falso positivo em conversa comum", () => {
  assert.equal(findLinks("oi gente, tudo bem? kkkk").length, 0);
  assert.equal(findLinks("vou as 3.30 pra casa").length, 0);
  assert.equal(normalizeForLinkScan("Olá"), "ola");
});

test("legenda, documento, vcard, botao e convite nativo", () => {
  assert.ok(scanMessageForLinks({ message: { imageMessage: { caption: "entra chat.whatsapp.com/XyZ" } } }).hasLink);
  assert.ok(scanMessageForLinks({ message: { documentMessage: { fileName: "bit.ly/abc.pdf" } } }).hasLink);
  assert.ok(scanMessageForLinks({ message: { contactMessage: { vcard: "BEGIN:VCARD\nURL:https://exemplo.com\nEND:VCARD" } } }).hasLink);
  assert.ok(scanMessageForLinks({ message: { buttonsMessage: { buttons: [{ buttonText: { displayText: "Entrar" }, url: "https://chat.whatsapp.com/XyZ" }] } } }).hasLink);
  assert.ok(scanMessageForLinks({ message: { groupInviteMessage: { inviteCode: "XyZ123", groupName: "g" } } }).hasLink);
});

test("url de midia do CDN nao conta; convite proprio liberado", () => {
  const img = { imageMessage: { url: "https://mmg.whatsapp.net/v/t62.7118-24/abc.enc", caption: "foto" } };
  assert.equal(scanMessageForLinks({ message: img }).hasLink, false);
  const own = scanMessageForLinks({ text: "chat.whatsapp.com/MEUCODE", ownInviteCode: "MEUCODE" });
  assert.equal(own.ownOnly, true);
});
