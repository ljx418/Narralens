param([string]$Package)
$ErrorActionPreference='Stop'
$out=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Narralens\Director'
New-Item -ItemType Directory -Force -Path $out | Out-Null
if (!$Package) {
    $Package=Join-Path $env:TEMP 'Narralens.WebView2.1.0.2903.40.zip'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg' -OutFile $Package
}
if ((Get-FileHash $Package).Hash -ne 'ef128016dd1e51c59178c827ed5b8aa3322c57afa8675d930f8109505542ad74') {throw 'Unexpected SDK hash'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($Package)
try {
    foreach ($name in 'LICENSE.txt','build/native/x64/WebView2Loader.dll','lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll') {
        $entry=$archive.GetEntry($name)
        $target=Join-Path $out $entry.Name
        if (!(Test-Path $target)) { [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$target) }
        if ($name.EndsWith('.dll')) {
            $sig=Get-AuthenticodeSignature $target
            if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation,') {throw 'Invalid WebView2 signature'}
        }
    }
} finally {$archive.Dispose()}
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 "/win32icon:$PSScriptRoot\Narralens.ico" "/out:$out\Narralens.exe" "/r:$out\Microsoft.Web.WebView2.Core.dll" "/r:$out\Microsoft.Web.WebView2.WinForms.dll" "$PSScriptRoot\DirectorHost.cs"
if ($LASTEXITCODE) {throw 'Host build failed'}
