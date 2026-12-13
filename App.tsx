import { StatusBar } from 'expo-status-bar';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { MicButton } from './src/components/MicButton';
import { SettingsSheet } from './src/components/SettingsSheet';
import { distance } from './src/geo';
import type { Narration } from './src/narrator';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from './src/settings';
import { repeatLast, speak, stopSpeaking, unlockSpeech } from './src/speech';
import { useHandsFree } from './src/useHandsFree';
import { parseUtterance } from './src/voiceCommands';
import { colors } from './src/theme';
import { useWalk } from './src/useWalk';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Main />
    </SafeAreaProvider>
  );
}

const KIND_LABEL: Record<Narration['kind'], string> = {
  fact: 'Fun Fact',
  detour: 'Umweg-Tipp',
  answer: 'Antwort',
  question: 'Du',
  info: 'Hinweis',
};

function Main() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [showSettings, setShowSettings] = useState(false);
  const [question, setQuestion] = useState('');
  const walk = useWalk(settings);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const lastGuideAt = useRef(0);

  useEffect(() => {
    loadSettings().then(setSettings);
  }, []);

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const nearby = useMemo(() => {
    if (!walk.position) return [];
    return [...walk.pois]
      .map((p) => ({ p, d: distance(walk.position!, p) }))
      .filter(({ d }) => d < 600)
      .sort((a, b) => a.d - b.d)
      .slice(0, 12);
  }, [walk.pois, walk.position]);

  const send = (text?: string) => {
    // iOS dictation can fill the field without a change event: fall back to the DOM value.
    const domValue = Platform.OS === 'web' ? ((inputRef.current as unknown as { value?: string })?.value ?? '') : '';
    const q = (text ?? (question || domValue)).trim();
    if (!q) return;
    unlockSpeech();
    setQuestion('');
    // Close the keyboard so the answer is visible.
    inputRef.current?.blur();
    Keyboard.dismiss();
    if (Platform.OS === 'web' && inputRef.current) (inputRef.current as unknown as { value: string }).value = '';
    walk.ask(q);
  };

  // Follow-up window: right after the guide said something, no wake word is needed.
  useEffect(() => {
    if (walk.feed[0] && walk.feed[0].kind !== 'question') lastGuideAt.current = Date.now();
  }, [walk.feed]);

  const onUtterance = useCallback(
    (text: string, meta: { whileSpeaking: boolean }) => {
      const cmd = parseUtterance(text, {
        whileSpeaking: meta.whileSpeaking,
        needWake: settings.wakeWord,
        inConversation: Date.now() - lastGuideAt.current < 30_000,
      });
      switch (cmd.type) {
        case 'ignore':
          return;
        case 'stop':
          stopSpeaking();
          return;
        case 'repeat':
          repeatLast();
          return;
        case 'more':
          stopSpeaking();
          walk.moreLast();
          return;
        case 'whatsHere':
          stopSpeaking();
          walk.whatsHere();
          return;
        case 'pause':
          stopSpeaking();
          walk.setMuted(true);
          speak('Okay, ich bin still. Sag „weiter“, wenn ich wieder erzählen soll.', settings.lang, true);
          return;
        case 'resume':
          walk.setMuted(false);
          speak('Gerne, ich erzähle wieder.', settings.lang, true);
          return;
        case 'endWalk':
          handsFree.disable();
          walk.stop();
          return;
        case 'question':
          stopSpeaking();
          if (!cmd.text) {
            speak('Ja?', settings.lang, true);
            lastGuideAt.current = Date.now();
            return;
          }
          walk.ask(cmd.text);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.wakeWord, settings.lang, walk.moreLast, walk.whatsHere, walk.setMuted, walk.ask, walk.stop],
  );
  const handsFree = useHandsFree({ lang: settings.lang, onUtterance });

  const startWalk = async () => {
    unlockSpeech();
    // walk.start() speaks the greeting right away (inside the tap, which unlocks audio on iOS);
    // listening begins once the greeting is finished.
    const started = walk.start();
    if (settings.handsFree) handsFree.enable();
    await started;
  };
  const stopWalk = () => {
    handsFree.disable();
    walk.stop();
  };

  const cost = walk.usage.costUsd;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Stadtflüsterer</Text>
            <Text style={styles.sub} numberOfLines={1}>
              {walk.ai.label}
              {cost > 0 ? ` · bisher ${cost < 0.01 ? '< 1 Cent' : `${(cost * 100).toFixed(1).replace('.', ',')} Cent`}` : ''}
            </Text>
            {walk.ai.note ? <Text style={styles.note}>{walk.ai.note}</Text> : null}
          </View>
          <Pressable onPress={() => setShowSettings(true)} style={styles.iconBtn} accessibilityLabel="Einstellungen">
            <Text style={styles.iconText}>⚙︎</Text>
          </Pressable>
        </View>

        {walk.ai.backend === 'none' && settings.aiMode !== 'off' ? (
          <Pressable onPress={() => setShowSettings(true)}>
            <Text style={styles.keyHint}>
              Kein Claude-Schlüssel in dieser App gespeichert, deshalb nur Wikipedia-Texte.
              {Platform.OS === 'web' ? ' Achtung: Die App auf dem Home-Bildschirm speichert ihn getrennt von Safari.' : ''} Hier tippen zum Eintragen.
            </Text>
          </Pressable>
        ) : null}

        {walk.address ? (
          <Text style={styles.address} numberOfLines={1}>
            📍 {walk.address}
          </Text>
        ) : null}

        <View style={styles.controls}>
          <Pressable
            onPress={walk.walking ? stopWalk : startWalk}
            style={[styles.startBtn, walk.walking && styles.stopBtn]}
          >
            <Text style={styles.startText}>{walk.walking ? 'Spaziergang beenden' : 'Spaziergang starten'}</Text>
          </Pressable>
          {walk.walking ? (
            <View style={styles.quickRow}>
              <Pressable onPress={walk.whatsHere} style={styles.quick}>
                <Text style={styles.quickText}>Was ist das hier?</Text>
              </Pressable>
              <Pressable onPress={stopSpeaking} style={styles.quick}>
                <Text style={styles.quickText}>Ruhe bitte</Text>
              </Pressable>
              <Pressable
                onPress={handsFree.active ? handsFree.disable : handsFree.enable}
                style={[styles.quick, handsFree.active && styles.quickOn]}
              >
                <Text style={styles.quickText}>{handsFree.active ? 'Gespräch an' : 'Gespräch aus'}</Text>
              </Pressable>
            </View>
          ) : null}
          {handsFree.active ? (
            <Text style={styles.listening} numberOfLines={2}>
              {handsFree.heard
                ? `„${handsFree.heard}“`
                : settings.wakeWord
                  ? 'Gespräch an. Sprich mich mit „Guide, …“ an.'
                  : Platform.OS === 'web'
                    ? 'Gespräch an. Frag einfach drauflos, ich antworte, sobald du eine Pause machst.'
                    : 'Gespräch an. Frag einfach drauflos, „Stopp“ unterbricht mich.'}
              {walk.muted ? ' (Fun Facts pausiert, sag „weiter“)' : ''}
            </Text>
          ) : null}
          {handsFree.active || walk.busy ? (
            <Text style={styles.debug} numberOfLines={1}>
              Status: {walk.busy ? 'Denke nach …' : handsFree.lastEvent || '…'}
            </Text>
          ) : null}
          {handsFree.error ? <Text style={styles.note}>{handsFree.error}</Text> : null}
        </View>

        {walk.status ? <Text style={styles.status}>{walk.status}</Text> : null}

        {nearby.length ? (
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {nearby.map(({ p, d }) => (
                <Pressable key={p.id} onPress={() => walk.more(p)} style={styles.chip}>
                  <Text style={styles.chipText} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.chipSub}>{Math.round(d / 10) * 10} m</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <FlatList
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          data={walk.feed}
          keyExtractor={(n) => n.id}
          ListHeaderComponent={walk.busy ? <ActivityIndicator color={colors.accent} style={{ marginBottom: 8 }} /> : undefined}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {walk.walking
                ? 'Ich schaue mich um … Geh einfach los, ich melde mich, wenn es etwas Spannendes gibt.'
                : 'Starte einen Spaziergang. Ich erzähle dir dann unterwegs, was es rechts und links zu sehen gibt, und du kannst jederzeit nachfragen.'}
            </Text>
          }
          renderItem={({ item }) => {
            const poi = item.poiId ? walk.pois.find((p) => p.id === item.poiId) : undefined;
            return (
              <View style={[styles.card, item.kind === 'question' && styles.qCard]}>
                <Text style={[styles.cardKind, item.kind === 'detour' && { color: colors.good }]}>{KIND_LABEL[item.kind]}</Text>
                <Text style={styles.cardText}>{item.text}</Text>
                {item.kind !== 'question' ? (
                  <View style={styles.cardActions}>
                    <Pressable onPress={() => speak(item.text, settings.lang, true)}>
                      <Text style={styles.action}>Nochmal vorlesen</Text>
                    </Pressable>
                    {poi && item.kind !== 'answer' ? (
                      <Pressable onPress={() => walk.more(poi)}>
                        <Text style={styles.action}>Mehr dazu</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          }}
        />

        <View style={styles.inputBar}>
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={question}
            onChangeText={setQuestion}
            placeholder="Frag mich etwas zu diesem Ort …"
            placeholderTextColor={colors.muted}
            onSubmitEditing={() => send()}
            returnKeyType="send"
          />
          {handsFree.active ? null : <MicButton lang={settings.lang} onPartial={setQuestion} onFinal={(t) => send(t)} />}
          <Pressable onPress={() => send()} style={styles.sendBtn} accessibilityLabel="Senden">
            <Text style={styles.sendText}>➤</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <SettingsSheet visible={showSettings} settings={settings} onChange={updateSettings} onClose={() => setShowSettings(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  note: { color: colors.accent, fontSize: 12, marginTop: 2 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  iconText: { color: colors.text, fontSize: 22 },
  address: { color: colors.muted, fontSize: 13, paddingHorizontal: 16, marginTop: 4 },
  controls: { paddingHorizontal: 16, paddingTop: 12 },
  startBtn: { backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  stopBtn: { backgroundColor: colors.cardAlt, borderWidth: 1, borderColor: colors.border },
  startText: { color: colors.text, fontSize: 17, fontWeight: '700' },
  quickRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  quick: { flex: 1, backgroundColor: colors.card, borderRadius: 12, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  quickOn: { borderColor: colors.good, backgroundColor: '#163a2b' },
  debug: { color: colors.muted, fontSize: 12, marginTop: 4 },
  keyHint: { color: colors.accent, fontSize: 13, paddingHorizontal: 16, marginTop: 6, lineHeight: 18 },
  listening: { color: colors.good, fontSize: 13, marginTop: 10 },
  quickText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  status: { color: colors.muted, paddingHorizontal: 16, marginTop: 10, fontSize: 13 },
  chips: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  chip: { backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, maxWidth: 200, borderWidth: 1, borderColor: colors.border },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  chipSub: { color: colors.muted, fontSize: 11 },
  empty: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 30, paddingHorizontal: 20 },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: colors.border },
  qCard: { backgroundColor: colors.cardAlt, alignSelf: 'flex-end', maxWidth: '85%' },
  cardKind: { color: colors.accent, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 },
  cardText: { color: colors.text, fontSize: 16, lineHeight: 23 },
  cardActions: { flexDirection: 'row', gap: 18, marginTop: 8 },
  action: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  inputBar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.bg },
  input: { flex: 1, backgroundColor: colors.card, color: colors.text, borderRadius: 23, paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, borderWidth: 1, borderColor: colors.border },
  sendBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: '#1b1205', fontSize: 18, fontWeight: '800' },
});
