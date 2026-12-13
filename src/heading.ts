import * as Location from 'expo-location';
import { Platform } from 'react-native';

type Unsub = () => void;

/**
 * Compass heading. Must be started from a user gesture on iOS Safari
 * (DeviceOrientation permission prompt).
 */
export async function watchCompass(onHeading: (deg: number) => void): Promise<Unsub> {
  if (Platform.OS !== 'web') {
    try {
      const sub = await Location.watchHeadingAsync((h) => {
        const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
        if (deg >= 0) onHeading(deg);
      });
      return () => sub.remove();
    } catch {
      return () => {};
    }
  }
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') return () => {};
  const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
  if (typeof DOE.requestPermission === 'function') {
    try {
      const res = await DOE.requestPermission();
      if (res !== 'granted') return () => {};
    } catch {
      return () => {};
    }
  }
  const handler = (e: DeviceOrientationEvent) => {
    const webkit = (e as unknown as { webkitCompassHeading?: number }).webkitCompassHeading;
    if (typeof webkit === 'number' && webkit >= 0) onHeading(webkit);
    else if (e.absolute && typeof e.alpha === 'number') onHeading((360 - e.alpha) % 360);
  };
  const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  window.addEventListener(evt as 'deviceorientation', handler);
  return () => window.removeEventListener(evt as 'deviceorientation', handler);
}
