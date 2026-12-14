import html
import json
import os
import re
from typing import Any, Dict, List


def _find_dictionary_path() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.abspath(os.path.join(here, "..", "..", "config", "pronunciation.json")),
        os.path.abspath(os.path.join(os.getcwd(), "config", "pronunciation.json")),
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    raise FileNotFoundError("Central pronunciation dictionary not found at config/pronunciation.json")


def load_pronunciation_dictionary() -> List[Dict[str, Any]]:
    with open(_find_dictionary_path(), "r", encoding="utf-8") as f:
        data = json.load(f)
    return data["entries"]


DICTIONARY = load_pronunciation_dictionary()


def normalize_for_speech(text: str) -> str:
    """Replace assistant acronyms/names with natural spoken forms without altering ordinary words."""
    out = text
    for entry in DICTIONARY:
        spoken = entry["spokenText"]
        for pattern in entry["patterns"]:
            out = re.sub(pattern, spoken, out)
    return out


def build_ssml_for_speech(
    text: str,
    rate: float = 1.0,
    pitch: str = "0%",
    lang: str = "en-US",
) -> tuple[str, bool]:
    """Build W3C SSML with IPA phoneme/sub tags; returns (ssml, pronunciation_applied)."""
    out = text
    placeholders: Dict[str, str] = {}
    applied = False
    for idx, entry in enumerate(DICTIONARY):
        token = f"__VISION_PRON_{idx}__"
        ipa = (entry.get("ipa") or "").strip()
        spoken = html.escape(entry["spokenText"])
        if ipa:
            placeholders[token] = f'<phoneme alphabet="ipa" ph="{html.escape(ipa, quote=True)}">{spoken}</phoneme>'
        else:
            placeholders[token] = spoken
        for pattern in entry["patterns"]:
            out, count = re.subn(pattern, token, out)
            if count > 0:
                applied = True

    escaped = html.escape(out)
    for token, tag in placeholders.items():
        escaped = escaped.replace(token, tag)

    pct = max(60, min(160, int(round(rate * 100))))
    safe_pitch = html.escape(pitch or "0%", quote=True)
    safe_lang = html.escape(lang or "en-US", quote=True)
    ssml = (
        f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="{safe_lang}">'
        f'<prosody rate="{pct}%" pitch="{safe_pitch}">{escaped}</prosody>'
        "</speak>"
    )
    return ssml, applied
