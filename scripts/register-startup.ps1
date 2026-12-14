param(
    [switch]$Disable
)

$ErrorActionPreference = "Stop"
$RunKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$AppName = "VISION"

if ($Disable) {
    Remove-ItemProperty -Path $RunKey -Name $AppName -ErrorAction SilentlyContinue
    Write-Host "VISION automatic startup disabled."
    exit 0
}

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ElectronExe = Join-Path $RepoRoot "node_modules\.bin\electron.cmd"
$DesktopDir = Join-Path $RepoRoot "apps\desktop"

if (-not (Test-Path $ElectronExe)) {
    $ElectronExe = Join-Path $DesktopDir "node_modules\.bin\electron.cmd"
}

$Command = "`"$ElectronExe`" `"$DesktopDir`" --minimized"
Set-ItemProperty -Path $RunKey -Name $AppName -Value $Command
Write-Host "VISION automatic startup enabled (HKCU Run): $Command"
