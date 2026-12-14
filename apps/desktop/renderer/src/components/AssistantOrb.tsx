import type { AssistantId, AssistantProfile, AssistantState } from '@vision/shared-types';

const ORB_GRADIENTS: Record<AssistantId, { core: string; ring: string; border: string }> = {
  vision: {
    core: 'radial-gradient(circle at 35% 30%, #FFFBEB 0%, #FDE68A 32%, #F59E0B 72%, #D97706 100%)',
    ring: 'rgba(245, 158, 11, 0.28)',
    border: '#F59E0B',
  },
  jarvis: {
    core: 'radial-gradient(circle at 35% 30%, #FFF7ED 0%, #FDBA74 32%, #EA580C 72%, #C2410C 100%)',
    ring: 'rgba(234, 88, 12, 0.28)',
    border: '#EA580C',
  },
  friday: {
    core: 'radial-gradient(circle at 35% 30%, #EEF2FF 0%, #C7D2FE 32%, #6366F1 72%, #4338CA 100%)',
    ring: 'rgba(99, 102, 241, 0.28)',
    border: '#6366F1',
  },
  edith: {
    core: 'radial-gradient(circle at 35% 30%, #FEF2F2 0%, #FCA5A5 24%, #991B1B 68%, #1F2937 100%)',
    ring: 'rgba(153, 27, 27, 0.28)',
    border: '#991B1B',
  },
  'wall-e': {
    core: 'radial-gradient(circle at 35% 30%, #FFFFFF 0%, #F1F5F9 40%, #CBD5E1 75%, #64748B 100%)',
    ring: 'rgba(100, 116, 139, 0.25)',
    border: '#64748B',
  },
};

export function MainAssistantOrb({
  assistantId,
  state,
  audioLevel,
  onClick,
}: {
  assistantId: AssistantId;
  state: AssistantState;
  audioLevel: number;
  onClick?: () => void;
}) {
  const palette = ORB_GRADIENTS[assistantId];
  const dynamicScale =
    state === 'listening'
      ? 1 + Math.min(0.18, audioLevel * 0.24)
      : state === 'speaking'
      ? 1 + Math.min(0.14, 0.04 + audioLevel * 0.16)
      : 1;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Active assistant orb (${state})`}
      className="relative flex h-52 w-52 items-center justify-center rounded-full focus:outline-none"
    >
      {/* Expanding rings when speaking */}
      {state === 'speaking' && (
        <>
          <span
            className="animate-ring-expand pointer-events-none absolute inset-0 rounded-full border-2"
            style={{ borderColor: palette.ring }}
          />
          <span
            className="animate-ring-expand pointer-events-none absolute inset-2 rounded-full border"
            style={{ borderColor: palette.ring, animationDelay: '0.55s' }}
          />
        </>
      )}

      {/* Listening aura */}
      {state === 'listening' && (
        <span
          className="pointer-events-none absolute -inset-4 rounded-full transition-transform duration-100"
          style={{
            background: palette.ring,
            transform: `scale(${1 + audioLevel * 0.25})`,
            filter: 'blur(18px)',
          }}
        />
      )}

      {/* Core Orb */}
      <div
        className={`relative h-44 w-44 rounded-full transition-transform duration-150 ${
          state === 'idle' ? 'animate-orb-idle' : ''
        } ${state === 'thinking' ? 'animate-orb-thinking' : ''}`}
        style={{
          background: palette.core,
          transform: state === 'listening' || state === 'speaking' ? `scale(${dynamicScale})` : undefined,
          boxShadow: `0 22px 55px -12px ${palette.ring}, inset 0 -10px 24px rgba(0,0,0,0.08)`,
        }}
      >
        <div className="absolute inset-3 rounded-full bg-white/25 blur-md" />
      </div>
    </button>
  );
}

const SELECTOR_ORDER: AssistantId[] = ['jarvis', 'friday', 'edith', 'wall-e', 'vision'];

export function AssistantSelectorRow({
  assistants,
  selectedId,
  onSelect,
}: {
  assistants: AssistantProfile[];
  selectedId: AssistantId;
  onSelect: (id: AssistantId) => void;
}) {
  const byId = new Map(assistants.map((a) => [a.id, a]));

  return (
    <div className="flex flex-wrap items-center justify-center gap-5">
      {SELECTOR_ORDER.map((id) => {
        const profile = byId.get(id);
        if (!profile) return null;
        const isSelected = id === selectedId;
        const palette = ORB_GRADIENTS[id];

        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            className="group flex flex-col items-center gap-2 focus:outline-none"
          >
            <div
              className={`relative flex h-12 w-12 items-center justify-center rounded-full transition-all duration-200 ${
                isSelected ? 'scale-110 shadow-md' : 'opacity-80 hover:scale-105 hover:opacity-100'
              }`}
              style={{
                background: palette.core,
                boxShadow: isSelected
                  ? `0 0 0 3px #FAF9F6, 0 0 0 5px ${palette.border}, 0 8px 20px -4px ${palette.ring}`
                  : '0 4px 12px rgba(0,0,0,0.08)',
              }}
            />
            <span
              className={`text-xs font-medium tracking-wider transition-colors ${
                isSelected ? 'text-stone-900' : 'text-stone-500 group-hover:text-stone-800'
              }`}
            >
              {profile.displayName}
            </span>
          </button>
        );
      })}
    </div>
  );
}
