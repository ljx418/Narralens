# Public prompts only. Credentials never cross the Windows process boundary.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
function Send-Event($value) {
    [Console]::WriteLine(($value | ConvertTo-Json -Compress -Depth 4))
}
try {
    Add-Type -AssemblyName System.Security
    Add-Type -AssemblyName System.Net.Http
    $payload = [Console]::ReadLine() | ConvertFrom-Json
    $dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Narralens\providers'
    $id = $payload.provider
    if ($id -ceq 'minimax') {
        $url = 'https://api.minimaxi.com/v1'
        $model = 'MiniMax-M4'
    } elseif ($id -ceq 'deepseek') {
        $url = 'https://api.deepseek.com'
        $model = 'deepseek-flash'
    } else { throw 'provider' }
    $prompt = $payload.prompt
    if ($payload.scope -cne 'redacted-public' -or $prompt -isnot [string] -or !$prompt.Trim() -or $prompt.Length -gt 1600) { throw 'scope' }
    foreach ($item in @($dir,(Join-Path $dir 'providers.json'),(Join-Path $dir "$id.dpapi"))) {
        if ((Get-Item -LiteralPath $item).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }
    }
    $cfg = [IO.File]::ReadAllText((Join-Path $dir 'providers.json')) | ConvertFrom-Json
    $p = $cfg.profiles.$id
    if ($cfg.schema -cne 'narralens.providers.v1' -or $p.baseUrl -cne $url -or
        $p.credential.type -cne 'windows-dpapi-current-user' -or $p.credential.file -cne "$id.dpapi" -or
        $p.protocol -cne 'openai-chat-completions') { throw 'config' }
    if ($id -ceq 'deepseek' -and $p.model -ceq 'deepseek-v4-pro') { $model = $p.model }
    if ($p.model -cne $model) { throw 'model' }
    $key = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect(
        [IO.File]::ReadAllBytes((Join-Path $dir "$id.dpapi")), $null, 'CurrentUser'))
    $handler = New-Object Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $false
    $client = New-Object Net.Http.HttpClient($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(45)
    if ($id -ceq 'deepseek') {
        $balance = New-Object Net.Http.HttpRequestMessage('GET', "$url/user/balance")
        $balance.Headers.Authorization = New-Object Net.Http.Headers.AuthenticationHeaderValue('Bearer', $key)
        $response = $client.SendAsync($balance).GetAwaiter().GetResult()
        if (!$response.IsSuccessStatusCode) { throw 'balance' }
        $info = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
        $grants = @($info.balance_infos | Where-Object { [decimal]$_.granted_balance -gt 0 })
        if ($payload.checkBudget -eq $true) {
            Send-Event @{available=($info.is_available -eq $true); grant=($grants.Count -gt 0); model=$model}
            return
        }
        if (!$info.is_available -or !$grants.Count) { throw 'balance' }
    }
    $req = New-Object Net.Http.HttpRequestMessage('POST', "$url/chat/completions")
    $req.Headers.Authorization = New-Object Net.Http.Headers.AuthenticationHeaderValue('Bearer', $key)
    $history = @()
    foreach ($msg in $payload.history) {
        $expected = if ($history.Count % 2) { 'assistant' } else { 'user' }
        if ($history.Count -ge 6 -or $msg.role -cne $expected -or $msg.content -isnot [string] -or $msg.content.Length -gt 1600) { throw 'history' }
        $history += @{role=$expected;content=$msg.content}
    }
    if ($history.Count % 2) { throw 'history' }
    # M4 can exhaust a 1k completion before returning even four finished lines.
    $limit = if ($id -ceq 'minimax') { 3072 } else { 1024 }
    $body = @{model=$model;stream=$true;max_tokens=$limit;messages=@(
        @{role='system';content='Act as a Chinese video director. Give concrete short advice in Chinese. You cannot see media or execute actions. Never claim completion.'}
        $history
        @{role='user';content=$prompt})} | ConvertTo-Json -Compress -Depth 5
    $req.Content = New-Object Net.Http.StringContent($body,[Text.Encoding]::UTF8,'application/json')
    $streamClock = [Diagnostics.Stopwatch]::StartNew()
    $res = $client.SendAsync($req,[Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
    if (!$res.IsSuccessStatusCode) { Send-Event @{error=[int]$res.StatusCode}; exit 1 }
    $reader = New-Object IO.StreamReader($res.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
    $done = $false
    $firstContentMs = $null
    $usage = $null
    while ($null -ne ($line = $reader.ReadLine())) {
        if (!$line.StartsWith('data:')) { continue }
        $chunk=$line.Substring(5).Trim()
        if ($chunk -eq '[DONE]') { break }
        $obj = $chunk | ConvertFrom-Json
        if ($obj.usage.total_tokens) { $usage = [int]$obj.usage.total_tokens }
        if (!$obj.choices) { continue }
        $c=$obj.choices[0]
        if ($c.finish_reason -eq 'length') { Send-Event @{error='length'}; exit 1 }
        if ($c.delta.content) {
            if ($null -eq $firstContentMs -and ([string]$c.delta.content).Trim()) {
                $firstContentMs = $streamClock.ElapsedMilliseconds
            }
            Send-Event @{delta=[string]$c.delta.content}
        }
        if ($c.finish_reason -eq 'stop') { $done = $true }
    }
    if (!$done) { Send-Event @{error='incomplete'}; exit 1 }
    Send-Event @{model=$model;tokens=$usage;firstContentMs=$firstContentMs;done=$true}
} catch {
    Send-Event @{error='unavailable'}
    exit 1
} finally {
    if ($reader) { $reader.Dispose() }
    if ($client) { $client.Dispose() }
}
