import { RefreshCw, Smartphone, X } from 'lucide-react';
import type { UserSettings } from '@vision/shared-types';

export function SettingsDrawer({
  open,
  settings,
  audioDevices,
  startupEnabled,
  pairingCode,
  onClose,
  onUpdateSettings,
  onToggleStartup,
  onRefreshPairingCode,
}: {
  open: boolean;
  settings: UserSettings | null;
  audioDevices: MediaDeviceInfo[];
  startupEnabled: boolean;
  pairingCode: string | null;
  onClose: () => void;
  onUpdateSettings: (patch: {
    startupEnabled?: boolean;
    voiceSettings?: Partial<UserSettings['voiceSettings']>;
  }) => void;
  onToggleStartup: (enabled: boolean) => void;
  onRefreshPairingCode: () => void;
}) {
  if (!open || !settings) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-stone-900/15 backdrop-blur-[2px]">
      <div className="flex h-full w-96 flex-col border-l border-stone-200/80 bg-[#FAF9F6] shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200/70 px-5 py-4">
          <h2 className="text-sm font-semibold tracking-wide text-stone-800">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/60 hover:text-stone-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5 text-sm">
          {/* Audio Input */}
          <section className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500">
              Microphone Device
            </label>
            <select
              value={settings.voiceSettings.inputDeviceId}
              onChange={(e) =>
                onUpdateSettings({ voiceSettings: { inputDeviceId: e.target.value } })
              }
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-800 focus:border-stone-400 focus:outline-none"
            >
              <option value="default">System Default Microphone</option>
              {audioDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microphone (${d.deviceId.slice(0, 8)})`}
                </option>
              ))}
            </select>
          </section>

          {/* Voice Toggles */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Voice &amp; Interruption
            </h3>
            <label className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 ring-1 ring-stone-200/80">
              <span className="text-xs font-medium text-stone-700">Barge-in Interruption</span>
              <input
                type="checkbox"
                checked={settings.voiceSettings.bargeInEnabled}
                onChange={(e) =>
                  onUpdateSettings({ voiceSettings: { bargeInEnabled: e.target.checked } })
                }
                className="h-4 w-4 accent-amber-500"
              />
            </label>
            <label className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 ring-1 ring-stone-200/80">
              <span className="text-xs font-medium text-stone-700">Echo Cancellation</span>
              <input
                type="checkbox"
                checked={settings.voiceSettings.echoCancellation}
                onChange={(e) =>
                  onUpdateSettings({ voiceSettings: { echoCancellation: e.target.checked } })
                }
                className="h-4 w-4 accent-amber-500"
              />
            </label>
            <label className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 ring-1 ring-stone-200/80">
              <span className="text-xs font-medium text-stone-700">Noise Suppression</span>
              <input
                type="checkbox"
                checked={settings.voiceSettings.noiseSuppression}
                onChange={(e) =>
                  onUpdateSettings({ voiceSettings: { noiseSuppression: e.target.checked } })
                }
                className="h-4 w-4 accent-amber-500"
              />
            </label>
          </section>

          {/* Windows Startup */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Windows Startup
            </h3>
            <label className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2.5 ring-1 ring-stone-200/80">
              <span className="text-xs font-medium text-stone-700">
                Launch VISION automatically at login
              </span>
              <input
                type="checkbox"
                checked={startupEnabled}
                onChange={(e) => onToggleStartup(e.target.checked)}
                className="h-4 w-4 accent-amber-500"
              />
            </label>
          </section>

          {/* Android Companion Pairing */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500">
                <Smartphone className="h-3.5 w-3.5" />
                Android Companion Pairing
              </h3>
              <button
                type="button"
                onClick={onRefreshPairingCode}
                className="rounded p-1 text-stone-500 hover:bg-stone-200/70 hover:text-stone-800"
                title="Refresh pairing code"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="rounded-xl bg-white p-3.5 ring-1 ring-stone-200/80">
              <p className="text-[11px] text-stone-500">
                Enter this 6-digit code in the VISION Android app to pair securely:
              </p>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-[0.25em] text-stone-900">
                {pairingCode ?? '------'}
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
