#!/usr/bin/env bash
set -eu
export PATH="$HOME/.npm-global/bin:$HOME/.local/bin:$PATH"
cd "$(dirname "$0")/../../.."
config=$(node -p 'JSON.stringify(process.cwd()+"/skills/narralens/auto-edit/materials.mjs")')
exec codex -c "mcp_servers.narralens_materials={startup_timeout_sec=30,command=\"node\",args=[$config]}" "$@"
