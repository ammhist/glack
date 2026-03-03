import type { Channel, ChannelAlertLevel } from '../../types';
import { useNotificationStore } from '../../store/notificationStore';

interface ChannelAlertSettingsModalProps {
  channel: Channel;
  onClose: () => void;
}

const OPTIONS: Array<{ value: ChannelAlertLevel; label: string }> = [
  { value: 'none', label: 'No alerts' },
  { value: 'mentions', label: 'Alert when @ed' },
  { value: 'mentions_everyone', label: 'Alert when @ed and at @everyone' },
  { value: 'all', label: 'Alert on all messages' },
];

export function ChannelAlertSettingsModal({ channel, onClose }: ChannelAlertSettingsModalProps) {
  const getEffectiveAlertLevel = useNotificationStore((s) => s.getEffectiveAlertLevel);
  const setChannelAlertLevel = useNotificationStore((s) => s.setChannelAlertLevel);

  const isDm = channel.type === 'dm';
  const selected = getEffectiveAlertLevel(channel.id, channel.type);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-1 text-xl font-bold text-gray-900">Alert Settings</h2>
        <p className="mb-4 text-sm text-gray-500">
          {isDm
            ? 'Direct Messages are always set to alert on all messages.'
            : `Channel: #${channel.name}`}
        </p>

        <div className="space-y-2">
          {OPTIONS.map((option) => (
            <label
              key={option.value}
              className={`flex items-center gap-3 rounded border px-3 py-2 ${
                selected === option.value ? 'border-blue-300 bg-blue-50' : 'border-gray-200'
              } ${isDm ? 'opacity-60' : ''}`}
            >
              <input
                type="radio"
                name="channel-alert-level"
                checked={selected === option.value}
                disabled={isDm}
                onChange={() => {
                  if (!isDm) {
                    setChannelAlertLevel(channel.id, option.value);
                  }
                }}
              />
              <span className="text-sm text-gray-800">{option.label}</span>
            </label>
          ))}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white hover:bg-blue-600"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
