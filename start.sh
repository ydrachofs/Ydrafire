#!/data/data/com.termux/files/usr/bin/bash
# UM comando so: bash start.sh  (instala o que falta, sobe o bot em loop)
cd "$(dirname "$0")" || exit 1
if pgrep -f "node index.js" > /dev/null; then echo "Bot ja esta rodando."; exit 0; fi
termux-wake-lock 2>/dev/null || true
[ -f .env ] || cp .env.example .env
chmod 600 .env 2>/dev/null || true
# .env antigo tinha PREFIX=! (bot anterior): forca o prefixo "/" do A.P.E.X
if grep -q '^PREFIX=' .env; then
  sed -i 's|^PREFIX=.*|PREFIX=/|' .env
else
  echo 'PREFIX=/' >> .env
fi
# imagens levadas em base64 (repo so aceita texto)
# foto do menu (garotinha anime escolhida pelo dono): sempre decodifica a atual
base64 -d Assets/menu.jpg.b64 > Assets/apex.jpg 2>/dev/null || [ -f Assets/apex.jpg ] || base64 -d Assets/Atlas.jpg.b64 > Assets/apex.jpg 2>/dev/null
base64 -d Assets/yuna.ogg.b64 > Assets/yuna.ogg 2>/dev/null
[ -f Frontend/TA.png ] || base64 -d Frontend/TA.png.b64 > Frontend/TA.png 2>/dev/null

[ -d node_modules/@whiskeysockets/baileys ] || npm install --allow-git=all
while true; do
  node index.js
  echo "Bot caiu, reiniciando em 5s... (Ctrl+C para parar)"
  sleep 5
done
