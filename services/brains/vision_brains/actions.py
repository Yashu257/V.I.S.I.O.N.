"""Action core - the brains side of DOING works, not just answering.

Turns a creator order into a structured step plan the app layer can execute:
open an app, type a message, send it, play a song, etc. This module PLANS
only - it never touches a device itself (the app/integration layer is
Karna's side, and jobs are connected only when Karna says so).

Governance, enforced in code:
- Plans are created ONLY for orders from the creator (ordered_by='karna').
  Any other requester (another agent/AI/person) is refused.
- Sending a message (an action that affects another person) always
  requires_confirmation=True. Opening apps / playing songs are low-risk.
- JARVIS gate: plans flagged sensitive get 'jarvis_check' as first step.
"""
import re

REFUSAL = {
    "error": "refused: action plans are made only on the creator Karna's orders. "
             "No other person, AI, module or agent may order actions."
}

KNOWN_APPS = ["whatsapp", "telegram", "spotify", "youtube", "instagram", "gmail",
              "chrome", "camera", "calculator", "messages", "music"]


def _find_app(text):
    for app in KNOWN_APPS:
        if app in text:
            return app
    return None


def plan_action(command, ordered_by="karna"):
    """Parse a simple spoken/typed order into an executable step plan."""
    if ordered_by != "karna":
        return dict(REFUSAL)
    text = command.lower().strip()

    # Send a message: "send a message to <name> on <app> saying <text>"
    m = re.search(r"send (?:a )?(?:message|msg) to (.+?)(?: on (\w+))?(?: saying (.+))?$", text)
    if m:
        contact, app, msg = m.group(1).strip(), (m.group(2) or _find_app(text) or "messages"), m.group(3)
        steps = [{"do": "jarvis_check", "what": "security/privacy check before sending"}]
        steps.append({"do": "open_app", "app": app})
        steps.append({"do": "open_chat", "contact": contact})
        if msg:
            steps.append({"do": "type_text", "text": msg})
        steps.append({"do": "send"})
        return {"action": "send_message", "app": app, "contact": contact,
                "message": msg, "steps": steps, "requires_confirmation": True,
                "executor": "friday", "note": "FRIDAY executes social actions; JARVIS checks first."}

    # Play a song: "play <song> (on <app>)"
    m = re.search(r"play (.+?)(?: on (\w+))?$", text)
    if m and ("song" in text or _find_app(text) or True):
        song, app = m.group(1).replace("song", "").strip(), (m.group(2) or "spotify")
        return {"action": "play_song", "app": app, "query": song,
                "steps": [{"do": "open_app", "app": app},
                          {"do": "search", "query": song},
                          {"do": "play_first_result"}],
                "requires_confirmation": False, "executor": "jarvis"}

    # Open an app: "open <app>"
    m = re.search(r"open (\w+)", text)
    if m:
        app = m.group(1)
        return {"action": "open_app", "app": app,
                "steps": [{"do": "open_app", "app": app}],
                "requires_confirmation": False, "executor": "jarvis"}

    return {"error": "could not parse an action from that order",
            "supported": ["open <app>", "play <song> on <app>",
                          "send a message to <name> on <app> saying <text>"]}
