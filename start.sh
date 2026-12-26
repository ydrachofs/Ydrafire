#!/data/data/com.termux/files/usr/bin/bash
# UM comando so: sobe bot + tunel juntos.
cd "$(dirname "$0")"
if pgrep -f "node src/index.js" > /dev/null; then echo "Bot ja esta rodando."; exit 0; fi
git pull 2>/dev/null || true
termux-wake-lock 2>/dev/null || true
[ -f .env ] || cp .env.example .env
command -v curl > /dev/null || pkg install -y curl
[ -d node_modules ] || npm install --allow-git=all
bash tunnel.sh &
TUNNEL_PID=$!
trap "kill $TUNNEL_PID" EXIT
while true; do
  node src/index.js
  echo "Bot caiu, reiniciando em 5s..."
  sleep 5
done
