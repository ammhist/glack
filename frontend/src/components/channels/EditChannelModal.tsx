import { FormEvent, useState } from 'react';
import type { Channel } from '../../types';
import { channelsApi } from '../../api/channels';

interface EditChannelModalProps {
  channel: Channel;
  onClose: () => void;
}

export function EditChannelModal({ channel, onClose }: EditChannelModalProps) {
  const [name, setName] = useState(channel.name);
  const [description, setDescription] = useState(channel.description || '');
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      await channelsApi.update(channel.id, {
        name: name.toLowerCase().replace(/\s+/g, '-'),
        description: description || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update channel');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    const ok = confirm(`Delete #${channel.name}? This cannot be undone.`);
    if (!ok) return;

    setError('');
    setIsDeleting(true);
    try {
      await channelsApi.delete(channel.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete channel');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
        <h2 className="mb-4 text-xl font-bold text-gray-900">Edit Channel</h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-600">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Channel Type</label>
            <input
              type="text"
              value={channel.type === 'text' ? 'Text' : 'Voice'}
              disabled
              className="w-full rounded border border-gray-200 bg-gray-100 px-3 py-2 text-gray-600"
            />
          </div>

          <div>
            <label htmlFor="edit-channel-name" className="mb-1 block text-sm font-medium text-gray-700">
              Channel Name
            </label>
            <input
              id="edit-channel-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-gray-900 placeholder:text-gray-400 focus:border-sidebar-active focus:outline-none focus:ring-1 focus:ring-sidebar-active"
              required
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="edit-channel-description" className="mb-1 block text-sm font-medium text-gray-700">
              Description <span className="text-gray-400">(optional)</span>
            </label>
            <input
              id="edit-channel-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-gray-900 placeholder:text-gray-400 focus:border-sidebar-active focus:outline-none focus:ring-1 focus:ring-sidebar-active"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting || isLoading}
              className="rounded bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDeleting ? 'Deleting...' : 'Delete Channel'}
            </button>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isLoading || isDeleting || !name.trim()}
                className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isLoading ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
