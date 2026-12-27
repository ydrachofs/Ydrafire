const fs=require('fs'),path=require('path');const F=path.join(__dirname,'..','moderacao-state.json');
let st={};try{st=JSON.parse(fs.readFileSync(F,'utf8'))}catch{}
const save=()=>fs.writeFileSync(F,JSON.stringify(st));
const g=j=>st[j]||(st[j]={muted:[],antpalavrao:false});
const PALAVROES=/\b(porra|caralho|foda-?se|puta|viado|cuzao|cuzão|merda|buceta|pinto|rola|fdp|desgraca|desgraça|arrombado|corno|vagabunda|otario|otário)\b/i;
async function handle(sock,msg,text){
 const jid=msg.key.remoteJid; if(!jid.endsWith('@g.us'))return false;
 const sender=msg.key.participant||''; const grp=g(jid);
 const ctx=Object.values(msg.message||{}).find(v=>v?.contextInfo)?.contextInfo;
 const cmd=text.match(/^\/(mute|desmute|antpalavrao|antipalavrao)\b/i);
 if(cmd){
  let admin=false;try{const m=await sock.groupMetadata(jid);admin=m.participants.some(p=>(p.id===sender||p.lid===sender)&&p.admin)}catch{}
  const say=t=>sock.sendMessage(jid,{text:t}).catch(()=>{});
  if(!admin){await say('🚫 só admin.');return true}
  const name=cmd[1].toLowerCase();
  if(name.startsWith('ant')){grp.antpalavrao=!grp.antpalavrao;save();await say(grp.antpalavrao?'🚫 antpalavrao ATIVADO':'✅ antpalavrao DESATIVADO');return true}
  const target=ctx?.participant||ctx?.mentionedJid?.[0];
  if(!target){await say('Use /mute @pessoa ou responda a mensagem dela.');return true}
  grp.muted=grp.muted.filter(x=>x!==target); if(name==='mute')grp.muted.push(target); save();
  await say(name==='mute'?'🔇 mutado! Tudo dele será apagado.':'🔊 desmutado.'); return true;
 }
 if(grp.muted.includes(sender)){await sock.sendMessage(jid,{delete:msg.key}).catch(()=>{});return true}
 if(grp.antpalavrao&&PALAVROES.test(text)){await sock.sendMessage(jid,{delete:msg.key}).catch(()=>{});await sock.sendMessage(jid,{text:'🚫 palavrão apagado!'}).catch(()=>{});return true}
 return false;
}
module.exports={handle};
