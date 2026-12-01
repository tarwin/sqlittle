#!/bin/sh
# Screenshots of every part of the app, on a fresh sample database (macOS):
#
#   sh scripts/screenshots.sh [out-dir]      # default: screenshots/
#
# Starts `tinyjs dev` with SQLITTLE_TOUR set, so the app builds the sample
# and steps through its screens (src/lib/tour.ts) on an in-memory store:
# your recents, open databases and settings are left alone. For each screen
# it writes shot.json; this captures the window as <out>/<name>.png and
# answers with done-<seq>. Then `sh scripts/web-shots.sh` makes the WebPs.
# Needs Screen Recording permission for the terminal. Quit any other
# `tinyjs dev` of SQLittle first (they'd share the dev server's port).
set -e
cd "$(dirname "$0")/.."
OUT="${1:-screenshots}"
mkdir -p "$OUT"
# A fixed, short folder: the Import CSV shot shows its path.
TOUR=/tmp/sqlittle-tour
mkdir -p "$TOUR" && rm -f "$TOUR"/done-* "$TOUR"/shot.json "$TOUR"/finished
swiftc -O scripts/window-id.swift -o "$TOUR/window-id" 2>/dev/null

SQLITTLE_TOUR="$TOUR" tinyjs dev > "$TOUR/dev.log" 2>&1 &
DEV=$!
cleanup() {
  kill "$DEV" 2>/dev/null || true
  pkill -f "vite --host 127.0.0.1 --port 5174" 2>/dev/null || true
  pkill -f "$PWD/.build/app/entry.js" 2>/dev/null || true
}
trap cleanup EXIT

seen=0
for _ in $(seq 1 3000); do
  [ -f "$TOUR/finished" ] && break
  if [ -f "$TOUR/shot.json" ]; then
    seq=$(sed -n 's/.*"seq":\([0-9]*\).*/\1/p' "$TOUR/shot.json")
    name=$(sed -n 's/.*"name":"\([^"]*\)".*/\1/p' "$TOUR/shot.json")
    if [ -n "$seq" ] && [ "$seq" != "$seen" ]; then
      id=$("$TOUR/window-id" "SQLittle" "SQLittle Sample")
      if [ -z "$id" ]; then echo "no SQLittle window" >&2; exit 1; fi
      screencapture -x -o -l "$id" "$OUT/$name.png"
      echo "  $name"
      : > "$TOUR/done-$seq"
      seen=$seq
    fi
  fi
  sleep 0.2
done
[ -f "$TOUR/finished" ] || { echo "The tour didn't finish; see $TOUR/dev.log" >&2; exit 1; }
echo "Saved $(/bin/ls "$OUT"/*.png | wc -l | tr -d ' ') screenshots to $OUT/"
