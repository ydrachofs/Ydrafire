#!/data/data/com.termux/files/usr/bin/bash
cd "$(dirname "$0")" || exit 1
bash stop.sh
git stash -u >/dev/null 2>&1
git pull
git stash pop >/dev/null 2>&1
bash start.sh
