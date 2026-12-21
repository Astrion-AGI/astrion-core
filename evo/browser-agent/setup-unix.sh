#!/usr/bin/env bash
set -euo pipefail
node_major="$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || echo 0)"
if [[ "$node_major" -lt 20 ]]; then
  echo "Node.js 20+ is required. Install Node.js LTS and rerun." >&2
  exit 1
fi
npm install --no-audit --no-fund
npx playwright install chromium
npm test
npm start
