import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { resolveBackend, type Backend, type ChatTurn, type Usage } from './ai';
import { bearing, blendHeading, describeDirection, distance, relativeAngle, type LatLon } from './geo';
import { watchCompass } from './heading';
import { answer, detourFor, factFor, moreAbout, type Narration } from './narrator';
import { fetchPlaces, type Poi } from './places';
import { pacing, type Settings } from './settings';
import { isSpeaking, speak, stopSpeaking } from './speech';

const REFETCH_AFTER_M = 250;
const TICK_MS = 5000;

export type AiInfo = { backend: Backend; label: string; note?: string };

let idCounter = 0;
const newId = () => `${Date.now()}-${idCounter++}`;

async function reverseGeocode(p: LatLon, lang: string): Promise<string | null> {
  try {
    if (Platform.OS !== 'web') {
      const [r] = await Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lon });
      if (r) return [r.street && `${r.street}${r.streetNumber ? ' ' + r.streetNumber : ''}`, r.district, r.city, r.country].filter(Boolean).join(', ');
      return null;
    }
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat=${p.lat}&lon=${p.lon}&accept-language=${lang}`,
    );
    if (!res.ok) return null;
    const j = await res.json();
    const a = j.address ?? {};
    return [a.road, a.suburb ?? a.quarter, a.city ?? a.town ?? a.village, a.country].filter(Boolean).join(', ') || j.display_name || null;
  } catch {
    return null;
  }
}

export function useWalk(settings: Settings) {
  const [walking, setWalking] = useState(false);
  const [position, setPosition] = useState<LatLon | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [pois, setPois] = useState<Poi[]>([]);
  const [address, setAddress] = useState<string | null>(null);
  const [feed, setFeed] = useState<Narration[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [ai, setAi] = useState<AiInfo>({ backend: 'none', label: '…' });
  const [usage, setUsage] = useState<Usage>({ inputTokens: 0, outputTokens: 0, costUsd: 0 });

  // Refs mirror state for the timer loop.
  const r = useRef({
    settings,
    position: null as LatLon | null,
    compass: null as number | null,
    course: null as number | null,
    courseAt: 0,
    trail: [] as LatLon[],
    pois: [] as Poi[],
    address: null as string | null,
    lastFetch: null as LatLon | null,
    fetching: false,
    announced: new Set<string>(),
    detoured: new Set<string>(),
    lastNarration: 0,
    lastDetour: 0,
    busy: false,
    backend: 'none' as Backend,
    chat: [] as ChatTurn[],
    muted: false,
    lastPoiId: null as string | null,
  });
  const [muted, setMutedState] = useState(false);
  useEffect(() => {
    r.current.settings = settings;
    let cancelled = false;
    resolveBackend(settings).then((info) => {
      if (cancelled) return;
      r.current.backend = info.backend;
      setAi(info);
    });
    return () => {
      cancelled = true;
    };
  }, [settings]);

  const addUsage = (u?: Usage) => {
    if (!u) return;
    setUsage((prev) => ({
      inputTokens: prev.inputTokens + u.inputTokens,
      outputTokens: prev.outputTokens + u.outputTokens,
      costUsd: prev.costUsd + u.costUsd,
    }));
  };

  const push = useCallback((n: Omit<Narration, 'id' | 'at'>, say = true) => {
    const item: Narration = { ...n, id: newId(), at: Date.now() };
    if (n.poiId) r.current.lastPoiId = n.poiId;
    setFeed((f) => [item, ...f].slice(0, 100));
    if (say && r.current.settings.voice && n.kind !== 'question') {
      speak(n.text, r.current.settings.lang, n.kind === 'answer');
    }
    return item;
  }, []);

  /** Walking direction: GPS course while moving, compass otherwise. */
  const currentHeading = (): number | null => {
    const s = r.current;
    if (s.course != null && Date.now() - s.courseAt < 20_000) return s.course;
    return s.compass;
  };

  const refreshPlaces = useCallback(async (at: LatLon) => {
    const s = r.current;
    if (s.fetching) return;
    s.fetching = true;
    setStatus(s.pois.length ? '' : 'Suche Sehenswürdigkeiten in der Nähe …');
    try {
      const found = await fetchPlaces(at, s.settings.lang);
      // Merge with what we already know (keeps places behind us for questions).
      const byId = new Map(s.pois.map((p) => [p.id, p]));
      for (const p of found) byId.set(p.id, p);
      const all = [...byId.values()].filter((p) => distance(at, p) < 2000);
      s.pois = all;
      s.lastFetch = at;
      setPois(all);
      setStatus(all.length ? '' : 'Hier in der Nähe habe ich noch nichts Spannendes gefunden. Geh einfach weiter!');
      reverseGeocode(at, s.settings.lang).then((a) => {
        s.address = a;
        setAddress(a);
      });
    } catch (e) {
      setStatus(`Konnte Orte nicht laden (${String((e as Error).message ?? e)}). Ich versuche es gleich nochmal.`);
    } finally {
      s.fetching = false;
    }
  }, []);

  const run = useCallback(async (fn: () => Promise<void>) => {
    r.current.busy = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      r.current.busy = false;
      setBusy(false);
    }
  }, []);

  const tick = useCallback(async () => {
    const s = r.current;
    const me = s.position;
    if (!me || s.busy) return;
    if (!s.lastFetch || distance(me, s.lastFetch) > REFETCH_AFTER_M) {
      refreshPlaces(me);
    }
    const now = Date.now();
    const pace = pacing(s.settings.talk);
    if (s.muted) return;
    if (now - s.lastNarration < pace.minGapMs) return;
    if (await isSpeaking()) return;
    const h = currentHeading();

    const withDist = s.pois.map((p) => ({ p, d: distance(me, p), ang: h == null ? 0 : relativeAngle(h, bearing(me, p)) }));
    const near = withDist
      .filter(({ p, d, ang }) => !s.announced.has(p.id) && d <= pace.announceRadius && (Math.abs(ang) < 135 || d < 40))
      .filter(({ p }) => p.summary || p.score >= 1.5)
      .sort((a, b) => b.p.score - a.p.score || a.d - b.d);

    if (near.length) {
      const { p } = near[0];
      s.announced.add(p.id);
      s.lastNarration = now;
      await run(async () => {
        const out = await factFor(p, me, h, s.settings, s.backend);
        addUsage(out.usage);
        push({ kind: 'fact', text: out.text, poiId: p.id });
      });
      return;
    }

    if (s.settings.detours && now - s.lastDetour > pace.detourGapMs) {
      const far = withDist
        .filter(({ p, d, ang }) => !s.announced.has(p.id) && !s.detoured.has(p.id) && d > pace.announceRadius && d < 450 && Math.abs(ang) < 120 && p.score >= 3)
        .sort((a, b) => b.p.score - a.p.score);
      if (far.length) {
        const { p } = far[0];
        s.detoured.add(p.id);
        s.lastDetour = now;
        s.lastNarration = now;
        await run(async () => {
          const out = await detourFor(p, me, h, s.settings, s.backend);
          addUsage(out.usage);
          push({ kind: 'detour', text: out.text, poiId: p.id });
        });
      }
    }
  }, [push, refreshPlaces, run]);

  // Walk lifecycle
  const cleanup = useRef<(() => void)[]>([]);

  const stop = useCallback(() => {
    cleanup.current.forEach((fn) => fn());
    cleanup.current = [];
    stopSpeaking();
    deactivateKeepAwake('walk');
    setWalking(false);
    setStatus('');
  }, []);

  const start = useCallback(async () => {
    const s = r.current;
    // Unlock speech on iOS Safari: first utterance must come from the tap.
    if (s.settings.voice) speak(s.settings.lang === 'de' ? 'Los geht’s! Ich halte die Augen offen.' : "Let's go! I'll keep my eyes open.", s.settings.lang, true);
    const stopCompass = await watchCompass((deg) => {
      s.compass = blendHeading(s.compass, deg);
      setHeading(currentHeading());
    });
    cleanup.current.push(stopCompass);

    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      setStatus('Ohne Standortfreigabe kann ich dir leider nichts erzählen. Bitte in den Einstellungen erlauben.');
      stop();
      return;
    }
    setWalking(true);
    setStatus('Bestimme deinen Standort …');
    activateKeepAwakeAsync('walk').catch(() => {});
    s.lastNarration = 0;

    const sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, distanceInterval: 8, timeInterval: 4000 },
      (loc) => {
        const p = { lat: loc.coords.latitude, lon: loc.coords.longitude };
        const prev = s.trail[s.trail.length - 1];
        const gpsCourse = loc.coords.heading;
        const speed = loc.coords.speed ?? 0;
        if (gpsCourse != null && gpsCourse >= 0 && speed > 0.6) {
          s.course = gpsCourse;
          s.courseAt = Date.now();
        } else if (prev) {
          // Derive walking direction from the last ~15 m.
          const ref = [...s.trail].reverse().find((t) => distance(t, p) > 15);
          if (ref) {
            s.course = bearing(ref, p);
            s.courseAt = Date.now();
          }
        }
        s.trail = [...s.trail.slice(-20), p];
        s.position = p;
        setPosition(p);
        setHeading(currentHeading());
        if (!s.lastFetch) {
          refreshPlaces(p).then(() => tick());
        }
      },
    );
    cleanup.current.push(() => sub.remove());
    const timer = setInterval(() => {
      tick();
    }, TICK_MS);
    cleanup.current.push(() => clearInterval(timer));
  }, [refreshPlaces, stop, tick]);

  useEffect(() => () => cleanup.current.forEach((fn) => fn()), []);

  /** Questions also work before a walk is started: get a position fix and places once. */
  const ensurePosition = useCallback(async () => {
    const s = r.current;
    if (s.position) return;
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return;
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const p = { lat: loc.coords.latitude, lon: loc.coords.longitude };
      s.position = p;
      setPosition(p);
      await refreshPlaces(p);
    } catch {
      // answer without location
    }
  }, [refreshPlaces]);

  /** Ask a follow-up question (text or dictated). */
  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q) return;
      const s = r.current;
      push({ kind: 'question', text: q }, false);
      await run(async () => {
        try {
          await ensurePosition();
          const out = await answer(q, s.chat, { me: s.position, heading: currentHeading(), pois: s.pois, address: s.address }, s.settings, s.backend);
          addUsage(out.usage);
          s.chat = [...s.chat, { role: 'user' as const, content: q }, { role: 'assistant' as const, content: out.text }].slice(-10);
          push({ kind: 'answer', text: out.text });
        } catch (e) {
          push({ kind: 'info', text: `Das hat nicht geklappt: ${String((e as Error).message ?? e)}` }, false);
        }
      });
    },
    [push, run, ensurePosition],
  );

  /** "Tell me more" about a place. */
  const more = useCallback(
    async (poi: Poi) => {
      const s = r.current;
      s.announced.add(poi.id);
      s.lastNarration = Date.now();
      await run(async () => {
        const out = await moreAbout(poi, s.settings, s.backend);
        addUsage(out.usage);
        // Keep this in the Q&A history so follow-ups ("und wer hat das gebaut?") work.
        s.chat = [...s.chat, { role: 'user' as const, content: `Erzähl mir mehr über ${poi.name}.` }, { role: 'assistant' as const, content: out.text }].slice(-10);
        push({ kind: 'answer', text: out.text, poiId: poi.id });
      });
    },
    [push, run],
  );

  /** "What's this here?" – nearest place now, ignoring the pacing. */
  const whatsHere = useCallback(async () => {
    const s = r.current;
    const me = s.position;
    if (!me) return;
    const h = currentHeading();
    const nearest = [...s.pois]
      .filter((p) => p.summary || p.score >= 1.5)
      .sort((a, b) => distance(me, a) - distance(me, b))
      .find((p) => !s.announced.has(p.id)) ??
      [...s.pois].sort((a, b) => distance(me, a) - distance(me, b))[0];
    if (!nearest) {
      push({ kind: 'info', text: 'Gerade finde ich hier nichts Besonderes in der Nähe.' });
      return;
    }
    s.announced.add(nearest.id);
    s.lastNarration = Date.now();
    await run(async () => {
      const out = await factFor(nearest, me, h, s.settings, s.backend);
      addUsage(out.usage);
      push({ kind: 'fact', text: out.text, poiId: nearest.id });
    });
  }, [push, run]);

  /** "Mehr dazu" for the place mentioned last. */
  const moreLast = useCallback(async () => {
    const id = r.current.lastPoiId;
    const poi = id ? r.current.pois.find((p) => p.id === id) : undefined;
    if (poi) await more(poi);
    else push({ kind: 'info', text: 'Zu welchem Ort? Ich habe gerade noch keinen erwähnt.' });
  }, [more, push]);

  /** Pause / resume the proactive fun facts (questions still work). */
  const setMuted = useCallback((m: boolean) => {
    r.current.muted = m;
    setMutedState(m);
    if (!m) r.current.lastNarration = 0;
  }, []);

  const describe = useCallback((poi: Poi) => (position ? describeDirection(position, poi, heading, settings.lang).text : ''), [position, heading, settings.lang]);

  return { walking, start, stop, muted, setMuted, moreLast, position, heading, pois, address, feed, busy, status, ai, usage, ask, more, whatsHere, describe };
}
