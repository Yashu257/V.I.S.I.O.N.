import io
import os
import subprocess
import sys
import tempfile
import wave
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import threading
from typing import Any, Dict, List, Optional

import numpy as np

from pronunciation import build_ssml_for_speech, normalize_for_speech
from voice_profiles import get_voice_profile


@dataclass
class VadResult:
    speech: bool
    probability: float
    provider: str


@dataclass
class SttResult:
    text: str
    language: Optional[str]
    confidence: Optional[float]
    provider: str


@dataclass
class TtsResult:
    audio_wav: bytes
    provider: str
    voice_used: str = "default"
    voice_id_used: str = "default"
    fallback_used: bool = False
    fallback_reason: Optional[str] = None
    pronunciation_applied: bool = False


class VadEngine:
    """Voice Activity Detection engine using Silero VAD with RMS energy fallback."""

    def __init__(self, threshold: float = 0.5) -> None:
        self.threshold = threshold
        self.provider = "energy-fallback"
        self.ready = True
        self.detail = "Using RMS energy VAD (install silero-vad + torch for neural VAD)"
        self._model = None

        try:
            from silero_vad import load_silero_vad  # type: ignore

            self._model = load_silero_vad()
            self.provider = "silero"
            self.detail = "Silero VAD loaded"
        except Exception as exc:
            self.detail = f"Energy VAD fallback active ({exc})"

    def detect(self, pcm16_bytes: bytes, sample_rate: int = 16000) -> VadResult:
        if len(pcm16_bytes) < 64:
            return VadResult(speech=False, probability=0.0, provider=self.provider)

        samples = np.frombuffer(pcm16_bytes, dtype=np.int16).astype(np.float32) / 32768.0
        if self._model is not None and sample_rate in (8000, 16000):
            try:
                import torch  # type: ignore

                tensor = torch.from_numpy(samples)
                prob = float(self._model(tensor, sample_rate).item())
                return VadResult(
                    speech=prob >= self.threshold,
                    probability=round(prob, 4),
                    provider="silero",
                )
            except Exception:
                pass

        rms = float(np.sqrt(np.mean(np.square(samples))))
        # Map RMS (~0.005 silence .. 0.08 speech) to [0, 1]
        prob = min(1.0, max(0.0, rms / 0.03))
        return VadResult(
            speech=prob >= self.threshold,
            probability=round(prob, 4),
            provider=self.provider,
        )


class SttEngine:
    """Speech-to-Text engine backed by faster-whisper."""

    def __init__(self, model_size: str = "base.en") -> None:
        self.model_size = model_size
        self.provider = "faster-whisper"
        self.ready = False
        self.detail = "Not initialized"
        self._model = None

        try:
            from faster_whisper import WhisperModel  # type: ignore

            self._model = WhisperModel(model_size, device="cpu", compute_type="int8")
            self.ready = True
            self.detail = f"faster-whisper ({model_size}) ready"
        except Exception as exc:
            self.ready = False
            self.detail = f"faster-whisper unavailable: {exc}"

    def transcribe(self, audio_bytes: bytes, sample_rate: int = 16000) -> SttResult:
        if not self.ready or self._model is None:
            raise RuntimeError(
                f"STT engine not ready: {self.detail}. "
                "Install faster-whisper in services/voice/.venv."
            )

        # Accept either WAV (starts with RIFF) or raw PCM16 mono
        if audio_bytes[:4] == b"RIFF":
            with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
                frames = wf.readframes(wf.getnframes())
                audio_np = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        else:
            audio_np = np.frombuffer(audio_bytes, dtype=np.int16).astype(np.float32) / 32768.0

        if len(audio_np) == 0:
            return SttResult(text="", language="en", confidence=0.0, provider=self.provider)

        segments, info = self._model.transcribe(audio_np, beam_size=1, vad_filter=True)
        text = " ".join(seg.text.strip() for seg in segments).strip()
        return SttResult(
            text=text,
            language=getattr(info, "language", "en"),
            confidence=getattr(info, "language_probability", None),
            provider=self.provider,
        )


class TtsEngine:
    """Text-to-Speech engine supporting WinRT OneCore SSML, Piper neural voices, and SAPI5 fallback."""

    def __init__(self, piper_models_dir: str = "./models/piper") -> None:
        self.piper_models_dir = piper_models_dir
        self.provider = "none"
        self.ready = False
        self.detail = "No TTS backend detected"
        self._piper_available = False
        self._sapi_available = False
        self.installed_voices: List[Dict[str, str]] = []
        self._diag_lock = threading.Lock()
        self._diagnostics: deque = deque(maxlen=50)
        self._winrt_lock = threading.Lock()
        self._winrt_proc: Optional[subprocess.Popen] = None

        try:
            import piper  # noqa: F401

            self._piper_available = True
        except Exception:
            self._piper_available = False

        try:
            import pyttsx3  # noqa: F401

            self._sapi_available = True
        except Exception:
            self._sapi_available = False

        if sys.platform == "win32":
            self.installed_voices = self._enumerate_winrt_voices()

        if self._piper_available and os.path.isdir(self.piper_models_dir):
            self.provider = "piper"
            self.ready = True
            self.detail = "Piper TTS ready"
        elif self.installed_voices:
            self.provider = "winrt-ssml"
            self.ready = True
            self.detail = f"Windows WinRT SpeechSynthesizer ready ({len(self.installed_voices)} voices)"
        elif self._sapi_available:
            self.provider = "sapi"
            self.ready = True
            self.detail = "Windows SAPI5 TTS ready (pyttsx3)"
        elif self._piper_available:
            self.provider = "piper"
            self.ready = False
            self.detail = f"Piper installed; place .onnx voice models in {self.piper_models_dir}"

    def _ensure_winrt_worker(self) -> subprocess.Popen:
        if self._winrt_proc is not None and self._winrt_proc.poll() is None:
            return self._winrt_proc

        worker_script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "winrt_worker.ps1")
        proc = subprocess.Popen(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", worker_script],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            creationflags=0x08000000,
        )
        assert proc.stdout is not None
        ready_line = proc.stdout.readline().strip()
        if not ready_line:
            err_msg = proc.stderr.read() if proc.stderr else "WinRT worker exited without ready line"
            proc.kill()
            raise RuntimeError(err_msg)
        info = json.loads(ready_line)
        if isinstance(info.get("voices"), list):
            self.installed_voices = info["voices"]
        self._winrt_proc = proc
        return proc

    def _enumerate_winrt_voices(self) -> List[Dict[str, str]]:
        try:
            with self._winrt_lock:
                self._ensure_winrt_worker()
            return self.installed_voices
        except Exception:
            return []

    def _record_diag(self, entry: Dict[str, Any]) -> None:
        with self._diag_lock:
            self._diagnostics.append(entry)

    def get_diagnostics(self) -> Dict[str, Any]:
        with self._diag_lock:
            recent = list(self._diagnostics)
        return {
            "provider": self.provider,
            "installedVoices": self.installed_voices,
            "recentSynthesis": recent,
        }

    def _resolve_winrt_voice(
        self,
        requested_voice_id: str,
        fallback_voice_id: str,
        gender: str,
    ) -> tuple[Optional[Dict[str, str]], bool, Optional[str]]:
        if not self.installed_voices:
            return None, True, "No WinRT voices enumerated"

        for v in self.installed_voices:
            if v["id"] == requested_voice_id or v["displayName"] == requested_voice_id:
                return v, False, None

        reason = f"Requested voice '{requested_voice_id}' is not installed"
        for v in self.installed_voices:
            if v["id"] == fallback_voice_id or v["displayName"] == fallback_voice_id:
                return v, True, reason

        target_gender = "Female" if gender.lower() == "female" else "Male"
        for v in self.installed_voices:
            if v["gender"].lower() == target_gender.lower():
                return v, True, f"{reason}; selected gender-matched voice '{v['displayName']}'"

        first = self.installed_voices[0]
        return first, True, f"{reason}; selected default installed voice '{first['displayName']}'"

    def synthesize(
        self,
        text: str,
        voice_id: str = "en_US-ryan-medium",
        rate: float = 1.0,
        volume: float = 1.0,
        provider_preference: str = "piper",
        assistant_id: Optional[str] = None,
        request_id: Optional[str] = None,
    ) -> TtsResult:
        cleaned = text.strip()
        if not cleaned:
            raise ValueError("Cannot synthesize empty text")

        profile = get_voice_profile(assistant_id) if assistant_id else None
        requested_voice = (profile["voiceId"] if profile else voice_id) or "Microsoft David"
        fallback_voice = (profile["fallbackVoiceId"] if profile else "Microsoft David Desktop")
        target_rate = float(profile["speakingRate"]) if profile else rate
        target_pitch = str(profile["pitch"]) if profile else "0%"
        target_lang = str(profile["language"]) if profile else "en-US"
        target_gender = str(profile["gender"]) if profile else "male"

        if provider_preference == "piper" and self._piper_available:
            model_path = os.path.join(self.piper_models_dir, f"{voice_id}.onnx")
            if os.path.isfile(model_path):
                from piper.voice import PiperVoice  # type: ignore

                spoken = normalize_for_speech(cleaned)
                voice = PiperVoice.load(model_path)
                buf = io.BytesIO()
                with wave.open(buf, "wb") as wav_file:
                    voice.synthesize(spoken, wav_file)
                self._record_diag(
                    {
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "requestId": request_id,
                        "requestedAssistantId": assistant_id,
                        "respondingAssistantId": assistant_id,
                        "requestedVoiceId": voice_id,
                        "actualVoiceId": voice_id,
                        "actualVoiceName": voice_id,
                        "adapter": "piper",
                        "language": target_lang,
                        "speakingRate": target_rate,
                        "pitch": target_pitch,
                        "pronunciationApplied": spoken != cleaned,
                        "fallbackUsed": False,
                        "fallbackReason": None,
                        "success": True,
                    }
                )
                return TtsResult(
                    audio_wav=buf.getvalue(),
                    provider="piper",
                    voice_used=voice_id,
                    voice_id_used=voice_id,
                    pronunciation_applied=(spoken != cleaned),
                )

        if sys.platform == "win32":
            ssml, pron_applied = build_ssml_for_speech(
                cleaned,
                rate=target_rate,
                pitch=target_pitch,
                lang=target_lang,
            )
            chosen_voice, fallback_used, fallback_reason = self._resolve_winrt_voice(
                requested_voice,
                fallback_voice,
                target_gender,
            )
            target_id_for_ps = chosen_voice["id"] if chosen_voice else requested_voice
            target_name_for_ps = chosen_voice["displayName"] if chosen_voice else requested_voice

            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_wav:
                wav_path = tmp_wav.name
            with tempfile.NamedTemporaryFile(suffix=".xml", mode="w", encoding="utf-8", delete=False) as tmp_ssml:
                tmp_ssml.write(ssml)
                ssml_path = tmp_ssml.name
            try:
                with self._winrt_lock:
                    proc = self._ensure_winrt_worker()
                    assert proc.stdin is not None and proc.stdout is not None
                    req_line = json.dumps(
                        {
                            "voiceId": target_id_for_ps,
                            "voiceName": target_name_for_ps,
                            "ssmlPath": ssml_path,
                            "wavPath": wav_path,
                        }
                    )
                    proc.stdin.write(req_line + "\n")
                    proc.stdin.flush()
                    resp_line = proc.stdout.readline().strip()
                if not resp_line:
                    raise RuntimeError("WinRT worker returned empty response")
                resp = json.loads(resp_line)
                if not resp.get("ok"):
                    raise RuntimeError(resp.get("error", "WinRT worker synthesis error"))

                with open(wav_path, "rb") as f:
                    data = f.read()
                if data:
                    used_name = resp.get("voiceName") or target_name_for_ps
                    used_id = resp.get("voiceId") or target_id_for_ps
                    self._record_diag(
                        {
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                            "requestId": request_id,
                            "requestedAssistantId": assistant_id,
                            "respondingAssistantId": assistant_id,
                            "requestedVoiceId": requested_voice,
                            "actualVoiceId": used_id,
                            "actualVoiceName": used_name,
                            "adapter": "winrt-ssml",
                            "language": chosen_voice["language"] if chosen_voice else target_lang,
                            "speakingRate": target_rate,
                            "pitch": target_pitch,
                            "pronunciationApplied": pron_applied,
                            "fallbackUsed": fallback_used,
                            "fallbackReason": fallback_reason,
                            "success": True,
                        }
                    )
                    return TtsResult(
                        audio_wav=data,
                        provider="winrt-ssml",
                        voice_used=used_name,
                        voice_id_used=used_id,
                        fallback_used=fallback_used,
                        fallback_reason=fallback_reason,
                        pronunciation_applied=pron_applied,
                    )
            except Exception as winrt_err:
                fallback_used = True
                fallback_reason = f"WinRT synthesis error: {winrt_err}"
            finally:
                for p in (wav_path, ssml_path):
                    if os.path.exists(p):
                        os.remove(p)

            # Secondary fallback to System.Speech SAPI5 Desktop
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_wav2:
                wav_path2 = tmp_wav2.name
            with tempfile.NamedTemporaryFile(suffix=".xml", mode="w", encoding="utf-8", delete=False) as tmp_ssml2:
                tmp_ssml2.write(ssml)
                ssml_path2 = tmp_ssml2.name
            try:
                vol = max(10, min(100, int(round(volume * 100))))
                sapi_target = "Microsoft Zira Desktop" if target_gender.lower() == "female" else "Microsoft David Desktop"
                ps_sapi = (
                    "Add-Type -AssemblyName System.Speech; "
                    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                    f"try {{ $s.SelectVoice('{sapi_target}') }} catch {{}}; "
                    f"$s.Volume = {vol}; "
                    f"$s.SetOutputToWaveFile('{wav_path2}'); "
                    f"$ssml = [System.IO.File]::ReadAllText('{ssml_path2}', [System.Text.Encoding]::UTF8); "
                    "$s.SpeakSsml($ssml); "
                    "$s.SetOutputToNull(); Write-Output ($s.Voice.Name + '|' + $s.Voice.Id); $s.Dispose();"
                )
                proc2 = subprocess.run(
                    ["powershell.exe", "-NoProfile", "-Command", ps_sapi],
                    check=True,
                    capture_output=True,
                    text=True,
                    timeout=15,
                    creationflags=0x08000000,
                )
                with open(wav_path2, "rb") as f:
                    data2 = f.read()
                if data2:
                    out2 = proc2.stdout.strip().splitlines()[-1] if proc2.stdout.strip() else ""
                    p2 = out2.split("|", 1)
                    used2 = p2[0] if p2 and p2[0] else sapi_target
                    used_id2 = p2[1] if len(p2) > 1 and p2[1] else sapi_target
                    self._record_diag(
                        {
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                            "requestId": request_id,
                            "requestedAssistantId": assistant_id,
                            "respondingAssistantId": assistant_id,
                            "requestedVoiceId": requested_voice,
                            "actualVoiceId": used_id2,
                            "actualVoiceName": used2,
                            "adapter": "sapi-ssml",
                            "language": target_lang,
                            "speakingRate": target_rate,
                            "pitch": target_pitch,
                            "pronunciationApplied": pron_applied,
                            "fallbackUsed": True,
                            "fallbackReason": fallback_reason or "Used SAPI5 Desktop fallback",
                            "success": True,
                        }
                    )
                    return TtsResult(
                        audio_wav=data2,
                        provider="sapi-ssml",
                        voice_used=used2,
                        voice_id_used=used_id2,
                        fallback_used=True,
                        fallback_reason=fallback_reason or "Used SAPI5 Desktop fallback",
                        pronunciation_applied=pron_applied,
                    )
            except Exception:
                pass
            finally:
                for p in (wav_path2, ssml_path2):
                    if os.path.exists(p):
                        os.remove(p)

        if self._sapi_available:
            import pyttsx3  # type: ignore

            spoken = normalize_for_speech(cleaned)
            engine = pyttsx3.init()
            base_rate = 185
            engine.setProperty("rate", int(base_rate * max(0.6, min(1.6, rate))))
            engine.setProperty("volume", max(0.1, min(1.0, volume)))

            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
                tmp_path = tmp.name
            try:
                engine.save_to_file(spoken, tmp_path)
                engine.runAndWait()
                with open(tmp_path, "rb") as f:
                    data = f.read()
                return TtsResult(audio_wav=data, provider="sapi")
            finally:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)

        raise RuntimeError(f"TTS unavailable: {self.detail}")
