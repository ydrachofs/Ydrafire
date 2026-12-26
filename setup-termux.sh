#!/data/data/com.termux/files/usr/bin/bash
# Instalacao completa no Termux: ferramentas + dependencias + bot em loop
set -e
pkg update -y && pkg upgrade -y
pkg install -y git nodejs-lts termux-tools
termux-wake-lock || true
cd "$(dirname "$0")"
npm install --allow-git=all
if [ ! -f .env ]; then cp .env.example .env; fi
echo "Iniciando o bot (Ctrl+C para parar). Escaneie o QR com o numero secundario."
while true; do node src/index.js || true; echo "Reiniciando em 5s..."; sleep 5; done
