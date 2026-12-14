# VISION Windows Electron Window Visibility & Launcher Fix Report

## 1. Actual Cause Established by Evidence

1. **Prior `VISION-Desktop-Launcher` Failure (`LastTaskResult = 3221225786` / `0xC000013A`)**:
   - Inspecting Task Scheduler (`Get-ScheduledTaskInfo -TaskName "VISION-Desktop-Launcher"`) showed `LastRunTime = 10-12-2026 04:14:55` and `LastTaskResult = 3221225786` (`0xC000013A`), with **zero** entries written to `E:\V.I.S.I.O.N\data\launcher.log` for that run, and **no** VISION `electron.exe` process running afterward.
   - Meanwhile, an unrelated Electron application (`PID 15576`, `"E:\New folder (5)\jarvis\desktop\node_modules\electron\dist\electron.exe"`) was running in `SessionId = 1`.
2. **Insufficient Duplicate Detection in Previous Launcher**:
   - The earlier `launch-vision-user-session.ps1` only checked `Win32_Process` `CommandLine -like "*$RepoRoot*"` and exited `0` without verifying whether the process owned any `Chrome_WidgetWin*` window on `WinSta0\Default` or triggering window activation (`second-instance`).
   - Also, `PID 15636` from the earlier 04:09 test was **no longer running** by 04:17 (`ELECTRON PROCESSES` showed 0 VISION processes), so the earlier `04:09:24` log entry was from a prior session, not the `04:14:55` scheduled task run.

## 2. Task Scheduler & Launcher Log Findings

- **Task Configuration (`VISION-Desktop-Launcher`)**:
  - `State`: `Ready`
  - `UserId`: `kotam` (`DELL\kotam`)
  - `LogonType`: `Interactive`
  - `RunLevel`: `Limited`
  - `Trigger`: `MSFT_TaskLogonTrigger`
  - `Execute`: `powershell.exe`
  - `Arguments`: `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "E:\V.I.S.I.O.N\scripts\launch-vision-user-session.ps1"`
  - `WorkingDirectory`: `E:\V.I.S.I.O.N`
- **Before Fix (`04:14:55`)**: `LastTaskResult = 3221225786`, nothing written to `launcher.log`, no VISION process running.
- **After Fix (`04:18:32` & `04:19:16`)**:
  ```text
  [2026-12-10T04:18:32+05:30] Launcher started (CallerPID=10116, SessionId=1, User=DELL\kotam, Minimized=False).
  [2026-12-10T04:18:33+05:30] Current Windows desktop: 'Default'.
  [2026-12-10T04:18:35+05:30] Launching new VISION instance in interactive desktop 'Default' (WorkingDirectory='E:\V.I.S.I.O.N\apps\desktop', WindowStyle=Normal)...
  [2026-12-10T04:18:35+05:30] VISION launched (PID: 21256).
  [2026-12-10T04:19:16+05:30] Launcher started (CallerPID=22252, SessionId=1, User=DELL\kotam, Minimized=False).
  [2026-12-10T04:19:22+05:30] Current Windows desktop: 'Default'.
  [2026-12-10T04:19:32+05:30] Found VISION Electron candidate PID=21256 ParentPID=10116 Session=1 Owner=DELL\kotam ChromeHwndCount=2
  [2026-12-10T04:19:33+05:30] Existing interactive VISION instance found (PID: 21256). Triggering second-instance activation...
  ```
  - `LastTaskResult = 0` (`ERROR_SUCCESS`).

## 3. Exact Changes Made

- [scripts/launch-vision-user-session.ps1](file:///e:/V.I.S.I.O.N/scripts/launch-vision-user-session.ps1):
  - Added immediate startup logging (`CallerPID`, `SessionId`, `User`, `Minimized`) at script entry.
  - Added `LauncherWinHelper` (`EnumWindows` + `GetClassName` + `GetThreadDesktop`) to inspect `WinSta0\Default` windows for candidate processes.
  - Filtered candidates strictly by `ExecutablePath` / `CommandLine` matching `E:\V.I.S.I.O.N`, excluding `--type=` child processes and unrelated Electron apps (such as `E:\New folder (5)\jarvis\desktop`).
  - Only treats an existing Electron process as an interactive VISION instance if `ChromeHwndCount > 0` on `Default` desktop, and activates it via Electron's `second-instance` lock (`Start-Process` with `-WindowStyle Normal`) instead of silently exiting.
  - Launches new instances with explicit `-WindowStyle Normal` (unless `-Minimized`).

## 4. Build & Typecheck Results

- `npm --workspace=apps/desktop run typecheck`: **Passed** (exit code 0, verified prior to launcher update; no TypeScript files modified in this turn).
- `npm --workspace=apps/desktop run build`: **Passed** (exit code 0).

## 5. Interactive Desktop Verification & Remaining Limitations

- **Verified via Task Scheduler (`SessionId = 1`, `Desktop = Default`)**:
  - `VISION-Desktop-Launcher` executed in `SessionId = 1`, `Desktop = 'Default'`, with `LastTaskResult = 0`.
  - VISION Electron main process (`PID 21256`) launched in `SessionId = 1` with GPU (`15100`), NetworkService (`10840`), Renderer (`18812`), and API (`12448`).
  - Second run of `VISION-Desktop-Launcher` detected `PID 21256` with `ChromeHwndCount = 2` on `Default` desktop and triggered `second-instance` activation without creating a duplicate window.
- **Remaining Limitation**:
  - Because Antigravity's command tool runs in an isolated `WinSta0\exebox-*` desktop (Session 2), it cannot visually capture or directly read `WinSta0\Default` (Session 1) pixels on your monitor. Please check your desktop/taskbar now for the activated **VISION** window (`PID 21256`).
