#!/data/data/com.termux/files/usr/bin/bash
# Serveo com reconexao automatica + publica a URL nova no ntfy para a Muse achar sozinha.
TOPIC="muse-ikaro-bot-7f3a9c"
while true; do
  ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 80:127.0.0.1:8787 serveo.net 2>&1 | while IFS= read -r line; do
    echo "$line"
    URL=$(echo "$line" | grep -oE 'https://[a-zA-Z0-9.-]+\.serveousercontent\.com' | head -1)
    if [ -n "$URL" ]; then
      curl -s -d "$URL" "https://ntfy.sh/$TOPIC" > /dev/null 2>&1 || wget -qO- --post-data="$URL" "https://ntfy.sh/$TOPIC" > /dev/null 2>&1 || python3 -c "import urllib.request,sys; urllib.request.urlopen(urllib.request.Request('https://ntfy.sh/$TOPIC', data=sys.argv[1].encode()))" "$URL"
      echo "URL publicada para a Muse: $URL"
    fi
  done
  echo "Tunel caiu, reconectando em 3s..."
  sleep 3
done
