import {
  formatEcosystemRoster,
  getDefaultProfile,
  getSpecialistProfiles,
} from '@vision/assistant-profiles';
import type { ConversationManager } from '@vision/conversation';
import type { VisionDatabase } from '@vision/database';
import type { LlmAdapter, LlmMessage } from '@vision/llm-adapters';
import type {
  AssistantId,
  AssistantProfile,
  OrchestrationStepResult,
} from '@vision/shared-types';

export interface RoutingPlan {
  mode: 'direct' | 'single' | 'multi';
  specialists: Array<{ id: Exclude<AssistantId, 'vision'>; reason: string; score: number }>;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchKeywords(text: string, profile: AssistantProfile): number {
  const keywords = profile.routingKeywords ?? [];
  let score = 0;
  for (const kw of keywords) {
    const pattern = kw.includes(' ')
      ? new RegExp(escapeRegExp(kw), 'i')
      : new RegExp(`\\b${escapeRegExp(kw)}\\b`, 'i');
    if (pattern.test(text)) {
      score += kw.includes(' ') ? 2 : 1;
    }
  }
  return score;
}

const SELF_INTRO_PATTERN = /\b(introduce yourself|who are you|your five assistants|explain your|what are you|hello vision|hi vision|who are your assistants|list your assistants)\b/i;

function isIdentityRosterQuery(text: string): boolean {
  return SELF_INTRO_PATTERN.test(text.trim()) && text.trim().length < 160;
}

function hasAllCanonicalAssistants(text: string): boolean {
  const upper = text.toUpperCase();
  return (
    upper.includes('J.A.R.V.I.S') &&
    upper.includes('F.R.I.D.A.Y') &&
    upper.includes('E.D.I.T.H') &&
    upper.includes('W.A.L.L-E')
  );
}

export function planRouting(userMessage: string, maxSpecialists: number = 3): RoutingPlan {
  const trimmed = userMessage.trim();
  if (SELF_INTRO_PATTERN.test(trimmed) && trimmed.length < 140) {
    return { mode: 'direct', specialists: [] };
  }

  const scored: Array<{ id: Exclude<AssistantId, 'vision'>; reason: string; score: number }> = [];
  for (const profile of getSpecialistProfiles()) {
    const score = matchKeywords(trimmed, profile);
    if (score > 0) {
      scored.push({
        id: profile.id as Exclude<AssistantId, 'vision'>,
        reason: profile.roleTitle,
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.slice(0, Math.max(1, maxSpecialists));

  if (selected.length === 0) {
    return { mode: 'direct', specialists: [] };
  }
  if (selected.length === 1) {
    return { mode: 'single', specialists: selected };
  }
  return { mode: 'multi', specialists: selected };
}

export interface OrchestrateOptions {
  conversationId?: string;
  message: string;
  source?: 'text' | 'voice' | 'android';
  maxSpecialists?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onRouting?: (info: { mode: 'direct' | 'single' | 'multi'; specialists: AssistantId[]; summary: string }) => void;
  onDelegation?: (specialists: AssistantId[]) => void;
  onSpecialistStarted?: (info: { assistantId: AssistantId; assistantName: string; summary: string }) => void;
  onSpecialistCompleted?: (info: { assistantId: AssistantId; assistantName: string; latencyMs: number; summary: string }) => void;
  onSpecialistFailed?: (info: { assistantId: AssistantId; assistantName: string; error: string; timedOut?: boolean }) => void;
  onSynthesizing?: (info: { participatingSpecialists: AssistantId[] }) => void;
  onDelta?: (delta: string) => void;
}

export interface OrchestrateOutcome {
  conversationId: string;
  plan: RoutingPlan;
  delegations: OrchestrationStepResult[];
  respondingAssistantId: AssistantId;
  respondingAssistantName: string;
  delegated: boolean;
  participatingSpecialists: AssistantId[];
  finalText: string;
  model: string;
  provider: string;
  latencyMs: number;
}

export class VisionOrchestrator {
  constructor(
    private readonly db: VisionDatabase,
    private readonly llm: LlmAdapter,
    private readonly conversations: ConversationManager
  ) {}

  async orchestrate(options: OrchestrateOptions): Promise<OrchestrateOutcome> {
    const start = Date.now();
    const timeoutMs = options.timeoutMs ?? 45000;
    const plan = planRouting(options.message, options.maxSpecialists ?? 3);

    const visionProfile = this.db.getAssistant('vision') ?? getDefaultProfile('vision');
    const conversation = this.conversations.ensureConversation('vision', options.conversationId);

    const routingSummary =
      plan.mode === 'direct'
        ? 'VISION — Handling directly.'
        : `VISION — Routing to ${plan.specialists.map((s) => s.id.toUpperCase()).join(' + ')}.`;
    options.onRouting?.({
      mode: plan.mode,
      specialists: plan.specialists.map((s) => s.id),
      summary: routingSummary,
    });

    if (plan.mode === 'direct') {
      const identityQuery = isIdentityRosterQuery(options.message);
      const llmMessages = this.conversations.buildLlmMessages(visionProfile, conversation.id);
      const last = llmMessages[llmMessages.length - 1];
      if (!last || last.role !== 'user' || last.content !== options.message) {
        llmMessages.push({ role: 'user', content: options.message });
      }

      if (identityQuery) {
        const roster = formatEcosystemRoster();
        llmMessages[llmMessages.length - 1] = {
          role: 'user',
          content: `${options.message}\n\nReference facts (use ONLY these five assistant names and roles; never invent others):\n${roster}`,
        };
        const result = await this.streamOrChat(llmMessages, visionProfile, options.signal);
        const finalText = hasAllCanonicalAssistants(result.content) ? result.content : roster;
        if (options.onDelta && finalText) {
          options.onDelta(finalText);
        }
        return {
          conversationId: conversation.id,
          plan,
          delegations: [],
          respondingAssistantId: 'vision',
          respondingAssistantName: visionProfile.name,
          delegated: false,
          participatingSpecialists: [],
          finalText,
          model: result.model,
          provider: result.provider,
          latencyMs: Date.now() - start,
        };
      }

      const result = await this.streamOrChat(
        llmMessages,
        visionProfile,
        options.signal,
        options.onDelta
      );
      return {
        conversationId: conversation.id,
        plan,
        delegations: [],
        respondingAssistantId: 'vision',
        respondingAssistantName: visionProfile.name,
        delegated: false,
        participatingSpecialists: [],
        finalText: result.content,
        model: result.model,
        provider: result.provider,
        latencyMs: Date.now() - start,
      };
    }

    const specialistIds = plan.specialists.map((s) => s.id);
    options.onDelegation?.(specialistIds);

    const perSpecialistTimeout = Math.min(35000, Math.floor(timeoutMs * 0.7));
    const delegations = await Promise.all(
      plan.specialists.map((spec) =>
        this.runSpecialist(
          spec.id,
          spec.reason,
          options.message,
          perSpecialistTimeout,
          options.signal,
          options
        )
      )
    );

    const validDelegations = delegations.filter((d) => !d.error && d.response.trim().length > 0);
    const participatingSpecialists = validDelegations.map((d) => d.assistantId);
    const delegated = participatingSpecialists.length > 0;

    options.onSynthesizing?.({ participatingSpecialists });

    const validInsights = validDelegations
      .map((d) => `- ${d.assistantId.toUpperCase()} (${d.reason}): ${d.response}`)
      .join('\n');

    const baseMessages = this.conversations.buildLlmMessages(visionProfile, conversation.id);
    const synthesisPrompt = delegated
      ? `User question: "${options.message}"

Your specialist assistants provided these inputs:
${validInsights}

Combine these specialist insights into one clear, natural, helpful response as V.I.S.I.O.N.`
      : options.message;

    const synthMessages: LlmMessage[] = [
      ...baseMessages.filter((m, idx) => idx === 0 || m.content !== options.message),
      { role: 'user', content: synthesisPrompt },
    ];

    const finalResult = await this.streamOrChat(
      synthMessages,
      visionProfile,
      options.signal,
      options.onDelta
    );

    return {
      conversationId: conversation.id,
      plan,
      delegations,
      respondingAssistantId: 'vision',
      respondingAssistantName: visionProfile.name,
      delegated,
      participatingSpecialists,
      finalText: finalResult.content,
      model: finalResult.model,
      provider: finalResult.provider,
      latencyMs: Date.now() - start,
    };
  }

  private async runSpecialist(
    id: Exclude<AssistantId, 'vision'>,
    reason: string,
    userMessage: string,
    timeoutMs: number,
    parentSignal?: AbortSignal,
    hooks?: Pick<
      OrchestrateOptions,
      'onSpecialistStarted' | 'onSpecialistCompleted' | 'onSpecialistFailed'
    >
  ): Promise<OrchestrationStepResult> {
    const start = Date.now();
    const profile = this.db.getAssistant(id) ?? getDefaultProfile(id);
    hooks?.onSpecialistStarted?.({
      assistantId: id,
      assistantName: profile.name,
      summary: `${profile.name} — Reviewing ${reason}.`,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onParentAbort = () => controller.abort();
    parentSignal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const messages: LlmMessage[] = [
        {
          role: 'system',
          content: `${profile.systemPrompt}\n\nPersonality: ${profile.personality}\nResponse style: ${profile.responseStyle}\nProvide a concise, focused specialist answer (2-4 sentences) for V.I.S.I.O.N. to coordinate. Do not invoke other assistants.`,
        },
        { role: 'user', content: userMessage },
      ];

      const res = await this.llm.chat(messages, {
        signal: controller.signal,
        temperature: profile.modelConfig?.temperature ?? 0.6,
        maxTokens: profile.modelConfig?.maxTokens ?? 220,
      });

      const latencyMs = Date.now() - start;
      hooks?.onSpecialistCompleted?.({
        assistantId: id,
        assistantName: profile.name,
        latencyMs,
        summary: `${profile.name} — Completed ${reason} review.`,
      });

      return {
        assistantId: id,
        reason,
        response: res.content,
        latencyMs,
      };
    } catch (error) {
      const timedOut = controller.signal.aborted && !(parentSignal?.aborted ?? false);
      const errMsg = error instanceof Error ? error.message : 'Specialist failed';
      hooks?.onSpecialistFailed?.({
        assistantId: id,
        assistantName: profile.name,
        error: errMsg,
        timedOut,
      });
      return {
        assistantId: id,
        reason,
        response: '',
        latencyMs: Date.now() - start,
        timedOut,
        error: errMsg,
      };
    } finally {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    }
  }

  private async streamOrChat(
    messages: LlmMessage[],
    profile: AssistantProfile,
    signal?: AbortSignal,
    onDelta?: (delta: string) => void
  ) {
    const opts = {
      signal,
      temperature: profile.modelConfig?.temperature ?? 0.6,
      maxTokens: profile.modelConfig?.maxTokens ?? 384,
    };

    if (!onDelta) {
      return this.llm.chat(messages, opts);
    }

    const stream = this.llm.chatStream(messages, opts);
    let fullText = '';
    while (true) {
      const { value, done } = await stream.next();
      if (done) {
        return {
          ...value,
          content: value.content || fullText.trim(),
        };
      }
      if (value.delta) {
        fullText += value.delta;
        onDelta(value.delta);
      }
    }
  }
}
