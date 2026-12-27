#!/data/data/com.termux/files/usr/bin/bash
# Primeira instalacao no Termux
set -e
pkg update -y
pkg install -y git nodejs-lts ffmpeg libwebp termux-tools
cd "$(dirname "$0")"
bash start.sh
