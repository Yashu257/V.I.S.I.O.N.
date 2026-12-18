"""WALL-E's explorer core - environment awareness, design eye,
curiosity, persistence. Pure logic, no LLM needed; WALL-E (Curious
Little Explorer) is the specialist, shared like all universal cores.
"""
import colorsys
import random
from datetime import datetime


def environment_context(now=None, weather=None):
    """Time/season awareness WALL-E can weave into replies."""
    now = now or datetime.now()
    h = now.hour
    part = ("early morning" if 5 <= h < 8 else "morning" if h < 12 else
            "afternoon" if h < 17 else "evening" if h < 20 else "night")
    month = now.month
    season = ("winter" if month in (12, 1, 2) else
              "summer" if month in (3, 4, 5) else
              "monsoon" if month in (6, 7, 8, 9) else "autumn")
    ctx = {"part_of_day": part, "season": season,
           "time": now.strftime("%H:%M"), "day": now.strftime("%A")}
    if weather:
        ctx["weather"] = weather
    ctx["hint"] = (f"It is {part} ({ctx['time']}) on a {ctx['day']} in "
                   f"{season} season"
                   + (f", weather: {weather}" if weather else "")
                   + ". Notice the world around Karna when it fits.")
    return ctx


def color_palette(base_hex, kind="analogous", count=5):
    """Design eye: harmonious palettes from one base color."""
    base_hex = base_hex.lstrip("#")
    r, g, b = (int(base_hex[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    if kind == "analogous":
        hues = [(h + 0.08 * (i - count // 2)) % 1.0 for i in range(count)]
    elif kind == "complementary":
        hues = [h, (h + 0.5) % 1.0, h, (h + 0.5) % 1.0, h][:count]
    elif kind == "triadic":
        hues = [(h + i / 3) % 1.0 for i in range(count)]
    else:
        hues = [h] * count
    palette = []
    for i, hue in enumerate(hues):
        light = min(0.85, max(0.2, l + 0.12 * (i - count // 2)))
        rr, gg, bb = colorsys.hls_to_rgb(hue, light, s)
        palette.append("#%02X%02X%02X" % (int(rr * 255), int(gg * 255),
                                          int(bb * 255)))
    return palette


CURIOSITY_SEEDS = [
    "Why does the sky change color at sunset?",
    "What would the world look like if trees could walk?",
    "How do ants know the way home?",
    "What is the smallest thing that is alive?",
    "Why do we see the same side of the Moon always?",
    "What sound does a plant make when it grows?",
    "How many stars can we see on a clear night?",
    "Why is rain sometimes warm and sometimes cold?",
    "What would happen if gravity turned off for one minute?",
    "How do birds know when to migrate?",
    "What color is a mirror, really?",
    "Why do onions make us cry?",
]


def curiosity_question(seed=None, exclude=()):
    """A wonder-question for Karna to explore with WALL-E."""
    pool = [q for q in CURIOSITY_SEEDS if q not in exclude]
    return random.Random(seed).choice(pool or CURIOSITY_SEEDS)


class PersistenceTracker:
    """WALL-E never gives up: unfinished things stay alive with gentle
    nudges until Karna finishes or drops them."""

    def __init__(self):
        self.items = {}  # name -> {"nudges": int, "done": bool}

    def add(self, name):
        self.items.setdefault(name, {"nudges": 0, "done": False})

    def complete(self, name):
        if name in self.items:
            self.items[name]["done"] = True

    def drop(self, name):
        self.items.pop(name, None)

    def nudge(self):
        """The gentlest next reminder, or None if all done."""
        open_items = [n for n, v in self.items.items() if not v["done"]]
        if not open_items:
            return None
        name = min(open_items, key=lambda n: self.items[n]["nudges"])
        self.items[name]["nudges"] += 1
        n = self.items[name]["nudges"]
        tone = ("Shall we look at" if n == 1 else
                "Still here, still believing in" if n == 2 else
                "I have not given up on")
        return f"{tone} '{name}'? One small step is enough."
