$ErrorActionPreference = "Stop"
$VoiceDir = Resolve-Path (Join-Path $PSScriptRoot "..\services\voice")
Write-Host "Setting up VISION Voice Service in $VoiceDir..."

Set-Location $VoiceDir
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}

& ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\.venv\Scripts\python.exe" -m pip install -r requirements.txt
Write-Host "Voice service environment ready."
