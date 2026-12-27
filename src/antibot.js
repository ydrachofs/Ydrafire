// /antibot - detecta outros bots por pontuacao, toggle por grupo
const fs = require('fs'); const path = require('path');
const file = path.join(__dirname, '..', 'antibot-state.json');
let state = {}; try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const history = new Map(); const lastCmd = new Map();
let marked = {}; try { marked = JSON.parse(fs.readFileSync(path.join(__dirname,'..','marked-bots.json'),'utf8')); } catch(e){}
module.exports = {
  isMarked: (jid,sender) => (marked[jid]||[]).includes(sender),
  mark: (jid,sender) => { marked[jid]=marked[jid]||[]; if(!marked[jid].includes(sender)) marked[jid].push(sender); fs.writeFileSync(path.join(__dirname,'..','marked-bots.json'),JSON.stringify(marked)); },
  isEnabled: (jid) => state[jid] === true,
  apply: (jid, arg) => { const a = (arg||'').trim().toLowerCase();
    if (a === 'on' || a === 'ligar') state[jid] = true;
    else if (a === 'off' || a === 'desligar') state[jid] = false;
    else if (a === '' ) state[jid] = !state[jid];
    else return null;
    save(); return state[jid]; },
  score: (sender, text, msg, jid) => {
    if (/^[!\/]/.test(text)) lastCmd.set(jid, { sender, time: Date.now() });
    let pts = 0;
    if (msg && msg.key && String(msg.key.id||'').startsWith('BAE5')) pts += 2;
    if (msg && msg.message && /buttonsMessage|listMessage|templateMessage/.test(JSON.stringify(msg.message))) pts += 2;
    const now = Date.now(); const h = (history.get(sender) || []).filter(t => now - t.time < 10000);
    h.push({ time: now, text }); history.set(sender, h);
    const lc = lastCmd.get(jid);
    if (lc && lc.sender !== sender && Date.now() - lc.time < 2000) pts += 3;
    if (h.length >= 5) pts += 1;
    if (h.filter(t => /^[!\/]/.test(t.text)).length >= 1) pts += 2;
    if (h.filter(t => t.text === text).length >= 3) pts += 2;
    return pts;
  }
};
