#!/bin/sh
# Sample this round's host process and the isolated tree's size while it runs.
set -eu
PREP=/tmp/nl011-v2run.iwXHIy
EV="$PREP/evidence/round-e"
PID=$(cat "$EV/classic-host.pid")
while [ -d "/proc/$PID" ]; do
  rss=$(awk '/^VmRSS:/{print $2}' "/proc/$PID/status" 2>/dev/null || echo 0)
  vsz=$(awk '/^VmSize:/{print $2}' "/proc/$PID/status" 2>/dev/null || echo 0)
  thr=$(awk '/^Threads:/{print $2}' "/proc/$PID/status" 2>/dev/null || echo 0)
  du=$(du -sb "$PREP" 2>/dev/null | cut -f1)
  derived=$(du -sb "$PREP/repo/var/derived" 2>/dev/null | cut -f1)
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) rss_kb=$rss vsz_kb=$vsz threads=$thr prep_bytes=$du derived_bytes=$derived" >> "$EV/resource-samples.txt"
  sleep 2
done
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) host-process-gone" >> "$EV/resource-samples.txt"
