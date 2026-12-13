import * as Speech from 'expo-speech';
import type { Lang } from './settings';

const VOICE_LANG: Record<Lang, string> = { de: 'de-DE', en: 'en-US' };

/** Strips things that sound odd when read aloud. */
function clean(text: string) {
  return text.replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim();
}

export function speak(text: string, lang: Lang, interrupt = false) {
  if (interrupt) Speech.stop();
  Speech.speak(clean(text), { language: VOICE_LANG[lang], rate: 1.0 });
}

export function stopSpeaking() {
  Speech.stop();
}

export function isSpeaking(): Promise<boolean> {
  return Speech.isSpeakingAsync().catch(() => false);
}
