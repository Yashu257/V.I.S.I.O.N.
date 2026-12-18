"""Tests for the expansion pieces: MemoryStore, reasoning think_steps,
coding_core helpers, and memory wiring into Assistant.ask.
Uses EchoBrain (labelled test double, not an LLM)."""
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from vision_brains import (Assistant, EchoBrain, MemoryStore, Vision,
                           analyse_snippet, explain_error, plan_only,
                           think_steps)

passed = failed = 0


def check(name, cond):
    global passed, failed
    if cond:
        passed += 1
        print(f"PASS: {name}")
    else:
        failed += 1
        print(f"FAIL: {name}")


tmp = tempfile.mkdtemp()

# --- MemoryStore: namespaces are separate, shared is visible to all ---
mem = MemoryStore(os.path.join(tmp, "mem.json"))
mem.add("jarvis", "user", "jarvis-only note")
mem.add("shared", "user", "shared note")
check("jarvis history includes own + shared",
      any("jarvis-only" in t["text"] for t in mem.history("jarvis"))
      and any("shared note" in t["text"] for t in mem.history("jarvis")))
check("friday history does NOT include jarvis namespace",
      not any("jarvis-only" in t["text"] for t in mem.history("friday")))
check("memory persists to file and reloads",
      any("jarvis-only" in t["text"] for t in MemoryStore(os.path.join(tmp, "mem.json")).history("jarvis")))
try:
    mem.add("nobody", "user", "x")
    check("unknown namespace rejected", False)
except ValueError:
    check("unknown namespace rejected", True)

# --- Memory wired into Assistant.ask: turns are recorded ---
mem2 = MemoryStore(os.path.join(tmp, "mem2.json"))
a = Assistant("edith", EchoBrain(), memory=mem2)
a.ask("let us play chess")
hist = mem2.history("edith")
check("Assistant.ask records user+assistant turns in its own namespace",
      len(hist) == 2 and hist[0]["role"] == "user" and hist[1]["role"] == "assistant")
check("other namespaces stay empty after edith ask",
      mem2.history("wall_e", include_shared=False) == [])

# --- Reasoning: plan skeleton + think_steps with a scripted brain ---
plan = plan_only("How do I plan a trip?")
check("plan_only returns 3 stages", plan["stages"] == ["break_down", "solve_each", "combine"])


class ScriptBrain:
    """Deterministic fake brain for reasoning tests."""
    def generate(self, system, user, context=""):
        if "Break the following question" in user:
            return "1. Decide the budget\n2. Pick the dates"
        if "Solve this one sub-problem" in user:
            return "Solved briefly."
        return "Final combined answer."


res = think_steps(ScriptBrain(), "You are a test assistant.", "How do I plan a trip?")
check("think_steps parses sub-problems", res["sub_problems"] == ["Decide the budget", "Pick the dates"])
check("think_steps solves each sub-problem", len(res["solutions"]) == 2)
check("think_steps returns combined answer", res["answer"] == "Final combined answer.")

# --- Coding core: error explanations ---
check("explain_error IndexError", explain_error("IndexError: list index out of range") is not None)
check("explain_error NameError", "case-sensitive" in explain_error("NameError: name 'Total' is not defined"))
check("explain_error unknown returns None", explain_error("SomeRandomError: ???") is None)
check("explain_error is case-insensitive", explain_error("syntaxerror near line 2") is not None)

# --- Coding core: snippet analysis (never executes) ---
code = "password = 'hunter2'\n\ndef add(a, b):\n    return a + b  # TODO: test this\n\nclass Calc:\n    pass\n\neval('1+1')\n"
r = analyse_snippet(code)
check("analyse counts 1 function", r["functions"] == 1)
check("analyse counts 1 class", r["classes"] == 1)
check("analyse flags hardcoded secret", any("hardcoded secret" in i for i in r["issues"]))
check("analyse flags eval()", any("eval()" in i for i in r["issues"]))
check("analyse flags TODO", any("TODO" in i for i in r["issues"]))
bad = analyse_snippet("def broken(:\n")
check("analyse reports syntax error instead of crashing", any("Syntax error" in i for i in bad["issues"]))
clean = analyse_snippet("def add(a, b):\n    return a + b\n")
check("clean snippet has no issues", clean["issues"] == [])

# --- Vision still works with memory attached ---
v = Vision(EchoBrain(), memory=MemoryStore(os.path.join(tmp, "mem3.json")))
out = v.ask_vision("hello everyone")
check("VISION mode works with memory attached", bool(out["reply"]) and len(out["views"]) == 4)

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
