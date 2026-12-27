#!/data/data/com.termux/files/usr/bin/bash
# UM comando so: bash start.sh  (instala o que falta, sobe o bot em loop)
cd "$(dirname "$0")" || exit 1
if pgrep -f "node index.js" > /dev/null; then echo "Bot ja esta rodando."; exit 0; fi
termux-wake-lock 2>/dev/null || true
[ -f .env ] || cp .env.example .env
# imagens levadas em base64 (repo so aceita texto)
[ -f Assets/Atlas.jpg ] || base64 -d Assets/Atlas.jpg.b64 > Assets/Atlas.jpg 2>/dev/null
[ -f Frontend/TA.png ] || base64 -d Frontend/TA.png.b64 > Frontend/TA.png 2>/dev/null
if ! grep -q '^MONGODB=mongodb' .env; then
  echo "AVISO: sem MONGODB no .env — bot roda, mas nao guarda configs/mods/bans."
fi
[ -d node_modules/mongoose ] || npm install --allow-git=all
while true; do
  node index.js
  echo "Bot caiu, reiniciando em 5s... (Ctrl+C para parar)"
  sleep 5
done
