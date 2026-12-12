#!/usr/bin/env bash
# 构建后启动，服务已存在则复用。
set -euo pipefail
cd "$(dirname "$0")"
export HOST="${HOST:-127.0.0.1}" PORT="${PORT:-38411}"
URL="http://$HOST:$PORT/"
ready() {
  node --input-type=module -e 'try {
    const res = await fetch(process.argv[1] + "health", {signal:AbortSignal.timeout(1500)});
    if (res.ok && (await res.json()).ok) process.exit(0);
  } catch {} process.exit(1)' "$URL"
}
if ! ready; then
  if [ ! -d node_modules ]; then npm ci; fi
  npm run build
  log="${TMPDIR:-/tmp}/yangshuo-$PORT.log"
  nohup node server/index.mjs >"$log" 2>&1 </dev/null &
  pid=$!
  for _ in {1..40}; do
    ready && break
    kill -0 "$pid" 2>/dev/null || { cat "$log"; exit 1; }
    sleep 0.15
  done
  ready || { cat "$log"; exit 1; }
  echo "PID $pid"
fi
echo "网上阳朔 $URL"
if [ "${NO_BROWSER:-0}" != 1 ] && command -v google-chrome >/dev/null; then
  DISPLAY="${DISPLAY:-:1}" nohup google-chrome --app="$URL" --window-size=1440,900 \
    --user-data-dir="${TMPDIR:-/tmp}/yangshuo-chrome" >/dev/null 2>&1 </dev/null &
fi
