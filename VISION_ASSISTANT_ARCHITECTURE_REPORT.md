# VISION Five-Assistant Intelligence Architecture Report

## 1. Assistant Profiles (`packages/assistant-profiles`)

Each assistant is defined as a structured `AssistantProfile` in [packages/assistant-profiles/src/index.ts](file:///e:/V.I.S.I.O.N/packages/assistant-profiles/src/index.ts) and persisted in SQLite `assistant_profiles`:

| ID | Name | Role | Temperature / Max Tokens | Core Expertise |
|---|---|---|---|---|
| `vision` | V.I.S.I.O.N. | Central Intelligence & Orchestrator | `0.6` / `384` | Intent understanding, multi-assistant coordination, general reasoning, synthesis |
| `jarvis` | J.A.R.V.I.S. | Security AI | `0.4` / `256` | Security reasoning, privacy & data protection, encryption, threat analysis |
| `friday` | F.R.I.D.A.Y. | Socialization AI | `0.7` / `256` | Natural conversation, social reasoning, communication assistance, humor, tactical planning |
| `edith` | E.D.I.T.H. | Recreational AI | `0.65` / `256` | Games, winning strategy, game theory, puzzles, entertainment |
| `wall-e` | W.A.L.L-E. | Curiosity AI | `0.7` / `256` | Curiosity, science & nature explanations, environmental awareness, creative thinking |

Each profile includes `id`, `displayName`, `roleTitle`, `description`, `personality`, `expertise`, `routingKeywords`, `responsibilities`, `capabilityBoundaries`, `systemPrompt`, `responseStyle`, `voiceConfiguration`, `modelConfig`, and `colors`.

## 2. Routing Architecture (`packages/orchestration`)

- Deterministic backend routing in [planRouting()](file:///e:/V.I.S.I.O.N/packages/orchestration/src/index.ts) reads `routingKeywords` and `roleTitle` directly from `getSpecialistProfiles()` rather than hardcoding personality logic in a giant conditional.
- **Modes**:
  - `direct`: Greetings and self-introduction queries (e.g., `"Hello VISION. Introduce yourself and explain your five assistants."`) or general queries with no specialist keyword match -> handled directly by VISION (`delegated: false`).
  - `single`: Single-domain queries (e.g., `"How do I protect my laptop?"` -> `jarvis`; `"Help me respond to this message naturally."` -> `friday`; `"Create a strategy to win this game."` -> `edith`; `"Why do birds migrate?"` -> `wall-e`).
  - `multi`: Cross-domain queries (e.g., `"Help me build an AI application securely."` -> `jarvis` + `friday`).

## 3. Orchestration Flow

1. User message arrives via WebSocket (`chat.send`) or REST (`POST /api/v1/vision/orchestrate`).
2. `VisionOrchestrator.orchestrate()` runs `planRouting()`.
3. For `single` or `multi` plans, selected specialists execute **in parallel** via `llm.chat(...)` with their own `systemPrompt`, `personality`, `responseStyle`, `modelConfig`, and per-specialist timeout (`Math.min(35000, Math.floor(timeoutMs * 0.7))`) + `AbortSignal`.
4. Valid specialist responses are collected; timed-out or failed specialists are recorded in `delegations` with `error`/`timedOut` without blocking or faking delegation (`delegated` is `true` only if at least one specialist succeeded).
5. VISION synthesizes the collected specialist insights into one coherent final response and returns `respondingAssistantId`, `respondingAssistantName`, `delegated`, `participatingSpecialists`, and `delegations`.
6. Specialists never invoke VISION or each other (circular delegation prevented).

## 4. Conversation Duplication & Contamination Fixes

- **Frontend ([apps/desktop/renderer/src/App.tsx](file:///e:/V.I.S.I.O.N/apps/desktop/renderer/src/App.tsx))**:
  - Fixed optimistic message cleanup in `chat.completed`: previously filtered by `msg.response.userMessage.id` (server UUID), leaving `temp-${msg.requestId}` in state and duplicating the user message. Now removes `m.id !== "temp-${msg.requestId}"` as well.
  - Guarded `sendMessage()` against double-submission while `activeReqIdRef.current` is in-flight.
  - Added unobtrusive `via <SPECIALIST>` attribution label above orchestrated assistant messages.
- **Backend ([services/api/src/app.ts](file:///e:/V.I.S.I.O.N/services/api/src/app.ts))**:
  - Added `requestId` idempotency on WebSocket `chat.send` (`activeControllers` + bounded `completedResponses` map) so duplicate `requestId` submissions never re-run the LLM or persist duplicate DB rows.

## 5. Files Changed

- [packages/shared-types/src/index.ts](file:///e:/V.I.S.I.O.N/packages/shared-types/src/index.ts)
- [packages/assistant-profiles/src/index.ts](file:///e:/V.I.S.I.O.N/packages/assistant-profiles/src/index.ts)
- [packages/orchestration/src/index.ts](file:///e:/V.I.S.I.O.N/packages/orchestration/src/index.ts)
- [services/api/src/app.ts](file:///e:/V.I.S.I.O.N/services/api/src/app.ts)
- [apps/desktop/renderer/src/App.tsx](file:///e:/V.I.S.I.O.N/apps/desktop/renderer/src/App.tsx)
- [tests/unit/m3-orchestration.test.mjs](file:///e:/V.I.S.I.O.N/tests/unit/m3-orchestration.test.mjs)
- [tests/integration/m3-orchestration.test.mjs](file:///e:/V.I.S.I.O.N/tests/integration/m3-orchestration.test.mjs)

## 6. Verification & Test Results

- **Backend Build (`npm run build`)**: **Passed** (exit code 0).
- **Desktop Typecheck & Build (`npm --workspace=apps/desktop run typecheck` & `build`)**: **Passed** (exit code 0).
- **Automated Test Suite (`npm test`)**: **16 / 16 Passed, 0 Failed**:
  - Cases 1–6: Direct greeting -> `vision`, laptop security -> `jarvis`, social communication -> `friday`, game strategy -> `edith`, bird migration -> `wall-e`, AI security project -> `jarvis` + `friday`.
  - Case 7: Duplicate WebSocket `requestId` submission -> exactly 1 user message + 1 assistant message persisted.
  - Case 8: Failed specialist -> graceful fallback to VISION with `delegated: false`.
  - Real Ollama integration tests (`qwen2.5:0.5b`) for single, multi-specialist, and E2E persistence.
- **Live `qwen2.5:0.5b` Measurements**:
  - `"Hello VISION. Introduce yourself and explain your five assistants."` -> `delegated=false`, `2033ms` (identifies as `V.I.S.I.O.N.` of the five-assistant ecosystem).
  - `"How do I protect my laptop?"` -> `delegated=true`, `specialists=jarvis`, `12666ms` (returns concrete security guidance).

## 7. Known Model Limitations (`qwen2.5:0.5b`)

- `qwen2.5:0.5b` (0.5B parameters) is fast for local testing (~2–13s), which is why deterministic backend routing (`planRouting`) is used as the primary router instead of relying on the 0.5B model for JSON tool/route selection.
- When asked open-ended meta-questions (e.g., listing all 5 assistants from its system prompt), `qwen2.5:0.5b` can still abbreviate or omit later items in the list. Upgrading `LLM_MODEL` in `.env` (e.g., to `qwen2.5:3b` or `llama3.2:3b`) will improve instruction adherence without any code changes.
