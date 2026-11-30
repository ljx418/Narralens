$ErrorActionPreference = 'Stop'
$repo = 'C:\workspace\videoworkline\Narralens-agents\main-integration'
$target = Join-Path $repo 'Narralens-Personal-V1.cmd'
$icon = Join-Path $repo 'tools\windows\Narralens.ico'
if (!(Test-Path $target) -or !(Test-Path $icon)) { throw 'Missing personal launcher or icon.' }
$desktop = [Environment]::GetFolderPath('Desktop')
$path = Join-Path $desktop 'Narralens-个人V1.lnk'
if (Test-Path $path) { throw 'Existing personal shortcut preserved; inspect before replacement.' }
$legacy = Join-Path $desktop 'Narralens.lnk'
$before = (Get-FileHash $legacy -Algorithm SHA256).Hash
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
$link.TargetPath = $target
$link.WorkingDirectory = $repo
$link.IconLocation = "$icon,0"
$link.Description = 'Narralens 个人V1：启动本地服务并打开已有创作工作台'
$link.Save()
$observed = $shell.CreateShortcut($path)
if ($observed.TargetPath -ne $target -or (Get-FileHash $legacy -Algorithm SHA256).Hash -ne $before) { throw 'Shortcut or preservation verification failed.' }
@{state='CREATED_AND_READBACK';path=$path;target=$observed.TargetPath;legacy_sha256=$before;legacy_unchanged=$true;opened=$false} | ConvertTo-Json
