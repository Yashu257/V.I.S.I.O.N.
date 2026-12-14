param(
    [switch]$Minimized,
    [switch]$AllowViaScheduledTask
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DesktopDir = Join-Path $RepoRoot "apps\desktop"
$ElectronExe = Join-Path $RepoRoot "node_modules\electron\dist\electron.exe"
if (-not (Test-Path $ElectronExe)) {
    $ElectronExe = Join-Path $DesktopDir "node_modules\electron\dist\electron.exe"
}

$DataDir = Join-Path $RepoRoot "data"
if (-not (Test-Path $DataDir)) {
    New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
}
$LogFile = Join-Path $DataDir "launcher.log"

function Write-LauncherLog {
    param([string]$Message)
    $ts = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
    $line = "[$ts] $Message"
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
    Write-Host $line
}

$curProc = [System.Diagnostics.Process]::GetCurrentProcess()
$currentUser = "$env:USERDOMAIN\$env:USERNAME"
Write-LauncherLog "Launcher started (CallerPID=$($curProc.Id), SessionId=$($curProc.SessionId), User=$currentUser, Minimized=$Minimized)."

if (-not (Test-Path $ElectronExe)) {
    Write-LauncherLog "ERROR: Electron executable not found at $ElectronExe"
    exit 1
}

$mainJs = Join-Path $DesktopDir "dist-electron\main.js"
$rendererHtml = Join-Path $DesktopDir "dist-renderer\index.html"
if (-not (Test-Path $mainJs) -or -not (Test-Path $rendererHtml)) {
    Write-LauncherLog "ERROR: Desktop build artifacts missing ($mainJs or $rendererHtml). Run 'npm --workspace=apps/desktop run build' first."
    exit 1
}

Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class LauncherWinHelper {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
    [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint dwThreadId);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, StringBuilder pvInfo, int nLength, out int lpnLengthNeeded);

    public static string GetDesktopName() {
        var sb = new StringBuilder(256); int need = 0;
        if (GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, sb, sb.Capacity, out need)) {
            return sb.ToString();
        }
        return "";
    }

    public static List<IntPtr> GetChromeWindowsForPid(uint targetPid) {
        var result = new List<IntPtr>();
        EnumWindows((hWnd, lParam) => {
            uint pid = 0;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == targetPid) {
                var cls = new StringBuilder(128);
                GetClassName(hWnd, cls, cls.Capacity);
                if (cls.ToString().StartsWith("Chrome_WidgetWin")) {
                    result.Add(hWnd);
                }
            }
            return true;
        }, IntPtr.Zero);
        return result;
    }
}
"@

$desktopName = [LauncherWinHelper]::GetDesktopName()
Write-LauncherLog "Current Windows desktop: '$desktopName'."

if ($desktopName -ne "" -and $desktopName -ne "Default") {
    Write-LauncherLog "Caller is on non-interactive desktop '$desktopName'."
    if ($AllowViaScheduledTask) {
        $task = Get-ScheduledTask -TaskName "VISION-Desktop-Launcher" -ErrorAction SilentlyContinue
        if ($task) {
            Write-LauncherLog "Triggering Scheduled Task 'VISION-Desktop-Launcher' for interactive session."
            Start-ScheduledTask -TaskName "VISION-Desktop-Launcher"
            exit 0
        }
    }
    Write-LauncherLog "Refusing to launch GUI on isolated desktop '$desktopName'. Use Task Scheduler 'VISION-Desktop-Launcher' or an interactive WinSta0\Default shell."
    exit 2
}

# Distinguish A (interactive VISION), B (isolated desktop Electron), C (unrelated Electron)
$candidateProcs = Get-CimInstance Win32_Process -Filter "name = 'electron.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
        $_.CommandLine -notlike "*--type=*" -and
        $_.SessionId -eq $curProc.SessionId -and
        ($_.ExecutablePath -eq $ElectronExe -or $_.CommandLine -like "*$RepoRoot*")
    }

$interactiveVisionPid = $null
foreach ($p in $candidateProcs) {
    $owner = Invoke-CimMethod -InputObject $p -MethodName GetOwner -ErrorAction SilentlyContinue
    $ownerFull = if ($owner) { "$($owner.Domain)\$($owner.User)" } else { "" }
    $chromeHwnds = [LauncherWinHelper]::GetChromeWindowsForPid([uint32]$p.ProcessId)
    Write-LauncherLog "Found VISION Electron candidate PID=$($p.ProcessId) ParentPID=$($p.ParentProcessId) Session=$($p.SessionId) Owner=$ownerFull ChromeHwndCount=$($chromeHwnds.Count)"
    if ($chromeHwnds.Count -gt 0) {
        $interactiveVisionPid = $p.ProcessId
        break
    }
}

if ($interactiveVisionPid) {
    Write-LauncherLog "Existing interactive VISION instance found (PID: $interactiveVisionPid). Triggering second-instance activation..."
    Start-Process -FilePath $ElectronExe -ArgumentList "." -WorkingDirectory $DesktopDir -WindowStyle Normal | Out-Null
    exit 0
}

$argList = @(".")
if ($Minimized) {
    $argList += "--minimized"
}
$winStyle = if ($Minimized) { "Minimized" } else { "Normal" }

Write-LauncherLog "Launching new VISION instance in interactive desktop '$desktopName' (WorkingDirectory='$DesktopDir', WindowStyle=$winStyle)..."
$proc = Start-Process -FilePath $ElectronExe -ArgumentList $argList -WorkingDirectory $DesktopDir -WindowStyle $winStyle -PassThru
Write-LauncherLog "VISION launched (PID: $($proc.Id))."
