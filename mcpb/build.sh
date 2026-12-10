#!/bin/sh
# Builds dist/google-health-mcp.mcpb: a one-click Claude Desktop extension (macOS).
set -e
cd "$(dirname "$0")/.."
OUT=dist/mcpb
rm -rf "$OUT" && mkdir -p "$OUT/server"
cp mcpb/manifest.json "$OUT/"
cp docs/logo.png "$OUT/icon.png"
cp -R src/core src/local package.json package-lock.json LICENSE README.md PRIVACY.md "$OUT/server/" 2>/dev/null || true
mkdir -p "$OUT/server/src" && mv "$OUT/server/core" "$OUT/server/local" "$OUT/server/src/"
(cd "$OUT/server" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --silent)
npx -y @anthropic-ai/mcpb validate "$OUT/manifest.json"
npx -y @anthropic-ai/mcpb pack "$OUT" dist/google-health-mcp.mcpb
