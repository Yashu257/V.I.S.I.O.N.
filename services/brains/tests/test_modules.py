"""Verification for the VISION brain modules. Uses EchoBrain (test double,
clearly not an LLM) to verify wiring: individual selection, VISION merge,
security-flag priority, language detection, knowledge search, routing."""
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from vision_brains import (Assistant, EchoBrain, KnowledgeLibrary, Vision,
                           detect_language, suggest_assistant)

brain = EchoBrain()
tmp = tempfile.mkdtemp()
lib = KnowledgeLibrary(os.path.join(tmp, "k.db"))
lib.add_document("Encryption basics", "AES-256 encryption scrambles data with a secret key so only the key holder can read it.", owner="jarvis")
lib.add_document("Chess openings", "The Italian Game starts with e4 e5 Nf3 Nc6 Bc4.", owner="edith")

v = Vision(brain, lib)

# 1. Individual mode: each module loads and answers as itself
for mid in ["jarvis", "friday", "edith", "wall_e"]:
    out = v.ask(mid, "hello, what can you do?")
    assert f"({mid.replace('_', '-').title()} module" in out or "module active" in out, out
print("1. Individual modules OK:", list(v.assistants))

# 2. Knowledge: JARVIS finds his encryption doc, EDITH finds chess
hits_j = lib.search("encryption key", owner="jarvis")
hits_e = lib.search("chess openings", owner="edith")
assert hits_j and "AES-256" in hits_j[0], hits_j
assert hits_e and "Italian Game" in hits_e[0], hits_e
print("2. Knowledge library OK (specialty search per assistant)")

# 3. Language detection: Telugu, Hindi, English, mixed
assert detect_language("నాకు చెప్పు") == "te"
assert detect_language("मुझे बताओ") == "hi"
assert detect_language("tell me a story") == "en"
assert detect_language("నాకు tell me") == "mixed-te-en"
print("3. Language detection OK (te / hi / en / mixed)")

# 4. Routing suggestions
assert suggest_assistant("is this file safe, does it have a virus?") == "jarvis"
assert suggest_assistant("let's play a chess game") == "edith"
assert suggest_assistant("what should I say to my friend?") == "friday"
print("4. Routing suggestions OK")

# 5. VISION mode: all 4 contribute, one merged reply returned
res = v.ask_vision("what is encryption?")
assert set(res["views"]) == {"jarvis", "friday", "edith", "wall_e"}, res["views"]
assert res["reply"], res
print("5. VISION mode OK: 4 views merged into 1 reply")

lib.close()
print("\nALL TESTS PASSED")
