import fs from "fs";
import path from "path";
import {
  banUser,
  checkBan,
  unbanUser,
  addMod,
  checkMod,
  delMod,
  setChar,
  getChar,
  activateChatBot,
  checkPmChatbot,
  deactivateChatBot,
  setBotMode,
  getBotMode,
  banGroup,
  checkBanGroup,
  unbanGroup,
} from "../System/Database_Core.js";

import { userData, groupData } from "../System/LocalDB.js";
import {
  addExtraOwner,
  removeExtraOwner,
  normalizeOwnerId,
  PRIMARY_OWNER,
} from "../System/Owners.js";
import {
  resolveGroupParticipant,
  removeFromGroup,
  normalizeJid,
} from "../System/GroupParticipant.js";

const mergedCommands = [
  "addoslt",
  "addowner",
  "deloslt",
  "delowner",
  "oslt",
  "addmod",
  "setmod",
  "delmod",
  "removemod",
  "modlist",
  "mods",
  "owners",
  "owner",
  "ban",
  "banuser",
  "unban",
  "unbanuser",
  "banlist",
  "listbans",
  "setchar",
  "dmchatbot",
  "pmchatbot",
  "bangroup",
  "bangc",
  "unbangroup",
  "unbangc",
  "setbotmode",
  "mode",
  "getcmd",
  "getplugin",
  "cmdfile",
  "charlist",
  "characters",
];

export default {
  name: "moderators",
  alias: [...mergedCommands],
  uniquecommands: [
    "addoslt",
    "deloslt",
    "oslt",
    "addmod",
    "delmod",
    "mods",
    "ban",
    "unban",
    "banlist",
    "setchar",
    "pmchatbot",
    "bangroup",
    "unbangroup",
    "mode",
    "getcmd",
    "charlist",
  ],
  description: "All Moderator/Owner Commands",
  start: async (
    Apex,
    m,
    {
      inputCMD,
      text,
      mods,
      isCreator,
      isPrimaryOwner,
      banData,
      prefix,
      db,
      isintegrated,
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
      isBotAdmin,
      groupAdmin,
      isAdmin,
      pushName,
      groupName,
    },
  ) => {
    const isUsermod = await checkMod(m.sender);
    if (
      !isCreator &&
      !isintegrated() &&
      !isUsermod &&
      inputCMD !== "charlist" &&
      inputCMD !== "characters" &&
      inputCMD !== "mods" &&
      inputCMD !== "modlist" &&
      inputCMD !== "owners" &&
      inputCMD !== "owner" &&
      inputCMD !== "addoslt" &&
      inputCMD !== "addowner" &&
      inputCMD !== "deloslt" &&
      inputCMD !== "delowner" &&
      inputCMD !== "oslt"
    ) {
      await doReact("❌");
      return m.reply("Sorry, only my *Mods* can use this command !");
    }
    switch (inputCMD) {
      case "addoslt":
      case "addowner":
      case "deloslt":
      case "delowner": {
        const adding = inputCMD === "addoslt" || inputCMD === "addowner";
        // So o Ikaro (dono principal) da/tira dono. Dono extra e mod nao.
        if (!isPrimaryOwner) {
          await doReact("❌");
          return m.reply(
            "🔒 Só o *dono principal* pode dar ou tirar dono do bot, mano.",
          );
        }
        // Alvo: respondendo a mensagem, marcando @pessoa ou numero.
        const targetRaw =
          m.quoted?.sender || mentionByTag?.[0] || (text || "").replace(/[^0-9]/g, "");
        const target = normalizeOwnerId(targetRaw);
        if (!target) {
          await doReact("❔");
          return m.reply(
            `Marca a pessoa, responde a mensagem dela ou manda o número: *${prefix}${adding ? "addoslt" : "deloslt"} @pessoa*`,
          );
        }
        const mentionJid = String(targetRaw).includes("@")
          ? String(targetRaw)
          : target + (target.length > 13 ? "@lid" : "@s.whatsapp.net");
        try {
          const res = adding ? addExtraOwner(target) : removeExtraOwner(target);
          await doReact(res.ok ? "✅" : "❌");
          const msgs = {
            added: `👑 Pronto! @${target} agora é *dono do bot* igual tu, já valendo sem reiniciar.`,
            already: `@${target} já é dono do bot, mano.`,
            removed: `👑 Tirei o dono de @${target}. Agora é membro comum de novo.`,
            "not-found": `@${target} não é dono extra do bot, nada pra tirar.`,
            primary: "😅 Esse é o *dono principal*, não dá pra tirar nem precisa dar de novo.",
            invalid: "Não reconheci essa pessoa, mano. Marca ela ou manda o número certo.",
          };
          return Apex.sendMessage(
            m.from,
            { text: msgs[res.reason], mentions: [mentionJid] },
            { quoted: m },
          );
        } catch (err) {
          console.error("[ EXCEPTION ] addoslt/deloslt error:", err.message);
          await doReact("❌");
          return m.reply(`Deu erro aqui, mano: ${err.message}`);
        }
      }

      case "oslt": {
        await doReact("✅");
        const ownerList = [...new Set(global.owner || [PRIMARY_OWNER])];
        const mentions = ownerList.map(
          (o) => o + (o.length > 13 ? "@lid" : "@s.whatsapp.net"),
        );
        const lines = ownerList.map(
          (o) => `〄 @${o}${o === PRIMARY_OWNER ? " *(dono principal)*" : ""}`,
        );
        return Apex.sendMessage(
          m.from,
          {
            text: `👑 *Donos do bot* 👑\n\n${lines.join("\n")}\n\nDar dono: *${prefix}addoslt @pessoa* · Tirar: *${prefix}deloslt @pessoa* (só o dono principal)`,
            mentions,
          },
          { quoted: m },
        );
      }

      case "addmod":
      case "setmod": {
        if (!text && !m.quoted) {
          await doReact("❌");
          return m.reply(`Please tag a user to make *mod*!`);
        }
        const mentionedUser = m.quoted ? m.quoted.sender : mentionByTag[0];
        const userId = mentionedUser;
        const isTargetMod = await checkMod(userId);
        if (!isCreator && !isintegrated() && isTargetMod) {
          await doReact("❌");
          return m.reply(
            "Sorry, only my *Owner* can use this command ! *Added Mods* does not have this permission.",
          );
        }
        if (!userId) return m.reply("Please mention a valid user to ban!");

        try {
          if (isTargetMod) {
            await doReact("✅");
            return Apex.sendMessage(
              m.from,
              {
                text: `@${userId.split("@")[0]} is already registered as a mod`,
                mentions: [userId],
              },
              { quoted: m },
            );
          }
          await doReact("✅");
          await addMod(userId);
          await Apex.sendMessage(
            m.from,
            {
              text: `@${userId.split("@")[0]} is successfully registered to mods`,
              mentions: [userId],
            },
            { quoted: m },
          );
        } catch (err) {
          console.error("[ EXCEPTION ] addmod error:", err.message);
          await doReact("❌");
          await m.reply(`An error occurred: ${err.message}`);
        }
        break;
      }

      case "delmod":
      case "removemod": {
        if (!text && !m.quoted) {
          await doReact("❔");
          return m.reply(`Please tag a user to remove from *mod*!`);
        }
        const mentionedUser = m.quoted ? m.quoted.sender : mentionByTag[0];
        const userId = mentionedUser;
        const isTargetMod = await checkMod(userId);
        if (!isCreator && !isintegrated() && isTargetMod) {
          await doReact("❌");
          return m.reply(
            "Sorry, only my *Owner* can use this command ! *Added Mods* does not have this permission.",
          );
        }
        if (!userId) return m.reply("Please mention a valid user to ban!");

        try {
          if (!isTargetMod) {
            await doReact("✅");
            return Apex.sendMessage(
              m.from,
              {
                text: `@${userId.split("@")[0]} is not registered as a mod !`,
                mentions: [userId],
              },
              { quoted: m },
            );
          }
          await delMod(userId);
          await Apex.sendMessage(
            m.from,
            {
              text: `@${userId.split("@")[0]} is successfully removed from mods`,
              mentions: [userId],
            },
            { quoted: m },
          );
        } catch (err) {
          console.error("[ EXCEPTION ] delmod error:", err.message);
          await doReact("❌");
          await m.reply(`An error occurred: ${err.message}`);
        }
        break;
      }

      case "modlist":
      case "owners":
      case "owner":
      case "mods": {
        await doReact("✅");
        try {
          const modlist = await userData.find({ addedMods: "true" });
          let modlistString = "";
          const ownerList = global.owner;
          modlist.forEach((mod) => {
            modlistString += `\n@${mod.id.split("@")[0]}\n`;
          });
          const mention = modlist.map((mod) => mod.id);
          const xy = modlist.map((mod) => mod.id);
          const yz = ownerList.map((owner) => owner.length > 13 ? owner + "@lid" : owner + "@s.whatsapp.net");
          const xyz = xy.concat(yz);

          let textM = `    🧣  *${botName} Mods*  🧣\n\n`;

          if (ownerList.length == 0) {
            textM = "*No Mods Added !*";
          }

          textM += `\n〽️ *Owners* 〽️\n`;

          for (let i = 0; i < ownerList.length; i++) {
            textM += `\n〄  @${ownerList[i]}\n`;
          }

          if (modlistString != "") {
            textM += `\n🧩 *Added Mods* 🧩\n`;
            for (let i = 0; i < modlist.length; i++) {
              textM += `\n〄  @${modlist[i].id.split("@")[0]}\n`;
            }
          }

          if (modlistString != "" || ownerList.length != 0) {
            textM += `\n\n📛 *Don't Spam them to avoid Blocking !*\n\n🎀 For any help, type *${prefix}support* and ask in group.\n\n*💫 Thanks for using ${botName}. 💫*\n`;
          }

          Apex.sendMessage(
            m.from,
            {
              video: { url: botVideo },
              gifPlayback: true,
              caption: textM,
              mentions: xyz,
            },
            { quoted: m },
          );
        } catch (err) {
          console.error("[ EXCEPTION ] modlist error:", err.message);
          await doReact("❌");
          return Apex.sendMessage(
            m.from,
            { text: `An internal error occurred while fetching the mod list.` },
            { quoted: m },
          );
        }
        break;
      }

      case "ban":
      case "banuser": {
        if (!text && !m.quoted) {
          await doReact("❌");
          return Apex.sendMessage(
            m.from,
            { text: `Please tag a user to *Ban*!` },
            { quoted: m },
          );
        }
        const mentionedUser = m.quoted ? m.quoted.sender : mentionByTag[0];
        const userId = mentionedUser || m.msg.contextInfo?.participant;
        if (!userId) {
          await doReact("❌");
          return m.reply(`Please tag a user to *Ban*!`);
        }
        // Em grupo, resolve LID<->PN pelo metadata: banir so uma forma
        // deixava a outra livre, e remover com a forma errada falhava
        // em silencio (pessoa continuava no grupo).
        let ids = [normalizeJid(userId)].filter(Boolean);
        let participant = null;
        let metadataFresh = metadata;
        if (m.isGroup) {
          const resolved = await resolveGroupParticipant(
            Apex,
            m.from,
            userId,
            participants,
          );
          ids = resolved.ids.length ? resolved.ids : ids;
          participant = resolved.participant;
          metadataFresh = resolved.metadata;
        }
        const [alreadyBanned, targetIsMod] = await Promise.all([
          Promise.all(ids.map((id) => checkBan(id))).then((r) => r.some(Boolean)),
          Promise.all(ids.map((id) => checkMod(id))).then((r) => r.some(Boolean)),
        ]);
        if (targetIsMod || ids.some((id) => global.isOwnerId?.(id))) {
          await doReact("❌");
          return m.reply(`Sorry, I can't ban an *Owner* or *Mod* !`);
        }
        if (ids.includes(normalizeJid(botNumber))) {
          await doReact("❌");
          return m.reply(`I cannot ban myself!`);
        }
        if (
          m.isGroup &&
          metadataFresh?.owner &&
          ids.includes(normalizeJid(metadataFresh.owner))
        ) {
          await doReact("❌");
          return m.reply(`*Command Rejected !* You cannot ban the *Group Creator* !`);
        }
        try {
          // Bane todas as formas (LID e PN) de uma vez.
          await Promise.all(ids.map((id) => banUser(id)));

          if (!m.isGroup) {
            await doReact("✅");
            return Apex.sendMessage(
              m.from,
              {
                text: `@${mentionedUser.split("@")[0]} has been *Banned* Successfully by *${pushName}*`,
                mentions: [mentionedUser],
              },
              { quoted: m },
            );
          }

          if (!participant) {
            await doReact("✅");
            return Apex.sendMessage(
              m.from,
              {
                text: `@${mentionedUser.split("@")[0]} has been *Banned* from the bot by *${pushName}* (not in this group, nothing to remove).`,
                mentions: [mentionedUser],
              },
              { quoted: m },
            );
          }
          if (!isBotAdmin) {
            await doReact("⚠️");
            return Apex.sendMessage(
              m.from,
              {
                text: `@${mentionedUser.split("@")[0]} has been *Banned* from the bot, but I could *not remove* them: *Bot* must be *Admin* in this group!`,
                mentions: [mentionedUser],
              },
              { quoted: m },
            );
          }

          const removal = await removeFromGroup(Apex, m.from, userId, participants);
          if (removal.removed) {
            await doReact("✅");
            return Apex.sendMessage(
              m.from,
              {
                text: `@${mentionedUser.split("@")[0]} has been *Banned and Removed* from *${groupName}* by *${pushName}* 🚫`,
                mentions: [mentionedUser],
              },
              { quoted: m },
            );
          }
          console.error(
            "[ EXCEPTION ] ban remove failed:",
            JSON.stringify(removal.attempts),
          );
          await doReact("⚠️");
          return Apex.sendMessage(
            m.from,
            {
              text: `@${mentionedUser.split("@")[0]} has been *Banned* from the bot, but *removal failed* (WhatsApp status: ${removal.attempts.map((a) => a.status).join(", ") || "unknown"}). They are still in the group.`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        } catch (err) {
          console.error("[ EXCEPTION ] ban error:", err.message);
          await doReact("❌");
          await m.reply(`Failed to ban user: ${err.message}`);
        }
        break;
      }

      case "unban":
      case "unbanuser": {
        if (!text && !m.quoted) {
          await doReact("❌");
          return m.reply(`Please tag a user to *Un-Ban*!`);
        }
        const mentionedUser = m.quoted ? m.quoted.sender : mentionByTag[0];
        const userId = mentionedUser || m.msg.contextInfo?.participant;
        if (!userId) {
          await doReact("❌");
          return m.reply(`Please tag a user to *Un-Ban*!`);
        }
        let ids = [normalizeJid(userId)].filter(Boolean);
        if (m.isGroup) {
          const resolved = await resolveGroupParticipant(
            Apex,
            m.from,
            userId,
            participants,
          );
          ids = resolved.ids.length ? resolved.ids : ids;
        }
        const wasBanned = await Promise.all(ids.map((id) => checkBan(id))).then(
          (r) => r.some(Boolean),
        );
        if (!wasBanned) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `@${mentionedUser.split("@")[0]} is not *Banned* !`,
            mentions: [mentionedUser],
            quoted: m,
          });
        }
        try {
          await Promise.all(ids.map((id) => unbanUser(id)));
          await doReact("✅");
          await Apex.sendMessage(
            m.from,
            {
              text: `@${mentionedUser.split("@")[0]} has been *Un-Banned* Successfully by *${pushName}*`,
              mentions: [mentionedUser],
            },
            { quoted: m },
          );
        } catch (err) {
          console.error("[ EXCEPTION ] unban error:", err.message);
          await doReact("❌");
          await m.reply(`Failed to unban user: ${err.message}`);
        }
        break;
      }

      case "banlist":
      case "listbans": {
        await doReact("📋");
        try {
          const [bannedUsers, bannedGroups] = await Promise.all([
            userData.find({ ban: true }),
            groupData.find({ bangroup: true }),
          ]);

          if (!bannedUsers.length && !bannedGroups.length) {
            return Apex.sendMessage(
              m.from,
              { text: `  🚫  *${botName} Ban List*  🚫\n\nNo banned users or groups.` },
              { quoted: m },
            );
          }

          let banlistText = `  🚫  *${botName} Ban List*  🚫\n\n`;

          if (bannedUsers.length) {
            banlistText += `👤 *Banned Users* (${bannedUsers.length})\n\n`;
            bannedUsers.forEach((u, i) => {
              banlistText += `  ${i + 1}. @${u.id.split("@")[0]}\n`;
            });
          }

          if (bannedGroups.length) {
            if (bannedUsers.length) banlistText += "\n";
            banlistText += `👥 *Banned Groups* (${bannedGroups.length})\n\n`;
            for (let i = 0; i < bannedGroups.length; i++) {
              const gid = bannedGroups[i].id;
              let gname = gid;
              try {
                const meta = await Apex.groupMetadata(gid);
                gname = meta.subject || gid;
              } catch {}
              banlistText += `  ${i + 1}. ${gname}\n`;
            }
          }

          const mentions = bannedUsers.map((u) => u.id);
          await Apex.sendMessage(
            m.from,
            { text: banlistText, mentions },
            { quoted: m },
          );
        } catch (err) {
          console.error("[ EXCEPTION ] banlist error:", err.message);
          await doReact("❌");
          await m.reply(`An error occurred while fetching the ban list.`);
        }
        break;
      }

      case "setchar": {
        if (!text) {
          await doReact("❌");
          return Apex.sendMessage(
            m.from,
            { text: `Please enter a character number between 0-19 to set !` },
            { quoted: m },
          );
        }
        const chechSenderModStatus = await checkMod(m.sender);
        if (!chechSenderModStatus && !isCreator && !isintegrated()) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `Sorry, only *Owners* and *Mods* can use this command !`,
            quoted: m,
          });
        }

        const intinput = parseInt(text);
        if (isNaN(intinput) || intinput < 0 || intinput > 19) {
          await doReact("❌");
          return Apex.sendMessage(
            m.from,
            { text: `Please enter a character number between 0-19 to set !` },
            { quoted: m },
          );
        }
        const botNames = [
          "A.P.E.X Bot",
          "Power",
          "Makima",
          "Denji",
          "Zero Two",
          "Chika",
          "Miku",
          "Marin",
          "Ayanokoji",
          "Ruka",
          "Mizuhara",
          "Rem",
          "Sumi",
          "Kaguya",
          "Yumeko",
          "Kurumi",
          "Mai",
          "Yor",
          "Shinbou",
          "Eiko",
        ];
        const botLogos = [
          "https://wallpapercave.com/wp/wp5924545.jpg",
          "https://wallpapercave.com/wp/wp11253614.jpg",
          "https://images5.alphacoders.com/126/1264439.jpg",
          "https://i0.wp.com/metagalaxia.com.br/wp-content/uploads/2022/11/Chainsaw-Man-Denji-e-Power.webp?resize=1068%2C601&ssl=1",
          "https://images3.alphacoders.com/949/949253.jpg",
          "https://images4.alphacoders.com/100/1002134.png",
          "https://wallpapercave.com/wp/wp10524580.jpg",
          "https://images2.alphacoders.com/125/1257915.jpg",
          "https://wallpapers.com/images/file/kiyotaka-ayanokoji-in-pink-qs33qgqm79ccsq7n.jpg",
          "https://wallpapercave.com/wp/wp8228630.jpg",
          "https://images3.alphacoders.com/128/1288059.png",
          "https://images.alphacoders.com/711/711900.png",
          "https://moewalls.com/wp-content/uploads/2022/07/sumi-sakurasawa-hmph-rent-a-girlfriend-thumb.jpg",
          "https://wallpapercave.com/wp/wp6099650.png",
          "https://wallpapercave.com/wp/wp5017991.jpg",
          "https://wallpapercave.com/wp/wp2535489.jpg",
          "https://images4.alphacoders.com/972/972790.jpg",
          "https://images7.alphacoders.com/123/1236729.jpg",
          "https://wallpapercave.com/wp/wp4650481.jpg",
          "https://images8.alphacoders.com/122/1229829.jpg",
        ];

        const checkChar = await getChar();
        if (checkChar === intinput) {
          await doReact("✅");
          return Apex.sendMessage(
            m.from,
            {
              image: { url: botLogos[intinput] },
              caption: `Character number *${intinput}* - *${botNames[intinput]}* is already default !`,
            },
            { quoted: m },
          );
        }
        await doReact("✅");
        await setChar(intinput);
        await Apex.sendMessage(
          m.from,
          {
            image: { url: botLogos[intinput] },
            caption: `Character number *${intinput}* - *${botNames[intinput]}* has been set Successfully by *${pushName}*`,
          },
          { quoted: m },
        );
        break;
      }

      case "charlist":
      case "characters": {
        await doReact("📃");
        const botNames = [
          "A.P.E.X Bot",
          "Power",
          "Makima",
          "Denji",
          "Zero Two",
          "Chika",
          "Miku",
          "Marin",
          "Ayanokoji",
          "Ruka",
          "Mizuhara",
          "Rem",
          "Sumi",
          "Kaguya",
          "Yumeko",
          "Kurumi",
          "Mai",
          "Yor",
          "Shinbou",
          "Eiko",
        ];
        let charListMenu = `  🎀  *${botName} Characters*  🎀\n\n`;
        for (let i = 0; i < botNames.length; i++) {
          charListMenu += `  [ ${i} ] :  *${botNames[i]}*\n`;
        }
        charListMenu += `\n*Select a character ID and use* \`${prefix}setchar <ID>\` *to set it.*`;
        return Apex.sendMessage(m.from, { text: charListMenu }, { quoted: m });
      }

      case "dmchatbot":
      case "pmchatbot": {
        if (!text) {
          await doReact("❌");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}pmchatbot on`,
          );
        }
        const chechSenderModStatus = await checkMod(m.sender);
        if (!chechSenderModStatus && !isCreator && !isintegrated()) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `Sorry, only *Owners* and *Mods* can use this command !`,
            quoted: m,
          });
        }
        const pmChatBotStatus = await checkPmChatbot();
        await doReact("🧩");
        if (args[0] === "on") {
          if (pmChatBotStatus) {
            await doReact("❌");
            return Apex.sendMessage(m.from, {
              text: `Private Chatbot is already *Enabled* !`,
              quoted: m,
            });
          }
          await activateChatBot();
          await m.reply(
            `*PM Chatbot* has been *Enabled* Successfully ! \n\nBot will reply to all chats in PM !`,
          );
        } else if (args[0] === "off") {
          if (!pmChatBotStatus) {
            await doReact("❌");
            return Apex.sendMessage(m.from, {
              text: `Private Chatbot is already *Disabled* !`,
              quoted: m,
            });
          }
          await deactivateChatBot();
          await m.reply(`*PM Chatbot* has been *Disabled* Successfully !`);
        } else {
          await doReact("❌");
          return m.reply(
            `Please provide On / Off action !\n\n*Example:*\n\n${prefix}pmchatbot on`,
          );
        }
        break;
      }

      case "bangroup":
      case "bangc": {
        if (!m.isGroup) {
          await doReact("❌");
          return m.reply(`This command can only be used in groups !`);
        }
        const chechSenderModStatus = await checkMod(m.sender);
        if (!chechSenderModStatus && !isCreator && !isintegrated()) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `Sorry, only *Owners* and *Mods* can use this command !`,
            quoted: m,
          });
        }
        const groupBanStatus = await checkBanGroup(m.from);
        if (groupBanStatus) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `This group is already *Banned* !`,
            quoted: m,
          });
        }
        await doReact("🧩");
        await banGroup(m.from);
        await m.reply(`*${groupName}* has been *Banned* Successfully !`);
        break;
      }

      case "unbangroup":
      case "unbangc": {
        if (!m.isGroup) {
          await doReact("❌");
          return m.reply(`This command can only be used in groups !`);
        }
        const chechSenderModStatus = await checkMod(m.sender);
        if (!chechSenderModStatus && !isCreator && !isintegrated()) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `Sorry, only *Owners* and *Mods* can use this command !`,
            quoted: m,
          });
        }
        const groupBanStatus = await checkBanGroup(m.from);
        if (!groupBanStatus) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `This group is not banned !`,
            quoted: m,
          });
        }
        await doReact("🧩");
        await unbanGroup(m.from);
        await m.reply(`*${groupName}* has been *Unbanned* Successfully !`);
        break;
      }

      case "setbotmode":
      case "mode": {
        if (!text) {
          await doReact("❌");
          return m.reply(
            `Please provide *Self / Private / Public* mode names !\n\n*Example:*\n\n${prefix}mode public`,
          );
        }
        const chechSenderModStatus = await checkMod(m.sender);
        if (!chechSenderModStatus && !isCreator && !isintegrated()) {
          await doReact("❌");
          return Apex.sendMessage(m.from, {
            text: `Sorry, only *Owners* and *Mods* can use this command !`,
            quoted: m,
          });
        }
        const chechbotMode = await getBotMode();

        if (args[0] == "self") {
          if (chechbotMode == "self") {
            await doReact("❌");
            return m.reply(
              `Bot is already in *Self* mode !\n\nOnly *Bot Hoster (Bot number)* can use bot.`,
            );
          }
          await doReact("🧩");
          await setBotMode("self");
          await m.reply(`Bot has been set to *Self* mode Successfully !`);
        } else if (args[0] == "private") {
          if (chechbotMode == "private") {
            await doReact("❌");
            return m.reply(
              `Bot is already in *Private* mode !\n\nOnly bot *Owners / Mods* can use bot.`,
            );
          }
          await doReact("🧩");
          await setBotMode("private");
          await m.reply(`Bot has been set to *Private* mode Successfully !`);
        } else if (args[0] == "public") {
          if (chechbotMode == "public") {
            await doReact("❌");
            return m.reply(
              `Bot is already in *Public* mode !\n\nAnyone can use bot.`,
            );
          }
          await doReact("🧩");
          await setBotMode("public");
          await m.reply(`Bot has been set to *Public* mode Successfully !`);
        } else {
          await doReact("❌");
          return m.reply(
            `Please provide *Self / Private / Public* mode names !\n\n*Example:*\n\n${prefix}mode public`,
          );
        }
        break;
      }

      case "getcmd":
      case "getplugin":
      case "cmdfile": {
        if (!text) {
          return m.reply(`Example:\n\n${prefix}getcmd runtime`);
        }

        try {
          const pluginDir = "./Plugins";

          const files = fs.readdirSync(pluginDir);

          let foundFile = null;

          for (const file of files) {
            const data = fs.readFileSync(path.join(pluginDir, file), "utf8");

            if (data.includes(`"${text}"`) || data.includes(`'${text}'`)) {
              foundFile = file;
              break;
            }
          }

          if (!foundFile) {
            await doReact("❌");
            return m.reply("❌ Command plugin not found");
          }

          const filePath = path.join(pluginDir, foundFile);

          await doReact("🧩");
          await Apex.sendMessage(
            m.from,
            {
              document: fs.readFileSync(filePath),
              fileName: foundFile,
              mimetype: "text/javascript",
            },
            { quoted: m },
          );
        } catch (e) {
          await doReact("❌");
          m.reply(`Error: ${e.message}`);
        }

        break;
      }

      default:
        break;
    }
  },
};
