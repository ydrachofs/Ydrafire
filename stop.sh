#!/data/data/com.termux/files/usr/bin/bash
pkill -f "start.sh" 2>/dev/null
pkill -f "node src/index.js" 2>/dev/null
pkill -f "serveo.net" 2>/dev/null
pkill -f "connect.ngrok-agent.com" 2>/dev/null
pkill -f "tunnel.sh" 2>/dev/null
sleep 2
echo "Bot e tunel parados."
