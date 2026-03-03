import { useState } from 'react';
import { ChannelItem } from './ChannelItem';
import type { Channel } from '../../types';

interface ChannelListProps {
  title: string;
  channels: Channel[];
  type: 'text' | 'voice' | 'whiteboard' | 'dm';
  onAdd?: () => void;
}

export function ChannelList({ title, channels, onAdd }: ChannelListProps) {
  const [isExpanded, setIsExpanded] = useState(true);

  return (
    <div className="px-2 py-3">
      <div className="mb-1 flex w-full items-center justify-between px-2 text-xs font-semibold uppercase tracking-wide text-sidebar-muted">
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex items-center gap-1 hover:text-sidebar-text"
        >
          <svg
            className={`h-3 w-3 transform transition-transform ${
              isExpanded ? 'rotate-0' : '-rotate-90'
            }`}
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <path
              fillRule="evenodd"
              d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
              clipRule="evenodd"
            />
          </svg>
          <span>{title}</span>
        </button>
        {onAdd && (
          <button
            onClick={onAdd}
            className="rounded p-0.5 hover:bg-sidebar-hover hover:text-sidebar-text"
            title={`Create ${title.toLowerCase()}`}
          >
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        )}
      </div>

      {isExpanded && (
        <div className="space-y-0.5">
          {channels.map((channel) => (
            <ChannelItem key={channel.id} channel={channel} />
          ))}
          {channels.length === 0 && (
            <div className="px-2 py-1 text-sm text-sidebar-muted">
              No channels yet
            </div>
          )}
        </div>
      )}
    </div>
  );
}
