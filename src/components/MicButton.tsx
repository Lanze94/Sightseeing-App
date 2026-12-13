import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { stopSpeaking } from '../speech';
import { colors } from '../theme';

type Props = {
  lang: 'de' | 'en';
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
};

/** Hold-free push-to-talk: tap to start, recognition ends on its own when you stop talking. */
export function MicButton({ lang, onPartial, onFinal }: Props) {
  const [listening, setListening] = useState(false);
  const last = useRef('');

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    if (last.current) onFinal(last.current);
    last.current = '';
  });
  useSpeechRecognitionEvent('result', (e) => {
    const t = e.results[0]?.transcript ?? '';
    last.current = t;
    onPartial(t);
  });
  useSpeechRecognitionEvent('error', () => setListening(false));

  const toggle = async () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    stopSpeaking();
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) return;
      ExpoSpeechRecognitionModule.start({ lang: lang === 'de' ? 'de-DE' : 'en-US', interimResults: true, continuous: false });
    } catch {
      setListening(false);
    }
  };

  return (
    <Pressable onPress={toggle} style={[styles.btn, listening && styles.active]} accessibilityLabel="Frage sprechen">
      <Text style={styles.icon}>{listening ? '■' : '🎤'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  active: { backgroundColor: colors.accent },
  icon: { fontSize: 20, color: colors.text },
});
