async function handle(sock,msg,text){
 const jid=msg.key.remoteJid,send=t=>sock.sendMessage(jid,{text:t}).catch(()=>{});
 const m=text.match(/^\/(dado|moeda|escolhe|sorte|calc|hora|adm)\b\s*([\s\S]*)$/i); if(!m)return false;
 const c=m[1].toLowerCase(),a=(m[2]||'').trim();
 if(c==='dado')await send('🎲 '+(1+Math.floor(Math.random()*6)));
 else if(c==='moeda')await send('🪙 '+(Math.random()<.5?'cara':'coroa'));
 else if(c==='escolhe'){const o=a.split(',').map(s=>s.trim()).filter(Boolean);await send(o.length?'👉 '+o[Math.floor(Math.random()*o.length)]:'uso: /escolhe a, b, c')}
 else if(c==='sorte')await send('🍀 sorte: '+Math.floor(Math.random()*101)+'%');
 else if(c==='hora')await send('🕐 '+new Date().toLocaleString('pt-BR',{timeZone:'America/Fortaleza'}));
 else if(c==='adm')await send('👑 admin: Ikaro (A.P.E.X)');
 else if(c==='calc'){if(!/^[\d\s+\-*/().]+$/.test(a))await send('uso: /calc 2+2');else try{await send('🧮 '+Function('return('+a+')')())}catch(e){await send('❌ conta inválida')}}
 return true;
}
module.exports={handle};
