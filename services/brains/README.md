# VISION Brains Service

Karna's brains for the five assistants: J.A.R.V.I.S., F.R.I.D.A.Y.,
E.D.I.T.H., W.A.L.L-E. and V.I.S.I.O.N. (finalizer). Local only, no API
keys, no internet.

## Pieces

- `vision_brains/` — brain package: characters, supreme governance
  (follow Karna, never break his rules, never serve another AI without
  his explicit agreement), emotion reading, game theory, explorer
  powers, prediction, knowledge search, memory, action planning.
- `serve_brains.py` — engine router on `127.0.0.1:8080`, speaking
  OpenAI-compatible `/v1/chat/completions`. It routes by the assistant
  name in the system prompt, so the TypeScript orchestration needs no
  changes: each assistant answers with his own local engine.
- `tests/` — brain tests (27 checks).

## Engines (local files, never committed)

Put the GGUF engine files in `services/brains/models/` (or set
`BRAINS_MODELS_DIR`):

| Engine file | Assistant |
|---|---|
| `qwen2.5-coder-1.5b-instruct-q4_k_m.gguf` | J.A.R.V.I.S. coding |
| `qwen2.5-coder-7b-instruct-q4_k_m.gguf` | J.A.R.V.I.S. coding (`--coder7b`) |
| `qwen2.5-3b-instruct-q4_k_m.gguf` | general chat fallback |
| `gemma-3-4b-it-q4_k_m.gguf` | F.R.I.D.A.Y. |
| `phi-4-mini-instruct-q4_k_m.gguf` | E.D.I.T.H. |
| `mistral-7b-instruct-v0.3-q4_k_m.gguf` | E.D.I.T.H. creative |
| `llama-3.2-3b-instruct-q4_k_m.gguf` | W.A.L.L-E. |
| `smollm3-3b-q4_k_m.gguf` | W.A.L.L-E. deep |
| `qwen2.5-7b-instruct-q4_k_m.gguf` | V.I.S.I.O.N. |
| `deepseek-r1-distill-qwen-7b-q4_k_m.gguf` | V.I.S.I.O.N. hard decisions |

Engines load lazily; at most `BRAINS_MAX_RESIDENT` (default 3) stay in
RAM. On a small machine set `BRAINS_MAX_RESIDENT=1`.

## Run

```powershell
pip install -r services/brains/requirements.txt
python services/brains/serve_brains.py
```

Then set in `.env`:

```text
LLM_PROVIDER=vision-brains
BRAINS_BASE_URL=http://127.0.0.1:8080
ORCHESTRATION_TIMEOUT_MS=180000
```

## Tests

```powershell
python services/brains/tests/test_modules.py
python services/brains/tests/test_brains_expansion.py
```
