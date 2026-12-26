// Tunel fixo https://muse-ikaro-bot.loca.lt com reconexao automatica.
const localtunnel = require('localtunnel');
async function open() {
  try {
    const tunnel = await localtunnel({ port: 8787, subdomain: 'muse-ikaro-bot' });
    console.log('Tunel aberto:', tunnel.url);
    tunnel.on('close', () => { console.log('Tunel fechou, reconectando...'); setTimeout(open, 3000); });
    tunnel.on('error', (e) => console.log('Erro no tunel:', e.message));
  } catch (e) {
    console.log('Falha no tunel:', e.message, '- tentando de novo em 3s');
    setTimeout(open, 3000);
  }
}
open();
