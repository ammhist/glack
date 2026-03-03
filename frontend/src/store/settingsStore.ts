import { create } from 'zustand';
import { settingsApi } from '../api/settings';

type ThemeMode = 'light' | 'dark';

const AUDIO_INPUT_STORAGE_KEY = 'voice_input_device_id';
const AUDIO_OUTPUT_STORAGE_KEY = 'voice_output_device_id';
const ECHO_CANCELLATION_STORAGE_KEY = 'voice_echo_cancellation';
const NOISE_SUPPRESSION_STORAGE_KEY = 'voice_noise_suppression';
const AUTO_GAIN_STORAGE_KEY = 'voice_auto_gain_control';
const INPUT_SENSITIVITY_STORAGE_KEY = 'voice_input_sensitivity';

interface SettingsState {
  theme: ThemeMode;
  audioInputDeviceId: string;
  audioOutputDeviceId: string;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  voiceInputSensitivity: number;
  isLoaded: boolean;
  fetchSettings: () => Promise<void>;
  setTheme: (theme: ThemeMode) => void;
  setAudioInputDeviceId: (deviceId: string) => void;
  setAudioOutputDeviceId: (deviceId: string) => void;
  setEchoCancellation: (enabled: boolean) => void;
  setNoiseSuppression: (enabled: boolean) => void;
  setAutoGainControl: (enabled: boolean) => void;
  setVoiceInputSensitivity: (value: number) => void;
}

function parseBooleanSetting(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') return true;
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') return false;
  return fallback;
}

function clampSensitivity(value: number): number {
  if (!Number.isFinite(value)) return 20;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function parseNumberSetting(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return n;
}

function applyTheme(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('theme-dark', theme === 'dark');
}

const initialTheme: ThemeMode =
  typeof localStorage !== 'undefined' && localStorage.getItem('ui_theme') === 'dark'
    ? 'dark'
    : 'light';

const initialAudioInputDeviceId =
  typeof localStorage !== 'undefined' ? localStorage.getItem(AUDIO_INPUT_STORAGE_KEY) || '' : '';

const initialAudioOutputDeviceId =
  typeof localStorage !== 'undefined' ? localStorage.getItem(AUDIO_OUTPUT_STORAGE_KEY) || '' : '';

const initialEchoCancellation =
  typeof localStorage !== 'undefined'
    ? parseBooleanSetting(localStorage.getItem(ECHO_CANCELLATION_STORAGE_KEY), true)
    : true;

const initialNoiseSuppression =
  typeof localStorage !== 'undefined'
    ? parseBooleanSetting(localStorage.getItem(NOISE_SUPPRESSION_STORAGE_KEY), true)
    : true;

const initialAutoGainControl =
  typeof localStorage !== 'undefined'
    ? parseBooleanSetting(localStorage.getItem(AUTO_GAIN_STORAGE_KEY), true)
    : true;

const initialVoiceInputSensitivity =
  typeof localStorage !== 'undefined'
    ? clampSensitivity(parseNumberSetting(localStorage.getItem(INPUT_SENSITIVITY_STORAGE_KEY), 20))
    : 20;

applyTheme(initialTheme);

export const useSettingsStore = create<SettingsState>((set) => ({
  theme: initialTheme,
  audioInputDeviceId: initialAudioInputDeviceId,
  audioOutputDeviceId: initialAudioOutputDeviceId,
  echoCancellation: initialEchoCancellation,
  noiseSuppression: initialNoiseSuppression,
  autoGainControl: initialAutoGainControl,
  voiceInputSensitivity: initialVoiceInputSensitivity,
  isLoaded: false,

  fetchSettings: async () => {
    try {
      const response = await settingsApi.get();
      const settings = response.settings || {};

      const theme = settings.ui_theme === 'dark' ? 'dark' : 'light';
      const audioInputDeviceId =
        typeof settings.voice_input_device_id === 'string'
          ? settings.voice_input_device_id
          : initialAudioInputDeviceId;
      const audioOutputDeviceId =
        typeof settings.voice_output_device_id === 'string'
          ? settings.voice_output_device_id
          : initialAudioOutputDeviceId;
      const echoCancellation = parseBooleanSetting(
        settings.voice_echo_cancellation,
        initialEchoCancellation
      );
      const noiseSuppression = parseBooleanSetting(
        settings.voice_noise_suppression,
        initialNoiseSuppression
      );
      const autoGainControl = parseBooleanSetting(
        settings.voice_auto_gain_control,
        initialAutoGainControl
      );
      const voiceInputSensitivity = clampSensitivity(
        parseNumberSetting(settings.voice_input_sensitivity, initialVoiceInputSensitivity)
      );

      applyTheme(theme);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('ui_theme', theme);
        localStorage.setItem(AUDIO_INPUT_STORAGE_KEY, audioInputDeviceId);
        localStorage.setItem(AUDIO_OUTPUT_STORAGE_KEY, audioOutputDeviceId);
        localStorage.setItem(ECHO_CANCELLATION_STORAGE_KEY, echoCancellation ? '1' : '0');
        localStorage.setItem(NOISE_SUPPRESSION_STORAGE_KEY, noiseSuppression ? '1' : '0');
        localStorage.setItem(AUTO_GAIN_STORAGE_KEY, autoGainControl ? '1' : '0');
        localStorage.setItem(INPUT_SENSITIVITY_STORAGE_KEY, String(voiceInputSensitivity));
      }

      set({
        theme,
        audioInputDeviceId,
        audioOutputDeviceId,
        echoCancellation,
        noiseSuppression,
        autoGainControl,
        voiceInputSensitivity,
        isLoaded: true,
      });
    } catch {
      applyTheme(initialTheme);
      set({ isLoaded: true });
    }
  },

  setTheme: (theme) => {
    applyTheme(theme);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('ui_theme', theme);
    }
    set({ theme });
    settingsApi.update({ ui_theme: theme }).catch(() => {});
  },

  setAudioInputDeviceId: (deviceId) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUDIO_INPUT_STORAGE_KEY, deviceId);
    }
    set({ audioInputDeviceId: deviceId });
    settingsApi.update({ voice_input_device_id: deviceId }).catch(() => {});
  },

  setAudioOutputDeviceId: (deviceId) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUDIO_OUTPUT_STORAGE_KEY, deviceId);
    }
    set({ audioOutputDeviceId: deviceId });
    settingsApi.update({ voice_output_device_id: deviceId }).catch(() => {});
  },

  setEchoCancellation: (enabled) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ECHO_CANCELLATION_STORAGE_KEY, enabled ? '1' : '0');
    }
    set({ echoCancellation: enabled });
    settingsApi.update({ voice_echo_cancellation: enabled ? '1' : '0' }).catch(() => {});
  },

  setNoiseSuppression: (enabled) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NOISE_SUPPRESSION_STORAGE_KEY, enabled ? '1' : '0');
    }
    set({ noiseSuppression: enabled });
    settingsApi.update({ voice_noise_suppression: enabled ? '1' : '0' }).catch(() => {});
  },

  setAutoGainControl: (enabled) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_GAIN_STORAGE_KEY, enabled ? '1' : '0');
    }
    set({ autoGainControl: enabled });
    settingsApi.update({ voice_auto_gain_control: enabled ? '1' : '0' }).catch(() => {});
  },

  setVoiceInputSensitivity: (value) => {
    const next = clampSensitivity(value);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(INPUT_SENSITIVITY_STORAGE_KEY, String(next));
    }
    set({ voiceInputSensitivity: next });
    settingsApi.update({ voice_input_sensitivity: String(next) }).catch(() => {});
  },
}));
