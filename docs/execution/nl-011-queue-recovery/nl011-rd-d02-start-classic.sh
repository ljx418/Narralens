#!/bin/sh
# Start the classic Host on the isolated ledger, loopback only.
set -eu
PREP=/tmp/nl011-v2run.iwXHIy
EV="$PREP/evidence/round-d"
export PATH="$PREP/bin:$PATH"
export NARRALENS_DB_PATH="$PREP/runtime/host.sqlite"
export NARRALENS_PORT=39417
export NARRALENS_OPENFILM_VENDOR=/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b
cd "$PREP/repo"
nohup node --import tsx src/host/start.ts > "$EV/classic-host.log" 2>&1 &
echo $! > "$EV/classic-host.pid"
sleep 1
i=0
while [ "$i" -lt 60 ]; do
  if grep -q "Narralens listening" "$EV/classic-host.log" 2>/dev/null; then break; fi
  if ! kill -0 "$(cat "$EV/classic-host.pid")" 2>/dev/null; then
    echo "host died"; cat "$EV/classic-host.log"; exit 1
  fi
  i=$((i+1)); sleep 1
done
grep -q "Narralens listening" "$EV/classic-host.log" || { echo "host did not report listening"; cat "$EV/classic-host.log"; exit 1; }
echo "host pid $(cat "$EV/classic-host.pid")"
cat "$EV/classic-host.log"
