import { useCallback, useEffect, useRef } from 'react';
import { Tldraw, Editor, getSnapshot, loadSnapshot } from 'tldraw';
import 'tldraw/tldraw.css';
import { whiteboardApi } from '../../api/whiteboard';
import { useWebSocket } from '../../hooks/useWebSocket';
import { useWhiteboardStore } from '../../store/whiteboardStore';
import type { Channel } from '../../types';

const TLDRAW_LICENSE_KEY = import.meta.env.VITE_TLDRAW_LICENSE_KEY;

interface WhiteboardRoomProps {
  channel: Channel;
}

export function WhiteboardRoom({ channel }: WhiteboardRoomProps) {
  const { send, subscribeChannel, unsubscribeChannel } = useWebSocket();
  const { setEditor, getEditor, clearEditor, setActiveChannel } = useWhiteboardStore();
  const saveTimer = useRef<number | null>(null);
  const isLoadingSnapshot = useRef(false);
  const unlistenRef = useRef<(() => void) | null>(null);

  // Save snapshot to server (debounced)
  const saveSnapshot = useCallback(
    (editor: Editor) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        try {
          const snap = getSnapshot(editor.store);
          whiteboardApi.saveSnapshot(channel.id, JSON.stringify(snap)).catch(console.error);
        } catch (e) {
          console.error('Failed to get snapshot:', e);
        }
      }, 2000);
    },
    [channel.id]
  );

  const handleMount = useCallback(
    (editor: Editor) => {
      // Check if we already have an editor for this channel
      const existingEditor = getEditor(channel.id);
      if (existingEditor && existingEditor !== editor) {
        // Clean up the old editor
        existingEditor.dispose();
      }

      setEditor(channel.id, editor);
      setActiveChannel(channel.id);

      // Load saved snapshot asynchronously if not already loaded
      if (!isLoadingSnapshot.current) {
        isLoadingSnapshot.current = true;
        whiteboardApi
          .getSnapshot(channel.id)
          .then((response) => {
            if (response.snapshot && response.snapshot !== '{}') {
              try {
                const snap = JSON.parse(response.snapshot);
                loadSnapshot(editor.store, snap);
              } catch (e) {
                console.error('Failed to load snapshot:', e);
              }
            }
          })
          .catch((e) => {
            console.error('Failed to fetch snapshot:', e);
          })
          .finally(() => {
            isLoadingSnapshot.current = false;
          });
      }

      // Listen for local changes and broadcast via WebSocket.
      // Send changes as a JSON string so the Erlang backend passes them
      // through untouched (avoids jiffy re-encoding mangling tldraw records).
      if (unlistenRef.current) {
        unlistenRef.current();
      }
      
      unlistenRef.current = editor.store.listen(
        (entry) => {
          if (entry.source !== 'user') return;

          const changes = entry.changes;
          const payload = JSON.stringify({
            added: changes.added,
            updated: Object.fromEntries(
              Object.entries(changes.updated).map(([k, [, to]]) => [k, to])
            ),
            removed: changes.removed,
          });

          send({
            type: 'whiteboard_update',
            channel_id: channel.id,
            changes: payload,
          });

          saveSnapshot(editor);
        },
        { source: 'user', scope: 'document' }
      );
    },
    [channel.id, send, saveSnapshot, setEditor, getEditor, setActiveChannel]
  );

  // Subscribe to channel for WS events
  useEffect(() => {
    subscribeChannel(channel.id);
    setActiveChannel(channel.id);
    
    return () => {
      unsubscribeChannel(channel.id);
    };
  }, [channel.id, subscribeChannel, unsubscribeChannel, setActiveChannel]);

  // Cleanup and save on unmount
  useEffect(() => {
    return () => {
      // Clear the timer
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      
      // Stop listening to changes
      if (unlistenRef.current) {
        unlistenRef.current();
        unlistenRef.current = null;
      }
      
      // Final save on unmount
      const editor = getEditor(channel.id);
      if (editor) {
        try {
          const snap = getSnapshot(editor.store);
          whiteboardApi.saveSnapshot(channel.id, JSON.stringify(snap)).catch(() => {});
        } catch {
          // editor may already be disposed
        }
      }
      
      // Note: We DON'T clear the editor here so state persists when switching channels
      // The editor will be disposed when the component is truly unmounted (app closes)
    };
  }, [channel.id, getEditor]);

  return (
    <div className="flex flex-1 flex-col" style={{ minHeight: 0 }}>
      <div className="hidden h-12 items-center border-b border-channel-border px-4 md:flex">
        <svg
          className="mr-2 h-5 w-5 text-gray-500"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
          />
        </svg>
        <h2 className="font-semibold text-sidebar-text">{channel.name}</h2>
        {channel.description && (
          <span className="ml-2 text-sm text-gray-500">| {channel.description}</span>
        )}
      </div>
      <div className="relative flex-1 overflow-hidden" style={{ minHeight: 0 }}>
        <div style={{ position: 'absolute', inset: 0 }}>
          <Tldraw onMount={handleMount} licenseKey={TLDRAW_LICENSE_KEY} />
        </div>
      </div>
    </div>
  );
}
