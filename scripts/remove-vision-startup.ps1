$ErrorActionPreference = "Stop"

$TaskName = "VISION-Desktop-Launcher"
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue

if ($existing) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Removed Scheduled Task '$TaskName'."
} else {
    Write-Host "Scheduled Task '$TaskName' is not registered."
}

Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -Name "VISION" -ErrorAction SilentlyContinue
Write-Host "VISION startup configuration removed."
