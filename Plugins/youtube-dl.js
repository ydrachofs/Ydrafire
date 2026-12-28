import axios from "axios";
import { downloadYouTube } from "../System/YouTubeDl.js";

let mergedCommands = [
  "play",
  "song",
  "yt",
  "ytmp3",
  "mp3",
  "ytmp4",
  "video",
  "mp4",
];

const YT_REGEX =
  /^(https?:\/\/)?((www|m|music)\.)?(youtube(-nocookie)?\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/)[\w-]+(\S+)?$/i;

const extractUrl = (text) => {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s]+/i);
  return match && YT_REGEX.test(match[0]) ? match[0] : null;
};

// API externa primeiro (rapida); se ela recusar (403 pelo IP do Colab,
// CDN bloqueando o fetch etc.), baixa local com yt-dlp e manda o buffer.
async function sendAudio(Apex, m, { url, query, botName }) {
  try {
    const endpoint = url
      ? `https://api-faa.my.id/faa/ytmp3?url=${encodeURIComponent(url)}`
      : `https://api-faa.my.id/faa/ytplay?query=${encodeURIComponent(query)}`;
    const { data } = await axios.get(endpoint);
    if (!data.status || !data.result?.mp3) {
      throw new Error(data.message || "API de audio falhou");
    }
    const { title, author, thumbnail, mp3 } = data.result;
    await Apex.sendMessage(
      m.from,
      {
        audio: { url: mp3 },
        mimetype: "audio/mpeg",
        contextInfo: {
          externalAdReply: {
            title: title || "YouTube Audio",
            body: author || "🎧 YouTube Audio",
            thumbnailUrl: thumbnail,
            mediaType: 2,
            renderLargerThumbnail: true,
          },
        },
      },
      { quoted: m },
    );
    return;
  } catch (err) {
    console.log(`[ A.P.E.X ] API mp3 falhou (${err.message}), usando yt-dlp...`);
  }
  const target = url || `ytsearch1:${query}`;
  const file = await downloadYouTube("mp3", target);
  await Apex.sendMessage(
    m.from,
    {
      audio: file.buffer,
      mimetype: "audio/mpeg",
      fileName: file.fileName,
      contextInfo: {
        externalAdReply: {
          title: file.title,
          body: `🎧 YouTube Audio • ${botName}`,
          mediaType: 2,
        },
      },
    },
    { quoted: m },
  );
}

async function sendVideo(Apex, m, { url, query, botName }) {
  let videoUrl = url;
  try {
    if (!videoUrl) {
      const search = await axios.get(
        `https://api-faa.my.id/faa/youtube?q=${encodeURIComponent(query)}`,
      );
      if (!search.data.status || !search.data.result?.length) {
        throw new Error("busca da API sem resultado");
      }
      videoUrl = search.data.result[0].link;
      await Apex.sendMessage(
        m.from,
        {
          image: { url: search.data.result[0].imageUrl },
          caption: `🎬 *${search.data.result[0].title}*\n⏱ ${search.data.result[0].duration}\n\n⬇️ Downloading...`,
        },
        { quoted: m },
      ).catch(() => {});
    }
    const { data } = await axios.get(
      `https://api-faa.my.id/faa/ytmp4?url=${encodeURIComponent(videoUrl)}`,
    );
    if (!data.status || !data.result?.download_url) {
      throw new Error(data.message || "API de video falhou");
    }
    await Apex.sendMessage(
      m.from,
      {
        video: { url: data.result.download_url },
        mimetype: "video/mp4",
        caption: `🎬 *Video Downloaded*\n\n> Powered by ${botName}`,
      },
      { quoted: m },
    );
    return;
  } catch (err) {
    console.log(`[ A.P.E.X ] API mp4 falhou (${err.message}), usando yt-dlp...`);
  }
  const target = videoUrl || `ytsearch1:${query}`;
  const file = await downloadYouTube("mp4", target);
  await Apex.sendMessage(
    m.from,
    {
      video: file.buffer,
      mimetype: "video/mp4",
      fileName: file.fileName,
      caption: `🎬 *${file.title}*\n\n> Powered by ${botName}`,
    },
    { quoted: m },
  );
}

export default {
  name: "youtube",
  alias: [...mergedCommands],
  uniquecommands: ["play", "mp3", "mp4"],
  description: "Advanced YouTube system (API + yt-dlp fallback)",

  start: async (Apex, m, { inputCMD, text, doReact, prefix }) => {
    const botName = global.botName || "A.P.E.X";
    let query = text?.trim();

    if (!query && m.quoted?.text) {
      query = m.quoted.text.trim();
    }

    if (!query) {
      return m.reply(`🎬 *YouTube Downloader*

📌 *Usage:*
• ${prefix}play <song name>
• ${prefix}mp3 <youtube link>
• ${prefix}video <video name>
• ${prefix}mp4 <youtube link>
• ${prefix}yts <query>

✨ Reply to link also works`);
    }

    try {
      switch (inputCMD) {
        case "mp4":
        case "ytmp4":
        case "video":
          await doReact("🎥");
          await sendVideo(Apex, m, { url: extractUrl(query), query, botName });
          await doReact("✅");
          break;

        case "mp3":
        case "ytmp3": {
          await doReact("🎶");
          const audioUrl = extractUrl(query);
          if (!audioUrl)
            return m.reply(
              "❌ Invalid YouTube link. Please provide a valid YouTube URL for mp3.",
            );
          await sendAudio(Apex, m, { url: audioUrl, botName });
          await doReact("✅");
          break;
        }

        case "play":
        case "song":
        case "yt":
          await doReact("📥");
          await sendAudio(Apex, m, {
            url: extractUrl(query),
            query,
            botName,
          });
          await doReact("✅");
          break;
      }
    } catch (err) {
      console.error("[ EXCEPTION ] YouTube:", err);
      await m.reply(`❌ Error: ${err.message}`).catch(() => {});
      await doReact("❌").catch(() => {});
    }
  },
};
