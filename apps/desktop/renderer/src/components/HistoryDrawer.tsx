import { MessageSquare, Plus, Trash2, X } from 'lucide-react';
import type { Conversation } from '@vision/shared-types';

export function HistoryDrawer({
  open,
  conversations,
  activeId,
  onClose,
  onSelect,
  onNewChat,
  onDelete,
}: {
  open: boolean;
  conversations: Conversation[];
  activeId?: string;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-stone-900/15 backdrop-blur-[2px]">
      <div className="flex h-full w-80 flex-col border-l border-stone-200/80 bg-[#FAF9F6] shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200/70 px-5 py-4">
          <h2 className="text-sm font-semibold tracking-wide text-stone-800">Conversation History</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onNewChat}
              className="rounded-lg p-1.5 text-stone-600 hover:bg-stone-200/60 hover:text-stone-900"
              title="New conversation"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/60 hover:text-stone-900"
              title="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {conversations.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-stone-400">
              No conversations yet. Say hello or type a message to begin.
            </p>
          ) : (
            conversations.map((c) => {
              const active = c.id === activeId;
              return (
                <div
                  key={c.id}
                  className={`group flex items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                    active ? 'bg-white shadow-sm ring-1 ring-stone-200' : 'hover:bg-white/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(c.id);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-stone-800">{c.title}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-wider text-stone-400">
                        {c.assistantId}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(c.id)}
                    className="ml-2 hidden rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600 group-hover:block"
                    title="Delete conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
