import type { VisionDatabase } from '@vision/database';
import type { LlmMessage } from '@vision/llm-adapters';
import type {
  AssistantId,
  AssistantProfile,
  Conversation,
  Message,
  MessageMetadata,
} from '@vision/shared-types';

export interface ConversationContextOptions {
  maxHistoryMessages?: number;
}

export class ConversationManager {
  constructor(private readonly db: VisionDatabase) {}

  ensureConversation(assistantId: AssistantId, conversationId?: string): Conversation {
    if (conversationId) {
      const existing = this.db.getConversation(conversationId);
      if (existing) {
        return existing;
      }
    }
    return this.db.createConversation(assistantId);
  }

  recordUserMessage(
    conversationId: string,
    content: string,
    source: 'text' | 'voice' | 'android' = 'text'
  ): Message {
    const existingMessages = this.db.getMessages(conversationId, 2);
    const msg = this.db.addMessage(conversationId, 'user', content, { source });

    if (existingMessages.length === 0) {
      const snippet = content.replace(/\s+/g, ' ').trim().slice(0, 52);
      if (snippet) {
        this.db.updateConversationTitle(
          conversationId,
          snippet.length >= 52 ? `${snippet}...` : snippet
        );
      }
    }
    return msg;
  }

  recordAssistantMessage(
    conversationId: string,
    content: string,
    metadata?: MessageMetadata
  ): Message {
    return this.db.addMessage(conversationId, 'assistant', content, metadata);
  }

  buildLlmMessages(
    profile: AssistantProfile,
    conversationId: string,
    options?: ConversationContextOptions
  ): LlmMessage[] {
    const maxHistory = options?.maxHistoryMessages ?? 20;
    const history = this.db.getMessages(conversationId, 200);
    const recent = history.slice(-maxHistory);

    const systemContent = [
      profile.systemPrompt,
      `Response style: ${profile.responseStyle}`,
      `Boundaries:\n- ${profile.capabilityBoundaries.join('\n- ')}`,
    ].join('\n\n');

    const messages: LlmMessage[] = [{ role: 'system', content: systemContent }];

    for (const m of recent) {
      if (m.role === 'user' || m.role === 'assistant') {
        messages.push({ role: m.role, content: m.content });
      }
    }

    return messages;
  }
}
