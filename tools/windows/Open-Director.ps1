$ErrorActionPreference='Stop'
$url=[Console]::ReadLine()
if ($url -cnotmatch '\Ahttp://127\.0\.0\.1:[0-9]{1,5}/[A-Za-z0-9_-]+/\z') {exit 2}
$exe=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Narralens\Director\Narralens.exe'
if (!(Test-Path -LiteralPath $exe)) {exit 3}
$info=New-Object System.Diagnostics.ProcessStartInfo
$info.FileName=$exe
$info.UseShellExecute=$false
$info.RedirectStandardInput=$true
$info.RedirectStandardOutput=$true
$info.RedirectStandardError=$true
$info.WorkingDirectory=Split-Path $exe
$p=[Diagnostics.Process]::Start($info)
$p.StandardInput.WriteLine($url)
$p.StandardInput.Close()
