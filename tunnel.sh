#!/data/data/com.termux/files/usr/bin/bash
# Tunel com endereco FIXO + reconexao automatica (serveo gratuito cai em ~10min).
# URL fixa: https://muse-ikaro-bot.loca.lt
while true; do
  echo "Abrindo tunel fixo https://muse-ikaro-bot.loca.lt ..."
  npx -y localtunnel --port 8787 --subdomain muse-ikaro-bot
  echo "Tunel caiu, reconectando em 3s..."
  sleep 3
done
