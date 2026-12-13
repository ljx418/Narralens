$ErrorActionPreference = 'Stop'
if (Get-NetTCPConnection -LocalPort 8188 -State Listen -ErrorAction SilentlyContinue) { Write-Output '{"state":"existing_listener","port":8188}'; exit 0 }
$env:PYTHONNOUSERSITE = '1'
$env:PYTORCH_CUDA_ALLOC_CONF = 'expandable_segments:True'
$env:HF_HUB_OFFLINE = '1'
$env:TRANSFORMERS_OFFLINE = '1'
$root = 'C:\ComfyUI-aki-v2\ComfyUI'
$logs = 'C:\workspace\videoworkline\Narralens\docs\execution\v1-personal\runtime'
$p = Start-Process -FilePath 'C:\ComfyUI-aki-v2\python\python.exe' -ArgumentList @('C:\ComfyUI-aki-v2\ComfyUI\main.py','--listen','127.0.0.1','--port','8188','--disable-auto-launch','--offline','--disable-all-custom-nodes','--disable-cuda-malloc','--disable-async-offload') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput ($logs + '\comfy-core-002-stdout.txt') -RedirectStandardError ($logs + '\comfy-core-002-stderr.txt') -PassThru
@{state='started';pid=$p.Id;port=8188;root=$root;owned_by='Narralens-personal-V1';custom_nodes=$false;browser_opened=$false;model_download_allowed=$false} | ConvertTo-Json -Compress | Tee-Object -FilePath ($logs + '\comfy-core-002-process.json')

