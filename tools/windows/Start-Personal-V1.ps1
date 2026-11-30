param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$linuxRepo = (& wsl.exe -d Ubuntu-24.04 -u administrator -- wslpath -u $repo.Replace('\', '/') | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or !$linuxRepo.StartsWith('/')) { throw 'Cannot resolve the repository in Ubuntu-24.04.' }
$ready = (& wsl.exe -d Ubuntu-24.04 -u administrator --cd $linuxRepo -- bash tools/launch-personal-v1.sh start | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Narralens startup failed; inspect var/personal-startup.' }
if ($CheckOnly) { Write-Output $ready; exit 0 }
# A one-use local entry is captured in memory; never append it to startup logs.
$raw = (& wsl.exe -d Ubuntu-24.04 -u administrator --cd $linuxRepo -- bash tools/launch-personal-v1.sh open | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw 'The workbench entry is not ready.' }
$entry = $raw | ConvertFrom-Json
$url = [Uri]$entry.url
if ($entry.event -ne 'workbench.entry' -or $url.Scheme -ne 'http' -or $url.Host -ne '127.0.0.1') { throw 'Unexpected workbench entry.' }
Start-Process $entry.url
