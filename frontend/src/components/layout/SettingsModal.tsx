import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSettingsStore } from '../../store/settingsStore';
import { useAuthStore } from '../../store/authStore';
import { usersApi } from '../../api/users';
import { mediaApi } from '../../api/media';
import { normalizeMediaUrl } from '../../utils/mediaUrl';
import globalsCss from '../../styles/globals.css?raw';
import globalsDarkCss from '../../styles/globals-dark.css?raw';

interface SettingsModalProps {
  onClose: () => void;
}

type SettingsTab = 'account' | 'theme' | 'audio';

async function compressAvatarTo256(file: File): Promise<File> {
  const imageUrl = URL.createObjectURL(file);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to read image'));
      img.src = imageUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas not available');
    }

    const sourceSize = Math.min(image.width, image.height);
    const sx = Math.floor((image.width - sourceSize) / 2);
    const sy = Math.floor((image.height - sourceSize) / 2);

    ctx.clearRect(0, 0, 256, 256);
    ctx.drawImage(image, sx, sy, sourceSize, sourceSize, 0, 0, 256, 256);

    const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const outputExt = outputType === 'image/png' ? 'png' : 'jpg';

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (!result) {
            reject(new Error('Failed to compress image'));
            return;
          }
          resolve(result);
        },
        outputType,
        0.88
      );
    });

    return new File([blob], `avatar-${Date.now()}.${outputExt}`, { type: outputType });
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

const BASE_TABS: Array<[SettingsTab, string]> = [
  ['account', 'Account'],
  ['theme', 'Theme'],
  ['audio', 'Audio'],
];

export function SettingsModal({ onClose }: SettingsModalProps) {
  const currentUser = useAuthStore((s) => s.user);

  const TABS: Array<[SettingsTab, string]> = BASE_TABS;
  const setAuthUser = useAuthStore((s) => s.setUser);
  const audioInputDeviceId = useSettingsStore((s) => s.audioInputDeviceId);
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId);
  const echoCancellation = useSettingsStore((s) => s.echoCancellation);
  const noiseSuppression = useSettingsStore((s) => s.noiseSuppression);
  const autoGainControl = useSettingsStore((s) => s.autoGainControl);
  const voiceInputSensitivity = useSettingsStore((s) => s.voiceInputSensitivity);
  const setAudioInputDeviceId = useSettingsStore((s) => s.setAudioInputDeviceId);
  const setAudioOutputDeviceId = useSettingsStore((s) => s.setAudioOutputDeviceId);
  const setEchoCancellation = useSettingsStore((s) => s.setEchoCancellation);
  const setNoiseSuppression = useSettingsStore((s) => s.setNoiseSuppression);
  const setAutoGainControl = useSettingsStore((s) => s.setAutoGainControl);
  const setVoiceInputSensitivity = useSettingsStore((s) => s.setVoiceInputSensitivity);

  const [activeTab, setActiveTab] = useState<SettingsTab>('account');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);
  const [displayName, setDisplayName] = useState(currentUser?.display_name || '');
  const [avatarUrl, setAvatarUrl] = useState(normalizeMediaUrl(currentUser?.avatar_url));
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState(normalizeMediaUrl(currentUser?.avatar_url));
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [customThemes, setCustomThemes] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedTheme, setSelectedTheme] = useState('light');
  const [newThemeName, setNewThemeName] = useState('');
  const [showSaveTheme, setShowSaveTheme] = useState(false);
  const [pendingThemeCSS, setPendingThemeCSS] = useState('');
  const [isMicTesting, setIsMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micTestError, setMicTestError] = useState('');
  const [permissionError, setPermissionError] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const cssUploadInputRef = useRef<HTMLInputElement>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAudioContextRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micRafRef = useRef<number | null>(null);

  const audioInputs = useMemo(
    () => devices.filter((d) => d.kind === 'audioinput' && d.deviceId),
    [devices]
  );
  const audioOutputs = useMemo(
    () => devices.filter((d) => d.kind === 'audiooutput' && d.deviceId),
    [devices]
  );

  // True when devices were enumerated but none have labels, meaning permission hasn't
  // been granted yet (or was granted only for the "default" virtual device).
  const needsPermission = useMemo(() => {
    const inputs = devices.filter((d) => d.kind === 'audioinput');
    return inputs.length > 0 && inputs.every((d) => !d.label);
  }, [devices]);

  // loadDevices without requesting permission — safe to call on mount.
  const enumerateDevices = async () => {
    if (navigator.mediaDevices?.enumerateDevices) {
      const list = await navigator.mediaDevices.enumerateDevices();
      const seen = new Set<string>();
      const normalized = list.filter((d) => {
        const key = `${d.kind}:${d.deviceId || ''}:${d.label || ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      normalized.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
        return (a.label || a.deviceId).localeCompare(b.label || b.deviceId);
      });
      setDevices(normalized);
    }
  };

const loadDevices = async (existingStream?: MediaStream) => {
    let stream: MediaStream | null = existingStream ?? null;
    // If no stream was passed in, try to acquire one now.
    // Note: caller should pass an already-open stream when calling from a button
    // click so that getUserMedia happens synchronously in the gesture handler.
    if (!stream && navigator.mediaDevices?.getUserMedia) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        // permission denied or unavailable; continue with whatever the browser exposes
      }
    }
    setIsLoadingDevices(true);
    try {

      if (navigator.mediaDevices?.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices();
        const seen = new Set<string>();
        const normalized = list.filter((d) => {
          const key = `${d.kind}:${d.deviceId || ''}:${d.label || ''}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        normalized.sort((a, b) => {
          if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
          return (a.label || a.deviceId).localeCompare(b.label || b.deviceId);
        });

        setDevices(normalized);
      }
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
      setIsLoadingDevices(false);
    }
  };

  const ensureMicPermission = async (): Promise<boolean> => {
    setPermissionError('');

    // Check Permissions API first if available
    if (navigator.permissions?.query) {
      try {
        const result = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (result.state === 'denied') {
          setPermissionError('Microphone access is blocked. Please allow it in your browser\'s site settings and refresh.');
          return false;
        }
      } catch {
        // Permissions API not fully supported; fall through to getUserMedia
      }
    }

    // Request permission via getUserMedia (triggers browser prompt if needed).
    // loadDevices() is called while the stream is still open so Bluetooth devices
    // are visible during enumeration, then the stream is stopped afterwards.
    if (navigator.mediaDevices?.getUserMedia) {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // Pass the already-open stream so loadDevices doesn't need to open another one.
        await loadDevices(stream);
        return true;
      } catch (err) {
        if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
          setPermissionError('Microphone access was denied. Please allow it in your browser and try again.');
        } else {
          setPermissionError('Could not access microphone. Please check your device settings.');
        }
        return false;
      } finally {
        stream?.getTracks().forEach((t) => t.stop());
      }
    }

    return true;
  };

  const stopMicTest = () => {
    if (micRafRef.current != null) {
      window.cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }

    micAnalyserRef.current = null;

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (micAudioContextRef.current) {
      micAudioContextRef.current.close().catch(() => {});
      micAudioContextRef.current = null;
    }

    setIsMicTesting(false);
    setMicLevel(0);
  };

  const startMicTest = async () => {
    stopMicTest();
    setMicTestError('');

    try {
      const constraints: MediaTrackConstraints = {
        echoCancellation,
        noiseSuppression,
        autoGainControl,
      };

      if (audioInputDeviceId) {
        constraints.deviceId = { exact: audioInputDeviceId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      const audioContext = new window.AudioContext();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);

      micStreamRef.current = stream;
      micAudioContextRef.current = audioContext;
      micAnalyserRef.current = analyser;
      setIsMicTesting(true);

      const buffer = new Uint8Array(analyser.fftSize);
      let smoothLevel = 0;

      const tick = () => {
        if (!micAnalyserRef.current) return;
        analyser.getByteTimeDomainData(buffer);

        let sum = 0;
        for (let i = 0; i < buffer.length; i += 1) {
          const normalized = (buffer[i] - 128) / 128;
          sum += normalized * normalized;
        }

        const rms = Math.sqrt(sum / buffer.length);
        const instant = Math.min(
          100,
          Math.max(0, Math.round((Math.log10(1 + rms * 500) / Math.log10(501)) * 100))
        );
        smoothLevel = Math.round(smoothLevel * 0.7 + instant * 0.3);
        setMicLevel(smoothLevel);

        micRafRef.current = window.requestAnimationFrame(tick);
      };

      micRafRef.current = window.requestAnimationFrame(tick);
    } catch (error) {
      setMicTestError(error instanceof Error ? error.message : 'Unable to access microphone for testing');
      stopMicTest();
    }
  };

  useEffect(() => {
    // On mount just enumerate — don't call getUserMedia yet, it requires a user
    // gesture on mobile and will silently fail, leaving devices with no labels.
    enumerateDevices().catch(() => {});

    const handleDeviceChange = () => {
      loadDevices().catch(() => {});
    };

    if (navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      };
    }
  }, []);

  useEffect(() => {
    return () => {
      stopMicTest();
    };
  }, []);

  useEffect(() => {
    setDisplayName(currentUser?.display_name || '');
    setAvatarUrl(normalizeMediaUrl(currentUser?.avatar_url));
    if (!avatarFile) {
      setAvatarPreviewUrl(normalizeMediaUrl(currentUser?.avatar_url));
    }
  }, [currentUser?.display_name, currentUser?.avatar_url]);

  useEffect(() => {
    if (!avatarFile) return;
    const objectUrl = URL.createObjectURL(avatarFile);
    setAvatarPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [avatarFile]);

  // Load custom themes and active theme on mount
  useEffect(() => {
    const loadThemes = async () => {
      try {
        const { themes } = await usersApi.listThemes();
        setCustomThemes(themes);
      } catch (error) {
        console.error('Failed to load themes list:', error);
        setCustomThemes([]);
      }
      
      // Load active theme from localStorage
      const savedTheme = localStorage.getItem('activeTheme') || 'light';
      setSelectedTheme(savedTheme);
    };
    
    loadThemes();
  }, []);

  const applyTheme = async (themeId: string) => {
    try {
      let cssContent = '';
      
      if (themeId === 'light') {
        cssContent = globalsCss;
      } else if (themeId === 'dark') {
        cssContent = globalsDarkCss;
      } else {
        const { css_content } = await usersApi.getTheme(themeId);
        cssContent = css_content;
      }
      
      // Parse and apply CSS variables
      const varPattern = /--(color-[a-z-]+):\s*([^;]+);/g;
      let match;
      
      while ((match = varPattern.exec(cssContent)) !== null) {
        const [, varName, value] = match;
        document.documentElement.style.setProperty(`--${varName}`, value.trim());
      }
      
      // Save selection to localStorage
      localStorage.setItem('activeTheme', themeId);
      
      setSelectedTheme(themeId);
    } catch (error) {
      console.error('Failed to apply theme:', error);
      alert('Failed to apply theme: ' + (error instanceof Error ? error.message : 'Unknown error'));
    }
  };

  const tabContent = (
    <>
      {activeTab === 'account' && (
        <div className="space-y-5">
          <h3 className="text-lg font-semibold text-sidebar-text">Account</h3>

          <div className="flex items-center gap-4">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border border-channel-border bg-sidebar-hover">
              {avatarPreviewUrl ? (
                <img src={avatarPreviewUrl} alt="Avatar preview" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-lg font-semibold text-sidebar-muted">
                  {(displayName?.[0] || currentUser?.username?.[0] || '?').toUpperCase()}
                </div>
              )}
            </div>
            <div>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (!file.type.startsWith('image/')) {
                    alert('Please select an image file.');
                    return;
                  }
                  setAvatarFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="rounded border border-channel-border bg-menu-bg px-3 py-2.5 text-base font-medium text-sidebar-text active:bg-message-hover hover:bg-message-hover"
              >
                Upload avatar
              </button>
              <p className="mt-1 text-sm text-sidebar-muted">Auto-cropped to 256x256.</p>
            </div>
          </div>

          <label className="block text-sm text-sidebar-text">
            Nickname
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
              placeholder="Display name"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSavingProfile || !displayName.trim()}
              onClick={async () => {
                setIsSavingProfile(true);
                try {
                  let nextAvatarUrl = avatarUrl;
                  if (avatarFile) {
                    const compressed = await compressAvatarTo256(avatarFile);
                    const uploaded = await mediaApi.upload(compressed);
                    nextAvatarUrl = uploaded.media_url;
                  }

                  const response = await usersApi.updateMeProfile(displayName.trim(), nextAvatarUrl);
                  setAuthUser(response.user);
                  setAvatarUrl(normalizeMediaUrl(response.user.avatar_url));
                  setAvatarPreviewUrl(normalizeMediaUrl(response.user.avatar_url));
                  setAvatarFile(null);
                } catch (error) {
                  alert(error instanceof Error ? error.message : 'Failed to update profile');
                } finally {
                  setIsSavingProfile(false);
                }
              }}
              className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white active:bg-blue-700 hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSavingProfile ? 'Saving...' : 'Save profile'}
            </button>
          </div>

          <div className="space-y-3 border-t border-channel-border pt-4">
            <h4 className="text-sm font-semibold text-sidebar-text">Password</h4>
            <label className="block text-sm text-sidebar-text">
              Current password
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
              />
            </label>

            <label className="block text-sm text-sidebar-text">
              New password
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
              />
            </label>

            <label className="block text-sm text-sidebar-text">
              Confirm new password
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
              />
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={
                  isSavingPassword ||
                  !currentPassword ||
                  !newPassword ||
                  newPassword !== confirmPassword
                }
                onClick={async () => {
                  if (newPassword !== confirmPassword) {
                    alert('New passwords do not match');
                    return;
                  }

                  setIsSavingPassword(true);
                  try {
                    await usersApi.updateMePassword(currentPassword, newPassword);
                    setCurrentPassword('');
                    setNewPassword('');
                    setConfirmPassword('');
                    alert('Password updated');
                  } catch (error) {
                    alert(error instanceof Error ? error.message : 'Failed to update password');
                  } finally {
                    setIsSavingPassword(false);
                  }
                }}
                className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white active:bg-blue-700 hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSavingPassword ? 'Saving...' : 'Change password'}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'theme' && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold text-sidebar-text">Theme</h3>
          
          <label className="block text-sm text-sidebar-text">
            Active Theme
            <select
              value={selectedTheme}
              onChange={(e) => applyTheme(e.target.value)}
              className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              {customThemes.map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-3 border-t border-channel-border pt-4">
            <h4 className="text-sm font-semibold text-sidebar-text">Custom Themes</h4>
            <p className="text-xs text-sidebar-muted">
              Upload a custom theme CSS file to create your own theme.
            </p>
            
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const cssContent = selectedTheme === 'dark' ? globalsDarkCss : globalsCss;
                  const blob = new Blob([cssContent], { type: 'text/css' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `glack-theme-${selectedTheme}-${Date.now()}.css`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                className="rounded border border-channel-border px-4 py-2 text-sm text-sidebar-text hover:bg-message-hover"
              >
                Download {selectedTheme === 'dark' ? 'Dark' : selectedTheme === 'light' ? 'Light' : 'Current'} Theme
              </button>

              <input
                ref={cssUploadInputRef}
                type="file"
                accept=".css,text/css"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;

                  const reader = new FileReader();
                  reader.onload = async (event) => {
                    const cssText = event.target?.result as string;
                    setPendingThemeCSS(cssText);
                    setShowSaveTheme(true);
                  };
                  
                  reader.readAsText(file);
                  e.target.value = '';
                }}
              />
              
              <button
                type="button"
                onClick={() => cssUploadInputRef.current?.click()}
                className="rounded bg-accent-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
              >
                Upload Theme
              </button>
            </div>

            {showSaveTheme && (
              <div className="space-y-2 rounded border border-channel-border bg-sidebar-bg p-3">
                <label className="block text-sm text-sidebar-text">
                  Theme Name
                  <input
                    type="text"
                    value={newThemeName}
                    onChange={(e) => setNewThemeName(e.target.value)}
                    placeholder="My Custom Theme"
                    className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newThemeName.trim()) {
                        alert('Please enter a theme name');
                        return;
                      }
                      
                      try {
                        const { theme } = await usersApi.saveTheme(newThemeName, pendingThemeCSS);
                        setCustomThemes([...customThemes, { id: theme.id, name: theme.name }]);
                        await applyTheme(theme.id);
                        setShowSaveTheme(false);
                        setNewThemeName('');
                        setPendingThemeCSS('');
                        alert('Theme saved successfully!');
                      } catch (error) {
                        alert('Failed to save theme: ' + (error instanceof Error ? error.message : 'Unknown error'));
                      }
                    }}
                    className="flex-1 rounded bg-accent-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
                  >
                    Save Theme
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSaveTheme(false);
                      setNewThemeName('');
                      setPendingThemeCSS('');
                    }}
                    className="rounded border border-channel-border px-4 py-2 text-sm text-sidebar-text hover:bg-message-hover"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {customThemes.length > 0 && (
              <div className="space-y-2">
                <h5 className="text-xs font-semibold text-sidebar-text">Your Themes</h5>
                {customThemes.map((theme) => (
                  <div key={theme.id} className="flex items-center justify-between rounded border border-channel-border bg-sidebar-bg px-3 py-2">
                    <span className="text-sm text-sidebar-text">{theme.name}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => applyTheme(theme.id)}
                        className="rounded px-3 py-1 text-xs text-sidebar-text hover:bg-message-hover"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (confirm(`Delete theme "${theme.name}"?`)) {
                            try {
                              await usersApi.deleteTheme(theme.id);
                              setCustomThemes(customThemes.filter(t => t.id !== theme.id));
                              if (selectedTheme === theme.id) {
                                await applyTheme('light');
                              }
                            } catch (error) {
                              alert('Failed to delete theme');
                            }
                          }
                        }}
                        className="rounded px-3 py-1 text-xs text-accent-danger hover:bg-message-hover"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'audio' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-sidebar-text">Audio</h3>
            <button
              type="button"
              onClick={() => loadDevices().catch(() => {})}
              className="rounded border border-channel-border px-3 py-2 text-sm text-sidebar-muted hover:bg-message-hover"
            >
              {isLoadingDevices ? 'Refreshing...' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={async () => {
                const mediaDevices = navigator.mediaDevices as MediaDevices & {
                  selectAudioOutput?: () => Promise<MediaDeviceInfo>;
                };
                if (!mediaDevices.selectAudioOutput) {
                  return;
                }

                try {
                  await mediaDevices.selectAudioOutput();
                } catch {
                  // user cancelled / unsupported path
                }

                loadDevices().catch(() => {});
              }}
              className="rounded border border-channel-border px-3 py-2 text-sm text-sidebar-muted hover:bg-message-hover"
            >
              Allow outputs
            </button>
          </div>

          {needsPermission && (
            <div className="flex items-start gap-3 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-3">
              <span className="mt-0.5 text-amber-400">⚠</span>
              <div className="flex-1">
                <p className="text-sm font-medium text-amber-300">Microphone permission required</p>
                <p className="mt-0.5 text-xs text-amber-400/80">Grant access to see and select your audio devices.</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  // getUserMedia MUST be the first await in this gesture handler —
                  // any state update before it breaks the browser's permission dialog.
                  let stream: MediaStream | null = null;
                  try {
                    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                  } catch (err) {
                    if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
                      setPermissionError('Microphone access was denied. Please allow it in your browser site settings.');
                    }
                    return;
                  }
                  // Pass the open stream so enumeration sees Bluetooth devices.
                  loadDevices(stream).catch(() => {});
                }}
                className="shrink-0 rounded bg-amber-500 px-3 py-1.5 text-xs font-medium text-black hover:bg-amber-400"
              >
                Grant Access
              </button>
            </div>
          )}

          {permissionError && (
            <p className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {permissionError}
            </p>
          )}

          <label className="block text-sm text-sidebar-text">
            Audio Input (microphone)
            <select
              value={audioInputDeviceId}
              onChange={async (e) => {
                const value = e.target.value;
                if (value.startsWith('__unavailable__:')) return;
                const hasPermission = await ensureMicPermission();
                if (hasPermission) {
                  setAudioInputDeviceId(value);
                }
              }}
              className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
            >
              <option value="">System default</option>
              {audioInputs.map((device, index) => (
                <option
                  key={`${device.kind}-${device.deviceId}-${index}`}
                  value={device.deviceId}
                >
                  {device.label || `Microphone ${index + 1}`}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm text-sidebar-text">
            Audio Output (speaker)
            <select
              value={audioOutputDeviceId}
              onChange={async (e) => {
                const value = e.target.value;
                if (value.startsWith('__unavailable__:')) return;
                const hasPermission = await ensureMicPermission();
                if (hasPermission) {
                  setAudioOutputDeviceId(value);
                }
              }}
              className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
            >
              <option value="">System default</option>
              {audioOutputs.map((device, index) => (
                <option
                  key={`${device.kind}-${device.deviceId}-${index}`}
                  value={device.deviceId}
                >
                  {device.label || `Speaker ${index + 1}`}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-2 rounded border border-channel-border bg-sidebar-bg p-3">
            <p className="text-sm font-medium text-sidebar-text">Microphone processing</p>

            <div className="rounded border border-channel-border bg-menu-bg px-3 py-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-sidebar-text">Test microphone</span>
                <button
                  type="button"
                  onClick={() => {
                    if (isMicTesting) {
                      stopMicTest();
                    } else {
                      startMicTest().catch(() => {});
                    }
                  }}
                  className="rounded border border-channel-border px-3 py-1.5 text-xs text-sidebar-text hover:bg-message-hover"
                >
                  {isMicTesting ? 'Stop test' : 'Start test'}
                </button>
              </div>

              <div className="relative h-3 overflow-hidden rounded bg-channel-border/60">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${micLevel}%`,
                    background:
                      micLevel >= voiceInputSensitivity
                        ? 'linear-gradient(90deg, #f59e0b 0%, #22c55e 100%)'
                        : 'linear-gradient(90deg, #f59e0b 0%, #f59e0b 100%)',
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-y-0 w-[2px] bg-blue-400"
                  style={{ left: `${voiceInputSensitivity}%` }}
                  title="Sensitivity threshold"
                />
              </div>

              <div className="mt-1 flex items-center justify-between text-xs text-sidebar-muted">
                <span>Mic level: {micLevel}%</span>
                <span>Threshold: {voiceInputSensitivity}%</span>
              </div>

              {micTestError && (
                <p className="mt-2 text-xs text-red-400">{micTestError}</p>
              )}
            </div>

            <div className="rounded px-2 py-1">
              <div className="mb-1 flex items-center justify-between gap-3">
                <span className="text-sm text-sidebar-text">Input sensitivity</span>
                <span className="text-xs text-sidebar-muted">{voiceInputSensitivity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={voiceInputSensitivity}
                onChange={(e) => setVoiceInputSensitivity(Number(e.target.value))}
                className="w-full"
              />
              <p className="mt-1 text-xs text-sidebar-muted">
                Higher values require louder voice before you are marked as speaking.
              </p>
            </div>

            <label className="flex items-center justify-between gap-3 rounded px-2 py-1 hover:bg-message-hover">
              <span className="text-sm text-sidebar-text">Echo cancellation</span>
              <input
                type="checkbox"
                checked={echoCancellation}
                onChange={(e) => setEchoCancellation(e.target.checked)}
                className="h-4 w-4 accent-sidebar-active"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded px-2 py-1 hover:bg-message-hover">
              <span className="text-sm text-sidebar-text">Noise suppression</span>
              <input
                type="checkbox"
                checked={noiseSuppression}
                onChange={(e) => setNoiseSuppression(e.target.checked)}
                className="h-4 w-4 accent-sidebar-active"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded px-2 py-1 hover:bg-message-hover">
              <span className="text-sm text-sidebar-text">Automatic gain control</span>
              <input
                type="checkbox"
                checked={autoGainControl}
                onChange={(e) => setAutoGainControl(e.target.checked)}
                className="h-4 w-4 accent-sidebar-active"
              />
            </label>
          </div>

          <p className="text-xs text-sidebar-muted">
            Output device switching is browser-dependent and may require HTTPS.
          </p>
        </div>
      )}

    </>
  );

  // Portal to document.body so `fixed` positioning works correctly
  // even when rendered inside a `transform`ed parent (mobile sidebar drawer).
  return createPortal(
    <>
      {/* Desktop: centered modal */}
      <div className="fixed inset-0 z-50 hidden items-center justify-center bg-black/50 md:flex" onClick={onClose}>
        <div
          className="w-full max-w-3xl overflow-hidden rounded-lg bg-menu-bg shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex min-h-[520px]">
            <aside className="w-48 shrink-0 border-r border-channel-border bg-sidebar-bg p-3">
              <h2 className="mb-3 px-2 text-sm font-semibold text-sidebar-text">Settings</h2>
              <nav className="space-y-1">
                {TABS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveTab(key)}
                    className={`w-full rounded px-2 py-1.5 text-left text-sm ${
                      activeTab === key
                        ? 'bg-sidebar-active text-white'
                        : 'text-sidebar-text hover:bg-message-hover'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            </aside>

            <section className="flex-1 p-6">
              {tabContent}
            </section>
          </div>

          <div className="flex justify-end border-t border-channel-border p-4">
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

      {/* Mobile: full-screen page */}
      <div className="fixed inset-0 z-50 flex flex-col bg-menu-bg md:hidden">
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-channel-border px-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-sidebar-muted hover:bg-message-hover"
            aria-label="Close settings"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <span className="text-sm font-semibold text-sidebar-text">Settings</span>
          <div className="w-10" />
        </div>

        {/* Tab bar */}
        <div className="flex shrink-0 border-b border-channel-border">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex-1 py-3 text-center text-sm font-medium transition ${
                activeTab === key
                  ? 'border-b-2 border-sidebar-active text-sidebar-active'
                  : 'text-sidebar-muted hover:bg-message-hover'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {tabContent}
        </div>
      </div>
    </>,
    document.body
  );
}
