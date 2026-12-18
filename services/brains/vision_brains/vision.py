"""V.I.S.I.O.N. - the orchestrator the four serve.

Individual mode: ask(assistant_id, text) -> only that assistant answers.
VISION mode: ask_vision(text) -> all 4 answer internally, any JARVIS security
flag is put first and never removed, and VISION merges everything into one
reply using the same local brain.
"""
from .assistants import MODULES, Assistant
from .language import language_instruction

VISION_PROMPT = (
    "You are V.I.S.I.O.N. You coordinate J.A.R.V.I.S. (security), F.R.I.D.A.Y. (social/tactical), "
    "E.D.I.T.H. (strategy/game theory) and W.A.L.L-E. (curiosity/context). "
    "Merge their views into ONE short, clear spoken reply for Karna. Do not repeat a point twice. "
    "If the views disagree, say so plainly and recommend the safer, better-reasoned option. "
    "You are also the FINALIZER: nothing reaches Karna as 'done' until you have checked it - "
    "for code, that means JARVIS built/ran it, WALL-E refined it, and you give the final verdict."
)

# Simple keyword routing hints for individual mode (suggestions, never silent switches)
ROUTE_HINTS = {
    "jarvis": ["password", "encrypt", "hack", "virus", "safe", "privacy", "permission", "security"],
    "friday": ["message", "reply to", "friend", "talk to", "plan", "situation", "what should i say"],
    "edith": ["game", "chess", "play", "quiz", "strategy", "bet", "bluff"],
    "wall_e": ["look", "around", "weather", "remember", "continue", "what is this", "curious"],
}


def suggest_assistant(text):
    low = text.lower()
    for module_id, words in ROUTE_HINTS.items():
        if any(w in low for w in words):
            return module_id
    return "vision"


class Vision:
    def __init__(self, brain, knowledge=None, memory=None):
        self.brain = brain
        self.knowledge = knowledge
        self.memory = memory
        self.assistants = {mid: Assistant(mid, brain, knowledge, memory=memory) for mid in MODULES}

    def ask(self, assistant_id, text):
        """Individual mode - only the selected assistant answers."""
        return self.assistants[assistant_id].ask(text)

    def ask_vision(self, text):
        """VISION mode - all four contribute, one merged reply."""
        views = {}
        security_flag = None
        for mid, assistant in self.assistants.items():
            reply = assistant.ask(text)
            views[mid] = reply
            if mid == "jarvis" and reply.lstrip().upper().startswith("SECURITY FLAG:"):
                security_flag = reply.split("\n")[0]
        merged_input = (
            f"Karna asked: {text}\n\n"
            + "\n\n".join(f"{self.assistants[m].name}: {r}" for m, r in views.items())
        )
        system = VISION_PROMPT + " " + language_instruction(text)
        merged = self.brain.generate(system, merged_input)
        if security_flag and security_flag not in merged:
            merged = security_flag + "\n" + merged
        return {"reply": merged, "views": views, "security_flag": security_flag}
