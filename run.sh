#!/usr/bin/env bash
# 启动网上阳朔 DEMO: 切性能档 -> 起静态服务(已在跑则复用) -> 打开 GUI 浏览器
#   ./run.sh              起服务并开浏览器
#   NO_BROWSER=1 ./run.sh 只起服务(无头自检/SSH 用, 截图走 tools/shot.mjs)
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-38411}"
URL="http://127.0.0.1:$PORT/"

# 省电档会压 CPU/GPU 频率, 3D 街景掉帧; 启动前切回性能档
if command -v powerprofilesctl >/dev/null 2>&1; then
  cur="$(powerprofilesctl get 2>/dev/null || echo unknown)"
  if [ "$cur" != "performance" ]; then
    powerprofilesctl set performance
    echo "电源档: $cur -> performance"
  fi
fi

if curl -sf -o /dev/null "$URL"; then
  echo "服务已在跑: $URL"
else
  ( cd web && setsid nohup python3 -m http.server "$PORT" --bind 127.0.0.1 \
      >/tmp/yangshuo-http-$PORT.log 2>&1 & )
  for _ in $(seq 1 50); do
    curl -sf -o /dev/null "$URL" && break
    sleep 0.2
  done
  curl -sf -o /dev/null "$URL" || { echo "服务起不来, 看 /tmp/yangshuo-http-$PORT.log" >&2; exit 1; }
  echo "服务已启动: $URL"
fi

if [ "${NO_BROWSER:-0}" != 1 ]; then
  DISPLAY=:1 setsid nohup google-chrome --app="$URL" \
    --window-size=1440,900 --user-data-dir=/tmp/yangshuo-chrome >/dev/null 2>&1 &
  echo "浏览器已拉起 (DISPLAY=:1)"
fi