import { checkWelcome, checkConv } from "./Database_Core.js";
import { convWelcomeText } from "./GameMode.js";

// Boas-vindas/despedida ao entrar/sair do grupo.
// - /conv ligado: quem ENTRA recebe a foto de perfil em cima
//   (imagem com legenda) + "Bem-vindo(a) ao grupo <nome>, @pessoa!
//   Olha as regras do grupo...". Sem foto/falha no download, manda
//   so o texto. O /conv manda na entrada: com ele ligado nao sai
//   tambem a boas-vindas antiga do /welcome (nada duplicado).
// - /welcome ligado (de fabrica): boas-vindas antiga na entrada
//   (se /conv desligado) e despedida na saida.
// O proprio bot nunca recebe boas-vindas; dono/membro recebem normal.
// Teto de 10 pessoas por evento pra nao virar flood.
export default async (Apex, anu) => {
  try {
    const metadata = await Apex.groupMetadata(anu.id);
    const participants = (anu.participants || []).slice(0, 10);
    let desc = metadata.desc;
    if (desc == undefined) desc = "No Description";

    const botIds = new Set(
      [Apex.user?.id, Apex.user?.lid]
        .filter(Boolean)
        .map((id) => String(id).split(":")[0]),
    );
    const convOn = anu.action == "add" ? await checkConv(anu.id) : false;
    const welcomeOn = await checkWelcome(anu.id);
    if (!convOn && !welcomeOn) return;

    for (const numEntry of participants) {
      // Baileys v7 returns participants as objects {id, lid} instead of plain strings
      const num = typeof numEntry === "string" ? numEntry : numEntry.id;
      if (!num || botIds.has(String(num).split(":")[0])) continue;

      if (anu.action == "add" && convOn) {
        const text = convWelcomeText({
          groupName: metadata.subject,
          participant: num,
        });
        let ppuser = null;
        try {
          ppuser = await Apex.profilePictureUrl(num, "image");
        } catch {
          ppuser = null; // sem foto de perfil: so texto
        }
        if (ppuser) {
          try {
            await Apex.sendMessage(anu.id, {
              image: { url: ppuser },
              caption: text,
              mentions: [num],
            });
            continue;
          } catch {
            // Foto falhou no envio: cai pro texto abaixo.
          }
        }
        await Apex.sendMessage(anu.id, { text, mentions: [num] });
        continue;
      }

      if (!welcomeOn) continue;
      let ppuser;
      try {
        ppuser = await Apex.profilePictureUrl(num, "image");
      } catch {
        ppuser = "https://i.imgur.com/MClOeqe.jpeg";
      }

      if (anu.action == "add") {
        const welcomeText = `\nHello @${num.split("@")[0]} Senpai,\n\nWelcome to *${metadata.subject}*.\n\n*🧣 Group Description 🧣*\n\n${desc}\n\n*Thank You.*\n  `;
        await Apex.sendMessage(anu.id, {
          image: { url: ppuser },
          caption: welcomeText,
          mentions: [num],
        });
      } else if (anu.action == "remove") {
        const welcomeText = `\n  @${num.split("@")[0]} Senpai left the group.\n  `;
        await Apex.sendMessage(anu.id, {
          image: { url: ppuser },
          caption: welcomeText,
          mentions: [num],
        });
      }
    }
  } catch (err) {
    console.error("[ EXCEPTION ]", err);
  }
};
