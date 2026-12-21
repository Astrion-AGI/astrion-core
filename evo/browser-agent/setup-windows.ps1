$ErrorActionPreference = "Stop"
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw "Node.js 20+ is required. Install the LTS release from https://nodejs.org/ and reopen PowerShell." }
$version = [int]((node -p "process.versions.node.split('.')[0]").Trim())
if ($version -lt 20) { throw "Node.js 20 or newer is required. Current major version: $version" }
Write-Host "Installing ASTRION local browser-agent dependencies..." -ForegroundColor Cyan
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
npx playwright install chromium
if ($LASTEXITCODE -ne 0) { throw "Chromium installation failed." }
npm test
if ($LASTEXITCODE -ne 0) { throw "Policy tests failed. Do not start the agent." }
Write-Host "Starting ASTRION. Keep this window open." -ForegroundColor Green
npm start
