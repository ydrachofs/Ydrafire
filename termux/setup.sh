#!/data/data/com.termux/files/usr/bin/bash
# Ydrafire — instalação completa no Termux + servidor do Buscador.
# Uso: bash termux/setup.sh
set -u

echo "🔥 Ydrafire: instalando ferramentas..."
pkg update -y && pkg upgrade -y
pkg install -y git python curl wget unzip zip jq termux-tools termux-api
termux-setup-storage || true

echo "🔋 Protegendo contra o Android matar o processo..."
termux-wake-lock || true
# Abre a tela para liberar o Termux da otimização de bateria:
am start -a android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS \
  -d package:com.termux 2>/dev/null || true
echo "   Se abrir uma tela, toque em Permitir."
echo "   Dica: Configurações > Apps > Termux > Bateria > Sem restrições."

cd "$(dirname "$0")/.."
python --version && git --version

echo "🔍 Subindo o servidor do Buscador (Ctrl+C para parar)..."
while true; do
  python termux/scanner_server.py
  echo "Servidor caiu, reiniciando em 3s..."
  sleep 3
done
