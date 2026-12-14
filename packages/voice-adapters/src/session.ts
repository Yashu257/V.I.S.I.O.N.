import type { AssistantState } from '@vision/shared-types';

export class SentenceChunker {
  private buffer = '';

  push(delta: string): string[] {
    this.buffer += delta;
    const chunks: string[] = [];

    // Split on sentence boundaries followed by whitespace or end-of-line
    const regex = /([.!?]+(?:\s+|$)|\n+)/;
    while (true) {
      const match = regex.exec(this.buffer);
      if (!match) break;
      const endIdx = match.index + match[0].length;
      const candidate = this.buffer.slice(0, endIdx).trim();
      this.buffer = this.buffer.slice(endIdx);
      if (candidate.length > 0) {
        chunks.push(candidate);
      }
    }

    // Flush long clauses so voice stays responsive
    if (this.buffer.length > 160) {
      const lastSpace = this.buffer.lastIndexOf(' ', 140);
      const splitAt = lastSpace > 40 ? lastSpace : 140;
      const chunk = this.buffer.slice(0, splitAt).trim();
      this.buffer = this.buffer.slice(splitAt).trimStart();
      if (chunk.length > 0) {
        chunks.push(chunk);
      }
    }

    return chunks;
  }

  flush(): string | null {
    const rest = this.buffer.trim();
    this.buffer = '';
    return rest.length > 0 ? rest : null;
  }

  reset(): void {
    this.buffer = '';
  }
}

export class VoiceSessionController {
  private state: AssistantState = 'idle';
  private generation = 0;
  private activeAbortController: AbortController | null = null;

  getState(): AssistantState {
    return this.state;
  }

  getGeneration(): number {
    return this.generation;
  }

  setState(next: AssistantState): void {
    this.state = next;
  }

  beginTurn(): { generation: number; signal: AbortSignal } {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
    }
    this.generation += 1;
    this.activeAbortController = new AbortController();
    return {
      generation: this.generation,
      signal: this.activeAbortController.signal,
    };
  }

  isCurrent(generation: number): boolean {
    return this.generation === generation;
  }

  interrupt(): number {
    this.generation += 1;
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.state = 'listening';
    return this.generation;
  }

  completeTurn(generation: number): void {
    if (this.generation === generation) {
      this.activeAbortController = null;
      this.state = 'idle';
    }
  }
}
