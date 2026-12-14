import base64
import json
import os
from typing import Optional

from fastapi import FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from adapters import SttEngine, TtsEngine, VadEngine

app = FastAPI(title="VISION Voice Service", version="0.1.0")

STT_MODEL = os.getenv("STT_MODEL", "base.en")
PIPER_MODELS_DIR = os.getenv("PIPER_MODELS_DIR", "./models/piper")
VAD_THRESHOLD = float(os.getenv("VAD_THRESHOLD", "0.5"))

vad_engine = VadEngine(threshold=VAD_THRESHOLD)
stt_engine = SttEngine(model_size=STT_MODEL)
tts_engine = TtsEngine(piper_models_dir=PIPER_MODELS_DIR)


class TtsRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    voice_id: str = "en_US-ryan-medium"
    rate: float = 1.0
    pitch: float = 1.0
    volume: float = 1.0
    provider_preference: str = "piper"
    assistant_id: Optional[str] = None
    request_id: Optional[str] = None


@app.get("/health")
def health():
    return {
        "available": stt_engine.ready or tts_engine.ready or vad_engine.ready,
        "stt": {"provider": stt_engine.provider, "ready": stt_engine.ready, "detail": stt_engine.detail},
        "tts": {
            "provider": tts_engine.provider,
            "ready": tts_engine.ready,
            "detail": tts_engine.detail,
            "installedVoicesCount": len(tts_engine.installed_voices),
        },
        "vad": {"provider": vad_engine.provider, "ready": vad_engine.ready, "detail": vad_engine.detail},
    }


@app.get("/diagnostics/voice")
def voice_diagnostics():
    return tts_engine.get_diagnostics()


@app.post("/vad")
async def detect_vad(request: Request, sample_rate: int = 16000):
    body = await request.body()
    result = vad_engine.detect(body, sample_rate=sample_rate)
    return {"speech": result.speech, "probability": result.probability, "provider": result.provider}


@app.post("/stt")
async def speech_to_text(request: Request, sample_rate: int = 16000):
    body = await request.body()
    if not body:
        raise HTTPException(status_code=400, detail="Empty audio payload")
    try:
        result = stt_engine.transcribe(body, sample_rate=sample_rate)
        return {
            "text": result.text,
            "language": result.language,
            "confidence": result.confidence,
            "provider": result.provider,
        }
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/tts")
def text_to_speech(payload: TtsRequest):
    try:
        result = tts_engine.synthesize(
            text=payload.text,
            voice_id=payload.voice_id,
            rate=payload.rate,
            volume=payload.volume,
            provider_preference=payload.provider_preference,
            assistant_id=payload.assistant_id,
            request_id=payload.request_id,
        )
        return Response(
            content=result.audio_wav,
            media_type="audio/wav",
            headers={
                "X-TTS-Provider": result.provider,
                "X-TTS-Voice": result.voice_used,
                "X-TTS-Voice-Id": result.voice_id_used,
                "X-TTS-Fallback": "true" if result.fallback_used else "false",
            },
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.websocket("/ws/voice")
async def voice_websocket(ws: WebSocket):
    await ws.accept()
    pcm_buffer = bytearray()
    speech_active = False

    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            msg_type = msg.get("type")

            if msg_type == "audio_chunk":
                chunk_bytes = base64.b64decode(msg.get("audioBase64", ""))
                sample_rate = int(msg.get("sampleRate", 16000))
                vad = vad_engine.detect(chunk_bytes, sample_rate=sample_rate)

                if vad.speech:
                    if not speech_active:
                        speech_active = True
                        await ws.send_json({"type": "vad.speech_start", "probability": vad.probability})
                    pcm_buffer.extend(chunk_bytes)
                elif speech_active:
                    pcm_buffer.extend(chunk_bytes)

            elif msg_type == "speech_end":
                speech_active = False
                audio_data = bytes(pcm_buffer)
                pcm_buffer.clear()
                if audio_data:
                    try:
                        stt = stt_engine.transcribe(audio_data, sample_rate=int(msg.get("sampleRate", 16000)))
                        await ws.send_json({"type": "stt.result", "text": stt.text, "isFinal": True})
                    except RuntimeError as exc:
                        await ws.send_json({"type": "error", "error": str(exc)})

            elif msg_type == "interrupt":
                speech_active = False
                pcm_buffer.clear()
                await ws.send_json({"type": "interrupted"})

    except WebSocketDisconnect:
        pcm_buffer.clear()
