param([Parameter(Mandatory=$true)][string]$RequestPath)
$ErrorActionPreference = 'Stop'
$request = Get-Content -LiteralPath $RequestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($request.format -ne 'narralens.sapi-request@1' -or
    [string]::IsNullOrWhiteSpace($request.text) -or $request.text.Length -gt 6000 -or
    $request.voice -ne 'Microsoft Huihui Desktop') { throw 'INVALID_NARRATION_REQUEST' }
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$stream = $null
try {
    $synth.SelectVoice($request.voice)
    $synth.Rate = 0
    $synth.Volume = 100
    # File-only synthesis. Never select the speaker/default audio device.
    $stream = [System.IO.File]::Open($request.output_path, [System.IO.FileMode]::CreateNew,
        [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
    $synth.SetOutputToWaveStream($stream)
    $synth.Speak($request.text)
    $synth.SetOutputToNull()
    $stream.Flush($true)
    @{provider='windows-sapi';voice=$request.voice;characters=$request.text.Length;state='succeeded';audible=$false} | ConvertTo-Json -Compress
} finally {
    $synth.Dispose()
    if ($null -ne $stream) { $stream.Dispose() }
}
