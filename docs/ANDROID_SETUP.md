# Android Companion Setup

## Requirements
- Android Studio or Android SDK (API 34+)
- Android device or emulator on the same local network as the Windows host

## Pairing Steps
1. Start the VISION backend on Windows (`services/api` listening on port `3927`).
   - To allow LAN connections from your phone, set `HOST=0.0.0.0` in `.env` and allow port `3927` in Windows Firewall for your private network.
2. Open the VISION Desktop app -> **Settings** -> view the **6-digit Pairing Code**.
3. Open `apps/android` in Android Studio and run on your device, or build via Gradle:
   ```powershell
   cd apps\android
   .\gradlew assembleDebug
   ```
4. Enter your Windows PC's LAN URL (e.g. `http://192.168.1.100:3927`) and the 6-digit pairing code.
5. The Android app exchanges the code for a SHA-256-hashed Bearer token stored locally and connects to `/ws?token=...`.
