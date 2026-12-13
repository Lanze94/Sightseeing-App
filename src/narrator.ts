import { complete, type Backend, type ChatTurn, type Usage } from './ai';
import { describeDirection, formatDistance, type LatLon, type Side } from './geo';
import { firstSentences, wikiFullText, type Poi } from './places';
import type { Settings } from './settings';

export type Narration = {
  id: string;
  kind: 'fact' | 'detour' | 'answer' | 'question' | 'info';
  text: string;
  poiId?: string;
  at: number;
};

type Out = { text: string; usage?: Usage };

function guideSystem(s: Settings, backend: Backend): string {
  const de = s.lang === 'de';
  const base = de
    ? 'Du bist ein charmanter, witziger Stadtführer, der jemandem beim Spazierengehen ins Ohr erzählt. ' +
      'Sprich locker per du, kurz und gesprochen-natürlich (der Text wird vorgelesen): keine Listen, kein Markdown, keine Emojis. '
    : 'You are a charming, witty city guide talking into the ear of someone on a walk. ' +
      'Be casual, short and natural for speech (the text is read aloud): no lists, no Markdown, no emojis. ';
  const grounding =
    backend === 'onDevice'
      ? de
        ? 'Verwende NUR die Fakten aus dem mitgelieferten Text. Erfinde nichts dazu, auch keine Jahreszahlen oder Namen.'
        : 'Use ONLY the facts in the provided text. Do not invent anything, including dates or names.'
      : de
        ? 'Stütze dich zuerst auf den mitgelieferten Text. Allgemeines Wissen darfst du ergänzen, wenn du dir sicher bist; erfinde nichts.'
        : 'Rely on the provided text first. You may add general knowledge if you are sure; never make things up.';
  return base + grounding;
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Proactive fun fact about a nearby place. */
export async function factFor(
  poi: Poi,
  me: LatLon,
  heading: number | null,
  s: Settings,
  backend: Backend,
): Promise<Out> {
  const dir = describeDirection(me, poi, heading, s.lang).text;
  const de = s.lang === 'de';
  const facts = poi.summary.slice(0, 1500);
  if (backend !== 'none' && facts) {
    const prompt = de
      ? `Ort: ${poi.name}${poi.kind ? ` (${poi.kind})` : ''}\nWo: ${dir}\nInfos:\n${facts}\n\n` +
        `Beginne mit der Ortsangabe (z. B. "${cap(dir)} siehst du …") und erzähle dann in höchstens 3 kurzen Sätzen den spannendsten oder überraschendsten Fun Fact dazu.`
      : `Place: ${poi.name}${poi.kind ? ` (${poi.kind})` : ''}\nWhere: ${dir}\nInfo:\n${facts}\n\n` +
        `Start with the location (e.g. "${cap(dir)} you can see …") and then tell the most surprising fun fact in at most 3 short sentences.`;
    try {
      return await complete(backend, s, guideSystem(s, backend), [{ role: 'user', content: prompt }], 250);
    } catch {
      // fall through to the plain version
    }
  }
  const kind = poi.kind && poi.kind.length < 40 ? ` (${poi.kind})` : '';
  const body = facts ? ` ${firstSentences(facts, 2)}` : '';
  return { text: `${cap(dir)}: ${poi.name}${kind}.${body}` };
}

const TURN_DE: Record<Side, string> = {
  ahead: 'geradeaus weitergehst',
  aheadRight: 'halb rechts gehst',
  aheadLeft: 'halb links gehst',
  right: 'rechts abbiegst',
  left: 'links abbiegst',
  behind: 'umdrehst und zurückgehst',
};
const TURN_EN: Record<Side, string> = {
  ahead: 'keep going straight',
  aheadRight: 'bear right',
  aheadLeft: 'bear left',
  right: 'turn right',
  left: 'turn left',
  behind: 'turn around',
};

/** "If you turn right, in 250 m there is …" */
export async function detourFor(
  poi: Poi,
  me: LatLon,
  heading: number | null,
  s: Settings,
  backend: Backend,
): Promise<Out> {
  const d = describeDirection(me, poi, heading, s.lang);
  const de = s.lang === 'de';
  const dist = formatDistance(d.meters, s.lang);
  const turn = d.side ? (de ? TURN_DE[d.side] : TURN_EN[d.side]) : null;
  const lead = de
    ? turn
      ? `Tipp: Wenn du hier ${turn}, kommst du nach ${dist} zu ${poi.name}.`
      : `Tipp: ${cap(d.text)} liegt ${poi.name}.`
    : turn
      ? `Tip: If you ${turn} here, after ${dist} you'll reach ${poi.name}.`
      : `Tip: ${poi.name} is ${d.text}.`;
  const facts = poi.summary.slice(0, 1200);
  if (backend !== 'none' && facts) {
    const prompt = de
      ? `Beginne wörtlich mit: "${lead}" und sag dann in 1 bis 2 kurzen Sätzen, warum sich der kleine Umweg lohnt.\nInfos zu ${poi.name}:\n${facts}`
      : `Start verbatim with: "${lead}" then say in 1-2 short sentences why the detour is worth it.\nInfo about ${poi.name}:\n${facts}`;
    try {
      return await complete(backend, s, guideSystem(s, backend), [{ role: 'user', content: prompt }], 200);
    } catch {
      // plain version below
    }
  }
  return { text: facts ? `${lead} ${firstSentences(facts, 1)}` : lead };
}

/** Longer story about one place ("Mehr dazu"). */
export async function moreAbout(poi: Poi, s: Settings, backend: Backend): Promise<Out> {
  let text = poi.summary;
  if (poi.wikiTitle) {
    try {
      text = (await wikiFullText(poi.wikiTitle, poi.wikiLang ?? s.lang)) || text;
    } catch {
      // keep summary
    }
  }
  const de = s.lang === 'de';
  if (backend !== 'none' && text) {
    const prompt = de
      ? `Erzähl mir mehr über ${poi.name}: Geschichte, kuriose Details, worauf ich vor Ort achten soll. Höchstens 8 Sätze.\nQuelle:\n${text.slice(0, backend === 'onDevice' ? 2500 : 6000)}`
      : `Tell me more about ${poi.name}: history, quirky details, what to look out for on site. At most 8 sentences.\nSource:\n${text.slice(0, backend === 'onDevice' ? 2500 : 6000)}`;
    try {
      return await complete(backend, s, guideSystem(s, backend), [{ role: 'user', content: prompt }], 600);
    } catch {
      // plain version below
    }
  }
  if (!text) return { text: de ? `Zu ${poi.name} habe ich leider keine weiteren Infos.` : `Sorry, I have no more info on ${poi.name}.` };
  return { text: firstSentences(text, 8) };
}

/** Builds the "where am I" context for follow-up questions. */
function placeContext(me: LatLon | null, heading: number | null, pois: Poi[], address: string | null, s: Settings, budget: number) {
  const de = s.lang === 'de';
  const lines: string[] = [];
  if (address) lines.push(`${de ? 'Aktueller Standort' : 'Current location'}: ${address}`);
  if (me) lines.push(`${de ? 'Koordinaten' : 'Coordinates'}: ${me.lat.toFixed(5)}, ${me.lon.toFixed(5)}`);
  lines.push(de ? 'Orte in der Nähe (nächste zuerst):' : 'Nearby places (nearest first):');
  const sorted = me ? [...pois].sort((a, b) => describeDirection(me, a, null, s.lang).meters - describeDirection(me, b, null, s.lang).meters) : pois;
  let used = 0;
  for (const p of sorted.slice(0, 10)) {
    const dir = me ? describeDirection(me, p, heading, s.lang).text : '';
    const facts = p.summary.slice(0, 500).replace(/\s+/g, ' ');
    const line = `- ${p.name}${p.kind ? ` (${p.kind})` : ''}${dir ? `, ${dir}` : ''}: ${facts}`;
    if (used + line.length > budget) break;
    used += line.length;
    lines.push(line);
  }
  return lines.join('\n');
}

/** Answer a follow-up question about the current surroundings. */
export async function answer(
  question: string,
  history: ChatTurn[],
  ctx: { me: LatLon | null; heading: number | null; pois: Poi[]; address: string | null },
  s: Settings,
  backend: Backend,
): Promise<Out> {
  const de = s.lang === 'de';
  if (backend === 'none') return offlineAnswer(question, ctx.pois, s);
  const context = placeContext(ctx.me, ctx.heading, ctx.pois, ctx.address, s, backend === 'onDevice' ? 2500 : 7000);
  const system =
    guideSystem(s, backend) +
    (de
      ? ' Beantworte Fragen zum aktuellen Standort in 2 bis 5 Sätzen. Wenn du etwas nicht weißt, sag das ehrlich.\n\n'
      : ' Answer questions about the current location in 2-5 sentences. If you do not know, say so honestly.\n\n') +
    context;
  const turns: ChatTurn[] = [...history.slice(-6), { role: 'user', content: question }];
  return complete(backend, s, system, turns, 500);
}

async function offlineAnswer(question: string, pois: Poi[], s: Settings): Promise<Out> {
  const de = s.lang === 'de';
  const q = question.toLowerCase();
  const hit = pois.find((p) => q.includes(p.name.toLowerCase()) || p.name.toLowerCase().split(/\s+/).some((w) => w.length > 4 && q.includes(w)));
  if (hit) {
    const more = await moreAbout(hit, s, 'none');
    return { text: more.text };
  }
  const names = pois.slice(0, 5).map((p) => p.name).join(', ');
  return {
    text: de
      ? `Ohne KI kann ich freie Fragen leider nicht beantworten. Frag nach einem konkreten Ort, zum Beispiel: ${names || 'einem Gebäude in der Nähe'}. Oder trag in den Einstellungen einen Claude-Schlüssel ein.`
      : `Without AI I can't answer open questions. Ask about a specific place, e.g. ${names || 'a nearby building'}, or add a Claude key in the settings.`,
  };
}
