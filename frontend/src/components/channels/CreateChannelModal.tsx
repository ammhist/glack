import { useState, FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { channelsApi } from '../../api/channels';

interface CreateChannelModalProps {
  onClose: () => void;
}

export function CreateChannelModal({ onClose }: CreateChannelModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<'text' | 'voice' | 'whiteboard'>('text');
  const [description, setDescription] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const response = await channelsApi.create(
        name.toLowerCase().replace(/\s+/g, '-'),
        type,
        description || undefined
      );
      // Don't add locally - WebSocket will broadcast it to all clients
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create channel');
    } finally {
      setIsLoading(false);
    }
  };

  const formContent = (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {error}
        </div>
      )}

      <div>
        <label className="mb-2 block text-sm font-medium text-sidebar-text">
          Channel Type
        </label>
        <div className="flex gap-4">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="type"
              value="text"
              checked={type === 'text'}
              onChange={() => setType('text')}
              className="text-sidebar-active focus:ring-sidebar-active"
            />
            <span className="text-sm text-sidebar-text">Text</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="type"
              value="voice"
              checked={type === 'voice'}
              onChange={() => setType('voice')}
              className="text-sidebar-active focus:ring-sidebar-active"
            />
            <span className="text-sm text-sidebar-text">Voice</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="type"
              value="whiteboard"
              checked={type === 'whiteboard'}
              onChange={() => setType('whiteboard')}
              className="text-sidebar-active focus:ring-sidebar-active"
            />
            <span className="text-sm text-sidebar-text">Whiteboard</span>
          </label>
        </div>
      </div>

      <div>
        <label
          htmlFor="channel-name"
          className="mb-1 block text-sm font-medium text-sidebar-text"
        >
          Channel Name
        </label>
        <input
          id="channel-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded border border-channel-border bg-channel px-3 py-2 text-sidebar-text placeholder:text-sidebar-muted focus:border-sidebar-active focus:outline-none focus:ring-1 focus:ring-sidebar-active"
          placeholder="new-channel"
          required
          autoFocus
        />
      </div>

      <div>
        <label
          htmlFor="channel-description"
          className="mb-1 block text-sm font-medium text-sidebar-text"
        >
          Description{' '}
          <span className="text-sidebar-muted">(optional)</span>
        </label>
        <input
          id="channel-description"
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded border border-channel-border bg-channel px-3 py-2 text-sidebar-text placeholder:text-sidebar-muted focus:border-sidebar-active focus:outline-none focus:ring-1 focus:ring-sidebar-active"
          placeholder="What's this channel about?"
        />
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded px-4 py-2 text-sm font-medium text-sidebar-text hover:bg-message-hover"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isLoading || !name.trim()}
          className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoading ? 'Creating...' : 'Create Channel'}
        </button>
      </div>
    </form>
  );

  return createPortal(
    <>
      {/* Desktop */}
      <div className="fixed inset-0 z-50 hidden items-center justify-center bg-black/50 md:flex" onClick={onClose}>
        <div className="w-full max-w-md rounded-lg border border-channel-border bg-menu-bg p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
          <h2 className="mb-4 text-xl font-bold text-sidebar-text">Create Channel</h2>
          {formContent}
        </div>
      </div>

      {/* Mobile full-screen */}
      <div className="fixed inset-0 z-50 flex flex-col bg-menu-bg md:hidden">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-channel-border px-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-sidebar-text active:bg-message-hover"
            aria-label="Close create channel"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <span className="text-sm font-semibold text-sidebar-text">Create Channel</span>
          <div className="w-10" />
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {formContent}
        </div>
      </div>
    </>,
    document.body
  );
}
