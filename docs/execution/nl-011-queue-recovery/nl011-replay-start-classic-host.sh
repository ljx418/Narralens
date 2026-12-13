#!/bin/sh
set -eu
PREP=/tmp/nl011-v2run.iwXHIy
export PATH="$PREP/bin:$PATH"
export NARRALENS_DB_PATH="$PREP/runtime/host.sqlite"
export NARRALENS_PORT=39417
export NARRALENS_OPENFILM_VENDOR=/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b
cd "$PREP/repo"
exec node --import tsx src/host/start.ts
