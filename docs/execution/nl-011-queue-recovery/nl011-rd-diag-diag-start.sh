#!/bin/sh
set -eu
PREP=/tmp/nl011-roundd-diag
EV="$PREP/evidence/diag"
export PATH="$PREP/bin:$PATH"
export NARRALENS_DB_PATH="$PREP/runtime/host.sqlite"
export NARRALENS_PORT=39419
export NARRALENS_OPENFILM_VENDOR=/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b
mkdir -p "$EV"
cd "$PREP/repo"
nohup node --import tsx src/host/start.ts > "$EV/classic-host.log" 2>&1 &
echo $! > "$EV/classic-host.pid"
sleep 1
i=0
while [ "$i" -lt 60 ]; do
  if grep -q "Narralens listening" "$EV/classic-host.log" 2>/dev/null; then break; fi
  if ! kill -0 "$(cat "$EV/classic-host.pid")" 2>/dev/null; then echo "host died"; cat "$EV/classic-host.log"; exit 1; fi
  i=$((i+1)); sleep 1
done
grep -q "Narralens listening" "$EV/classic-host.log" || { echo "no listening"; cat "$EV/classic-host.log"; exit 1; }
echo "diag host pid $(cat "$EV/classic-host.pid")"
