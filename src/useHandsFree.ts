import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { Lang } from './settings';
import { onSpeakingChange, speakingNow, speakingRecently } from './speech';

// In Safari the speech output stays silent while the microphone is open,
// so on the web we stop listening while the guide talks.
const PAUSE_WHILE_SPEAKING = Platform.OS === 'web';

export type HandsFreeState = 'off' | 'listening' | 'paused' | 'error';

type Options = {
  lang: Lang;
  /** Called with what was said once you stop talking (no button needed). */
  onUtterance: (text: string, meta: { whileSpeaking: boolean }) => void;
};

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ß\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** True if the transcript is most likely our own voice picked up by the mic. */
export function looksLikeEcho(transcript: string, spoken: string): boolean {
  const t = words(transcript);
  if (t.length < 3 || !spoken) return false;
  const s = new Set(words(spoken));
  const hits = t.filter((w) => s.has(w)).length;
  return hits / t.length >= 0.6;
}

/**
 * Always-on listening: restarts recognition after every utterance, sends what
 * you said as soon as you pause, keeps listening while the guide talks so you
 * can interrupt it.
 */
export function useHandsFree({ lang, onUtterance }: Options) {
  const [state, setState] = useState<HandsFreeState>('off');
  const [heard, setHeard] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastEvent, setLastEvent] = useState('');
  const r = useRef({ enabled: false, running: false, timer: null as ReturnType<typeof setTimeout> | null, lang, onUtterance });

  useEffect(() => {
    r.current.lang = lang;
    r.current.onUtterance = onUtterance;
  }, [lang, onUtterance]);

  // Start/restart logic lives in one stable object so the timers can call each other.
  const ctl = useMemo(() => {
    const schedule = (ms: number) => {
      const s = r.current;
      if (s.timer) clearTimeout(s.timer);
      if (!s.enabled) return;
      s.timer = setTimeout(() => {
        s.timer = null;
        start();
      }, ms);
    };
    const start = () => {
      const s = r.current;
      if (!s.enabled || s.running) return;
      if (PAUSE_WHILE_SPEAKING && speakingNow()) return; // restarted when speech ends
      s.running = true;
      try {
        ExpoSpeechRecognitionModule.start({
          lang: s.lang === 'de' ? 'de-DE' : 'en-US',
          interimResults: true,
          // Not continuous: recognition ends by itself when you pause, which sends the question.
          continuous: false,
          addsPunctuation: true,
          iosCategory: {
            category: 'playAndRecord',
            categoryOptions: ['defaultToSpeaker', 'allowBluetooth', 'allowBluetoothA2DP'],
            mode: 'default',
          },
        });
      } catch (e) {
        s.running = false;
        setError(String((e as Error)?.message ?? e));
        schedule(1500);
      }
    };
    return { start, schedule };
  }, []);
  const startRecognition = ctl.start;
  const schedule = ctl.schedule;

  useSpeechRecognitionEvent('start', () => {
    if (r.current.enabled) {
      setState('listening');
      setLastEvent('Höre zu …');
    }
  });
  useSpeechRecognitionEvent('result', (e) => {
    const t = e.results[0]?.transcript ?? '';
    if (!e.isFinal) {
      setHeard(t);
      return;
    }
    setHeard('');
    if (t.trim()) setLastEvent(`Verstanden: „${t.trim()}“`);
    if (t.trim()) r.current.onUtterance(t.trim(), { whileSpeaking: PAUSE_WHILE_SPEAKING ? false : speakingRecently() });
  });
  useSpeechRecognitionEvent('end', () => {
    r.current.running = false;
    setHeard('');
    if (r.current.enabled) schedule(300);
    else setState('off');
  });
  useSpeechRecognitionEvent('error', (e) => {
    r.current.running = false;
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'language-not-supported') {
      r.current.enabled = false;
      setState('error');
      setError(e.error === 'language-not-supported' ? 'Spracherkennung für diese Sprache nicht verfügbar.' : 'Mikrofon oder Spracherkennung nicht erlaubt.');
      return;
    }
    if (e.error !== 'no-speech' && e.error !== 'aborted') setLastEvent(`Mikrofon: ${e.error}`);
    // no-speech, network, interrupted …: just try again
    schedule(e.error === 'no-speech' ? 200 : 1500);
  });

  // Safety net: if recognition silently died, start it again.
  useEffect(() => {
    if (state === 'off' || state === 'error') return;
    const id = setInterval(() => {
      if (r.current.enabled && !r.current.running && !r.current.timer) startRecognition();
    }, 4000);
    return () => clearInterval(id);
  }, [state, startRecognition]);

  // Pause the microphone while the guide talks (web), resume right after.
  useEffect(
    () =>
      onSpeakingChange((speaking) => {
        const s = r.current;
        if (!s.enabled || !PAUSE_WHILE_SPEAKING) return;
        if (speaking) {
          setLastEvent('Ich spreche …');
          if (s.running) {
            try {
              ExpoSpeechRecognitionModule.abort();
            } catch {
              // ignore
            }
          }
        } else {
          schedule(250);
        }
      }),
    [schedule],
  );

  const enable = useCallback(async () => {
    setError(null);
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        setState('error');
        setError('Mikrofon oder Spracherkennung nicht erlaubt.');
        return;
      }
    } catch {
      // web: permission is asked on start()
    }
    r.current.enabled = true;
    setState('listening');
    startRecognition();
  }, [startRecognition]);

  const disable = useCallback(() => {
    const s = r.current;
    s.enabled = false;
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // ignore
    }
    s.running = false;
    setHeard('');
    setState('off');
  }, []);

  useEffect(() => () => disable(), [disable]);

  return { state, heard, error, lastEvent, setLastEvent, enable, disable, active: state === 'listening' };
}
