#!/bin/sh
# Sample the diagnostic host process and the derived tree size while a real render runs.
set -eu
PREP=/tmp/nl011-roundd-diag
EV="$PREP/evidence/diag"
PID=$(cat "$EV/classic-host.pid")
while [ -d "/proc/$PID" ]; do
  rss=$(awk '/^VmRSS:/{print $2}' "/proc/$PID/status" 2>/dev/null || echo 0)
  vsz=$(awk '/^VmSize:/{print $2}' "/proc/$PID/status" 2>/dev/null || echo 0)
  thr=$(awk '/^Threads:/{print $2}' "/proc/$PID/status" 2>/dev/null || echo 0)
  prep=$(du -sb "$PREP" 2>/dev/null | cut -f1)
  der=$(du -sb "$PREP/repo/var/derived" 2>/dev/null | cut -f1 || echo 0)
  dbf=$(stat -c %s "$PREP/runtime/host.sqlite" 2>/dev/null || echo 0)
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) rss_kb=$rss vsz_kb=$vsz threads=$thr prep_bytes=$prep derived_bytes=$der db_bytes=$dbf" >> "$EV/resource-samples.txt"
  sleep 2
done
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) host-process-gone" >> "$EV/resource-samples.txt"
