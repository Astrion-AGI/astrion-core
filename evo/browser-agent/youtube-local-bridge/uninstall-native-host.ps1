$ErrorActionPreference = "Stop"
$HostId = "com.astrion.evo.youtube_bridge"
$RegistryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostId"
if (Test-Path $RegistryPath) { Remove-Item -Recurse -Force $RegistryPath }
$HostDir = Join-Path $env:USERPROFILE ".astrion\native-hosts"
if (Test-Path $HostDir) { Remove-Item -Recurse -Force $HostDir }
Write-Host "Removed the ASTRION E.V.O. Native Messaging host. Remove the extension separately from chrome://extensions."
