#!/data/data/com.termux/files/usr/bin/bash
# Tunel ngrok via SSH (binario ngrok nao roda no Termux) com dominio fixo.
DOMAIN="feisty-chevy-library.ngrok-free.dev"
cd "$(dirname "$0")"
command -v ssh > /dev/null || pkg install -y openssh
[ -f ngrok-ssh-key ] || ssh-keygen -t ed25519 -N "" -f ngrok-ssh-key > /dev/null
echo "CHAVE PUBLICA (cole no ngrok em SSH Public Keys):"
cat ngrok-ssh-key.pub
while true; do
  echo "Tunel fixo: https://$DOMAIN"
  ssh -i ngrok-ssh-key -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R "$DOMAIN:443:127.0.0.1:8787" v2@connect.ngrok-agent.com http
  echo "Tunel caiu, reconectando em 3s..."
  sleep 3
done
