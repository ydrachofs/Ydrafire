import axios from "axios";
import { audioMessageContent, downloadYouTube } from "../System/YouTubeDl.js";
import { downloadWithYtDlp, fetchMediaBuffer, mediaContent, sendUrlOrFallback } from "../System/MediaDl.js";
let mergedCommands = ["dl", "download"];

const TT =
  /(?<!\S)https?:\/\/(www\.)?(vm\.|vt\.|m\.)?tiktok\.com\/[^\s]+(?=\s|$)/gi;
const IG = /https?:\/\/(www\.)?instagram\.com\/[^\s]+/gi;
const MF = /(?<!\S)https?:\/\/(www\.)?mediafire\.com\/\S+(?=\s|$)/gi;
const PIN =
  /https?:\/\/(www\.)?(pinterest\.(com|fr|de|co\.uk|jp|ru|ca|it|com\.au|com\.mx|com\.br|es|pl)|pin\.it)\/[^\s]+/gi;
const FB =
  /(?<!\S)https?:\/\/(www\.|m\.|web\.)?facebook\.com\/[^\s]+(?=\s|$)/gi;
const TW = /(?<!\S)https?:\/\/(www\.)?(twitter\.com|x\.com)\/[^\s]+(?=\s|$)/gi;
const VD = /https?:\/\/(www\.)?videy\.co\/[^\s]+/gi;
const TH = /https?:\/\/(www\.)?threads\.(net|com)\/[^\s]+/gi;
const MG = /https?:\/\/mega\.nz\/[^\s]+/gi;
const SC = /(?<!\S)https?:\/\/(www\.|on\.)?soundcloud\.com\/[^\s]+(?=\s|$)/gi;
const SP = /https?:\/\/open\.spotify\.com\/[^\s]+/gi;
const YT = /https?:\/\/(www\.|m\.|music\.)?(youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/)[^\s]+/gi;
const SF = /https?:\/\/sfile\.co\/[^\s]+/gi;

/**
 * Extract URL text, return { type, url } or null
 */
const ext = (txt) => {
  if (!txt) return null;
  const clean = (m) => m?.[0]?.replace(/[.,!?)\]}>]+$/, "");
  let m = txt.match(TT);
  if (m) return { type: "tt", url: clean(m) };
  m = txt.match(IG);
  if (m && !clean(m).includes("/stories/"))
    return { type: "ig", url: clean(m) };
  m = txt.match(PIN);
  if (m) return { type: "pin", url: clean(m) };
  m = txt.match(FB);
  if (m) {
    const u = clean(m);
    if (
      !u.includes("/login") &&
      !u.includes("/dialog") &&
      !u.includes("/plugins/")
    ) {
      return { type: "fb", url: u };
    }
  }
  m = txt.match(TW);
  if (m) return { type: "tw", url: clean(m) };
  m = txt.match(VD);
  if (m) return { type: "vd", url: clean(m) };
  m = txt.match(TH);
  if (m) return { type: "th", url: clean(m) };
  m = txt.match(MG);
  if (m) return { type: "mg", url: clean(m) };
  m = txt.match(SC);
  if (m) return { type: "sc", url: clean(m) };
  m = txt.match(SP);
  if (m) return { type: "sp", url: clean(m) };
  m = txt.match(YT);
  if (m) return { type: "yt", url: clean(m) };
  m = txt.match(SF);
  if (m) return { type: "sf", url: clean(m) };
  m = txt.match(MF);
  if (m) return { type: "mf", url: clean(m) };
  return null;
};

const tt = async (url) => {
  const { data: d } = await axios.get(
    `https://tikwm.com/api/?url=${encodeURIComponent(url)}`,
  );
  if (d.code !== 0 || !d.data) throw new Error(d.msg || "TikTok API error");
  if (!d.data.images?.length && !d.data.play) throw new Error("TikTok sem mídia (privado/removido?)");
  const r = d.data.images?.length
    ? { type: "image", data: d.data.images }
    : { type: "video", data: d.data.play };
  return { type: r.type, data: r.data };
};

const ig = async (url) => {
  const { data: d } = await axios.get(
    `https://api-faa.my.id/faa/igdl?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result || !d.result.url)
    throw new Error(d.result?.msg || d.message || "Instagram API error");
  return { urls: Array.isArray(d.result.url) ? d.result.url : [d.result.url], isVideo: d.result.metadata?.isVideo };
};

const pin = async (url) => {
  const { data: d } = await axios.get(
    `https://api-faa.my.id/faa/pin-down?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result || !d.result.medias)
    throw new Error(d.message || "Pinterest API error");
  return d.result.medias;
};

const fb = async (url) => {
  const { data: d } = await axios.get(
    `https://api-faa.my.id/faa/fbdownload?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result || !d.result.media)
    throw new Error(d.message || "Facebook API error");
  return d.result.media;
};

const dead = (name) => async () => { throw new Error(`Provedor de download de ${name} fora do ar no momento. Tenta outro link/plataforma.`); };
const tw = async (url) => downloadWithYtDlp(url, "video"); const twOld = async (url) => {
  const { data: d } = await axios.get(
    `https://api.nexray.web.id/downloader/twitter?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result)
    throw new Error(d.message || "Twitter/X API error");
  return { type: d.result.type, data: d.result.download_url };
};

const vd = async (url) => downloadWithYtDlp(url, "video"); const vdOld = async (url) => {
  const { data: d } = await axios.get(
    `https://api.nexray.web.id/downloader/videy?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result) throw new Error(d.message || "Videy API error");
  return d.result;
};

const mf = async (url) => {
  const { data: d } = await axios.get(
    `https://api-faa.my.id/faa/mediafire?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result)
    throw new Error(d.message || "MediaFire API error");
  return d.result;
};

const th = async (url) => downloadWithYtDlp(url, "video"); const thOld = async (url) => {
  const { data: d } = await axios.get(
    `https://api.nexray.web.id/downloader/threads?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result || !d.result.media)
    throw new Error(d.message || "Threads API error");
  return d.result.media;
};

const mg = dead("Mega"); const mgOld = async (url) => {
  const { data: d } = await axios.get(
    `https://api.nexray.web.id/downloader/mega?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result) throw new Error(d.message || "Mega API error");
  return d.result;
};

const sc = async (url) => downloadWithYtDlp(url, "audio"); const scOld = async (url) => {
  const { data: d } = await axios.get(
    `https://api.nexray.web.id/downloader/soundcloud?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result || !d.result.url)
    throw new Error(d.message || "SoundCloud API error");
  return d.result;
};

const sp = dead("Spotify"); const spOld = async (url) => {
  const { data: d } = await axios.get(
    `https://api.nexray.web.id/downloader/spotify?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result || !d.result.url)
    throw new Error(d.message || "Spotify API error");
  return d.result;
};

const yt = async (url) => downloadYouTube("mp3", url);

const sf = dead("Sfile"); const sfOld = async (url) => {
  const { data: d } = await axios.get(
    `https://api.nexray.web.id/downloader/sfile?url=${encodeURIComponent(url)}`,
  );
  if (!d.status || !d.result || !d.result.url)
    throw new Error(d.message || "Sfile API error");
  return d.result;
};

export default {
  name: "universalDownloader",
  alias: [...mergedCommands],
  uniquecommands: ["download"],
  description: "Multi-platform media downloader",
  start: async (Apex, m, { args, prefix, command, doReact }) => {
    let raw = args.join(" ").trim();
    if (!raw && m.quoted?.text) raw = m.quoted.text;

    if (!raw) {
      return m.reply(`*Universal Downloader*

*Supported Platforms:*
TikTok • Instagram • Pinterest • Facebook
YouTube (áudio) • MediaFire
(Twitter/X, Threads, Spotify etc.: provedor fora do ar)

*Usage:* ${prefix}dl <url>
*Note:* Reply to a link also works`);
    }

    const url = ext(raw);
    if (!url)
      return m.reply(
        "Invalid URL. Please provide a valid link from supported platforms.",
      );

    if (doReact) await doReact("📥");

    try {
      // Toda midia vai como buffer validado (System/MediaDl.js):
      // {video:{url}} sem UA tomava 403 do CDN e virava fantasma.
      const sendFile = async (file, caption) =>
        Apex.sendMessage(m.from, await mediaContent({ ...file, caption }), { quoted: m });
      const sendUrls = async (urls, kind = "video") => {
        for (const link of [].concat(urls).filter(Boolean)) {
          try {
            const { buffer, sniff } = await fetchMediaBuffer(link);
            await Apex.sendMessage(m.from, await mediaContent({ buffer, sniff }), { quoted: m });
          } catch (err) {
            console.log(`[ A.P.E.X ] CDN falhou (${err.message}), yt-dlp na pagina...`);
            await sendFile(await downloadWithYtDlp(url.url, kind));
            break;
          }
        }
      };

      switch (url.type) {
        case "tt": {
          try {
            const r = await tt(url.url);
            await sendUrls(r.data, "video");
          } catch {
            await sendFile(await downloadWithYtDlp(url.url, "video"));
          }
          break;
        }
        case "ig": {
          try {
            const { urls } = await ig(url.url);
            if (!urls.length) throw new Error("No media found");
            await sendUrls(urls);
          } catch {
            await sendFile(await downloadWithYtDlp(url.url, "video"));
          }
          break;
        }
        case "pin": {
          try {
            const meds = await pin(url.url);
            const links = (meds || []).map((x) => x.url).filter(Boolean);
            if (!links.length) throw new Error("No media found");
            // so a melhor: original/video primeiro, sem flood de tamanhos
            const best = meds.find((x) => x.type === "video") || meds.at(-1);
            await sendUrls([best.url]);
          } catch {
            await sendFile(await downloadWithYtDlp(url.url, "video"));
          }
          break;
        }
        case "fb": {
          try {
            const med = await fb(url.url);
            const link = med.video_hd || med.video_sd || med.photo_image;
            if (!link) throw new Error("No downloadable media found");
            await sendUrls([link]);
          } catch {
            await sendFile(await downloadWithYtDlp(url.url, "video"));
          }
          break;
        }
        case "tw":
        case "vd":
        case "th": {
          const fn = { tw, vd, th }[url.type];
          await sendFile(await fn(url.url));
          break;
        }
        case "sc": {
          await sendFile(await sc(url.url));
          break;
        }
        case "mf": {
          const r = await mf(url.url);
          if (!r.download_url) throw new Error("MediaFire sem link direto");
          const { buffer } = await fetchMediaBuffer(r.download_url);
          await Apex.sendMessage(
            m.from,
            {
              document: buffer,
              fileName: r.filename || "arquivo",
              mimetype: r.mime?.includes("/") ? r.mime : "application/octet-stream",
              caption: `*MediaFire Download*\n\n📄 *Filename:* ${r.filename}\n📦 *Size:* ${r.size}`,
            },
            { quoted: m },
          );
          break;
        }
        case "yt": {
          const r = await yt(url.url);
          await Apex.sendMessage(m.from, audioMessageContent(r), { quoted: m });
          break;
        }
        case "mg":
        case "sp":
        case "sf": {
          const fn = { mg, sp, sf }[url.type];
          await fn(url.url); // provedor fora do ar: erro claro
          break;
        }
      }
      if (doReact) await doReact("🍁");
    } catch (e) {
      await m.reply(`❌ Error: ${e.message}`).catch(() => {});
      if (doReact) await doReact("❌");
    }
  },
};
