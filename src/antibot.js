// /antibot - detecta outros bots por pontuacao, toggle por grupo
const fs = require('fs'); const path = require('path');
const file = path.join(__dirname, '..', 'antibot-state.json');
let state = {}; try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const history = new Map();
module.exports = {
  isEnabled: (jid) => state[jid] === true,
  apply: (jid, arg) => { const a = (arg||'').trim().toLowerCase();
    if (a === 'on' || a === 'ligar') state[jid] = true;
    else if (a === 'off' || a === 'desligar') state[jid] = false;
    else if (a === '' ) state[jid] = !state[jid];
    else return null;
    save(); return state[jid]; },
  score: (sender, text, msg) => {
    let pts = 0;
    if (msg && msg.key && String(msg.key.id||'').startsWith('BAE5')) pts += 2;
    if (msg && msg.message && /buttonsMessage|listMessage|templateMessage/.test(JSON.stringify(msg.message))) pts += 2;
    const now = Date.now(); const h = (history.get(sender) || []).filter(t => now - t.time < 10000);
    h.push({ time: now, text }); history.set(sender, h);
    if (h.length >= 3) pts += 3;
    if (h.filter(t => /^[!\/]/.test(t.text)).length >= 1) pts += 2;
    if (h.filter(t => t.text === text).length >= 3) pts += 2;
    return pts;
  }
};
