import * as Speech from 'expo-speech';
import type { Lang } from './settings';

const VOICE_LANG: Record<Lang, string> = { de: 'de-DE', en: 'en-US' };

/** Strips things that sound odd when read aloud. */
function clean(text: string) {
  return text.replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim();
}

// Track whether we are talking, so the microphone can ignore our own voice.
let pending = 0;
let lastEnd = 0;
const listeners = new Set<(speaking: boolean) => void>();
let lastText = '';
let lastLang: Lang = 'de';

function setPending(n: number) {
  const was = pending > 0;
  pending = Math.max(0, n);
  const is = pending > 0;
  if (was && !is) lastEnd = Date.now();
  if (was !== is) listeners.forEach((l) => l(is));
}

export function onSpeakingChange(fn: (speaking: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function speakingNow() {
  return pending > 0;
}

/** Speaking now or stopped only a moment ago (the mic may still hear the tail). */
export function speakingRecently(ms = 800) {
  return pending > 0 || Date.now() - lastEnd < ms;
}

export function speak(text: string, lang: Lang, interrupt = false) {
  if (interrupt) stopSpeaking();
  lastText = text;
  lastLang = lang;
  setPending(pending + 1);
  let finished = false;
  // iOS sometimes never reports the end of an utterance (or never starts it):
  // don't stay "speaking" forever, or the microphone would ignore everything.
  const maxMs = 2500 + clean(text).length * 90;
  const guard = setTimeout(() => done(), maxMs);
  const done = () => {
    if (finished) return;
    finished = true;
    clearTimeout(guard);
    setPending(pending - 1);
  };
  Speech.speak(clean(text), {
    language: VOICE_LANG[lang],
    rate: 1.0,
    onDone: done,
    onStopped: done,
    onError: done,
  });
}

/**
 * iOS Safari only plays speech that was first started from a tap.
 * Call this inside any button handler before answers arrive asynchronously.
 */
export function unlockSpeech() {
  const g = globalThis as unknown as { speechSynthesis?: { speak: (u: unknown) => void }; SpeechSynthesisUtterance?: new (t: string) => unknown };
  if (unlocked || !g.speechSynthesis || !g.SpeechSynthesisUtterance) return;
  try {
    g.speechSynthesis.speak(new g.SpeechSynthesisUtterance(' '));
    unlocked = true;
  } catch {
    // ignore
  }
}
let unlocked = false;

export function repeatLast() {
  if (lastText) speak(lastText, lastLang, true);
}

export function stopSpeaking() {
  Speech.stop();
  setPending(0);
}

export function isSpeaking(): Promise<boolean> {
  if (pending > 0) return Promise.resolve(true);
  return Speech.isSpeakingAsync().catch(() => false);
}
