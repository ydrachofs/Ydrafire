const {execFile}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
async function handle(sock,msg,text){
 const m=text.match(/^\/(musica|play)\s+([\s\S]+)$/i); if(!m)return false;
 const jid=msg.key.remoteJid,query=m[2].trim().slice(0,120);
 await sock.sendMessage(jid,{text:'🎵 buscando: '+query}).catch(()=>{});
 const out=path.join(os.tmpdir(),'musica-'+Date.now()+'.%(ext)s');
 execFile('yt-dlp',['-x','--audio-format','mp3','--max-filesize','15M','-o',out,'ytsearch1:'+query],{timeout:120000},async(err)=>{
  const file=out.replace('%(ext)s','mp3');
  if(err||!fs.existsSync(file)){await sock.sendMessage(jid,{text:'❌ não achei ou yt-dlp não instalado no Termux (pkg install yt-dlp)'}).catch(()=>{});return}
  try{await sock.sendMessage(jid,{audio:fs.readFileSync(file),mimetype:'audio/mpeg',fileName:query+'.mp3'})}catch(e){await sock.sendMessage(jid,{text:'❌ erro ao enviar: '+e.message}).catch(()=>{})}
  fs.unlink(file,()=>{});
 });
 return true;
}
module.exports={handle};
