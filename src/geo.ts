export type LatLon = { lat: number; lon: number };

const R = 6371000;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** Distance in metres (haversine). */
export function distance(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Compass bearing from a to b, 0..360 (0 = north). */
export function bearing(a: LatLon, b: LatLon): number {
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Signed angle from heading to target bearing, -180..180 (positive = to the right). */
export function relativeAngle(heading: number, targetBearing: number): number {
  return ((targetBearing - heading + 540) % 360) - 180;
}

export type Side = 'ahead' | 'right' | 'left' | 'behind' | 'aheadRight' | 'aheadLeft';

export function sideOf(angle: number): Side {
  const a = Math.abs(angle);
  if (a <= 25) return 'ahead';
  if (a <= 60) return angle > 0 ? 'aheadRight' : 'aheadLeft';
  if (a <= 130) return angle > 0 ? 'right' : 'left';
  return 'behind';
}

const SIDE_DE: Record<Side, string> = {
  ahead: 'direkt vor dir',
  aheadRight: 'vorne rechts',
  aheadLeft: 'vorne links',
  right: 'rechts von dir',
  left: 'links von dir',
  behind: 'hinter dir',
};
const SIDE_EN: Record<Side, string> = {
  ahead: 'straight ahead',
  aheadRight: 'ahead on your right',
  aheadLeft: 'ahead on your left',
  right: 'on your right',
  left: 'on your left',
  behind: 'behind you',
};

const COMPASS_DE = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];
const COMPASS_EN = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/**
 * Human description of where a target is, e.g. "rechts von dir, ca. 60 m".
 * Without a heading we fall back to compass directions.
 */
export function describeDirection(
  from: LatLon,
  to: LatLon,
  heading: number | null,
  lang: 'de' | 'en',
): { text: string; side: Side | null; meters: number } {
  const meters = distance(from, to);
  const b = bearing(from, to);
  const dist = formatDistance(meters, lang);
  if (heading == null) {
    const idx = Math.round(b / 45) % 8;
    const dir = lang === 'de' ? COMPASS_DE[idx] : COMPASS_EN[idx];
    return { text: lang === 'de' ? `${dist} ${dir} von dir` : `${dist} to the ${dir}`, side: null, meters };
  }
  const side = sideOf(relativeAngle(heading, b));
  const s = lang === 'de' ? SIDE_DE[side] : SIDE_EN[side];
  return { text: `${s}, ${dist}`, side, meters };
}

export function formatDistance(m: number, lang: 'de' | 'en'): string {
  const approx = lang === 'de' ? 'ca.' : 'about';
  if (m < 1000) return `${approx} ${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = (m / 1000).toFixed(1);
  return `${approx} ${lang === 'de' ? km.replace('.', ',') : km} km`;
}

/** Smoothly averages compass headings (handles the 359°→0° wrap). */
export function blendHeading(prev: number | null, next: number, weight = 0.3): number {
  if (prev == null) return next;
  const diff = relativeAngle(prev, next);
  return (prev + diff * weight + 360) % 360;
}
