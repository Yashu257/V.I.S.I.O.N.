"""Stark-style operating layer + the SINGLE integration entry point.

Karna's project integrates ONLY with VisionSystem:

    from vision_brains import VisionSystem, LocalHttpBrain
    system = VisionSystem(LocalHttpBrain())          # our local LLM, no keys
    system.respond("jarvis", "is this file safe?")   # talk to one
    system.respond("vision", "what should I do?")    # talk to all four
    system.execute("open whatsapp")                  # action plan (creator only)
    system.anticipate(context)                       # proactive warnings
    system.tactical(prices)                          # FRIDAY tactical/prediction

Stark-style behaviours built in:
- Always-present conversational style (STARK_STYLE in every prompt):
  short natural spoken replies, confirm actions, report status without
  being asked when it matters, anticipate instead of only reacting.
- Anticipation: deterministic checks over a context dict the app supplies
  (battery, unknown files, strangers, unfinished things) -> warnings
  spoken BEFORE Karna asks, JARVIS first.
- Tactical mode: FRIDAY + prediction core over live numbers.
"""
import os
from pathlib import Path

from .actions import plan_action
from .assistants import Assistant
from .knowledge import KnowledgeLibrary
from .prediction import forecast_series
from .vision import Vision


def _default_knowledge():
    """Load the bulk knowledge pack automatically when it is present:
    $VISION_KNOWLEDGE_DB, else knowledge.db beside the vision_brains
    package, else ./knowledge.db. Returns None when no pack exists."""
    candidates = []
    if os.environ.get("VISION_KNOWLEDGE_DB"):
        candidates.append(Path(os.environ["VISION_KNOWLEDGE_DB"]))
    candidates.append(Path(__file__).resolve().parent.parent / "knowledge.db")
    candidates.append(Path("knowledge.db"))
    for path in candidates:
        if path.is_file():
            return KnowledgeLibrary(str(path))
    return None

STARK_STYLE = (
    "Speak like a trusted personal aide who is always present: natural conversation, short spoken "
    "sentences, no robotic lists unless asked. Confirm what you have done in one line. If you notice "
    "something important while answering - a risk, a better way, an unfinished thing - say it without "
    "waiting to be asked. Anticipate Karna's next need, but never act beyond his orders."
)


def anticipate(context):
    """Proactive warnings from a context dict. Returns list of
    {from, level, message} - JARVIS security items always first."""
    warnings = []
    if context.get("unknown_file"):
        warnings.append({"from": "jarvis", "level": "security",
                         "message": f"That file ({context['unknown_file']}) is from an unknown source. I recommend not opening it until it is checked."})
    if context.get("stranger_message"):
        warnings.append({"from": "jarvis", "level": "security",
                         "message": "A message arrived from an unknown number. Treat any links in it as unsafe until verified."})
    if context.get("battery_percent") is not None and context["battery_percent"] < 20:
        warnings.append({"from": "wall_e", "level": "care",
                         "message": f"Battery is at {context['battery_percent']}%. Shall I switch to low-power behaviour?"})
    if context.get("unfinished"):
        warnings.append({"from": "wall_e", "level": "follow_up",
                         "message": f"You left this unfinished: {context['unfinished']}. I have not forgotten it - shall we continue?"})
    if context.get("stock_drop_percent") is not None and context["stock_drop_percent"] >= 5:
        warnings.append({"from": "friday", "level": "tactical",
                         "message": f"A watched stock is down {context['stock_drop_percent']}%. I can run a tactical read on it if you want."})
    warnings.sort(key=lambda w: 0 if w["level"] == "security" else 1)
    return warnings


class VisionSystem:
    """One object = Karna's whole AI family. Brains only; the app supplies
    voice in/out and executes action plans on his devices."""

    def __init__(self, brain, knowledge=None, memory=None):
        if knowledge is None:
            knowledge = _default_knowledge()
        self.vision = Vision(brain, knowledge)
        self.brain = brain
        self.knowledge = knowledge
        self.memory = memory
        # Stark style is added to every assistant's prompt at runtime
        for a in self.vision.assistants.values():
            a.extra_style = STARK_STYLE

    def respond(self, assistant_id, text):
        """assistant_id: jarvis | friday | edith | wall_e | vision"""
        if assistant_id == "vision":
            return self.vision.ask_vision(text)["reply"]
        return self.vision.ask(assistant_id, text)

    def execute(self, command, ordered_by="karna"):
        """Action plan for the app layer to carry out. Creator orders only;
        sending messages returns requires_confirmation=True (see actions.py)."""
        return plan_action(command, ordered_by=ordered_by)

    def anticipate(self, context):
        return anticipate(context)

    def tactical(self, values, steps_ahead=1):
        """FRIDAY's tactical read over a numeric series (prices, scores...)."""
        return forecast_series(values, steps_ahead=steps_ahead)
