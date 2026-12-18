"""Multilingual support: detect the language Karna used, reply in the same one.

Script-based detection covers the core set reliably with zero dependencies:
Telugu script -> Telugu, Devanagari -> Hindi, Latin -> English (default).
Mixed-language input (e.g. Telugu + English) is detected as 'mixed' and the
assistant is told to mirror Karna's mix.
"""

TELUGU = (0x0C00, 0x0C7F)
DEVANAGARI = (0x0900, 0x097F)


def _count_in(text, lo, hi):
    return sum(1 for ch in text if lo <= ord(ch) <= hi)


def detect_language(text):
    te = _count_in(text, *TELUGU)
    hi = _count_in(text, *DEVANAGARI)
    latin = sum(1 for ch in text if ch.isascii() and ch.isalpha())
    total = te + hi + latin
    if total == 0:
        return "en"
    if te and latin and te / total > 0.15 and latin / total > 0.15:
        return "mixed-te-en"
    if hi and latin and hi / total > 0.15 and latin / total > 0.15:
        return "mixed-hi-en"
    if te:
        return "te"
    if hi:
        return "hi"
    return "en"


LANGUAGE_INSTRUCTION = {
    "en": "Reply in English.",
    "te": "Reply in Telugu.",
    "hi": "Reply in Hindi.",
    "mixed-te-en": "Karna mixed Telugu and English. Mirror his mix naturally.",
    "mixed-hi-en": "Karna mixed Hindi and English. Mirror his mix naturally.",
}


def language_instruction(text):
    return LANGUAGE_INSTRUCTION[detect_language(text)]
