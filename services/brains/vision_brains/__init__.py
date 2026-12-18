"""VISION brains - modules + local LLM interface. Brains only, no app/UI."""
from .actions import plan_action
from .assistants import (ACTION_EXECUTORS, CODING_ROLES, CREATOR_CORE,
                         GOVERNANCE_CORE, MODULES, UNIVERSAL_CORE, Assistant)
from .brain import EchoBrain, LocalHttpBrain
from .core import STARK_STYLE, VisionSystem, anticipate
from .coding_core import analyse_snippet, explain_error
from .knowledge import KnowledgeLibrary
from .language import detect_language
from .memory import MemoryStore
from .reasoning import plan_only, think_steps
from .prediction import forecast_series, headline_trend
from .vision import Vision, suggest_assistant

__all__ = [
    "MODULES", "UNIVERSAL_CORE", "CREATOR_CORE", "GOVERNANCE_CORE", "Assistant", "Vision", "suggest_assistant",
    "LocalHttpBrain", "EchoBrain", "KnowledgeLibrary", "detect_language",
    "MemoryStore", "think_steps", "plan_only", "explain_error", "analyse_snippet",
    "forecast_series", "headline_trend",
    "plan_action", "CODING_ROLES", "ACTION_EXECUTORS", "VisionSystem", "STARK_STYLE", "anticipate",
]
