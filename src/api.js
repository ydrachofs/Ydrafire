'use strict';
// API HTTP do bot: o painel (Base44 ou local) le as mensagens e manda respostas.
// Protegida por token (API_TOKEN no .env). Sem token configurado, a API nao sobe.
const http = require('http');
const store = require('./store');

function startApi({ port, token, getStatus, sendReply, sendMedia, getAutoReply, setAutoReply, getContacts, getGroup, react, poll, location, download, saveCommand, listCommands, ownerKey, deleteMsg, getPersona }) {
  if (!token) console.log('⚠️  API sem token (modo teste). Para uso real, defina API_TOKEN no .env.');
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };
    if (token && (req.headers.authorization || '') !== `Bearer ${token}`) {
      return send(401, { ok: false, error: 'token invalido' });
    }
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/api/status') {
        return send(200, { ok: true, ...getStatus(), autoReply: getAutoReply() });
      }
      if (req.method === 'GET' && url.pathname === '/api/messages') {
        const since = Number(url.searchParams.get('since') || 0);
        return send(200, { ok: true, messages: store.list(since) });
      }
      if (req.method === 'GET' && url.pathname === '/api/pending') {
        const since = Number(url.searchParams.get('since') || 0);
        const wait = Math.min(Number(url.searchParams.get('wait') || 0), 55) * 1000;
        const msgs = wait > 0 ? await store.waitFor(since, wait) : store.list(since);
        return send(200, { ok: true, messages: msgs });
      }
      if (req.method === 'GET' && url.pathname === '/api/metrics') {
        return send(200, { ok: true, ...store.metrics() });
      }
      if (req.method === 'GET' && url.pathname === '/api/contacts') {
        return send(200, { ok: true, contacts: getContacts ? getContacts() : [] });
      }
      if (req.method === 'GET' && url.pathname === '/api/group') {
        return send(200, { ok: true, group: await getGroup(url.searchParams.get('jid')) });
      }
      if (req.method === 'GET' && url.pathname === '/api/conversations') {
        return send(200, { ok: true, conversations: store.conversations() });
      }
      if (req.method === 'POST' && url.pathname === '/api/upload-media') {
        const chunks = []; let total = 0;
        for await (const chunk of req) { total += chunk.length; if (total > 20 * 1024 * 1024) return send(413, { ok: false, error: 'arquivo maior que 20MB' }); chunks.push(chunk); }
        const jid = url.searchParams.get('jid');
        if (!jid || !total) return send(400, { ok: false, error: 'jid e arquivo obrigatorios' });
        await sendMedia(jid, { data: Buffer.concat(chunks).toString('base64'), type: url.searchParams.get('type') || 'document', caption: url.searchParams.get('caption') || undefined, fileName: url.searchParams.get('fileName') || undefined, mimetype: url.searchParams.get('mimetype') || undefined });
        return send(200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/persona') {
        // Persona efetiva (a Muse le isto antes de responder): ?jid= opcional.
        return send(200, { ok: true, ...(getPersona ? getPersona(url.searchParams.get('jid') || undefined) : { persona: '', global: '', byJid: {} }) });
      }
      if (req.method === 'GET' && url.pathname === '/api/commands') {
        return send(200, { ok: true, commands: listCommands() });
      }
      if (req.method === 'GET' && url.pathname === '/api/media') {
        const buf = await download(url.searchParams.get('id'));
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); return res.end(buf);
      }
      if (req.method === 'POST' && ['/api/reply','/api/mode','/api/send-media','/api/react','/api/poll','/api/location','/api/commands','/api/update','/api/delete'].includes(url.pathname)) {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 24 * 1024 * 1024) return send(413, { ok: false, error: 'corpo muito grande' }); }
        const data = JSON.parse(body || '{}');
        if (url.pathname === '/api/mode') {
          setAutoReply(Boolean(data.autoReply));
          return send(200, { ok: true, autoReply: getAutoReply() });
        }
        if (url.pathname === '/api/send-media') {
          if (!data.jid || (!data.url && !data.data)) return send(400, { ok: false, error: 'jid e url ou data obrigatorios' });
          await sendMedia(data.jid, data);
          return send(200, { ok: true });
        }
        if (url.pathname === '/api/update') {
          if (ownerKey && req.headers['x-owner-key'] !== ownerKey) return send(403, { ok: false, error: 'chave de dono invalida' });
          send(200, { ok: true, updating: true });
          const { exec } = require('child_process');
          exec('git stash -u; git pull; git stash pop', { cwd: require('path').join(__dirname, '..') }, () => setTimeout(() => process.exit(0), 500));
          return;
        }
        if (url.pathname === '/api/commands') {
          if (ownerKey && req.headers['x-owner-key'] !== ownerKey) return send(403, { ok: false, error: 'chave de dono invalida' });
          const list = await saveCommand(data.name, data.code); return send(200, { ok: true, commands: list });
        }
        if (url.pathname === '/api/delete') { await deleteMsg(data.id); return send(200, { ok: true }); }
        if (url.pathname === '/api/react') { await react(data.id, data.emoji || '❤️'); return send(200, { ok: true }); }
        if (url.pathname === '/api/poll') { await poll(data.jid, data.name, data.values); return send(200, { ok: true }); }
        if (url.pathname === '/api/location') { await location(data.jid, data.lat, data.lng, data.name); return send(200, { ok: true }); }
        if (!data.jid || !data.text) return send(400, { ok: false, error: 'jid e text obrigatorios' });
        await sendReply(data.jid, String(data.text), data.mentions, data.quotedId);
        return send(200, { ok: true });
      }
      return send(404, { ok: false, error: 'rota nao encontrada' });
    } catch (err) {
      return send(500, { ok: false, error: err.message });
    }
  });
  server.listen(port, '0.0.0.0', () => console.log(`🖥️  API do painel em http://127.0.0.1:${port}`));
  return server;
}
module.exports = { startApi };
