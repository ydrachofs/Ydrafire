#!/data/data/com.termux/files/usr/bin/bash
# UM comando so: bash start.sh  (instala o que falta, sobe o bot em loop)
cd "$(dirname "$0")" || exit 1
if pgrep -f "node index.js" > /dev/null; then echo "Bot ja esta rodando."; exit 0; fi
termux-wake-lock 2>/dev/null || true
[ -f .env ] || cp .env.example .env
chmod 600 .env 2>/dev/null || true
# imagens levadas em base64 (repo so aceita texto)
[ -f Assets/Atlas.jpg ] || base64 -d Assets/Atlas.jpg.b64 > Assets/Atlas.jpg 2>/dev/null
[ -f Frontend/TA.png ] || base64 -d Frontend/TA.png.b64 > Frontend/TA.png 2>/dev/null

# MongoDB: se a URI ainda nao estiver salva, pede uma vez (entrada oculta,
# pois a URI contem a senha) e grava so no .env local (ignorado pelo git).
# Enter vazio pula: o bot roda sem persistir configs/mods/bans.
has_mongodb_uri() {
  case "${MONGODB:-}" in
    mongodb://*|mongodb+srv://*) return 0 ;;
  esac
  grep -Eq '^MONGODB=mongodb(\+srv)?://[^[:space:]<>]+$' .env
}
save_mongodb_uri() {
  _tmp=".env.tmp.$$"
  (umask 077; : > "$_tmp") || return 1
  _found=0
  while IFS= read -r _line || [ -n "$_line" ]; do
    case "$_line" in
      MONGODB=*)
        if [ "$_found" -eq 0 ]; then
          printf 'MONGODB=%s\n' "$1"
          _found=1
        fi
        ;;
      *) printf '%s\n' "$_line" ;;
    esac
  done < .env > "$_tmp" || { rm -f "$_tmp"; return 1; }
  if [ "$_found" -eq 0 ]; then
    printf 'MONGODB=%s\n' "$1" >> "$_tmp" || { rm -f "$_tmp"; return 1; }
  fi
  chmod 600 "$_tmp" 2>/dev/null || true
  mv "$_tmp" .env || { rm -f "$_tmp"; return 1; }
  chmod 600 .env 2>/dev/null || true
}
if ! has_mongodb_uri; then
  if [ -t 0 ]; then
    # desliga o eco antes do prompt pra URI (com senha) nao aparecer na tela
    stty -echo 2>/dev/null || true
    trap 'stty echo 2>/dev/null; exit 130' INT
    echo "MongoDB ainda nao configurado (Cluster0 / sa-east-1)."
    echo "Cole a URI de conexao (mongodb+srv://...) e aperte Enter."
    echo "A entrada fica oculta por conter a senha. Enter vazio = pular por agora."
    _attempts=0
    while [ "$_attempts" -lt 3 ]; do
      _attempts=$((_attempts + 1))
      printf 'MONGODB URI: '
      IFS= read -r -s _uri || _uri=""
      echo
      if [ -z "$_uri" ]; then
        break
      fi
      case "$_uri" in
        mongodb://*|mongodb+srv://*)
          case "$_uri" in
            *[[:space:]\<\>\"\']*)
              echo "URI invalida (espaco ou caractere inesperado). Tente de novo."
              ;;
            *)
              if save_mongodb_uri "$_uri"; then
                echo "MongoDB salvo no .env local."
              else
                echo "Nao consegui gravar o .env local."
              fi
              break
              ;;
          esac
          ;;
        *)
          echo "URI invalida: precisa comecar com mongodb:// ou mongodb+srv://"
          ;;
      esac
      _uri=""
    done
    unset _uri _attempts _line _found _tmp
    trap - INT
    stty echo 2>/dev/null || true
  fi
  if ! has_mongodb_uri; then
    echo "AVISO: sem MONGODB no .env — bot roda, mas nao guarda configs/mods/bans."
  fi
fi
[ -d node_modules/mongoose ] || npm install --allow-git=all
while true; do
  node index.js
  echo "Bot caiu, reiniciando em 5s... (Ctrl+C para parar)"
  sleep 5
done
