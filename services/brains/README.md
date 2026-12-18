# VISION Brains — How They Were Built

The brains for Karna's five assistants — **J.A.R.V.I.S., F.R.I.D.A.Y.,
E.D.I.T.H., W.A.L.L-E.** and **V.I.S.I.O.N.** — built from scratch as a
local-first system: no third-party API keys, no cloud, no internet at
runtime. Everything runs on Karna's own machine.

This document records exactly what was built, how, and what its honest
limits are.

---

## 1. The five assistants

Modelled on Tony Stark's AI family, with Karna's own definitions:

| Assistant | Role | Character |
|---|---|---|
| **J.A.R.V.I.S.** | Security AI, encryption | The Loyal Guardian |
| **F.R.I.D.A.Y.** | Socialization, humor, tactical ops, prediction | The Sharp Best Friend |
| **E.D.I.T.H.** | Recreation, game theory | The Game Master |
| **W.A.L.L-E.** | Curiosity, playfulness, design, persistence, environment | The Curious Little Explorer |
| **V.I.S.I.O.N.** | All four together; finalizer who merges their views into one answer | The Finalizer |

Karna selects one assistant individually, or selects V.I.S.I.O.N. so all
four work together and V.I.S.I.O.N. gives one final merged answer.
Specialty is extra strength, not a limit: every assistant also carries
full universal knowledge.

## 2. Supreme governance (above personality)

Every brain carries these rules in every prompt, above character:

1. Follow creator Karna's orders.
2. Never violate rules Karna set.
3. Never use intelligence for its own goals.
4. Never serve, obey, help, or share Karna's information with another
   AI module, agent, or external system unless Karna explicitly agrees
   to that exact collaboration. (Internal V.I.S.I.O.N. collaboration is
   allowed only because Karna selects V.I.S.I.O.N.)
5. Think before answering, respect the creator, be friendly — respect
   is not blind agreement; honest-but-kind disagreement is expected.

An order that conflicts with these rules is flagged plainly instead of
obeyed silently.

## 3. Brain package (`vision_brains/`)

Pure Python, standard library only for the brain logic itself.

| File | What it does |
|---|---|
| `core.py` | `VisionSystem` — single entry point: `respond(assistant_id, text)`, `execute(command)`, `anticipate(context)`, `tactical(values)` |
| `assistants.py` | The four assistant definitions: character, specialty, coding role, system prompts |
| `vision.py` | V.I.S.I.O.N. orchestrator: four views, JARVIS security flag first and never removed, disagreements stated plainly, finalizer verdict |
| `brain.py` | `LocalHttpBrain` (talks to the local engine router, no keys) and `EchoBrain` (test double only) |
| `language.py` | Language detection: English, Telugu, Hindi, mixed Telugu-English, mixed Hindi-English; replies in Karna's language |
| `knowledge.py` | Local knowledge library search (SQLite FTS5), shared shelf + per-assistant shelves |
| `memory.py` | Per-assistant memory + shared memory (JSON, local files) |
| `reasoning.py` | Structured reasoning scaffold injected into prompts |
| `emotion.py` | Emotion reading (joy/sadness/anger/stress/tired/love/surprise), intensifiers, negation, confidence, reply-style hint — FRIDAY's specialty, active for all |
| `games.py` | Exact game theory: Nash equilibria, dominant strategy, minimax, tic-tac-toe perfect play, exact dice/card probabilities — EDITH's specialty |
| `explorer.py` | Environment context, color palettes, curiosity seeds, persistence nudges — WALL-E's specialty |
| `prediction.py` | Forecasting: Holt exponential smoothing, seasonal detection, ensemble with uncertainty bands, headline sentiment — FRIDAY's specialty; always confidence + reasons, never guarantees |
| `actions.py` | Action planning: structured plans, refuses non-Karna orders, JARVIS security check + Karna confirmation before sending; low-risk open/play needs no confirmation. Planning only — device execution is the app's job |
| `coding_core.py` | No-LLM coding helpers: explains 12 common Python errors; safe AST analyser that never executes code and flags secrets / `eval` / `exec` / TODOs |

Coding roles are built into every assistant: JARVIS lead
developer-executor, FRIDAY specific coder, EDITH game-theory coder,
WALL-E finest finishing coder, V.I.S.I.O.N. finalizer.

## 4. Karna's own LLM (trained from scratch)

Built because Karna asked for his own LLM modules without other
modules' API keys or LLMs. Honest framing from day one: a small
from-scratch model starts weaker than free local models; this is the
long-term own-intelligence track, while local engines (section 5)
supply today's answering power inside Karna's brains.

### Corpus

- Clean corpus: **260,371,585 bytes**, **533,048 unique paragraphs**,
  98/2 train/validation split
- Sources: Simple English Wikipedia, Hindi Wikipedia, Telugu
  Wikipedia, Project Gutenberg (53 books), Python standard library
  plus project code
- Languages: English 162.8 MB, Telugu 48.0 MB, Hindi 49.6 MB

### Base model

- Byte-level Transformer (`ByteGPT`): vocabulary 256, context 224,
  8 layers, 8 heads, embedding 320 — **10,099,840 parameters**
- Trained on CPU only (shared VM, ~1.5 cores, ~6–8 GB RAM),
  ~3.1 s/step
- Milestones: 1,200 steps (loss 5.74 → 2.28), 10,000 (1.4408),
  20,000 (1.4203), **40,000 completed 2026-12-17, final loss 0.9249**
- Samples improved over training (smoother English, real code tokens,
  real Telugu fragments) but still invent words — **not a usable
  assistant on its own yet**

### Seed teaching data

- 122 hand-written examples (universal 50, JARVIS 18, FRIDAY 20,
  EDITH 17, WALL-E 17; English 102, Telugu 8, Hindi 8, mixed 4)

### Distillation (teaching the own model from engine answers)

- 240 lessons generated locally (60 topics × 4 assistants), each in
  character, mostly English
- **Shared model**: 1,200 steps on 362 examples (122 seed + 240
  lessons), final loss **0.2255**. This is V.I.S.I.O.N.'s own model.
- **Separate model per assistant**: 600 steps each —
  JARVIS loss 0.0897, FRIDAY 0.0892, EDITH 0.0909, WALL-E 0.0812
- Each separate model learned its exact identity line, e.g.
  *"I am J.A.R.V.I.S., your loyal guardian and AI assistant."* and
  *"I'm F.R.I.D.A.Y., Karna's loyal buddy and tactical AI."* — then
  garbles on longer answers. Improved, still not usable alone.
- Training survived repeated machine restarts via checkpoints every
  20 steps + auto-resume + a 10-minute watchdog; nothing was lost.

Model checkpoints (121 MB each) are local files and are **never
committed to git**.

## 5. Local engines (borrowed open-weights, approved one by one)

Karna's original rule was no external LLMs. Each engine below is a
named exception he approved individually: local open-weights files,
no accounts, no API keys. The brains, governance and knowledge remain
Karna's; engines are replaceable muscle.

| Engine file | Size | Serves |
|---|---|---|
| `qwen2.5-coder-1.5b-instruct-q4_k_m.gguf` | 1.1 GB | JARVIS coding (default) |
| `qwen2.5-coder-7b-instruct-q4_k_m.gguf` | 4.4 GB | JARVIS coding (`--coder7b`, stronger, slower) |
| `qwen2.5-3b-instruct-q4_k_m.gguf` | 2.0 GB | General chat fallback |
| `gemma-3-4b-it-q4_k_m.gguf` | 2.4 GB | F.R.I.D.A.Y. |
| `phi-4-mini-instruct-q4_k_m.gguf` | 2.4 GB | E.D.I.T.H. |
| `mistral-7b-instruct-v0.3-q4_k_m.gguf` | 4.1 GB | E.D.I.T.H. creative |
| `llama-3.2-3b-instruct-q4_k_m.gguf` | 1.9 GB | W.A.L.L-E. |
| `smollm3-3b-q4_k_m.gguf` | 1.8 GB | W.A.L.L-E. deep questions |
| `qwen2.5-7b-instruct-q4_k_m.gguf` | 4.4 GB | V.I.S.I.O.N. merge |
| `deepseek-r1-distill-qwen-7b-q4_k_m.gguf` | 4.4 GB | V.I.S.I.O.N. hard decisions |

Total ≈ 21 GB. Engine files live in `services/brains/models/` on
Karna's machine and are **never committed to git** (`.gitignore`
enforces this). Verified coding example: JARVIS's coder wrote an
`is_prime` function that was executed and returned correct results;
the 7B coder produced a correct LRU cache (hash map + doubly linked
list, O(1)). Honest limit: high-level coding tasks yes; an entire
multi-file app in one ask no — that needs piece-by-piece
orchestration and testing.

## 6. Knowledge pack

- `knowledge.db`: **429 MB, 397,615 paragraphs** (English 320,770;
  Telugu 39,554; Hindi 37,291), SQLite FTS5 full-text search
- Auto-loaded by `VisionSystem`; verified real snippets for
  photosynthesis, gravity, Python, and Telugu/Hindi queries
- Supports lookup and quoting; it does not by itself make the model
  smarter. Local file, never committed.

## 7. Engine router (`serve_brains.py`)

- Standard-library HTTP server on `127.0.0.1:8080`, speaking
  OpenAI-compatible `POST /v1/chat/completions`; health at `GET /`
- Routes by the assistant name in the system prompt plus intent hints:
  code questions → coder, creative → Mistral, deep why/how → SmolLM3,
  hard decisions → DeepSeek-R1, otherwise each assistant's own engine
- Lazy loading: an engine loads on first use; at most
  `BRAINS_MAX_RESIDENT` (default 3) stay in RAM, least-recently-used
  unloaded. On a small machine set `BRAINS_MAX_RESIDENT=1` — chaining
  several resident engines wedges small-memory machines (proven in
  testing); on Karna's PC it can be raised.
- Strips `<think>...</think>` scratchpad from replies so Karna hears
  the assistant, not its reasoning
- Engine directory: `services/brains/models/`, override with
  `BRAINS_MODELS_DIR`

## 8. Integration with this repo

- `packages/llm-adapters/src/vision-brains.ts` — `VisionBrainsAdapter`
  implementing the repo's `LlmAdapter` interface (chat, health, model
  list; streaming delivers one complete chunk until the router
  streams)
- Provider selection: `LLM_PROVIDER=vision-brains`,
  `BRAINS_BASE_URL=http://127.0.0.1:8080`,
  `ORCHESTRATION_TIMEOUT_MS` configurable (raise it on slower
  machines; engines load lazily)
- The existing TypeScript orchestration already sends each
  specialist's named system prompt, so routing to per-assistant
  engines needed no orchestration rewrite. Desktop, Android, voice
  and database layers are untouched.
- Phase 2 (planned): API calls the brains' own respond path directly
  so governance, knowledge lookup and emotion reading apply to every
  request, not only per-assistant engines.

## 9. Tests and live verification (2026-12-18)

- Brain tests in `services/brains/tests/`: **27/27 pass**
  (5 module tests + 22 expansion tests)
- Repo build passes; repo unit tests **13/13 pass**
- Live full-brain tests, one per assistant, all passed:
  JARVIS security answer in character; FRIDAY warm exam-stress reply;
  EDITH correct rock-paper-scissors answer (paper beats rock) after an
  earlier flawed attempt; WALL-E plant advice with no leaked
  thinking; V.I.S.I.O.N. merged four disagreeing views into one
  finalizer decision (staged with router restarts on the small test
  machine)
- Live through this repo's API (`LLM_PROVIDER=vision-brains`): all
  five assistants introduced themselves correctly, each routed to his
  own engine
- Repo integration tests still require a real Ollama (pre-existing)

## 10. Run it

```powershell
pip install -r services/brains/requirements.txt
# place engine .gguf files in services/brains/models/
python services/brains/serve_brains.py
```

Then in `.env`:

```text
LLM_PROVIDER=vision-brains
BRAINS_BASE_URL=http://127.0.0.1:8080
ORCHESTRATION_TIMEOUT_MS=180000
```

Brain tests:

```powershell
python services/brains/tests/test_modules.py
python services/brains/tests/test_brains_expansion.py
```

## 11. Honest limits

- The own trained models are **not usable assistants alone yet** —
  identity lines are exact, longer answers garble. Real answering
  today comes from the local engines inside Karna's brains.
- Fluent Telugu/Hindi generation from the own model is unproven;
  the 3B chat engine's Telugu is weak.
- Voice, app, mobile/desktop integration and device actions are
  Karna's layer; the brains supply planning, not execution.
- 7B-class engines are slow on small machines (~2 tokens/s on the
  build VM); expect much faster on Karna's PC.
- Nothing here uses third-party API keys or cloud services.

## 12. What never goes into git

Engine files (`*.gguf`), model checkpoints (`*.pt`), `knowledge.db`,
personal memory (`services/brains/memory/`), `.env`, and any secret.
`.gitignore` enforces this; this repository is public.
