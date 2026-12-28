import { downloadWithYtDlp, fetchMediaBuffer, mediaContent } from "../System/MediaDl.js";

let mergedCommands = ["tiktok", "ttdl", "tt"];

const TT_REGEX =
  /https?:\/\/(?:(?:vt|vm|m)\.tiktok\.com\/[^\s]+|(?:www\.)?tiktok\.com\/@[\w.-]+\/(?:video|photo)\/\d+[^\s]*)/i;

async function tikwm(url) {
  const res = await fetch(`https://tikwm.com/api/?url=${encodeURIComponent(url)}`, {
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`tikwm HTTP ${res.status}`);
  const json = await res.json();
  if (json.code !== 0 || !json.data) throw new Error(json.msg || "tikwm sem dados");
  return json.data;
}

function captionOf(data) {
  return `*『 Tiktok Downloader 』*

🎬 *Title:* ${data.title || "-"}
🌍 *Region:* ${data.region || "-"}
⏱ *Duration:* ${formatDuration(data.duration)}
👁 *Views:* ${formatNumber(data.play_count)}
💬 *Comments:* ${formatNumber(data.comment_count)}
🔁 *Shares:* ${formatNumber(data.share_count)}
👤 *Uploader:* ${data.author?.nickname || data.author?.unique_id || "-"}`;
}

export default {
  name: "tiktokDl",
  alias: [...mergedCommands],
  uniquecommands: ["tiktok", "ttdl", "tt"],
  description: "TikTok Downloader + Search",

  start: async (Apex, m, { text, prefix, doReact }) => {
    try {
      const input = (text || m.quoted?.text || "").trim();
      if (!input) {
        return m.reply(`*TikTok Downloader*

Usage:
• ${prefix}tt <tiktok link>

Example:
• ${prefix}tt https://vt.tiktok.com/xxxxx`);
      }
      const detectedUrl = input.match(TT_REGEX)?.[0];
      if (!detectedUrl) {
        return m.reply("Manda o link do TikTok que eu baixo. Busca por nome esta fora do ar no provedor.");
      }

      await doReact("⏳");
      let data = null;
      try {
        data = await tikwm(detectedUrl);
      } catch (err) {
        console.log(`[ A.P.E.X ] tikwm falhou (${err.message}), usando yt-dlp...`);
      }

      if (!data) {
        const file = await downloadWithYtDlp(detectedUrl, "video");
        await Apex.sendMessage(
          m.from,
          await mediaContent({ ...file, caption: `🎬 *${file.title}*` }),
          { quoted: m },
        );
        await doReact("✅");
        return;
      }

      const caption = captionOf(data);
      if (data.images?.length) {
        for (const [i, img] of data.images.entries()) {
          const { buffer, sniff } = await fetchMediaBuffer(img);
          await Apex.sendMessage(
            m.from,
            await mediaContent({ buffer, sniff, caption: i === 0 ? caption : undefined }),
            { quoted: m },
          );
        }
      } else if (data.play) {
        const videoUrl = data.play.startsWith("http") ? data.play : "https://www.tikwm.com" + data.play;
        try {
          const { buffer, sniff } = await fetchMediaBuffer(videoUrl);
          await Apex.sendMessage(
            m.from,
            await mediaContent({ buffer, sniff, caption, seconds: data.duration }),
            { quoted: m },
          );
        } catch (err) {
          console.log(`[ A.P.E.X ] CDN TikTok falhou (${err.message}), yt-dlp...`);
          const file = await downloadWithYtDlp(detectedUrl, "video");
          await Apex.sendMessage(m.from, await mediaContent({ ...file, caption }), { quoted: m });
        }
      } else {
        throw new Error("TikTok sem midia (privado/removido?)");
      }

      if (data.music_info?.play) {
        try {
          const { buffer, sniff } = await fetchMediaBuffer(data.music_info.play);
          await Apex.sendMessage(
            m.from,
            await mediaContent({ buffer, sniff, title: data.title }),
            { quoted: m },
          );
        } catch (err) {
          console.log(`[ A.P.E.X ] musica do TikTok nao foi: ${err.message}`);
        }
      }
      await doReact("✅");
    } catch (err) {
      console.error("[ EXCEPTION ] TikTok Error:", err);
      await doReact("❌").catch(() => {});
      await m.reply(`❌ TikTok: ${err.message}`).catch(() => {});
    }
  },
};

function formatNumber(num) {
  return Number(num || 0).toLocaleString();
}

function formatDuration(seconds) {
  if (!seconds) return "00:00";
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}
