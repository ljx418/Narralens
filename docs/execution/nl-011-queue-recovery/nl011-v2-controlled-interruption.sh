#!/usr/bin/env bash
# NL-011 · the isolated v2 acceptance · step 5: one controlled interruption and one recovery.
#
# PREPARED, NOT RUN in the preparation round. Like the four-way driver, this script refuses
# to touch anything unless NL011_ACCEPTANCE_EXECUTE=1 is set, because it starts a real Host,
# kills a real process tree and restarts it.
#
# What it does, on the isolated root only:
#
#   1. takes the original-roots guard snapshot;
#   2. starts the isolated runtime (delivery root, asset root and configuration all inside
#      the preparation root — no absolute root of the round points back at the original
#      project);
#   3. submits a real render through POST /api/agent/v1/projects/:id/tasks and waits until
#      the job is actually running with a lease owner;
#   4. records the job identity, the lease, the attempt, the process tree and the candidate
#      files;
#   5. interrupts the process tree of this round exactly once, with SIGKILL, and records the
#      exit code and the proof that the processes are really gone;
#   6. reopens the SAME runtime root and observes the recovery of the interrupted job;
#   7. compares the original-roots guard against the snapshot.
#
# The interruption is a hard kill on purpose: a graceful stop would exercise the clean
# close path, not the recovery path this step exists for.
set -euo pipefail

if [[ "${NL011_ACCEPTANCE_EXECUTE:-0}" != "1" ]]; then
  cat <<'NOTE'
NL011_ACCEPTANCE_EXECUTE is not set: the controlled interruption was NOT run.
It would, on the isolated root only:
  runtime root   $NL011_PREP_ROOT/runtime
  delivery root  $NL011_PREP_ROOT/deliveries
  asset root     $NL011_PREP_ROOT/assets
  evidence       $NL011_PREP_ROOT/evidence/interruption/
  one SIGKILL of this round's own process tree, then one reopen of the same root.
NOTE
  exit 0
fi

PREP="${NL011_PREP_ROOT:?NL011_PREP_ROOT_REQUIRED}"
RUNTIME="$PREP/runtime"
EVIDENCE="$PREP/evidence/interruption"
VENDOR="${NL011_OPENFILM_VENDOR:-/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm}"
WORKTREE="${NL011_WORKTREE:-/mnt/c/workspace/videoworkline/Narralens-agents/main-integration}"
LANE="$WORKTREE/docs/execution/nl-011-queue-recovery"
GUARD="$LANE/nl011-v2-original-roots-guard.sh"
SAMPLE_PROJECT_ID="${NL011_SAMPLE_PROJECT_ID:-project_d0d9e3eae3eb4169b24b0b0c382d3b3f}"

mkdir -p "$EVIDENCE"
cd "$WORKTREE"

# The isolated declaration. The original narration.env names the original assets root, so
# the round re-declares the source root inside the preparation root instead of following
# the old pointer. Absent narration configuration is not an error: the round reuses the
# already registered 79.0 s sample and never synthesizes narration.
mkdir -p "$PREP/config/narralens" "$PREP/deliveries" "$PREP/assets"
cat > "$PREP/config/narralens/personal-v1.env" <<DECLARATION
NARRALENS_LOCAL_ASSETS_ROOT=$PREP/assets
DECLARATION
export NARRALENS_PERSONAL_CONFIGURATION_FILE="$PREP/config/narralens/personal-v1.env"
export NARRALENS_DELIVERY_ROOT="$PREP/deliveries"
export NARRALENS_LOCAL_ASSETS_ROOT="$PREP/assets"

bash "$GUARD" snapshot "$EVIDENCE"

start_runtime() {
  local log="$1"
  bash tools/start-agent-runtime.sh start --root "$RUNTIME" --vendor "$VENDOR" > "$log" 2>&1 &
  LAUNCH_PID=$!
  for _ in $(seq 1 120); do
    if grep -q '"event":"host.listening"\|"event":"host.reused"' "$log" 2>/dev/null; then return 0; fi
    if ! kill -0 "$LAUNCH_PID" 2>/dev/null; then break; fi
    sleep 0.5
  done
  echo "RUNTIME_DID_NOT_START; see $log" >&2
  cat "$log" >&2
  return 1
}

kill_tree() {
  local pid="$1"
  local children
  children="$(ps -o pid= --ppid "$pid" 2>/dev/null | tr -d ' ')"
  for child in $children; do kill_tree "$child"; done
  kill -KILL "$pid" 2>/dev/null || true
}

start_runtime "$EVIDENCE/runtime-start-1.log"
echo "launcher pid $LAUNCH_PID" | tee "$EVIDENCE/launcher.txt"

# 3. a real render, and the moment it is running with a lease
pnpm exec tsx "$LANE/nl011-v2-interrupt-helper.ts" enqueue > "$EVIDENCE/enqueue.json"
cat "$EVIDENCE/enqueue.json"
JOB_ID="$(node -e 'const v=require("fs").readFileSync(process.argv[1],"utf8");process.stdout.write(JSON.parse(v).job_id)' "$EVIDENCE/enqueue.json")"

# 4. the facts of the running moment
ps -eo pid,ppid,pgid,rss,args --forest > "$EVIDENCE/process-tree-before.txt"
find "$RUNTIME" -newermt '-10 minutes' -type f ! -name '*-shm' -printf '%p\t%s\t%T@\n' 2>/dev/null | LC_ALL=C sort > "$EVIDENCE/candidate-files-before.txt"

# 5. one interruption of this round's own process tree
KILL_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
kill_tree "$LAUNCH_PID"
set +e
wait "$LAUNCH_PID"
LAUNCH_EXIT=$?
set -e
DEAD_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
{
  printf 'killed_at\t%s\n' "$KILL_AT"
  printf 'launcher_exit_code\t%s\n' "$LAUNCH_EXIT"
  printf 'dead_at\t%s\n' "$DEAD_AT"
  printf 'survivors_of_this_round\t'
  ps -eo pid,args | grep -F "$RUNTIME" | grep -v grep || true
} > "$EVIDENCE/interruption.txt"
cat "$EVIDENCE/interruption.txt"
if [[ "$LAUNCH_EXIT" -ne 137 ]]; then
  echo "UNEXPECTED_LAUNCHER_EXIT_CODE:$LAUNCH_EXIT" >&2
fi

# 6. the same runtime root, reopened
start_runtime "$EVIDENCE/runtime-start-2.log"
pnpm exec tsx "$LANE/nl011-v2-interrupt-helper.ts" observe "$SAMPLE_PROJECT_ID" "$JOB_ID" > "$EVIDENCE/after-recovery.json"
cat "$EVIDENCE/after-recovery.json"

ps -eo pid,ppid,pgid,rss,args --forest > "$EVIDENCE/process-tree-after.txt"
find "$RUNTIME" -newermt '-10 minutes' -type f ! -name '*-shm' -printf '%p\t%s\t%T@\n' 2>/dev/null | LC_ALL=C sort > "$EVIDENCE/candidate-files-after.txt"

# 7. the original roots must be untouched by all of this
bash "$GUARD" compare "$EVIDENCE"
