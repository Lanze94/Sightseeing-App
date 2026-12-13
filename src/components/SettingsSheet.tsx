import { useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { CLAUDE_MODELS, type AiMode, type Settings, type Talkativeness } from '../settings';
import { colors } from '../theme';

export const APP_VERSION = '0.2 (Gesprächsmodus)';

type Props = {
  visible: boolean;
  settings: Settings;
  onClose: () => void;
  onChange: (s: Settings) => void;
};

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={styles.segment}>
      {options.map((o) => (
        <Pressable key={o.id} onPress={() => onChange(o.id)} style={[styles.segItem, value === o.id && styles.segActive]}>
          <Text style={[styles.segText, value === o.id && styles.segTextActive]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function SettingsSheet({ visible, settings, onClose, onChange }: Props) {
  const [showKey, setShowKey] = useState(false);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <View style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.title}>Einstellungen</Text>
          <Pressable onPress={onClose} style={styles.done}>
            <Text style={styles.doneText}>Fertig</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
          <Text style={styles.section}>KI</Text>
          <Segmented<AiMode>
            value={settings.aiMode}
            onChange={(v) => set('aiMode', v)}
            options={[
              { id: 'auto', label: 'Automatisch' },
              { id: 'claude', label: 'Claude' },
              { id: 'onDevice', label: 'Am Gerät' },
              { id: 'off', label: 'Aus' },
            ]}
          />
          <Text style={styles.hint}>
            Automatisch: Claude, wenn ein Schlüssel eingetragen ist, sonst die KI auf dem iPhone (nur in der installierten App, ab iOS 26 mit Apple Intelligence), sonst einfach Wikipedia-Texte.
          </Text>

          <Text style={styles.label}>Claude API-Schlüssel</Text>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={settings.claudeKey}
              onChangeText={(t) => set('claudeKey', t.trim())}
              placeholder="sk-ant-…"
              placeholderTextColor={colors.muted}
              secureTextEntry={!showKey}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable onPress={() => setShowKey((v) => !v)} style={styles.smallBtn}>
              <Text style={styles.smallBtnText}>{showKey ? 'Verbergen' : 'Zeigen'}</Text>
            </Pressable>
          </View>
          <Text style={styles.hint}>
            Der Schlüssel bleibt nur auf diesem Gerät gespeichert und geht direkt an Anthropic. Schlüssel bekommst du unter{' '}
            <Text style={styles.link} onPress={() => Linking.openURL('https://platform.claude.com/settings/keys')}>
              platform.claude.com
            </Text>
            . Tipp: dort ein Ausgabenlimit setzen.
          </Text>

          <Text style={styles.label}>Claude-Modell</Text>
          {CLAUDE_MODELS.map((m) => (
            <Pressable key={m.id} onPress={() => set('claudeModel', m.id)} style={[styles.option, settings.claudeModel === m.id && styles.optionActive]}>
              <Text style={styles.optionText}>{m.label}</Text>
              <Text style={styles.optionSub}>
                {estimateWalkCost(m.inPerM, m.outPerM)} pro Stunde Spaziergang
              </Text>
            </Pressable>
          ))}

          <Text style={styles.section}>Erzählen</Text>
          <Text style={styles.label}>Wie gesprächig?</Text>
          <Segmented<Talkativeness>
            value={settings.talk}
            onChange={(v) => set('talk', v)}
            options={[
              { id: 'chatty', label: 'Viel' },
              { id: 'normal', label: 'Normal' },
              { id: 'quiet', label: 'Wenig' },
            ]}
          />
          <View style={styles.switchRow}>
            <Text style={styles.optionText}>Vorlesen</Text>
            <Switch value={settings.voice} onValueChange={(v) => set('voice', v)} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.optionText}>Umweg-Tipps („wenn du rechts abbiegst …“)</Text>
            <Switch value={settings.detours} onValueChange={(v) => set('detours', v)} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.optionText}>Gesprächsmodus beim Start (freihändig: ich höre zu, Fragen gehen automatisch raus)</Text>
            <Switch value={settings.handsFree} onValueChange={(v) => set('handsFree', v)} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.optionText}>Nur reagieren, wenn ich „Guide, …“ sage (für laute Orte)</Text>
            <Switch value={settings.wakeWord} onValueChange={(v) => set('wakeWord', v)} />
          </View>
          <Text style={styles.hint}>
            Sprachbefehle: „Stopp“, „Mehr dazu“, „Nochmal“, „Was ist das hier?“, „Pause“ / „Weiter“, „Spaziergang beenden“.
          </Text>
          <Text style={styles.label}>Sprache</Text>
          <Segmented
            value={settings.lang}
            onChange={(v) => set('lang', v)}
            options={[
              { id: 'de', label: 'Deutsch' },
              { id: 'en', label: 'English' },
            ]}
          />
          <Text style={[styles.hint, { marginTop: 24 }]}>
            Version {APP_VERSION}. Ortsdaten: © OpenStreetMap-Mitwirkende, Wikipedia (CC BY-SA). {Platform.OS === 'web' ? 'Web-Version.' : ''}
          </Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Rough cost of one hour walking: ~40 calls, ~1,500 input + ~150 output tokens each. */
function estimateWalkCost(inPerM: number, outPerM: number) {
  const usd = (40 * (1500 * inPerM + 150 * outPerM)) / 1_000_000;
  return usd < 0.01 ? 'unter 1 Cent' : `ca. ${(usd * 100).toFixed(usd < 0.1 ? 1 : 0).replace('.', ',')} Cent`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, paddingTop: 20, borderBottomWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  done: { paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.accent, borderRadius: 10 },
  doneText: { color: '#1b1205', fontWeight: '700' },
  section: { color: colors.accent, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginTop: 20, marginBottom: 10 },
  label: { color: colors.text, fontSize: 15, fontWeight: '600', marginTop: 16, marginBottom: 8 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 8 },
  link: { color: colors.accent, textDecorationLine: 'underline' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  smallBtn: { paddingHorizontal: 10, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.cardAlt },
  smallBtnText: { color: colors.text, fontSize: 13 },
  segment: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 10, padding: 3, borderWidth: 1, borderColor: colors.border },
  segItem: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  segActive: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontSize: 13 },
  segTextActive: { color: '#1b1205', fontWeight: '700' },
  option: { backgroundColor: colors.card, borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: colors.border },
  optionActive: { borderColor: colors.accent },
  optionText: { color: colors.text, fontSize: 15, flexShrink: 1 },
  optionSub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, gap: 12 },
});
