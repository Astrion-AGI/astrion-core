param(
  [Parameter(Mandatory=$true)]
  [ValidatePattern("^[a-p]{32}$")]
  [string]$ExtensionId
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Node = (Get-Command node -ErrorAction Stop).Source
$HostId = "com.astrion.evo.youtube_bridge"
$HostDir = Join-Path $env:USERPROFILE ".astrion\native-hosts"
New-Item -ItemType Directory -Force -Path $HostDir | Out-Null
$HostScript = Join-Path $HostDir "native-host.mjs"
Copy-Item -Force (Join-Path $Root "native-host.mjs") $HostScript
$Manifest = [ordered]@{
  name = $HostId
  description = "ASTRION E.V.O. local YouTube read-only bridge"
  path = $Node
  type = "stdio"
  args = @($HostScript)
  allowed_origins = @("chrome-extension://$ExtensionId/")
}
$ManifestPath = Join-Path $HostDir "$HostId.json"
$Manifest | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 $ManifestPath
$RegistryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostId"
New-Item -Force -Path $RegistryPath | Out-Null
Set-Item -Path $RegistryPath -Value $ManifestPath
Write-Host "Installed $HostId for extension $ExtensionId. Restart Chrome."
Write-Host "E.V.O. must run locally on 127.0.0.1:41739; Codespaces is not supported by this local bridge."
