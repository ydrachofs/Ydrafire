import fs from "fs";
import moment from "moment-timezone";
import {
  setWelcome,
  checkWelcome,
  delWelcome,
  setAntilink,
  checkAntilink,
  delAntilink,
  setAntispam,
  checkAntispam,
  delAntispam,
  setAntibot,
  checkAntibot,
  delAntibot,
  setDmOnly,
  checkDmOnly,
  delDmOnly,
  setAntiporn,
  checkAntiporn,
  delAntiporn,
  setGameMode,
  checkGameMode,
  delGameMode,
  setConv,
  checkConv,
  delConv,
  setAntigifu,
  checkAntigifu,
  delAntigifu,
  setGuildInfo,
  getGuildInfo,
  delGuildInfo,
  setInfinito,
  checkInfinito,
  delInfinito,
  setGroupChatbot,
  checkGroupChatbot,
  delGroupChatbot,
  setAntidelete,
  checkAntidelete,
  delAntidelete,
  checkMod,
} from "../System/Database_Core.js";
import { parseDmAction } from "../System/DmOnly.js";
import { parseToggleAction, handleInfo1 } from "../System/GameMode.js";
import { parseAntipornAction, pickVisionSlot } from "../System/Antiporn.js";
import { panelConfig } from "../System/PanelBridge.js";
import {
  resolveGroupParticipant,
  removeFromGroup,
  normalizeJid,
} from "../System/GroupParticipant.js";

const mergedCommands = [
  "admins",
  "admin",
  "setgcname",
  "delete",
  "antilink",
  "antispam",
  "antibot",
  "dm",
  "antiporn",
  "game",
  "conv",
  "antgifu",
  "info1",
  "infinito",
  "welcome",
  "del",
  "demote",
  "gclink",
  "grouplink",
  "group",
  "gc",
  "groupinfo",
  "gcinfo",
  "hidetag",
  "htag",
  "leave",
  "promote",
  "remove",
  "revoke",
  "setgcdesc",
  "setppgc",
  "tagall",
  "chatbotgc",
  "antidel",
  "antidelete",
];

export default {
  name: "groupanagement",
  alias: [...mergedCommands],
  uniquecommands: [
    "admins",
    "setgcname",
    "delete",
    "demote",
    "gclink",
    "antilink",
    "antispam",
    "antibot",
    "dm",
    "antiporn",
    "game",
    "conv",
    "antgifu",
    "info1",
    "infinito",
    "welcome",
    "group",
    "gcinfo",
    "tagall",
    "hidetag",
    "leave",
    "promote",
    "remove",
    "revoke",
    "setgcdesc",
    "setppgc",
    "chatbotgc",
    "antidelete",
  ],
  description: "All Group Management Commands",
  start: async (
    Apex,
    m,
    {
      inputCMD,
      text,
      body,
      prefix,
      doReact,
      args,
      itsMe,
      participants,
      metadata,
      mentionByTag,
      mime,
      isMedia,
      quoted,
      botNumber,
      botLid,
      isBotAdmin,
      groupAdmin,
      isAdmin,
      isCreator,
      modcheck,
    },
  ) => {
    const messageSender = m.sender;
    const quotedsender = m.quoted ? m.quoted.sender : mentionByTag[0];
    // Helper: check if a JID belongs to the bot (handles phone JID, LID, or any format)
    const isBotJid = (jid) => {
      if (!jid) return false;
      if (jid === botNumber || jid === botLid) return true;
      // Also check via the LID<->JID map
      const mapped = global.lidToJidMap?.get(jid);
      if (mapped && (mapped === botNumber || mapped === botLid)) return true;
      return false;
    };
    // /game, /conv e /antgifu: mesmo padrao liga/desliga/status por
    // grupo, so adm do grupo/dono/mod (isAdmin ja inclui o dono).
    const toggleGroupMode = async ({ cmd, emoji, check, set, del, privado, statusTxt, ligadoTxt, desligadoTxt }) => {
      if (!m.isGroup) {
        if (!isCreator && !modcheck) {
          await doReact("❌");
          return m.reply(`🔒 Só o dono usa esse comando.`);
        }
        await doReact(emoji);
        return m.reply(privado);
      }
      if (!isAdmin && !modcheck) {
        await doReact("❌");
        return m.reply(`*You* must be *Admin* in order to use this Command!`);
      }
      const status = await check(m.from);
      const action = parseToggleAction(args[0]);
      if (action === "status" || action === "invalid") {
        await doReact(emoji);
        return m.reply(`${statusTxt(status)}\n\nUso: ${prefix}${cmd} on/off/status (sem argumento alterna)`);
      }
      const ligar = action === "on" || (action === "toggle" && !status);
      if (ligar) {
        if (status && action === "on") {
          await doReact("❌");
          return m.reply(`${emoji} Já está *ligado* aqui !`);
        }
        await doReact(emoji);
        await set(m.from);
        await m.reply(ligadoTxt);
      } else {
        if (!status && action === "off") {
          await doReact("❌");
          return m.reply(`${emoji} Já está *desligado* aqui !`);
        }
        await doReact("✅");
        await del(m.from);
        await m.reply(desligadoTxt);
      }
    };
    switch (inputCMD) {
      case "admins":
      case "admin": {
        let message;
        if (!isMedia) {
          if (m.quoted) {
            message = m.quoted.msg || "『 *Attention Admins* 』";
          } else if (args.length) {
            message = `『 *Attention Admins* 』\n\n*🎀 Message:* ${args.join(" ")}`;
          } else {
            message = "『 *Attention Admins* 』";
          }
        } else {
          // Capture caption from the quoted media or from args
          const caption = m.quoted?.msg?.caption || m.msg?.caption || (args.length ? args.join(" ") : "");
          message = caption
            ? `『 *Attention Admins* 』\n\n*🎀 Message:* ${caption}`
            : "『 *Attention Admins* 』\n\n*🎀 Message:* Check this Out !";
        }
        await doReact("🏅");
        Apex.sendMessage(
          m.from,
          { text: message, mentions: groupAdmin },
          { quoted: m },
        );
        break;
      }

      case "setgcname": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!text) {
          await doReact("❔");
          return m.reply(
            `Please provide a new group name !\n\nExample: *${prefix}setgcname Bot Testing*`,
          );
        }
        await doReact("🎐");
        const oldGCName = metadata.subject;
        let ppgc;
        try {
          ppgc = await Apex.profilePictureUrl(m.from, "image");
        } catch {
          ppgc = botImage1;
        }
        try {
          await Apex.groupUpdateSubject(m.from, text);
          await Apex.sendMessage(
            m.from,
            {
              image: { url: ppgc },
              caption: `*『 Group Name Updated 』*\n\n_🔶 Old Name:_\n*${oldGCName}*\n\n_🔷 New Name:_\n*${text}*\n`,
            },
            { quoted: m },
          );
        } catch (err) {
          await m.reply(`Failed to update group name: ${err.message}`);
        }
        break;
      }

      case "delete":
      case "del": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!m.quoted) {
          await doReact("❔");
          return m.reply(`Please *Reply* to a message to delete it !`);
        }
        if (!isBotAdmin) {
          if (!m.quoted.sender.includes(botNumber)) {
            await doReact("❌");
            return m.reply(
              `Sorry, Without *Admin* permission, I can only delete my own messages !`,
            );
          }
          const key = { remoteJid: m.from, fromMe: true, id: m.quoted.id };
          if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
          global.botDeletedMsgIds.add(m.quoted.id);
          setTimeout(() => global.botDeletedMsgIds?.delete(m.quoted.id), 300000);
          await doReact("📛");
          await Apex.sendMessage(m.from, { delete: key });
        } else {
          if (!isAdmin) {
            await doReact("❌");
            return m.reply(
              `Sorry, only *Admins* can delete other's messages !`,
            );
          }
          const key = {
            remoteJid: m.from,
            fromMe: false,
            id: m.quoted.id,
            participant: m.quoted.sender,
          };
          if (!global.botDeletedMsgIds) global.botDeletedMsgIds = new Set();
          global.botDeletedMsgIds.add(m.quoted.id);
          setTimeout(() => global.botDeletedMsgIds?.delete(m.quoted.id), 300000);
          await Apex.sendMessage(m.from, { delete: key });
        }
        break;
      }

      case "demote": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!text && !m.quoted) {
          await doReact("❔");
          return m.reply(`Please tag a user or reply to their message to *Demote* !`);
        }
        if (quotedsender && quotedsender === m.sender) {
          await doReact("❌");
          return m.reply(`You can't demote yourself !`);
        }
        if (isBotJid(quotedsender)) {
          await doReact("❌");
          return m.reply(`Sorry, I can't demote myself !`);
        }
        const mentionedUser = m.quoted ? m.quoted.sender : mentionByTag[0];
        const userId = mentionedUser || m.msg.contextInfo.participant;
        if (!groupAdmin.includes(userId)) {
          return Apex.sendMessage(
            m.from,
            {
              text: `@${mentionedUser.split("@")[0]} Senpai is not an *Admin* of this group!`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        }
        // Cannot demote the bot itself (second check after userId is resolved)
        if (isBotJid(userId)) {
          await doReact("❌");
          return m.reply(`Sorry, I can't demote myself !`);
        }
        // Cannot demote the group creator
        if (metadata.owner && (userId === metadata.owner || userId.replace(/[^0-9]/g, "") === metadata.owner.replace(/[^0-9]/g, ""))) {
          await doReact("❌");
          return m.reply(`*Command Rejected !* You cannot demote the *Group Creator* !`);
        }
        await doReact("📉");
        try {
          await Apex.groupParticipantsUpdate(m.from, [userId], "demote");
          await Apex.sendMessage(
            m.from,
            {
              text: `Sorry @${mentionedUser.split("@")[0]} Senpai, you have been *Demoted* by @${messageSender.split("@")[0]} !`,
              mentions: [mentionedUser, messageSender],
            },
            { quoted: m },
          );
        } catch (error) {
          await doReact("❌");
          await Apex.sendMessage(
            m.from,
            {
              text: `An error occured while trying to demote @${mentionedUser.split("@")[0]} Senpai !\n\n*Error:* ${error}`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        }
        break;
      }

      case "gclink":
      case "grouplink": {
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        await doReact("🧩");
        const link = await Apex.groupInviteCode(m.from);
        const linkcode = `https://chat.whatsapp.com/${link}`;
        let ppgc;
        try {
          ppgc = await Apex.profilePictureUrl(m.from, "image");
        } catch {
          ppgc = botImage1;
        }
        try {
          await Apex.sendMessage(
            m.from,
            {
              image: { url: ppgc },
              caption: `\n_🎀 Group Name:_ *${metadata.subject}*\n\n_🧩 Group Link:_\n${linkcode}\n`,
            },
            { quoted: m },
          );
        } catch (err) {
          await Apex.sendMessage(
            m.from,
            { text: `Failed to fetch group link: ${err.message}` },
            { quoted: m },
          );
        }
        break;
      }

      case "group":
      case "gc": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        await doReact("⚜️");
        if (text === "close") {
          await Apex.groupSettingUpdate(m.from, "announcement");
          await m.reply(`Group has been closed!`);
        } else if (text === "open") {
          await Apex.groupSettingUpdate(m.from, "not_announcement");
          await m.reply(`Group has been opened!`);
        } else {
          await Apex.sendMessage(
            m.from,
            {
              image: { url: botImage2 },
              caption: `\n*「 Group Message Settings 」*\n\nSelect an option below.\n\n*_Usage:_*\n\n*${prefix}group open*\n*${prefix}group close*\n`,
            },
            { quoted: m },
          );
        }
        break;
      }

      case "groupinfo":
      case "gcinfo": {
        if (!m.isGroup) {
          await doReact("❌");
          return m.reply(`This command can only be used in groups!`);
        }
        await doReact("🎊");
        let ppgc;
        try {
          ppgc = await Apex.profilePictureUrl(m.from, "image");
        } catch {
          ppgc = botImage1;
        }
        const groupParticipants = m.isGroup ? await metadata.participants : "";
        const groupAdmins = m.isGroup
          ? groupParticipants.filter((v) => v.admin !== null).map((v) => v.id)
          : "";
        const desc = metadata.desc ? metadata.desc : "No Description";
        const txt = `                 *『 Group Info 』*\n\n_🎀 Group Name:_ *${
          metadata.subject
        }*\n\n_🧩 Group Description:_\n${desc}\n\n_👑 Group Owner:_ @${
          metadata.owner.split("@")[0]
        }\n_💫 Group Created on:_ *${moment(`${metadata.creation}` * 1000)
          .tz("Asia/Kolkata")
          .format("DD/MM/YYYY")}*\n_📛 Total Admins:_ *${
          groupAdmins.length
        }*\n_🎈 Total Participants:_ *${metadata.participants.length}*\n`;

        await Apex.sendMessage(
          m.from,
          {
            image: { url: ppgc },
            caption: txt,
            mentions: [metadata.owner],
          },
          { quoted: m },
        );
        break;
      }

      case "hidetag":
      case "htag": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        let message2;
        if (!isMedia) {
          if (m.quoted) {
            message2 = m.quoted.msg || "『 *Attention Everybody* 』";
          } else if (args.length) {
            message2 = `『 *Attention Everybody* 』\n\n*🎀 Message:* ${args.join(" ")}`;
          } else {
            message2 = "『 *Attention Everybody* 』";
          }
        } else {
          const caption = m.quoted?.msg?.caption || m.msg?.caption || (args.length ? args.join(" ") : "");
          message2 = caption
            ? `『 *Attention Everybody* 』\n\n*🎀 Message:* ${caption}`
            : "『 *Attention Everybody* 』\n\n*🎀 Message:* Check this Out !";
        }
        await doReact("🎌");
        Apex.sendMessage(
          m.from,
          { text: message2, mentions: participants.map((a) => a.id) },
          { quoted: m },
        );
        break;
      }

      case "leave": {
        // Only bot owners and mods can force the bot to leave
        const isOwnerForLeave = (global.owner || []).some(
          (o) => o.replace(/[^0-9]/g, "") === m.sender.replace(/[^0-9]/g, ""),
        );
        const isModForLeave = await checkMod(m.sender);
        if (!isOwnerForLeave && !isModForLeave) {
          await doReact("❌");
          return m.reply(`Only *Bot Owners* and *Mods* can use this command !`);
        }
        await doReact("👋");
        try {
          await Apex.sendMessage(m.from, {
            image: { url: "https://wallpapercave.com/wp/wp9667218.png" },
            caption: `I'm Leaving this group on request... \n\nTake care everyone :)`,
            mentions: participants.map((a) => a.id),
            quoted: m,
          });
          await Apex.groupLeave(m.from);
        } catch (e) {
          await Apex.sendMessage(
            m.from,
            { text: `An error occurred !` },
            { quoted: m },
          );
        }
        break;
      }

      case "promote": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!text && !m.quoted) {
          await doReact("❔");
          return m.reply(`Please tag a user or reply to their message to *Promote* !`);
        }
        if (quotedsender && quotedsender === m.sender) {
          await doReact("❌");
          return m.reply(`You are already an *Admin* of this group!`);
        }
        if (isBotJid(quotedsender)) {
          await doReact("❌");
          return m.reply(`I am already an *Admin* of this group!`);
        }
        const mentionedUser = m.quoted ? m.quoted.sender : mentionByTag[0];
        const userId = mentionedUser || m.msg.contextInfo.participant;
        if (groupAdmin.includes(userId)) {
          return Apex.sendMessage(
            m.from,
            {
              text: `@${mentionedUser.split("@")[0]} Senpai is already an *Admin* of this group!`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        }
        await doReact("💹");
        try {
          await Apex.groupParticipantsUpdate(m.from, [userId], "promote");
          await Apex.sendMessage(
            m.from,
            {
              text: `Congratulations @${mentionedUser.split("@")[0]} Senpai 🥳, you have been *Promoted* by @${messageSender.split("@")[0]} !`,
              mentions: [mentionedUser, messageSender],
            },
            { quoted: m },
          );
        } catch (error) {
          await Apex.sendMessage(
            m.from,
            {
              text: `An error occured while trying to promote @${mentionedUser.split("@")[0]} Senpai !\n\n*Error:* ${error}`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        }
        break;
      }

      case "remove": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!text && !m.quoted) {
          await doReact("❔");
          return Apex.sendMessage(
            m.from,
            { text: `Please tag a user or reply to their message to *Remove* !` },
            { quoted: m },
          );
        }
        const mentionedUser = m.quoted ? m.quoted.sender : mentionByTag[0];
        const users = mentionedUser || m.msg.contextInfo?.participant;
        if (!users) {
          await doReact("❔");
          return m.reply(`Please tag a user or reply to their message to *Remove* !`);
        }
        // Resolve LID<->PN: remover com a forma errada falha em
        // silencio e a pessoa continua no grupo.
        const resolved = await resolveGroupParticipant(
          Apex,
          m.from,
          users,
          participants,
        );
        const ids = resolved.ids;
        if (ids.includes(normalizeJid(m.sender))) {
          await doReact("❌");
          return m.reply(`You cannot *Remove* yourself from this group !`);
        }
        if (ids.some((id) => isBotJid(id))) {
          await doReact("❌");
          return m.reply(`I cannot *Remove* myself from this group !`);
        }
        const ownerJid = normalizeJid(resolved.metadata?.owner || metadata.owner);
        if (ownerJid && ids.includes(ownerJid)) {
          await doReact("❌");
          return m.reply(`*Command Rejected !* You cannot remove the *Group Creator* !`);
        }
        if (ids.some((id) => global.isOwnerId?.(id))) {
          await doReact("❌");
          return m.reply(`*Command Rejected !* You cannot remove a *Bot Owner* !`);
        }
        if (
          resolved.participant?.admin === "admin" ||
          resolved.participant?.admin === "superadmin"
        ) {
          return Apex.sendMessage(
            m.from,
            {
              text: `*Command Rejected !* @${mentionedUser.split("@")[0]} Senpai is an *Admin* of this group so you are not allowed to remove him ! Use *${prefix}ban* if you are the bot owner.`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        }
        if (!resolved.participant) {
          await doReact("❌");
          return m.reply(`That user is not in this group !`);
        }
        await doReact("⛔");
        const removal = await removeFromGroup(Apex, m.from, users, participants);
        if (removal.removed) {
          await Apex.sendMessage(
            m.from,
            {
              text: `@${mentionedUser.split("@")[0]} has been *Removed* Successfully from *${metadata.subject}*`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        } else {
          console.error(
            "[ EXCEPTION ] remove failed:",
            JSON.stringify(removal.attempts),
          );
          await doReact("❌");
          await m.reply(
            `Failed to remove user (WhatsApp status: ${removal.attempts.map((a) => a.status).join(", ") || "unknown"}). They are still in the group.`,
          );
        }
        break;
      }

      case "setppgc": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!/image/.test(mime)) {
          await doReact("❌");
          return Apex.sendMessage(
            m.from,
            {
              text: `Send/reply Image With Caption ${prefix + "setgcpp"} to change the Profile Pic of this group.`,
            },
            { quoted: m },
          );
        }
        await doReact("🎴");
        const quotedimage = await Apex.downloadAndSaveMediaMessage(quoted);
        try {
          await Apex.updateProfilePicture(m.from, { url: quotedimage });
        } catch (error) {
          await m.reply(
            `*Error:* Failed to update profile picture. Ensure the bot has proper admin permissions.`,
          );
        } finally {
          fs.unlinkSync(quotedimage);
        }
        let ppgc;
        try {
          ppgc = await Apex.profilePictureUrl(m.from, "image");
        } catch {
          ppgc = botImage1;
        }
        Apex.sendMessage(
          m.from,
          {
            image: { url: ppgc },
            caption: `\nGroup Profile Picture has been updated Successfully by @${messageSender.split("@")[0]} !`,
            mentions: [messageSender],
          },
          { quoted: m },
        );
        break;
      }

      case "setgcdesc": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!text && !m.quoted) {
          await doReact("❔");
          return Apex.sendMessage(
            m.from,
            { text: `Please provide a new group description !` },
            { quoted: m },
          );
        }
        await doReact("📑");
        let ppgc;
        try {
          ppgc = await Apex.profilePictureUrl(m.from, "image");
        } catch {
          ppgc = botImage1;
        }
        const newGCdesc = m.quoted ? m.quoted.msg : text;
        try {
          await Apex.groupUpdateDescription(m.from, newGCdesc);
          await Apex.sendMessage(
            m.from,
            {
              image: { url: ppgc },
              caption: `*『 Group Description Changed 』*\n\n_🧩 New Description:_\n*${newGCdesc}*`,
            },
            { quoted: m },
          );
        } catch (err) {
          await m.reply(`Failed to update description: ${err.message}`);
        }
        break;
      }

      case "revoke": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (m.from == "120363040838753957@g.us") {
          await doReact("❌");
          return m.reply(
            "Sorry, this command is not allowed in *A.P.E.X Support Group* !\n\nYou are not allowed to change support group link !",
          );
        }
        await doReact("💫");
        try {
          await Apex.groupRevokeInvite(m.from);
          await Apex.sendMessage(
            m.from,
            { text: `Group link has been *Updated* Successfully!` },
            { quoted: m },
          );
        } catch (err) {
          await m.reply(`Failed to revoke link: ${err.message}`);
        }
        break;
      }

      case "tagall": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        let message2;
        if (!isMedia) {
          message2 = m.quoted
            ? (m.quoted.msg || "No message")
            : args[0]
              ? args.join(" ")
              : "No message";
        } else {
          const caption = m.quoted?.msg?.caption || m.msg?.caption || (args.length ? args.join(" ") : "");
          message2 = caption || "Check this Out !";
        }

        let mess = `            『 *Attention Everybody* 』

*⚜️ Tagged by:* @${m.sender.split("@")[0]}

*🧩 Message:* ${message2};
│\n`;
        for (const mem of participants) {
          mess += `┟ @${mem.id.split("@")[0]}\n`;
        }
        mess += `╰────────────⊰\n\n                    *Thank You*\n`;
        await doReact("〽️");
        Apex.sendMessage(
          m.from,
          { text: mess, mentions: participants.map((a) => a.id) },
          { quoted: m },
        );
        break;
      }

      case "chatbotgc": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!text) {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}chatbotgc on`,
          );
        }
        const chatbotGCStatus = await checkGroupChatbot(m.from);
        if (args[0] == "on") {
          if (chatbotGCStatus) {
            await doReact("❌");
            return m.reply(`*Group Chatbot* is already *Enabled* !`);
          }
          await doReact("🧩");
          await setGroupChatbot(m.from);
          await m.reply(
            `*Group Chatbot* has been *Enabled* Successfully ! \n\nBot will not reply to messages where bot is mentioned!`,
          );
        } else if (args[0] == "off") {
          if (!chatbotGCStatus) {
            await doReact("❌");
            return m.reply(`*Group Chatbot* is already *Disabled* !`);
          }
          await doReact("🧩");
          await delGroupChatbot(m.from);
          await m.reply(`*Group Chatbot* has been *Disabled* Successfully !`);
        } else {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}chatbotgc on`,
          );
        }
        break;
      }

      case "antilink": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!text) {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}antilink on`,
          );
        }
        const antilinkStatus = await checkAntilink(m.from);
        if (args[0] == "on") {
          if (antilinkStatus) {
            await doReact("❌");
            return m.reply(`*Antilink* is already *Enabled* !`);
          }
          await doReact("⚜️");
          await setAntilink(m.from);
          await m.reply(
            `*Antilink* has been *Enabled* Successfully ! \n\nBot will remove all links from messages!`,
          );
        } else if (args[0] == "off") {
          if (!antilinkStatus) {
            await doReact("❌");
            return m.reply(`*Antilink* is already *Disabled* !`);
          }
          await doReact("⚜️");
          await delAntilink(m.from);
          await m.reply(`*Antilink* has been *Disabled* Successfully !`);
        } else {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}antilink on`,
          );
        }
        break;
      }

      case "antispam": {
        if (!m.isGroup) {
          await doReact("❌");
          return m.reply(`*Antispam* só funciona em grupo!`);
        }
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        const antispamStatus = await checkAntispam(m.from);
        if (args[0] == "on") {
          if (antispamStatus) {
            await doReact("❌");
            return m.reply(`*Antispam* já está *ligado* !`);
          }
          await doReact("🛡️");
          await setAntispam(m.from);
          await m.reply(
            `*Antispam* *ligado* ! \n\nFlood de mensagens será apagado (admins isentos).`,
          );
        } else if (args[0] == "off") {
          if (!antispamStatus) {
            await doReact("❌");
            return m.reply(`*Antispam* já está *desligado* !`);
          }
          await doReact("🛡️");
          await delAntispam(m.from);
          await m.reply(`*Antispam* *desligado* !`);
        } else {
          await doReact("❔");
          return m.reply(
            `*Antispam:* ${antispamStatus ? "ligado" : "desligado"}\n\nUso: ${prefix}antispam on/off`,
          );
        }
        break;
      }

      case "antibot": {
        if (!m.isGroup) {
          await doReact("❌");
          return m.reply(`*Antibot* só funciona em grupo!`);
        }
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        const antibotStatus = await checkAntibot(m.from);
        if (args[0] == "on") {
          if (antibotStatus) {
            await doReact("❌");
            return m.reply(`*Antibot* já está *ligado* !`);
          }
          await doReact("🤖");
          await setAntibot(m.from);
          await m.reply(
            `*Antibot* *ligado* ! \n\nMensagens de outro bot serão apagadas (admins isentos, comando de pessoa não cai).`,
          );
        } else if (args[0] == "off") {
          if (!antibotStatus) {
            await doReact("❌");
            return m.reply(`*Antibot* já está *desligado* !`);
          }
          await doReact("🤖");
          await delAntibot(m.from);
          await m.reply(`*Antibot* *desligado* !`);
        } else {
          await doReact("❔");
          return m.reply(
            `*Antibot:* ${antibotStatus ? "ligado" : "desligado"}\n\nUso: ${prefix}antibot on/off`,
          );
        }
        break;
      }

      case "dm": {
        // /dm: modo so adm. Ligado, comando de membro comum e
        // ignorado em silencio (gate no Core.js); adm do grupo,
        // dono e mod usam normalmente. Sem argumento alterna,
        // igual /by. Nao precisa do bot ser admin (nada e apagado).
        if (!m.isGroup) {
          if (!isCreator && !modcheck) {
            await doReact("❌");
            return m.reply(`🔒 Só o dono usa esse comando.`);
          }
          await doReact("👑");
          return m.reply(
            `👑 *Modo só adm (/dm)* é por grupo: manda *${prefix}dm on* dentro do grupo que tu quer travar.\n\nLigado, só adm do grupo, dono e mod usam os comandos — membro comum é ignorado em silêncio.`,
          );
        }
        if (!isAdmin && !modcheck) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        const dmStatus = await checkDmOnly(m.from);
        const dmAction = parseDmAction(args[0]);
        if (dmAction === "status" || dmAction === "invalid") {
          await doReact("👑");
          return m.reply(
            `👑 *Modo só adm:* ${dmStatus ? "*ligado* — só adm/dono/mod usam os comandos aqui" : "*desligado* — todo mundo usa os comandos"}\n\nUso: ${prefix}dm on/off/status (sem argumento alterna)`,
          );
        }
        const dmLigar = dmAction === "on" || (dmAction === "toggle" && !dmStatus);
        if (dmLigar) {
          if (dmStatus && dmAction === "on") {
            await doReact("❌");
            return m.reply(`👑 *Modo só adm* já está *ligado* !`);
          }
          await doReact("👑");
          await setDmOnly(m.from);
          await m.reply(
            `👑 *Modo só adm ligado* !\n\nAgora só *adm do grupo, dono e mod* usam as funções do bot aqui. Comando de membro comum vai ser ignorado em silêncio.\n\nDesligar: *${prefix}dm off*`,
          );
        } else {
          if (!dmStatus && dmAction === "off") {
            await doReact("❌");
            return m.reply(`👑 *Modo só adm* já está *desligado* !`);
          }
          await doReact("✅");
          await delDmOnly(m.from);
          await m.reply(
            `✅ *Modo só adm desligado* !\n\nTodo mundo volta a usar os comandos do bot neste grupo.`,
          );
        }
        break;
      }

      case "antiporn": {
        // /antiporn: IA de visao do slot (/muse1//muse2) analisa
        // imagem, figurinha e miniatura de video do grupo e apaga
        // so pornografia/nudez explicita com confianca alta (gate
        // no Core.js). Precisa bot admin + chave de IA; sem isso
        // nao apaga nada. Pega adm/mod/dono extra; so Ikaro isento.
        if (!m.isGroup) {
          if (!isCreator && !modcheck) {
            await doReact("❌");
            return m.reply(`🔒 Só o dono usa esse comando.`);
          }
          await doReact("🛡️");
          return m.reply(
            `🛡️ *Antiporn* é por grupo: manda *${prefix}antiporn on* dentro do grupo.\n\nLigado, imagem/figurinha/vídeo e texto de *todo mundo* — adm, mod e dono extra inclusive, só o Ikaro é isento — são analisados pela IA: conteúdo explícito, racismo/ódio e xingamento pesado são apagados (brincadeira e palavrão leve não caem). Precisa do bot *admin* e de chave de IA no /muse1 ou /muse2.`,
          );
        }
        if (!isAdmin && !modcheck) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        const antipornStatus = await checkAntiporn(m.from);
        const antipornAction = parseAntipornAction(args[0]);
        const slot = pickVisionSlot(await panelConfig().catch(() => null));
        const prontidao = !isBotAdmin
          ? "\n\n⚠️ O bot ainda *não é admin* aqui — sem admin ele não consegue apagar."
          : !slot
            ? "\n\n⚠️ Nenhuma *chave de IA* configurada (/muse1 ou /muse2) — sem chave nada é analisado nem apagado."
            : "";
        if (antipornAction === "status" || antipornAction === "invalid") {
          await doReact("🛡️");
          return m.reply(
            `🛡️ *Antiporn:* ${antipornStatus ? "*ligado* — mídia explícita e texto de ódio/xingamento de todo mundo são apagados (só o Ikaro é isento)" : "*desligado*"}${prontidao}\n\nUso: ${prefix}antiporn on/off/status (sem argumento alterna)`,
          );
        }
        const antipornLigar = antipornAction === "on" || (antipornAction === "toggle" && !antipornStatus);
        if (antipornLigar) {
          if (antipornStatus && antipornAction === "on") {
            await doReact("❌");
            return m.reply(`🛡️ *Antiporn* já está *ligado* !${prontidao}`);
          }
          await doReact("🛡️");
          await setAntiporn(m.from);
          await m.reply(
            `🛡️ *Antiporn ligado* !\n\nImagem, figurinha, vídeo e texto de todo mundo passam pela IA: só *pornografia/nudez explícita*, *racismo/preconceito/ódio*, *ameaça* e *xingamento pesado* (mesmo sem alvo nomeado) são apagados (praia/academia/arte, brincadeira e palavrão leve/interjeição solta não caem). Pega adm, mod e dono extra também — só o Ikaro é isento.${prontidao}\n\nDesligar: *${prefix}antiporn off*`,
          );
        } else {
          if (!antipornStatus && antipornAction === "off") {
            await doReact("❌");
            return m.reply(`🛡️ *Antiporn* já está *desligado* !`);
          }
          await doReact("✅");
          await delAntiporn(m.from);
          await m.reply(`✅ *Antiporn desligado* !`);
        }
        break;
      }

      case "game": {
        // /game: comando de membro comum bloqueado em silencio e
        // menu so administracao, EXCECAO a Muse Game (/muse1
        // automatico e manual pra todo mundo) e o /info1 ver.
        // Adm/dono/mod usam tudo normalmente.
        await toggleGroupMode({
          cmd: "game",
          emoji: "🎮",
          check: checkGameMode,
          set: setGameMode,
          del: delGameMode,
          privado: `🎮 *Modo game (/game)* é por grupo: manda *${prefix}game on* dentro do grupo.\n\nLigado, comando de membro comum fica bloqueado e o *${prefix}menu* só mostra as funções de administrador (com os extras *${prefix}conv*, *${prefix}antgifu* e *${prefix}info1*), mas a *Muse Game* 🎮 (jogadora de Free Fire que gerencia a guilda) atende todo mundo: chama ela pelo nome (*opa muse*) ou com *${prefix}muse1 sua pergunta*. Adm cadastra as infos da guilda com *${prefix}info1* pra ela responder certinho. Adm, dono e mod usam tudo normalmente.`,
          statusTxt: (on) => `🎮 *Modo game:* ${on ? "*ligado* — só adm/dono/mod usam comandos aqui, menu só administração, e a Muse Game atende todo mundo pelo /muse1" : "*desligado* — todo mundo usa os comandos"}`,
          ligadoTxt: `🎮 *Modo game ligado* !\n\nComando de membro comum agora é *bloqueado* em silêncio e o *${prefix}menu* só mostra as funções de *administrador* (extras: *${prefix}conv* boas-vindas, *${prefix}antgifu* anti figurinha com som e *${prefix}info1* infos da guilda).\n\n🎮 A *Muse Game* tá ativa: jogadora experiente de Free Fire que ajuda quem entra com guilda, regras, recrutamento, treino e ranked. Todo mundo pode chamar ela pelo nome (*opa muse*), responder ela ou usar *${prefix}muse1 sua pergunta*. Adm: cadastra as infos da guilda com *${prefix}info1 <texto>* pra ela responder os dados específicos sem inventar.\n\nAdm, dono e mod usam tudo normalmente.\nDesligar: *${prefix}game off*`,
          desligadoTxt: `✅ *Modo game desligado* !\n\nTodo mundo volta a usar os comandos e o menu completo neste grupo, e a Muse volta pra persona normal dela.`,
        });
        break;
      }

      case "conv": {
        // /conv: boas-vindas de quem entra, foto de perfil em cima
        // + "Bem-vindo(a) ao grupo <nome>... olha as regras".
        // Funciona sozinho ou como extra do /game.
        await toggleGroupMode({
          cmd: "conv",
          emoji: "👋",
          check: checkConv,
          set: setConv,
          del: delConv,
          privado: `👋 *Conv (/conv)* é por grupo: manda *${prefix}conv on* dentro do grupo.\n\nLigado, quem entrar recebe a foto de perfil em cima com *Bem-vindo(a) ao grupo* e o aviso pra olhar as regras.`,
          statusTxt: (on) => `👋 *Conv (boas-vindas):* ${on ? "*ligado* — quem entrar recebe foto de perfil + boas-vindas com as regras" : "*desligado*"}`,
          ligadoTxt: `👋 *Conv ligado* !\n\nQuem entrar no grupo recebe a *foto de perfil* em cima com as boas-vindas e o aviso pra olhar as regras.\n\nDesligar: *${prefix}conv off*`,
          desligadoTxt: `✅ *Conv desligado* !`,
        });
        break;
      }

      case "antgifu": {
        // /antgifu: anti figurinha COM SOM (animada) de todo mundo
        // (adm/mod/dono extra inclusive; so Ikaro isento).
        const semAdmin = isBotAdmin ? "" : `\n\n⚠️ O bot ainda *não é admin* aqui — sem admin ele não consegue apagar.`;
        await toggleGroupMode({
          cmd: "antgifu",
          emoji: "🚫",
          check: checkAntigifu,
          set: setAntigifu,
          del: delAntigifu,
          privado: `🚫 *Antigifu (/antgifu)* é por grupo: manda *${prefix}antgifu on* dentro do grupo.\n\nLigado, *figurinha com som* (animada) de *todo mundo* é apagada — adm, mod e dono extra inclusive, só o Ikaro é isento. Figurinha normal e áudio normal não caem. Precisa do bot *admin*.`,
          statusTxt: (on) => `🚫 *Antigifu (anti figurinha com som):* ${on ? "*ligado* — figurinha animada/com som de todo mundo é apagada, adm/mod/dono extra inclusive — só o Ikaro é isento (figurinha normal e áudio normal não caem)" : "*desligado*"}${semAdmin}`,
          ligadoTxt: `🚫 *Antigifu ligado* !\n\nFigurinha *com som* (animada) de todo mundo será apagada — adm, mod e dono extra inclusive, só o Ikaro é isento. Figurinha normal e áudio normal não caem.${semAdmin}\n\nDesligar: *${prefix}antgifu off*`,
          desligadoTxt: `✅ *Antigifu desligado* !`,
        });
        break;
      }

      case "info1": {
        // /info1: infos da guilda DESTE grupo (logica em
        // System/GameMode.js handleInfo1). Adm/dono/mod define e
        // apaga; todo mundo ve. Entra no prompt da Muse Game.
        const rawInfo = String(body || "")
          .replace(/^\s*\S+\s*/, "")
          .trim() || String(text || "").trim();
        const out = await handleInfo1({
          isGroup: m.isGroup,
          text: rawInfo,
          prefix,
          isAdmin,
          isCreator,
          modcheck,
          getInfo: () => getGuildInfo(m.from).catch(() => ""),
          setInfo: (v) => setGuildInfo(m.from, v),
          delInfo: () => delGuildInfo(m.from),
        });
        await doReact(out.react);
        return m.reply(out.reply);
      }

      case "infinito": {
        if (!m.isGroup) {
          await doReact("❌");
          return m.reply(`*Modo Infinito* só funciona em grupo!`);
        }
        const infinitoAction = (args[0] || "status").toLowerCase();
        if (infinitoAction === "status") {
          const infinitoStatus = await checkInfinito(m.from);
          await doReact("♾️");
          return m.reply(
            infinitoStatus
              ? `♾️ *A.P.E.X — MODO INFINITO ATIVO!*\n🔒 Grupo fechado: só admins enviam.\n🛡️ Se abrirem, eu fecho de novo.`
              : `⚪ *Modo Infinito desativado.*\n\nUso: ${prefix}infinito on/off/status`,
          );
        }
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`⛔ Apenas administradores!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (infinitoAction === "on") {
          await Apex.groupSettingUpdate(m.from, "announcement");
          await setInfinito(m.from);
          await doReact("♾️");
          await m.reply(
            `♾️ *A.P.E.X — MODO INFINITO ATIVADO!*\n\n🔒 Grupo fechado.\n🛡️ Proteção ativada.\n🚫 Mensagens de membros bloqueadas.\n\nDesligar: ${prefix}infinito off`,
          );
        } else if (infinitoAction === "off") {
          await delInfinito(m.from);
          await Apex.groupSettingUpdate(m.from, "not_announcement");
          await doReact("✅");
          await m.reply(`✅ *MODO INFINITO DESATIVADO!*\n🔓 Grupo aberto para todos.`);
        } else {
          await doReact("❔");
          return m.reply(
            `♾️ *A.P.E.X — Modo Infinito*\n\n${prefix}infinito on\n${prefix}infinito off\n${prefix}infinito status`,
          );
        }
        break;
      }

      case "welcome": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!isBotAdmin) {
          await doReact("❌");
          return m.reply(`*Bot* must be *Admin* in order to use this Command!`);
        }
        if (!text) {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}welcome on`,
          );
        }
        const welcomeStatus = await checkWelcome(m.from);
        if (args[0] == "on") {
          if (welcomeStatus) {
            await doReact("❌");
            return m.reply(`*Welcome* is already *Enabled* !`);
          }
          await doReact("🎀");
          await setWelcome(m.from);
          await m.reply(
            `*Welcome/Goodbye* messages are *Enabled* Successfully !`,
          );
        } else if (args[0] == "off") {
          if (!welcomeStatus) {
            await doReact("❌");
            return m.reply(`*Welcome* is already *Disabled* !`);
          }
          await doReact("🎀");
          await delWelcome(m.from);
          await m.reply(
            `*Welcome/Goodbye* messages are *Disabled* Successfully !`,
          );
        } else {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}welcome on`,
          );
        }
        break;
      }

      case "antidel":
      case "antidelete": {
        if (!isAdmin) {
          await doReact("❌");
          return m.reply(`*You* must be *Admin* in order to use this Command!`);
        }
        if (!text) {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}antidel on`,
          );
        }
        const antidelStatus = await checkAntidelete(m.from);
        if (args[0] == "on") {
          if (antidelStatus) {
            await doReact("❌");
            return m.reply(`*Anti-Delete* is already *Enabled* !`);
          }
          await doReact("🛡️");
          await setAntidelete(m.from);
          await m.reply(
            `*Anti-Delete* has been *Enabled* Successfully !\n\nDeleted messages will be resent by the bot.`,
          );
        } else if (args[0] == "off") {
          if (!antidelStatus) {
            await doReact("❌");
            return m.reply(`*Anti-Delete* is already *Disabled* !`);
          }
          await doReact("🛡️");
          await delAntidelete(m.from);
          await m.reply(`*Anti-Delete* has been *Disabled* Successfully !`);
        } else {
          await doReact("❔");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}antidel on`,
          );
        }
        break;
      }

      default:
        break;
    }
  },
};
