#!/usr/bin/env bash
set -euo pipefail
umask 077
PREP=/tmp/nl011-v2run.iwXHIy
export PATH="$PREP/bin:$PATH"
export NARRALENS_DELIVERY_ROOT="$PREP/deliveries"
cd "$PREP/repo"
exec ./tools/start-agent-runtime.sh start --root "$PREP/runtime-v2" --port 39418 --vendor /mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm
