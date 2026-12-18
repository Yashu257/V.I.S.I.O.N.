"""Brain engine interface - LOCAL ONLY. No external API keys, ever.

A Brain is anything with .generate(system_prompt, user_text, context="") -> str
Wire in a real local LLM (llama.cpp server, or our own trained model served
locally) via LocalHttpBrain. EchoBrain exists ONLY for tests/demos and is
clearly labelled - it is not an LLM.
"""
import json
import urllib.request


class LocalHttpBrain:
    """Talks to a local LLM server on this machine (default: llama.cpp server).

    No keys, no internet. The server runs Karna's own/local model.
    """

    def __init__(self, base_url="http://127.0.0.1:8080", timeout=120):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def generate(self, system_prompt, user_text, context=""):
        user = user_text if not context else f"Context from the local knowledge library:\n{context}\n\nQuestion: {user_text}"
        payload = {
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user},
            ],
            "temperature": 0.7,
        }
        req = urllib.request.Request(
            self.base_url + "/v1/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["choices"][0]["message"]["content"].strip()


class EchoBrain:
    """TEST ONLY - not an LLM. Echoes which module was loaded so wiring,
    routing, language and VISION merging can be verified without a model."""

    def generate(self, system_prompt, user_text, context=""):
        name = system_prompt.split(",")[0].replace("You are ", "").strip()
        ctx = " [with knowledge context]" if context else ""
        return f"({name} module active{ctx}) {user_text}"
