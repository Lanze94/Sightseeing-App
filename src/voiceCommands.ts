export type VoiceCommand =
  | { type: 'stop' }
  | { type: 'more' }
  | { type: 'repeat' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'whatsHere' }
  | { type: 'endWalk' }
  | { type: 'question'; text: string }
  | { type: 'ignore' };

const WAKE = /^(?:(?:hey|hallo|hi|ok|okay)[\s,]+)?(?:guide|gaid|geid|stadtführer|stadtflüsterer|flüsterer)\b[\s,.!?:]*/i;

const norm = (s: string) => s.toLowerCase().replace(/[.,!?;:„“"']/g, ' ').replace(/\s+/g, ' ').trim();

const RULES: [RegExp, VoiceCommand['type']][] = [
  [/^(stopp?|halt|ruhe|sei (mal )?(still|ruhig)|aufhören|hör auf|schon gut|danke das reicht)( bitte)?$/, 'stop'],
  [/^(spaziergang beenden|beenden|ende|tschüss|auf wiedersehen)$/, 'endWalk'],
  [/^(pause|sei leise|nicht mehr erzählen|erzähl (erst mal )?nichts mehr)( bitte)?$/, 'pause'],
  [/^(weiter|erzähl weiter|mach weiter|weiter erzählen)( bitte)?$/, 'resume'],
  [/^(nochmal|noch mal|wiederhol(e|en)?( das)?|wie bitte|was hast du gesagt)( bitte)?$/, 'repeat'],
  [/^((erzähl|sag) (mir )?mehr( dazu| darüber)?|mehr dazu|mehr darüber|mehr|genauer)( bitte)?$/, 'more'],
  [/^(was ist das( hier| da)?|was ist hier|was sehe ich( hier| da)?)$/, 'whatsHere'],
];

/**
 * Turns a spoken utterance into an action.
 * @param whileSpeaking the guide was talking: only stop words count (the rest is likely our own echo).
 * @param needWake only react when addressed ("Guide, …"), unless inside a follow-up window.
 */
export function parseUtterance(raw: string, opts: { whileSpeaking: boolean; needWake: boolean; inConversation: boolean }): VoiceCommand {
  let text = raw.trim();
  const woke = WAKE.test(text);
  if (woke) text = text.replace(WAKE, '').trim();
  const n = norm(text);
  if (!n) return woke ? { type: 'question', text: '' } : { type: 'ignore' };

  for (const [re, type] of RULES) {
    if (re.test(n)) {
      if (opts.whileSpeaking && type !== 'stop' && !woke) return { type: 'ignore' };
      return { type } as VoiceCommand;
    }
  }
  if (opts.whileSpeaking && !woke) return { type: 'ignore' };
  if (opts.needWake && !woke && !opts.inConversation) return { type: 'ignore' };
  // Very short noise ("äh", "ja") is not a question.
  if (n.split(' ').length < 2 && !woke) return { type: 'ignore' };
  return { type: 'question', text };
}
