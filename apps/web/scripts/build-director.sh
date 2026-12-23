#!/usr/bin/env sh
# Rebuild the AI Director's network file from its HOCON, with the agentic-web
# repository's build_network.mjs.
#
#   apps/web/scripts/build-director.sh <path to agentic-web checkout> [--check]
#
# The manifest lives in apps/web/agent/ (the /editor/agent-manifest.json route
# serves it), but the build reads it next to the network, so it is copied
# into public/editor for the build and removed again.
set -eu
AW="$1"; shift || true
HERE="$(cd "$(dirname "$0")/.." && pwd)"
cp "$HERE/agent/agent-manifest.json" "$HERE/public/editor/agent-manifest.json"
trap 'rm -f "$HERE/public/editor/agent-manifest.json"' EXIT
node "$AW/skills/agentify-website/scripts/build_network.mjs" \
  "$HERE/public/editor/mapmotion_director.hocon" \
  --manifest "$HERE/public/editor/agent-manifest.json" "$@"
