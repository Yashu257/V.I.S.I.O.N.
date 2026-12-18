"""One door for the brains: each assistant's own engine, routed.

Engines (all local GGUF via llama.cpp, no keys, no internet):
  code   -> Qwen2.5-Coder-1.5B (or 7B with --coder7b)   [JARVIS coding]
  friday -> Gemma 3 4B                                    [FRIDAY]
  edith  -> Phi-4-mini (reasoning/game theory)            [EDITH]
  edith_creative -> Mistral 7B (stories/creative games)   [EDITH]
  chat   -> Qwen2.5-3B general                            [others]

Lazy loading: an engine loads on first use; at most MAX_RESIDENT stay
in RAM (least-recently-used is unloaded), so many engines fit a small
machine. On Karna's PC, raise MAX_RESIDENT to keep all loaded.
Speaks /v1/chat/completions on 127.0.0.1:8080 - the shape
vision_brains.LocalHttpBrain already uses.
"""
import argparse, gc, json, os, re
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from llama_cpp import Llama

BASE = Path(__file__).resolve().parent
MODELS_DIR = Path(os.environ.get("BRAINS_MODELS_DIR", BASE / "models"))
MAX_RESIDENT = int(os.environ.get("BRAINS_MAX_RESIDENT", "3"))
ENGINES = {
    "code": "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
    "code7b": "qwen2.5-coder-7b-instruct-q4_k_m.gguf",
    "chat": "qwen2.5-3b-instruct-q4_k_m.gguf",
    "friday": "gemma-3-4b-it-q4_k_m.gguf",
    "edith": "phi-4-mini-instruct-q4_k_m.gguf",
    "edith_creative": "mistral-7b-instruct-v0.3-q4_k_m.gguf",
    "wall_e": "llama-3.2-3b-instruct-q4_k_m.gguf",
    "wall_e_deep": "smollm3-3b-q4_k_m.gguf",
    "vision": "qwen2.5-7b-instruct-q4_k_m.gguf",
    "vision_deep": "deepseek-r1-distill-qwen-7b-q4_k_m.gguf",
}
CODE_HINTS = re.compile(
    r"\b(code|coding|function|class|bug|debug|error|python|javascript|"
    r"java|c\+\+|sql|api|script|program|algorithm|compile|syntax|"
    r"exception|traceback|variable|loop|array|database|html|css|react|"
    r"node|git|regex|json)\b|```", re.IGNORECASE)
CREATIVE_HINTS = re.compile(
    r"\b(story|stories|tale|poem|song|imagine|fantasy|adventure|"
    r"character|world|quest|roleplay)\b", re.IGNORECASE)


class EngineManager:
    def __init__(self, coder7b=False):
        self.coder7b = coder7b
        self.resident = OrderedDict()

    def get(self, name):
        if name in self.resident:
            self.resident.move_to_end(name)
            return self.resident[name]
        path = MODELS_DIR / ENGINES[name]
        if not path.exists():
            path = BASE / ENGINES[name]
        if not path.exists():
            return None
        ctx = 2048 if name in ("code7b", "edith_creative") else 4096
        llm = Llama(model_path=str(path), n_ctx=ctx, n_threads=4,
                    verbose=False)
        self.resident[name] = llm
        while len(self.resident) > MAX_RESIDENT:
            old, _ = self.resident.popitem(last=False)
            print(f"unloaded {old} (RAM limit)", flush=True)
            gc.collect()
        print(f"loaded {name}; resident={list(self.resident)}", flush=True)
        return llm

    def route(self, system, user):
        if CODE_HINTS.search(user):
            return "code7b" if self.coder7b else "code"
        if "F.R.I.D.A.Y." in system:
            return "friday"
        if "E.D.I.T.H." in system:
            return "edith_creative" if CREATIVE_HINTS.search(user) \
                else "edith"
        if "W.A.L.L-E." in system:
            deep = re.search(r"\b(why|how does|explain|design)\b",
                             user, re.IGNORECASE)
            return "wall_e_deep" if deep else "wall_e"
        if "V.I.S.I.O.N." in system:
            hard = re.search(
                r"\b(decide|decision|verdict|disagree|final|judge|"
                r"which is right|should i)\b", user, re.IGNORECASE)
            return "vision_deep" if hard else "vision"
        return "chat"


def make_handler(manager):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            body = json.dumps({
                "status": "ok", "model": "vision-brains",
                "resident": list(manager.resident)}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body)

        def do_POST(self):
            length = int(self.headers.get("Content-Length", 0))
            payload = json.loads(self.rfile.read(length) or b"{}")
            messages = payload.get("messages", [])
            user = next((m["content"] for m in reversed(messages)
                         if m.get("role") == "user"), "")
            system = " ".join(m["content"] for m in messages
                              if m.get("role") == "system")
            name = manager.route(system, user)
            llm = manager.get(name) or manager.get("chat")
            if llm is None:
                body = json.dumps({"error": f"engine file for {name} not found in {MODELS_DIR}"}).encode()
                self.send_response(503)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers(); self.wfile.write(body)
                return
            result = llm.create_chat_completion(
                messages=messages,
                temperature=float(payload.get("temperature", 0.7)),
                max_tokens=int(payload.get("max_tokens", 512)),
            )
            # Some engines (SmolLM3) emit <think>...</think> reasoning;
            # Karna should hear the assistant, not its scratchpad.
            for choice in result.get("choices", []):
                msg = choice.get("message", {})
                if msg.get("content"):
                    msg["content"] = re.sub(
                        r"<think>.*?</think>\s*", "",
                        msg["content"], flags=re.DOTALL).strip()
            body = json.dumps(result).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers(); self.wfile.write(body)

    return Handler


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--coder7b", action="store_true",
                    help="use the 7B coder (stronger, much heavier)")
    args = ap.parse_args()
    manager = EngineManager(coder7b=args.coder7b)
    pass  # lazy: no warm load, saves RAM for training
    print(f"serving brains on http://127.0.0.1:{args.port} "
          f"(lazy engines, max {MAX_RESIDENT} resident)", flush=True)
    HTTPServer(("127.0.0.1", args.port),
               make_handler(manager)).serve_forever()


if __name__ == "__main__":
    main()
