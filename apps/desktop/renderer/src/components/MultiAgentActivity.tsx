import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type { AssistantId } from '@vision/shared-types';

export interface ActivityStep {
  id: string;
  assistantId: AssistantId;
  label: string;
  status: 'running' | 'done' | 'failed';
  latencyMs?: number;
}

export function MultiAgentActivity({ steps }: { steps: ActivityStep[] }) {
  if (steps.length === 0) return null;

  return (
    <div className="w-full max-w-xl rounded-xl border border-stone-200/80 bg-white/70 px-3.5 py-2.5 text-[11px] text-stone-600 shadow-xs backdrop-blur-xs">
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
        Orchestration Activity
      </div>
      <div className="space-y-1">
        {steps.map((step) => (
          <div key={step.id} className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {step.status === 'running' ? (
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-500" />
              ) : step.status === 'failed' ? (
                <AlertCircle className="h-3 w-3 shrink-0 text-red-500" />
              ) : (
                <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
              )}
              <span className="truncate">{step.label}</span>
            </div>
            {step.latencyMs !== undefined && (
              <span className="shrink-0 font-mono text-[10px] text-stone-400">
                {(step.latencyMs / 1000).toFixed(1)}s
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
