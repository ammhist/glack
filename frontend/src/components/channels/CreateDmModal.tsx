import { FormEvent, useEffect, useMemo, useState } from 'react';
import { usersApi } from '../../api/users';
import { UserAvatar } from '../common/UserAvatar';
import { dmsApi } from '../../api/dms';
import { useAuthStore } from '../../store/authStore';
import { useChannelStore } from '../../store/channelStore';
import type { User } from '../../types';

interface CreateDmModalProps {
  onClose: () => void;
}

export function CreateDmModal({ onClose }: CreateDmModalProps) {
  const currentUser = useAuthStore((s) => s.user);
  const addChannel = useChannelStore((s) => s.addChannel);
  const selectChannel = useChannelStore((s) => s.selectChannel);

  const [users, setUsers] = useState<User[]>([]);
  const [query, setQuery] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    usersApi
      .list()
      .then((res) => setUsers(res.users || []))
      .catch(() => setError('Failed to load users'));
  }, []);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users
      .filter((u) => u.id !== currentUser?.id)
      .filter((u) => {
        if (!q) return true;
        return (
          u.username.toLowerCase().includes(q) ||
          u.display_name.toLowerCase().includes(q)
        );
      })
      .slice(0, 100);
  }, [users, currentUser?.id, query]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;

    setIsLoading(true);
    setError('');
    try {
      const response = await dmsApi.create(selectedUserId);
      addChannel(response.channel);
      selectChannel(response.channel.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open DM');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-lg rounded-lg border border-channel-border bg-menu-bg p-6 shadow-xl">
        <h2 className="mb-4 text-xl font-bold text-sidebar-text">New Direct Message</h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="dm-search" className="mb-1 block text-sm font-medium text-sidebar-text">
              Search user
            </label>
            <input
              id="dm-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded border border-channel-border bg-channel px-3 py-2 text-sidebar-text placeholder:text-sidebar-muted focus:border-sidebar-active focus:outline-none focus:ring-1 focus:ring-sidebar-active"
              placeholder="Type a name..."
              autoFocus
            />
          </div>

          <div className="max-h-72 overflow-y-auto rounded border border-channel-border bg-channel">
            {candidates.length === 0 && (
              <div className="px-3 py-4 text-sm text-sidebar-muted">No users found</div>
            )}
            {candidates.map((user) => (
              <label
                key={user.id}
                className="flex cursor-pointer items-center gap-3 border-b border-channel-border px-3 py-2 last:border-b-0 hover:bg-message-hover"
              >
                <input
                  type="radio"
                  name="dm-user"
                  value={user.id}
                  checked={selectedUserId === user.id}
                  onChange={() => setSelectedUserId(user.id)}
                  className="accent-sidebar-active"
                />
                <UserAvatar displayName={user.display_name} username={user.username} size="md" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-sidebar-text">{user.display_name}</div>
                  <div className="truncate text-xs text-sidebar-muted">@{user.username}</div>
                </div>
              </label>
            ))}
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
              disabled={isLoading || !selectedUserId}
              className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? 'Opening...' : 'Open DM'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
