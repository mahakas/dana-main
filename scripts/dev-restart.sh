#!/usr/bin/env bash
# راه‌اندازی سرویس‌های DANA (API، worker، وب) با کد build شده.
# کشتن با پورت انجام می‌شود تا الگوی pkill خود اسکریپت را نکشد.
set -u
cd "$(dirname "$0")/.." || exit 1
LOG_DIR=/data/tmp/dana-run
mkdir -p "$LOG_DIR"

kill_port() {
  local port="$1"
  local pids
  pids=$(ss -ltnp 2>/dev/null | awk -v p=":$port" '$4 ~ p {print $0}' | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u)
  if [ -n "${pids:-}" ]; then
    for pid in $pids; do kill "$pid" 2>/dev/null; done
    sleep 2
  fi
}

kill_port 3000
kill_port 3001
# فرزندان next start (next-server) روی پورت دیگری نیستند؛ نام اجرایی‌شان را هم می‌بندیم.
for pid in $(pgrep -f 'next-server' 2>/dev/null); do kill "$pid" 2>/dev/null; done
for pid in $(pgrep -f 'pnpm exec next' 2>/dev/null); do kill "$pid" 2>/dev/null; done
sleep 2

setsid nohup node apps/api/dist/index.js > "$LOG_DIR/api.log" 2>&1 &
setsid nohup node apps/api/dist/worker.js > "$LOG_DIR/worker.log" 2>&1 &
sleep 5

( cd apps/web && setsid nohup pnpm exec next start -p 3000 > "$LOG_DIR/web.log" 2>&1 & )
sleep 12

echo "--- api ---"
curl -s -m 8 http://127.0.0.1:3001/v1/health || echo "API down"
echo
echo "--- web ---"
for path in /login /a/notebook /admin; do
  printf '%-14s %s\n' "$path" "$(curl -s -o /dev/null -w '%{http_code}' -m 20 "http://127.0.0.1:3000$path")"
done
