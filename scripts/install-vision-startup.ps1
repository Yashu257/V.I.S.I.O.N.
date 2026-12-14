param(
    [switch]$Minimized
)

$ErrorActionPreference = "Stop"

$TaskName = "VISION-Desktop-Launcher"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$LauncherScript = Join-Path $RepoRoot "scripts\launch-vision-user-session.ps1"

if (-not (Test-Path $LauncherScript)) {
    throw "Launcher script not found at $LauncherScript"
}

$psArgs = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$LauncherScript`""
if ($Minimized) {
    $psArgs += " -Minimized"
}

$currentUser = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $psArgs -WorkingDirectory $RepoRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
$principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Hours 0) `
    -MultipleInstances IgnoreNew

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Principal $principal `
    -Settings $settings `
    -Description "Launches VISION Desktop in the logged-in user's interactive Windows session." `
    -Force | Out-Null

# Clean up any legacy HKCU Run entry so only the interactive Scheduled Task manages startup
Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -Name "VISION" -ErrorAction SilentlyContinue

Write-Host "Configured Scheduled Task '$TaskName' for interactive user '$currentUser' (LogonType=Interactive, RunLevel=Limited)."
