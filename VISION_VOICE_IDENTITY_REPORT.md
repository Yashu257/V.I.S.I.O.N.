# VISION Live TTS Voice Switching & Pronunciation Report

## 1. Root Cause of Original Failure

1. **Stale Live Processes (`3927` & `3928`)**: Live inspection revealed `services/api` (`PID 23392`) and `services/voice` (`PID 24952`) had been running since `05:01:25`—before the voice-profile and SSML pronunciation changes. Live `/tts` requests were hitting the old `pyttsx3` (`X-TTS-Provider: sapi`) code with no `X-TTS-Voice` selection, causing all five assistants to speak with the single default `Microsoft David Desktop` voice.
2. **Per-Request `powershell.exe` Cold-Start Timeout**: Spawning a fresh `powershell.exe` on every TTS request took ~10–15 seconds per call and timed out under rapid switching or multi-sentence streaming (`Test B` / `Test D`).
   - **Fix**: Replaced per-request subprocess spawning with a persistent, lock-serialized WinRT worker ([services/voice/winrt_worker.ps1](file:///e:/V.I.S.I.O.N/services/voice/winrt_worker.ps1)) inside `TtsEngine` ([services/voice/adapters.py](file:///e:/V.I.S.I.O.N/services/voice/adapters.py)), reducing synthesis latency to ~100ms per chunk.
3. **Double-Normalization Guard**: Removed pre-normalization in TypeScript `HttpVoiceClient.synthesize()` ([http-client.ts](file:///e:/V.I.S.I.O.N/packages/voice-adapters/src/http-client.ts)) so `services/voice` receives the raw assistant display names and performs engine-specific pronunciation transformation **exactly once**.

## 2. Actual Live TTS Adapter

- **Live Adapter**: `winrt-ssml` (`Windows.Media.SpeechSynthesis.SpeechSynthesizer` via persistent `winrt_worker.ps1`), with secondary fallback to `sapi-ssml` (`System.Speech`) and `piper` support when `.onnx` models are present.
- **Health Verified**: `GET http://127.0.0.1:3928/health` reports `provider: "winrt-ssml"`, `ready: true`, `installedVoicesCount: 5`.

## 3. Installed Voice IDs & Metadata (Enumerated at Startup)

| Display Name | Language | Gender | Installed Voice ID |
|---|---|---|---|
| `Microsoft David` | `en-US` | Male | `HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens\MSTTS_V110_enUS_DavidM` |
| `Microsoft Mark` | `en-US` | Male | `HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens\MSTTS_V110_enUS_MarkM` |
| `Microsoft Ravi` | `en-IN` | Male | `HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens\MSTTS_V110_enIN_RaviM` |
| `Microsoft Zira` | `en-US` | Female | `HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens\MSTTS_V110_enUS_ZiraM` |
| `Microsoft Heera` | `en-IN` | Female | `HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens\MSTTS_V110_enIN_HeeraM` |

*(No `en-GB` British English voice is installed on this Windows host; `Microsoft Mark` (`en-US`, Male) is assigned to `J.A.R.V.I.S.`.)*

## 4. Final Assistant-to-Voice Mapping (`config/voice-profiles.json`)

| Assistant | Assigned Voice | Gender | Language | Rate / Pitch | Fallback Voice |
|---|---|---|---|---|---|
| `vision` | `Microsoft David` | Male | `en-US` | `0.94` / `-6%` | `Microsoft David` |
| `jarvis` | `Microsoft Mark` | Male | `en-US` | `0.96` / `-2%` | `Microsoft David` |
| `friday` | `Microsoft Zira` | Female | `en-US` | `1.08` / `+10%` | `Microsoft Zira` |
| `edith` | `Microsoft Heera` | Female | `en-IN` | `0.90` / `-10%` | `Microsoft Zira` |
| `wall-e` | `Microsoft Ravi` | Male | `en-IN` | `0.96` / `+6%` | `Microsoft David` |

## 5. Exact Assistant ID Propagation Path & Policy

1. Desktop UI (`App.tsx`) tracks `selectedId` (`vision`, `jarvis`, `friday`, `edith`, `wall-e`) and sends `assistantId` in WebSocket `chat.send`.
2. `services/api/src/app.ts` resolves the active `AssistantProfile` and passes `parsed.data.assistantId` + `event.requestId` to `voiceClient.synthesize(...)` (and `POST /api/v1/voice/tts` passes `assistantId`).
3. **Direct vs. Delegated Policy**:
   - **Direct specialist mode** (`jarvis`, `friday`, `edith`, `wall-e`): `respondingAssistantId` is that specialist, so TTS speaks in that specialist's voice (`Mark`, `Zira`, `Heera`, `Ravi`).
   - **VISION orchestration mode** (`vision`): `VisionOrchestrator` executes selected specialists internally to gather text insights and synthesizes one unified response as `V.I.S.I.O.N.` (`respondingAssistantId: 'vision'`), so the UI speaks the final synthesized response in `V.I.S.I.O.N.`'s voice (`Microsoft David`). Specialists do not speak separately in the UI during a delegated VISION turn.

## 6. Pronunciation Implementation

- Single dictionary in [config/pronunciation.json](file:///e:/V.I.S.I.O.N/config/pronunciation.json) applied once inside `services/voice/pronunciation.py` (`build_ssml_for_speech` / `normalize_for_speech`):
  - `V.I.S.I.O.N.` → `Vision` (IPA `ˈvɪʒən`)
  - `J.A.R.V.I.S.` → `Jarvis` (IPA `ˈdʒɑːrvɪs`)
  - `F.R.I.D.A.Y.` → `Friday` (IPA `ˈfraɪdeɪ`)
  - `E.D.I.T.H.` → `Edith` (IPA `ˈiːdɪθ`)
  - `W.A.L.L-E.` → `Wall-ee` (plain spoken respelling, avoiding `Voli` mispronunciation)
- UI display text and ordinary words (`"computer vision"`, `"Friday meeting"`) remain untouched.

## 7. Live Switching, Delegation & Fallback Test Results

- **Test A & C (Voice Identity & Pronunciation)**: All 5 live `POST /api/v1/voice/tts` calls returned `200`, `provider=winrt-ssml`, `fallback=false` with `Microsoft David`, `Microsoft Mark`, `Microsoft Zira`, `Microsoft Heera`, and `Microsoft Ravi`.
- **Test B (Switching Sequence `VISION -> FRIDAY -> JARVIS -> EDITH -> WALL-E -> VISION`)**: Returned `Microsoft David -> Microsoft Zira -> Microsoft Mark -> Microsoft Heera -> Microsoft Ravi -> Microsoft David` with zero stale voice caching.
- **Test D (Live WebSocket Delegation)**: `"Help me build a secure AI companion."` (`source: 'voice'`) -> `responding=vision`, `specialists=friday,jarvis`, `ttsChunks=14` (`Microsoft David`, `winrt-ssml`, `fallback=false`).
- **Test E (Fallback)**: Requesting `voice_id: "NonExistentVoice_XYZ"` returned `provider=winrt-ssml`, `voice=Microsoft David`, `fallback=true` and recorded the fallback reason in `GET /api/v1/voice/diagnostics`.

## 8. Audio Samples & Listening Page

Saved in `E:\V.I.S.I.O.N\data\voice-identity-samples\`:
- `vision.wav` (`46,238` B)
- `jarvis.wav` (`56,194` B)
- `friday.wav` (`46,414` B)
- `edith.wav` (`62,366` B)
- `walle.wav` (`61,566` B)
- `switching-sequence.wav`
- `pronunciation-roster.wav` (`70,684` B)
- `fallback.wav` (`42,790` B)
- `friday-comparison.wav` (`105,456` B, `3.29s`, `Microsoft Zira` `1.08x` / `+10%`)
- `edith-comparison.wav` (`140,406` B, `4.39s`, `Microsoft Heera` `0.90x` / `-10%`)
- `female-voice-comparison.wav` (`265,018` B, side-by-side FRIDAY → 600ms pause → EDITH)
- Interactive player: [listen.html](file:///e:/V.I.S.I.O.N/data/voice-identity-samples/listen.html)

## 9. Verification Distinction, Female Voice Limitation & Alternatives

- **Installed Female Voice Limitation**: Enumerating all SAPI5 Desktop, OneCore registry, WinRT `AllVoices`, and local Piper models confirmed **only two female voices are installed on this Windows host**: `Microsoft Zira` (`en-US`) and `Microsoft Heera` (`en-IN`). Both belong to the legacy `MSTTS_V110` family, so their base timbres are relatively close.
- **Prosodic Separation Applied**: Adjusted `FRIDAY` (`Microsoft Zira`, `1.08x` rate, `+10%` pitch) for a brighter, brisk conversational delivery, and `EDITH` (`Microsoft Heera`, `0.90x` rate, `-10%` pitch) for a slower, deeper, composed delivery.
- **Best Alternatives (Not Installed — Requires User Approval)**:
  1. **Windows Speech Pack**: Install Windows *English (United Kingdom)* (`Microsoft Hazel` / `Microsoft Susan`) or *English (Australia)* (`Microsoft Catherine`) via Windows Settings → Time & Language → Speech.
  2. **Local Neural Piper Voice**: Place a free neural `.onnx` female voice model (e.g., `en_GB-alba-medium.onnx` or `en_US-lessac-medium.onnx`) into `services/voice/models/piper/` and set `providerPreference: "piper"` for `EDITH` while keeping `Zira` for `FRIDAY`.
- **Programmatic vs. Human Listening Verification**: Live HTTP/WebSocket headers, voice IDs, and WAV comparison files were verified programmatically, but human ear listening is unavailable in this environment; open [listen.html](file:///e:/V.I.S.I.O.N/data/voice-identity-samples/listen.html) to compare `friday-comparison.wav`, `edith-comparison.wav`, and `female-voice-comparison.wav` directly.
- **British Accent (`J.A.R.V.I.S.`)**: No `en-GB` voice is installed on this Windows host; `Microsoft Mark` (`en-US`, Male) is used honestly without pretending it is British.
