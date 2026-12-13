import Anthropic from '@anthropic-ai/sdk';
import { CLAUDE_MODELS, type Settings } from './settings';

export type Backend = 'claude' | 'onDevice' | 'none';

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

export type Usage = { inputTokens: number; outputTokens: number; costUsd: number };

// ---------- on-device model (Apple Foundation Models / Gemini Nano via expo-ai) ----------

type ExpoAi = typeof import('expo-ai');
let expoAi: ExpoAi | null | undefined;

function loadExpoAi(): ExpoAi | null {
  if (expoAi !== undefined) return expoAi;
  try {
    // Native module only exists in a development / store build, not in Expo Go.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expoAi = require('expo-ai') as ExpoAi;
  } catch {
    expoAi = null;
  }
  return expoAi;
}

export async function onDeviceStatus(): Promise<{ ok: boolean; reason?: string }> {
  const mod = loadExpoAi();
  if (!mod) return { ok: false, reason: 'nicht in dieser App-Version enthalten' };
  try {
    const a = await mod.getAvailabilityAsync();
    if (a.status === 'available') return { ok: true };
    if (a.status === 'unavailable') return { ok: false, reason: a.reason };
    return { ok: false, reason: `Modell noch nicht bereit (${a.status})` };
  } catch (e) {
    return { ok: false, reason: String((e as Error)?.message ?? e) };
  }
}

// ---------- backend selection ----------

export async function resolveBackend(s: Settings): Promise<{ backend: Backend; label: string; note?: string }> {
  const hasKey = s.claudeKey.trim().length > 10;
  const model = CLAUDE_MODELS.find((m) => m.id === s.claudeModel);
  const claudeLabel = `Claude ${model?.label.split(' (')[0] ?? s.claudeModel}`;
  if (s.aiMode === 'off') return { backend: 'none', label: 'Ohne KI (Wikipedia-Texte)' };
  if (s.aiMode === 'claude') {
    return hasKey
      ? { backend: 'claude', label: claudeLabel }
      : { backend: 'none', label: 'Ohne KI', note: 'Kein Claude-Schlüssel eingetragen.' };
  }
  if (s.aiMode === 'auto' && hasKey) return { backend: 'claude', label: claudeLabel };
  const od = await onDeviceStatus();
  if (od.ok) return { backend: 'onDevice', label: 'Apple-/Geräte-KI (offline, gratis)' };
  return {
    backend: 'none',
    label: 'Ohne KI (Wikipedia-Texte)',
    note: s.aiMode === 'onDevice' ? `Geräte-KI nicht verfügbar: ${od.reason}` : undefined,
  };
}

// ---------- completion ----------

export async function complete(
  backend: Backend,
  s: Settings,
  system: string,
  turns: ChatTurn[],
  maxTokens = 400,
): Promise<{ text: string; usage?: Usage }> {
  if (backend === 'claude') return completeClaude(s, system, turns, maxTokens);
  if (backend === 'onDevice') return { text: await completeOnDevice(system, turns) };
  throw new Error('no AI backend');
}

let client: Anthropic | null = null;
let clientKey = '';

async function completeClaude(s: Settings, system: string, turns: ChatTurn[], maxTokens: number) {
  const key = s.claudeKey.trim();
  if (!client || clientKey !== key) {
    // The key belongs to the user and is stored only on this device.
    client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 30_000 });
    clientKey = key;
  }
  const model = s.claudeModel;
  // Server-side refusal fallback exists for Opus/Sonnet 5.5, not for Haiku.
  const withFallback = model !== 'claude-haiku-5-5';
  const response = await client.beta.messages.create({
    model,
    max_tokens: maxTokens,
    system,
    messages: turns,
    output_config: { effort: 'low' },
    ...(withFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
  });
  if (response.stop_reason === 'refusal') {
    throw new Error('Claude hat diese Anfrage abgelehnt.');
  }
  let text = '';
  for (const block of response.content) if (block.type === 'text') text += block.text;
  const price = CLAUDE_MODELS.find((m) => m.id === model) ?? CLAUDE_MODELS[0];
  const inputTokens = response.usage.input_tokens ?? 0;
  const outputTokens = response.usage.output_tokens ?? 0;
  return {
    text: text.trim(),
    usage: {
      inputTokens,
      outputTokens,
      costUsd: (inputTokens * price.inPerM + outputTokens * price.outPerM) / 1_000_000,
    },
  };
}

async function completeOnDevice(system: string, turns: ChatTurn[]): Promise<string> {
  const mod = loadExpoAi();
  if (!mod) throw new Error('Geräte-KI nicht verfügbar');
  // One-shot call; earlier turns go into the prompt as a short transcript.
  const history = turns
    .slice(0, -1)
    .map((t) => `${t.role === 'user' ? 'Frage' : 'Antwort'}: ${t.content}`)
    .join('\n');
  const last = turns[turns.length - 1]?.content ?? '';
  const prompt = history ? `${history}\n\n${last}` : last;
  const result = await mod.generateAsync(prompt, { instructions: system, timeoutMs: 30_000 });
  return String(result.value).trim();
}
