# VISION Voice Pronunciation Report

## 1. TTS Engine & SSML Findings

- **Active Voice Service**: `services/voice` (`127.0.0.1:3928`)
  - **STT**: `faster-whisper` (`base.en`)
  - **VAD**: `silero-vad`
  - **TTS**: Windows SAPI5 (`sapi-ssml` via `System.Speech.Synthesis.SpeechSynthesizer`, with `pyttsx3` fallback) and `piper-tts` support when `.onnx` models are present in `services/voice/models/piper`.
- **SSML & Phoneme Testing**:
  - `.NET System.Speech.Synthesis.SpeechSynthesizer` supports W3C SSML `<phoneme alphabet="ipa" ph="...">` via `SpeakSsml()`, while `x-microsoft-ups` produced empty audio in `.NET System.Speech`.
  - Updating `wall-e` `spokenText` from `"Wally"` to `"Wall-ee"` in [config/pronunciation.json](file:///e:/V.I.S.I.O.N/config/pronunciation.json) and testing `E.D.I.T.H.` in natural sentences confirmed `faster-whisper` transcribes `E.D.I.T.H.` as `"Edith"` (`04-edith-intro.wav`, `06-vision-roster.wav`, `07-cross-mention.wav`).

## 2. Centralized Pronunciation System

- **Single Dictionary**: [config/pronunciation.json](file:///e:/V.I.S.I.O.N/config/pronunciation.json)
  - `vision` → `VIZH-un` (`spokenText: "Vision"`, `ipa: "ˈvɪʒən"`)
  - `jarvis` → `JAR-vis` (`spokenText: "Jarvis"`, `ipa: "ˈdʒɑːrvɪs"`)
  - `friday` → `FRY-day` (`spokenText: "Friday"`, `ipa: "ˈfraɪdeɪ"`)
  - `edith` → `EE-dith` (`spokenText: "Edith"`, `ipa: "ˈiːdɪθ"`)
  - `wall-e` → `WALL-ee` (`spokenText: "Wall-ee"`, `ipa: "ˈwɔːli"`)
- **TypeScript**: [packages/voice-adapters/src/pronunciation.ts](file:///e:/V.I.S.I.O.N/packages/voice-adapters/src/pronunciation.ts) (`normalizeForSpeech()`) applied in [http-client.ts](file:///e:/V.I.S.I.O.N/packages/voice-adapters/src/http-client.ts).
- **Python**: [services/voice/pronunciation.py](file:///e:/V.I.S.I.O.N/services/voice/pronunciation.py) (`normalize_for_speech()`, `build_ssml_for_speech()`) applied in [services/voice/adapters.py](file:///e:/V.I.S.I.O.N/services/voice/adapters.py).
- **UI & Ordinary-Word Preservation**: Displayed names (`V.I.S.I.O.N.`, `J.A.R.V.I.S.`, `F.R.I.D.A.Y.`, `E.D.I.T.H.`, `W.A.L.L-E.`) and ordinary words (`"computer vision"`, `"Friday meeting"`) remain unchanged.

## 3. Regression WAV Samples & ASR Validation (`faster-whisper` `base.en`)

Generated via `TtsEngine.synthesize()` (`sapi-ssml`) and saved to `E:\V.I.S.I.O.N\data\pronunciation-samples\`:

| Sample File | Input Text | Size (bytes) | `faster-whisper` ASR Output |
|---|---|---|---|
| `01-vision-intro.wav` | `"Hello, I am V.I.S.I.O.N., your central intelligence."` | 187,200 | `"Hello, I am Vision, your central intelligence."` |
| `02-jarvis-intro.wav` | `"I am J.A.R.V.I.S., your security specialist."` | 160,744 | `"I am Jarvis, your security specialist."` |
| `03-friday-intro.wav` | `"Hey there, I am F.R.I.D.A.Y., ready to help."` | 169,572 | `"Hey there, I am Friday, ready to help."` |
| `04-edith-intro.wav` | `"I am E.D.I.T.H., your recreational strategist for games and puzzles."` | 213,872 | `"I am Edith, your recreational strategist for games and puzzles."` |
| `05-walle-intro.wav` | `"Hi! I am W.A.L.L-E., curious to explore with you."` | 206,390 | `"Hi. I am Wally. Curious to explore with you."` |
| `06-vision-roster.wav` | `"V.I.S.I.O.N. coordinates J.A.R.V.I.S., F.R.I.D.A.Y., E.D.I.T.H., and W.A.L.L-E."` | 189,628 | `"Vision coordinates Jarvis, Friday, Edith, and Walling."` |
| `07-cross-mention.wav` | `"J.A.R.V.I.S. and F.R.I.D.A.Y. reviewed the design with E.D.I.T.H. and W.A.L.L-E."` | 169,336 | `"Jarvis and Friday reviewed the design with Edith and Walling."` |
| `08-ordinary-words.wav` | `"We use computer vision during our Friday meeting."` | 151,924 | `"We use computer vision during our Friday meeting."` |

## 4. Build & Automated Tests

- `npm run build` (`tsc -b tsconfig.json`): **Passed** (exit code 0).
- `npm test`: **17 / 17 Passed, 0 Failed**.

## 5. Validation Distinction & Remaining Limitations

- **ASR Validation vs. Human Listening**: Automated `faster-whisper` (`base.en`) transcription is an ASR approximation, not human listening. Human audio listening is unavailable in this automated execution environment. All 8 WAV samples are preserved in `E:\V.I.S.I.O.N\data\pronunciation-samples\` for direct manual listening or playback in Windows/VISION.
- **SAPI5 Roster Phoneme**: In `06-vision-roster.wav` and `07-cross-mention.wav`, `faster-whisper` transcribed `E.D.I.T.H.` accurately as `"Edith"` and `W.A.L.L-E.` as `"Walling"` under `<phoneme alphabet="ipa" ph="ˈwɔːli">` (whereas plain `"Wall-ee"` without the IPA tag transcribed as `"Wal-E."`).
