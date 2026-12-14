import json
import os
from typing import Any, Dict, Optional


def _find_voice_profiles_path() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.abspath(os.path.join(here, "..", "..", "config", "voice-profiles.json")),
        os.path.abspath(os.path.join(os.getcwd(), "config", "voice-profiles.json")),
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    raise FileNotFoundError("Central voice profiles not found at config/voice-profiles.json")


def load_voice_profiles() -> Dict[str, Dict[str, Any]]:
    with open(_find_voice_profiles_path(), "r", encoding="utf-8") as f:
        data = json.load(f)
    return data["profiles"]


VOICE_PROFILES = load_voice_profiles()


def get_voice_profile(assistant_id: Optional[str]) -> Dict[str, Any]:
    key = (assistant_id or "vision").lower().strip()
    return VOICE_PROFILES.get(key, VOICE_PROFILES["vision"])
