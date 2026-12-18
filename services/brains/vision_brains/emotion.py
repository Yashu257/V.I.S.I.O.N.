"""Emotion understanding - FRIDAY's social sense (shared like all cores).

Reads Karna's words and senses mood: joy, sadness, anger, fear/stress,
tiredness, love, surprise, neutral. Lexicon-based with intensifiers and
negation - instant, offline, no keys, fully transparent. Returns the
dominant emotion, all scores, and a response-style hint so the
assistant answers the feeling, not only the words.
"""
import re

LEXICON = {
    "joy": "happy great awesome amazing wonderful fantastic glad excited "
           "love it brilliant perfect yay fun enjoy delighted proud "
           "superb excellent cool nice good best win won success".split(),
    "sadness": "sad unhappy depressed crying tears lonely alone hurt "
               "painful miserable gloomy heartbroken miss missing lost "
               "fail failed failure hopeless down bad worst".split(),
    "anger": "angry furious annoyed irritated frustrated hate stupid "
             "idiot useless damn hell shut angry mad rage unfair "
             "cheated betrayed".split(),
    "stress": "stressed stress nervous anxious anxiety worried worry "
               "panic pressure deadline exam tomorrow fear afraid scared "
               "tension tense overwhelmed burden".split(),
    "tired": "tired exhausted sleepy drained fatigue weak bored boring "
             "lazy no energy sleep rest headache sick fever".split(),
    "love": "love dear darling sweetheart beautiful lovely adore care "
            "caring grateful thank thanks thankful blessed".split(),
    "surprise": "wow surprised shocking unbelievable unexpected suddenly "
                "really seriously omg incredible astonishing".split(),
}
INTENSIFIERS = {"very": 1.6, "so": 1.4, "really": 1.5, "extremely": 2.0,
                "too": 1.3, "super": 1.6, "totally": 1.5}
NEGATIONS = {"not", "no", "never", "don't", "dont", "can't", "cant",
             "isn't", "isnt", "won't", "wont"}

STYLE_HINT = {
    "joy": "Karna sounds happy - match his energy, celebrate with him.",
    "sadness": "Karna sounds low - be gentle, warm, supportive; do not "
               "rush to fix, first acknowledge.",
    "anger": "Karna sounds frustrated - stay calm, acknowledge first, "
             "then help solve the cause.",
    "stress": "Karna sounds stressed - reassure, break things into one "
              "small next step, keep it light.",
    "tired": "Karna sounds tired - keep replies short and easy, suggest "
             "rest when fitting.",
    "love": "Karna sounds warm/grateful - respond with warmth.",
    "surprise": "Karna sounds surprised - share the wonder, explain "
                "clearly.",
    "neutral": "",
}


def sense_emotion(text):
    """Return {emotion, confidence, scores, style_hint}."""
    words = re.findall(r"[a-z']+", text.lower())
    scores = {e: 0.0 for e in LEXICON}
    word_to_emotion = {}
    for emotion, ws in LEXICON.items():
        for w in ws:
            word_to_emotion.setdefault(w, []).append(emotion)
    for i, w in enumerate(words):
        if w not in word_to_emotion:
            continue
        weight = 1.0
        if i > 0 and words[i - 1] in INTENSIFIERS:
            weight *= INTENSIFIERS[words[i - 1]]
        negated = any(words[j] in NEGATIONS
                      for j in range(max(0, i - 3), i))
        for emotion in word_to_emotion[w]:
            scores[emotion] += -weight if negated else weight
    best = max(scores, key=scores.get)
    total = sum(v for v in scores.values() if v > 0)
    if total == 0 or scores[best] <= 0:
        return {"emotion": "neutral", "confidence": 0.5,
                "scores": scores, "style_hint": ""}
    confidence = round(min(0.95, 0.45 + 0.5 * scores[best] / total), 2)
    return {"emotion": best, "confidence": confidence,
            "scores": {k: round(v, 2) for k, v in scores.items()},
            "style_hint": STYLE_HINT[best]}
