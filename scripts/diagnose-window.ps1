param(
    [string]$ElectronHexHandle = ""
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Windows.Forms

Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class WinDiag {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern IntPtr GetProcessWindowStation();

    [DllImport("user32.dll")]
    public static extern IntPtr GetThreadDesktop(uint dwThreadId);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, StringBuilder pvInfo, int nLength, out int lpnLengthNeeded);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")]
    public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public static string GetObjectName(IntPtr handle) {
        var sb = new StringBuilder(256);
        int needed = 0;
        if (GetUserObjectInformation(handle, 2, sb, sb.Capacity, out needed)) {
            return sb.ToString();
        }
        return "";
    }

    public class WindowInfo {
        public long Hwnd;
        public string HwndHex;
        public string Title;
        public string ClassName;
        public bool IsValidWindow;
        public bool Visible;
        public bool Minimized;
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
        public int Width;
        public int Height;
        public uint Pid;
        public int Cloaked;
        public string StyleHex;
        public string ExStyleHex;
    }

    public static List<WindowInfo> GetAllWindows() {
        var list = new List<WindowInfo>();
        EnumWindows((hWnd, lParam) => {
            uint pid = 0;
            GetWindowThreadProcessId(hWnd, out pid);

            int len = GetWindowTextLength(hWnd);
            var titleSb = new StringBuilder(len + 1);
            if (len > 0) GetWindowText(hWnd, titleSb, titleSb.Capacity);

            var classSb = new StringBuilder(256);
            GetClassName(hWnd, classSb, classSb.Capacity);

            RECT rect;
            GetWindowRect(hWnd, out rect);

            int cloaked = 0;
            DwmGetWindowAttribute(hWnd, 14, out cloaked, sizeof(int));

            long style = GetWindowLongPtr(hWnd, -16).ToInt64();
            long exStyle = GetWindowLongPtr(hWnd, -20).ToInt64();

            list.Add(new WindowInfo {
                Hwnd = hWnd.ToInt64(),
                HwndHex = "0x" + hWnd.ToInt64().ToString("x"),
                Title = titleSb.ToString(),
                ClassName = classSb.ToString(),
                IsValidWindow = IsWindow(hWnd),
                Visible = IsWindowVisible(hWnd),
                Minimized = IsIconic(hWnd),
                Left = rect.Left,
                Top = rect.Top,
                Right = rect.Right,
                Bottom = rect.Bottom,
                Width = rect.Right - rect.Left,
                Height = rect.Bottom - rect.Top,
                Pid = pid,
                Cloaked = cloaked,
                StyleHex = "0x" + style.ToString("x"),
                ExStyleHex = "0x" + exStyle.ToString("x")
            });
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
"@

$winSta = [WinDiag]::GetObjectName([WinDiag]::GetProcessWindowStation())
$deskName = [WinDiag]::GetObjectName([WinDiag]::GetThreadDesktop([WinDiag]::GetCurrentThreadId()))
$curProc = [System.Diagnostics.Process]::GetCurrentProcess()

Write-Host "=== CALLER SESSION & DESKTOP ==="
Write-Host ("CallerPID={0} SessionId={1} WinSta={2} Desktop={3}" -f $curProc.Id, $curProc.SessionId, $winSta, $deskName)

$electronProcs = Get-Process electron -ErrorAction SilentlyContinue
$electronPids = @()
if ($electronProcs) {
    $electronPids = $electronProcs | ForEach-Object { [uint32]$_.Id }
}

Write-Host ""
Write-Host "=== ELECTRON PROCESSES ==="
if ($electronProcs) {
    $electronProcs | Select-Object Id, ProcessName, SessionId, MainWindowHandle, MainWindowTitle, Responding | Format-Table -AutoSize
} else {
    Write-Host "No electron.exe processes running."
}

Write-Host "=== DISPLAY / MONITOR GEOMETRY ==="
$screens = [System.Windows.Forms.Screen]::AllScreens
foreach ($s in $screens) {
    Write-Host ("Device={0} Primary={1} Bounds={2} WorkingArea={3}" -f $s.DeviceName, $s.Primary, $s.Bounds, $s.WorkingArea)
}
$virtualScreen = [System.Windows.Forms.SystemInformation]::VirtualScreen
Write-Host ("VirtualScreen={0}" -f $virtualScreen)

$fg = [WinDiag]::GetForegroundWindow()
$fgPid = [uint32]0
[void][WinDiag]::GetWindowThreadProcessId($fg, [ref]$fgPid)
$fgTitleLen = [WinDiag]::GetWindowTextLength($fg)
$fgSb = New-Object System.Text.StringBuilder ($fgTitleLen + 1)
if ($fgTitleLen -gt 0) { [void][WinDiag]::GetWindowText($fg, $fgSb, $fgSb.Capacity) }
$fgProcName = ""
if ($fgPid -gt 0) {
    $p = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
    if ($p) { $fgProcName = $p.ProcessName }
}
Write-Host ""
Write-Host ("=== FOREGROUND WINDOW === HWND=0x{0:x} PID={1} Process={2} Title='{3}'" -f $fg.ToInt64(), $fgPid, $fgProcName, $fgSb.ToString())

if ($ElectronHexHandle -ne "") {
    $clean = $ElectronHexHandle.Trim()
    if ($clean.StartsWith("0x")) {
        $val = [Convert]::ToInt64($clean.Substring(2), 16)
        Write-Host ("=== ELECTRON HANDLE CHECK === Hex={0} Int64={1} IsWindow={2} IsWindowVisible={3}" -f $clean, $val, ([WinDiag]::IsWindow([IntPtr]$val)), ([WinDiag]::IsWindowVisible([IntPtr]$val)))
    } elseif ($clean.Length -eq 16) {
        $bytes = New-Object byte[] 8
        for ($i = 0; $i -lt 8; $i++) {
            $bytes[$i] = [Convert]::ToByte($clean.Substring($i * 2, 2), 16)
        }
        $leVal = [BitConverter]::ToInt64($bytes, 0)
        Write-Host ("=== ELECTRON HANDLE CONVERSION === Hex='{0}' -> LittleEndian Int64={1} (0x{2:x}) IsWindow={3} IsWindowVisible={4}" -f $clean, $leVal, $leVal, ([WinDiag]::IsWindow([IntPtr]$leVal)), ([WinDiag]::IsWindowVisible([IntPtr]$leVal)))
    }
}

Write-Host ""
Write-Host "=== VISION / ELECTRON TOP-LEVEL WINDOWS (EnumWindows) ==="
$allWindows = [WinDiag]::GetAllWindows()
$electronWindows = $allWindows | Where-Object { $electronPids -contains $_.Pid }

if ($electronWindows) {
    foreach ($w in $electronWindows) {
        $proc = Get-Process -Id $w.Pid -ErrorAction SilentlyContinue
        $procName = if ($proc) { $proc.ProcessName } else { "unknown" }
        $inVirtual = ($w.Right -gt $virtualScreen.Left) -and ($w.Left -lt $virtualScreen.Right) -and ($w.Bottom -gt $virtualScreen.Top) -and ($w.Top -lt $virtualScreen.Bottom)
        $isVisionMain = ($w.Title -eq "VISION") -and ($w.ClassName -like "Chrome_WidgetWin*")
        Write-Host ("IsVisionMain={0} HWND={1} ({2}) PID={3} Process={4} Class='{5}' Title='{6}' IsWindow={7} Visible={8} Minimized={9} Cloaked={10} Rect=({11},{12},{13},{14}) Size={15}x{16} InVirtualScreen={17} Style={18} ExStyle={19}" -f `
            $isVisionMain, $w.HwndHex, $w.Hwnd, $w.Pid, $procName, $w.ClassName, $w.Title, $w.IsValidWindow, $w.Visible, $w.Minimized, $w.Cloaked, $w.Left, $w.Top, $w.Right, $w.Bottom, $w.Width, $w.Height, $inVirtual, $w.StyleHex, $w.ExStyleHex)
    }
} else {
    Write-Host "No top-level windows found in desktop '$deskName' owned by any Electron PID."
}
