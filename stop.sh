#!/data/data/com.termux/files/usr/bin/bash
pkill -f "node src/index.js" 2>/dev/null
pkill -f "serveo.net" 2>/dev/null
pkill -f "tunnel.sh" 2>/dev/null
echo "Bot e tunel parados."
