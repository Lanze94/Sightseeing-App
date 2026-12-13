import { distance, type LatLon } from './geo';
import type { Lang } from './settings';

export type Poi = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Short human label, e.g. "Kirche", "Platz", "Museum". */
  kind: string;
  /** Wikipedia intro or facts built from OpenStreetMap tags. */
  summary: string;
  wikiTitle?: string;
  wikiLang?: Lang;
  /** Higher = more worth mentioning. */
  score: number;
};

const UA_HEADERS = { 'Api-User-Agent': 'Stadtfuehrer-App/0.1 (open source sightseeing guide)' };

// Wikipedia articles near a point that are rarely interesting for a walk.
const BORING = /(haltestelle|u-bahnhof|s-bahnhof|bahnhof\b|straßenbahn|bus ?stop|metro station|subway station|tram stop|hotel|bank\b|unternehmen|company|schule\b|school\b|wahlkreis|bezirk|stadtteil|district|postleitzahl)/i;

type WikiPage = {
  pageid: number;
  title: string;
  extract?: string;
  description?: string;
  coordinates?: { lat: number; lon: number }[];
};

async function wikiQuery(lang: Lang, params: Record<string, string>): Promise<WikiPage[]> {
  const qs = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...params });
  const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${qs}`, { headers: UA_HEADERS });
  if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
  const json = await res.json();
  return (json?.query?.pages ?? []) as WikiPage[];
}

/** Nearest Wikipedia articles with coordinates, incl. intro text. */
async function wikiNearby(at: LatLon, radius: number, lang: Lang): Promise<Poi[]> {
  const pages = await wikiQuery(lang, {
    generator: 'geosearch',
    ggscoord: `${at.lat}|${at.lon}`,
    ggsradius: String(Math.min(radius, 10000)),
    ggslimit: '20',
    prop: 'coordinates|extracts|description',
    exintro: '1',
    explaintext: '1',
    exsentences: '6',
    exlimit: '20',
  });
  return pages
    .filter((p) => p.coordinates?.length && !BORING.test(`${p.title} ${p.description ?? ''}`))
    .map((p) => {
      const summary = (p.extract ?? '').trim();
      return {
        id: `wiki:${lang}:${p.pageid}`,
        name: p.title.replace(/\s*\(.*\)$/, ''),
        lat: p.coordinates![0].lat,
        lon: p.coordinates![0].lon,
        kind: p.description ?? '',
        summary,
        wikiTitle: p.title,
        wikiLang: lang,
        score: 2 + Math.min(summary.length / 400, 2),
      };
    });
}

/** Full (longer) Wikipedia text for "tell me more". */
export async function wikiFullText(title: string, lang: Lang, maxChars = 6000): Promise<string> {
  const pages = await wikiQuery(lang, {
    titles: title,
    prop: 'extracts',
    explaintext: '1',
    exsectionformat: 'plain',
    redirects: '1',
  });
  const text = (pages[0]?.extract ?? '').replace(/\n{2,}/g, '\n');
  return text.slice(0, maxChars);
}

async function wikiIntros(titles: string[], lang: Lang): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!titles.length) return out;
  const pages = await wikiQuery(lang, {
    titles: titles.slice(0, 20).join('|'),
    prop: 'extracts',
    exintro: '1',
    explaintext: '1',
    exsentences: '6',
    exlimit: '20',
    redirects: '1',
  });
  for (const p of pages) if (p.extract) out.set(p.title, p.extract.trim());
  return out;
}

type OsmElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

const KIND_DE: [RegExp, string, string, number][] = [
  // [tag match "key=value", German label, English label, weight]
  [/^amenity=place_of_worship$/, 'Kirche/Gotteshaus', 'place of worship', 1.5],
  [/^building=(cathedral|church|chapel)$/, 'Kirche', 'church', 1.5],
  [/^place=square$/, 'Platz', 'square', 1.5],
  [/^tourism=museum$/, 'Museum', 'museum', 1.5],
  [/^tourism=viewpoint$/, 'Aussichtspunkt', 'viewpoint', 1.5],
  [/^tourism=attraction$/, 'Sehenswürdigkeit', 'attraction', 1.5],
  [/^tourism=artwork$/, 'Kunstwerk', 'artwork', 1],
  [/^tourism=gallery$/, 'Galerie', 'gallery', 1],
  [/^amenity=fountain$/, 'Brunnen', 'fountain', 1],
  [/^amenity=theatre$/, 'Theater', 'theatre', 1.2],
  [/^historic=castle$/, 'Burg/Schloss', 'castle', 2],
  [/^historic=monument$/, 'Denkmal', 'monument', 1.3],
  [/^historic=memorial$/, 'Gedenkstätte', 'memorial', 0.8],
  [/^historic=/, 'historischer Ort', 'historic site', 1],
  [/^leisure=park$/, 'Park', 'park', 0.8],
];

function osmKind(tags: Record<string, string>, lang: Lang): { label: string; weight: number } {
  const pairs = Object.entries(tags).map(([k, v]) => `${k}=${v}`);
  for (const [re, de, en, w] of KIND_DE) {
    if (pairs.some((p) => re.test(p))) return { label: lang === 'de' ? de : en, weight: w };
  }
  return { label: '', weight: 0.5 };
}

function osmFacts(tags: Record<string, string>, lang: Lang): string {
  const de = lang === 'de';
  const parts: string[] = [];
  const add = (key: string, labelDe: string, labelEn: string) => {
    if (tags[key]) parts.push(`${de ? labelDe : labelEn}: ${tags[key]}`);
  };
  add('description', 'Beschreibung', 'Description');
  add('start_date', 'Erbaut/errichtet', 'Built');
  add('architect', 'Architekt', 'Architect');
  add('artist_name', 'Künstler', 'Artist');
  add('heritage', 'Denkmalschutz-Stufe', 'Heritage level');
  add('inscription', 'Inschrift', 'Inscription');
  add('religion', 'Religion', 'Religion');
  add('denomination', 'Konfession', 'Denomination');
  add('memorial', 'Art', 'Type');
  return parts.join('. ');
}

const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function osmNearby(at: LatLon, radius: number, lang: Lang): Promise<(Poi & { wikiRef?: string })[]> {
  const a = `around:${Math.round(radius)},${at.lat},${at.lon}`;
  const q = `[out:json][timeout:20];(
nwr(${a})[name][tourism~"^(attraction|museum|viewpoint|artwork|gallery)$"];
nwr(${a})[name][historic];
nwr(${a})[name][amenity~"^(place_of_worship|fountain|theatre)$"];
nwr(${a})[name][place=square];
nwr(${a})[name][leisure=park];
nwr(${a})[name][building~"^(cathedral|church|chapel|palace|castle)$"];
);out center tags 120;`;
  let json: { elements?: OsmElement[] } | null = null;
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(q)}`,
      });
      if (res.ok) {
        json = await res.json();
        break;
      }
    } catch {
      // try next mirror
    }
  }
  if (!json?.elements) return [];
  return json.elements
    .map((e): (Poi & { wikiRef?: string }) | null => {
      const tags = e.tags ?? {};
      const lat = e.lat ?? e.center?.lat;
      const lon = e.lon ?? e.center?.lon;
      if (lat == null || lon == null) return null;
      const name = (lang === 'en' && tags['name:en']) || (lang === 'de' && tags['name:de']) || tags.name;
      const kind = osmKind(tags, lang);
      // wikipedia tag looks like "de:Frauenkirche (Dresden)"
      const wp = tags.wikipedia?.match(/^([a-z]{2}):(.+)$/);
      const wikiRef = wp && wp[1] === lang ? wp[2] : undefined;
      return {
        id: `osm:${e.type}:${e.id}`,
        name,
        lat,
        lon,
        kind: kind.label,
        summary: osmFacts(tags, lang),
        score: kind.weight + (tags.wikipedia || tags.wikidata ? 1 : 0) + (tags.heritage ? 0.5 : 0),
        wikiRef,
      };
    })
    .filter((p): p is Poi & { wikiRef?: string } => !!p && !!p.name);
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * Loads sights around a point from Wikipedia (geo search) and OpenStreetMap
 * (Overpass) and merges them. No API key needed; works in any city.
 */
export async function fetchPlaces(at: LatLon, lang: Lang, radius = 700): Promise<Poi[]> {
  const [wikiRes, osmRes] = await Promise.allSettled([wikiNearby(at, radius, lang), osmNearby(at, radius, lang)]);
  let wiki = wikiRes.status === 'fulfilled' ? wikiRes.value : [];
  const osm = osmRes.status === 'fulfilled' ? osmRes.value : [];

  // Outside German-speaking areas the German Wikipedia can be thin; top up with English.
  if (lang === 'de' && wiki.length < 5) {
    try {
      const en = await wikiNearby(at, radius, 'en');
      const have = new Set(wiki.map((w) => norm(w.name)));
      wiki = wiki.concat(en.filter((w) => !have.has(norm(w.name))));
    } catch {
      // ignore
    }
  }

  const merged: Poi[] = [...wiki];
  const missingWiki: { poi: Poi; title: string }[] = [];
  for (const o of osm) {
    const match = merged.find(
      (w) =>
        (o.wikiRef && w.wikiTitle === o.wikiRef) ||
        (norm(w.name) === norm(o.name) && distance(w, o) < 150),
    );
    if (match) {
      if (!match.kind || match.kind.length > 60) match.kind = o.kind || match.kind;
      if (o.summary && !match.summary.includes(o.summary)) match.summary = `${match.summary}\n${o.summary}`.trim();
      match.score += o.score;
      continue;
    }
    const { wikiRef, ...poi } = o;
    if (wikiRef) {
      poi.wikiTitle = wikiRef;
      poi.wikiLang = lang;
      missingWiki.push({ poi, title: wikiRef });
    }
    merged.push(poi);
  }

  if (missingWiki.length) {
    try {
      const intros = await wikiIntros(
        missingWiki.map((m) => m.title),
        lang,
      );
      for (const m of missingWiki) {
        const intro = intros.get(m.title);
        if (intro) {
          m.poi.summary = `${intro}\n${m.poi.summary}`.trim();
          m.poi.score += 2;
        }
      }
    } catch {
      // ignore
    }
  }

  // Drop near-duplicates (same name within 150 m), keep the better one.
  merged.sort((a, b) => b.score - a.score);
  const out: Poi[] = [];
  for (const p of merged) {
    if (out.some((q) => norm(q.name) === norm(p.name) && distance(p, q) < 150)) continue;
    out.push(p);
  }
  return out;
}

/** First n sentences of a text. */
export function firstSentences(text: string, n: number): string {
  const sentences = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+(\s|$)/g);
  if (!sentences) return text.slice(0, 300);
  return sentences.slice(0, n).join('').trim();
}
