import AsyncStorage from '@react-native-async-storage/async-storage';

export type Lang = 'de' | 'en';
export type AiMode = 'auto' | 'claude' | 'onDevice' | 'off';
export type Talkativeness = 'chatty' | 'normal' | 'quiet';

export type Settings = {
  lang: Lang;
  voice: boolean;
  aiMode: AiMode;
  claudeKey: string;
  claudeModel: string;
  talk: Talkativeness;
  detours: boolean;
  /** Listen all the time while walking; questions are sent when you pause. */
  handsFree: boolean;
  /** In hands-free mode only react when addressed ("Guide, …"). */
  wakeWord: boolean;
};

export const CLAUDE_MODELS: { id: string; label: string; inPerM: number; outPerM: number }[] = [
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5 (günstig, schnell)', inPerM: 0.1, outPerM: 0.5 },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5 (besser)', inPerM: 2, outPerM: 10 },
  { id: 'claude-opus-5-5', label: 'Opus 5.5 (am besten, teurer)', inPerM: 4, outPerM: 20 },
];

export const DEFAULT_SETTINGS: Settings = {
  lang: 'de',
  voice: true,
  aiMode: 'auto',
  claudeKey: '',
  claudeModel: 'claude-haiku-5-5',
  talk: 'normal',
  detours: true,
  handsFree: true,
  wakeWord: false,
};

const KEY = 'stadtfuehrer.settings.v1';

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(s));
}

/** Pacing per talkativeness level. */
export function pacing(t: Talkativeness) {
  switch (t) {
    case 'chatty':
      return { minGapMs: 30_000, announceRadius: 160, detourGapMs: 120_000 };
    case 'quiet':
      return { minGapMs: 150_000, announceRadius: 90, detourGapMs: 400_000 };
    default:
      return { minGapMs: 60_000, announceRadius: 120, detourGapMs: 240_000 };
  }
}
