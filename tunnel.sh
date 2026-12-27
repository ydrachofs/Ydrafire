#!/data/data/com.termux/files/usr/bin/bash
# Tunel ngrok com dominio fixo (nao cai a cada 10min, URL nunca muda).
DOMAIN="unheated-outbound-chance.ngrok-free.dev"
cd "$(dirname "$0")"
command -v ngrok > /dev/null || pkg install -y ngrok
if [ -f ngrok-token.txt ]; then
  ngrok config add-authtoken "$(cat ngrok-token.txt)" > /dev/null 2>&1
fi
while true; do
  echo "Tunel fixo: https://$DOMAIN"
  ngrok http --url="$DOMAIN" 8787 --log=stdout
  echo "Tunel caiu, reconectando em 3s..."
  sleep 3
done
