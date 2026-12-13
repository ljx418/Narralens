param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
# Optional explicit bounded accumulated-cache budget, forwarded to the start gate
# only. It is read from $args instead of being bound as a parameter because
# PowerShell silently ignores `-CacheBudgetMiB=2048` and prefix-matches
# `-CacheBudgetMi`; both must be refused rather than silently falling back to
# the default. Nothing is read from the environment and the value is never put
# into the started unit's environment.
$budgetArgs = @()
$budgetToken = $null
$budgetCount = 0
for ($index = 0; $index -lt $args.Count; $index++) {
  $item = $args[$index]
  if ($item -ieq '-CacheBudgetMiB') {
    if ($index + 1 -ge $args.Count) { throw 'CacheBudgetMiB requires a value.' }
    $budgetCount++
    $budgetToken = $args[++$index]
    continue
  }
  throw ('Unexpected argument: ' + $item)
}
if ($budgetCount -gt 1) { throw 'CacheBudgetMiB may be given at most once.' }
if ($budgetCount -eq 1) {
  if (-not [regex]::IsMatch($budgetToken, '\A[0-9]{1,4}\z')) { throw 'CacheBudgetMiB must be 1536-3072 plain ASCII digits.' }
  $mib = [int]$budgetToken
  if ($mib -lt 1536 -or $mib -gt 3072) { throw 'CacheBudgetMiB must be between 1536 and 3072 MiB.' }
  $budgetArgs = @('--cache-budget-mib', $budgetToken)
}
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$linuxRepo = (& wsl.exe -d Ubuntu-24.04 -u administrator -- wslpath -u $repo.Replace('\', '/') | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or !$linuxRepo.StartsWith('/')) { throw 'Cannot resolve the repository in Ubuntu-24.04.' }
# The launcher reports a refused narration declaration, and an already running
# instance that carries a different one, on its own stderr. Only the launcher's fixed
# safe lines are surfaced; no declared value is ever printed by either side.
$errFile = [IO.Path]::GetTempFileName()
try {
  $ready = (& wsl.exe -d Ubuntu-24.04 -u administrator --cd $linuxRepo -- bash tools/launch-personal-v1.sh start @budgetArgs 2>$errFile | Out-String).Trim()
  if ($LASTEXITCODE -ne 0) {
    $safe = @()
    if (Test-Path $errFile) {
      $safe = @(Get-Content $errFile | Where-Object {
        $_ -match '^(NARRALENS_PERSONAL_NARRATION_CONFIGURATION_REFUSED|The narration configuration was refused|A running instance|Nothing was stopped|Load the declared|  bash tools/launch-personal-v1\.sh)'
      })
    }
    if ($safe.Count -gt 0) { throw ('Narralens startup failed:' + [Environment]::NewLine + ($safe -join [Environment]::NewLine)) }
    throw 'Narralens startup failed; inspect var/personal-startup.'
  }
} finally { Remove-Item $errFile -Force -ErrorAction SilentlyContinue }
if ($CheckOnly) { Write-Output $ready; exit 0 }
# A one-use local entry is captured in memory; never append it to startup logs.
$raw = (& wsl.exe -d Ubuntu-24.04 -u administrator --cd $linuxRepo -- bash tools/launch-personal-v1.sh open | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw 'The workbench entry is not ready.' }
$entry = $raw | ConvertFrom-Json
$url = [Uri]$entry.url
if ($entry.event -ne 'workbench.entry' -or $url.Scheme -ne 'http' -or $url.Host -ne '127.0.0.1') { throw 'Unexpected workbench entry.' }
Start-Process $entry.url
