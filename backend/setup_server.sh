#!/data/data/com.termux/files/usr/bin/bash
# ============================================================
# Ydrafire — instalação e execução no Termux (bloco único)
# Uso:  bash setup_server.sh
# Para trocar a senha do admin:
#   ADMIN_PASSWORD='minha-senha-forte' bash setup_server.sh
# ============================================================
set -e
cd "$(dirname "$0")"

echo "🔥 Ydrafire — preparando servidor..."
mkdir -p uploads

if ! command -v python >/dev/null 2>&1; then
  pkg update -y && pkg install -y python
fi

# No Termux NÃO se atualiza o pip (ele bloqueia). Instala só as dependências.
python -m pip install flask flask-cors requests || \
  python -m pip install --break-system-packages flask flask-cors requests

export ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"
export ADMIN_PASSWORD="${ADMIN_PASSWORD:-ydrafire123}"
export PORT="${PORT:-5000}"

echo "✅ Dependências instaladas."
echo "👤 Admin: $ADMIN_USERNAME"
echo "🌐 API:   http://0.0.0.0:$PORT  (use seu IP/túnel nos APKs)"
echo "▶️  Iniciando... (Ctrl+C para parar)"
exec python app.py
