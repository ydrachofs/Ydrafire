#!/data/data/com.termux/files/usr/bin/bash
cd "$(dirname "$0")"
[ -d node_modules/localtunnel ] || npm install --allow-git=all localtunnel
while true; do
  node tunnel.js
  echo "Tunel caiu, reconectando em 3s..."
  sleep 3
done
