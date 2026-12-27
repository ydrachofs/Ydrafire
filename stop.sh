#!/data/data/com.termux/files/usr/bin/bash
pkill -f "start.sh" 2>/dev/null
pkill -f "node index.js" 2>/dev/null
sleep 2
echo "Bot parado."
