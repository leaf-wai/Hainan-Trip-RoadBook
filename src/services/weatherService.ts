import { SpotWeatherData } from '../types/roadbook';

export type WeatherIconKind =
  | 'sun'
  | 'partly-cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'heavy-rain'
  | 'snow'
  | 'thunder';

export interface WeatherPresentation {
  label: string;
  icon: WeatherIconKind;
  pillClass: string;
  iconClass: string;
}

export function describeWmoCode(code: number): WeatherPresentation {
  if (code === 0) {
    return {
      label: '晴',
      icon: 'sun',
      pillClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
      iconClass: 'text-amber-500',
    };
  }
  if (code === 1) {
    return {
      label: '少云',
      icon: 'partly-cloudy',
      pillClass: 'bg-amber-50/80 text-amber-800 border-amber-200/70',
      iconClass: 'text-amber-500',
    };
  }
  if (code === 2) {
    return {
      label: '多云',
      icon: 'partly-cloudy',
      pillClass: 'bg-sky-50 text-sky-800 border-sky-200/80',
      iconClass: 'text-sky-500',
    };
  }
  if (code === 3) {
    return {
      label: '阴',
      icon: 'cloudy',
      pillClass: 'bg-slate-100 text-slate-700 border-slate-200/90',
      iconClass: 'text-slate-500',
    };
  }
  if (code === 45 || code === 48) {
    return {
      label: '雾',
      icon: 'fog',
      pillClass: 'bg-slate-100 text-slate-600 border-slate-200',
      iconClass: 'text-slate-400',
    };
  }
  if (code >= 51 && code <= 55) {
    return {
      label: code === 55 ? '细雨' : '毛毛雨',
      icon: 'drizzle',
      pillClass: 'bg-sky-50 text-sky-700 border-sky-200',
      iconClass: 'text-sky-500',
    };
  }
  if (code === 56 || code === 57 || code === 66 || code === 67) {
    return {
      label: '冻雨',
      icon: 'drizzle',
      pillClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
      iconClass: 'text-cyan-600',
    };
  }
  if (code === 61 || code === 80) {
    return {
      label: code === 80 ? '阵雨' : '小雨',
      icon: 'rain',
      pillClass: 'bg-blue-50 text-blue-700 border-blue-200',
      iconClass: 'text-blue-500',
    };
  }
  if (code === 63 || code === 81) {
    return {
      label: code === 81 ? '中阵雨' : '中雨',
      icon: 'rain',
      pillClass: 'bg-blue-50 text-blue-800 border-blue-300/80',
      iconClass: 'text-blue-600',
    };
  }
  if (code === 65 || code === 82) {
    return {
      label: '大雨',
      icon: 'heavy-rain',
      pillClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      iconClass: 'text-indigo-600',
    };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return {
      label: '雪',
      icon: 'snow',
      pillClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
      iconClass: 'text-cyan-500',
    };
  }
  if (code >= 95 && code <= 99) {
    return {
      label: '雷阵雨',
      icon: 'thunder',
      pillClass: 'bg-violet-50 text-violet-800 border-violet-200',
      iconClass: 'text-violet-600',
    };
  }
  return {
    label: '多云',
    icon: 'cloudy',
    pillClass: 'bg-slate-100 text-slate-700 border-slate-200',
    iconClass: 'text-slate-500',
  };
}

export function getWeatherCoordKey(lat: number, lng: number): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

export function getWeatherCacheKey(lat: number, lng: number, isoDate: string): string {
  return `${getWeatherCoordKey(lat, lng)}::${isoDate}`;
}

export type WeatherLookupResult =
  | { status: 'ok'; data: SpotWeatherData }
  | { status: 'out-of-range' }
  | { status: 'loading' }
  | { status: 'error' };

export interface WeatherQueryTarget {
  lat: number;
  lng: number;
  date: string;
}

interface WeatherApiResponse {
  items: Record<
    string,
    Record<
      string,
      {
        code: number;
        tMin: number;
        tMax: number;
        rainProb: number | null;
        isPast: boolean;
      }
    >
  >;
  range: {
    today: string;
    minDate: string;
    maxDate: string;
  };
}

interface CachedEntry {
  result: { status: 'ok'; data: SpotWeatherData } | { status: 'out-of-range' };
  savedAt: number;
}

const CLIENT_CACHE_TTL_MS = 30 * 60 * 1000;
const clientWeatherCache = new Map<string, CachedEntry>();

export function clearWeatherClientCache() {
  clientWeatherCache.clear();
}

export function getCachedWeatherSnapshot(
  targets: WeatherQueryTarget[],
): Record<string, WeatherLookupResult> {
  const now = Date.now();
  const out: Record<string, WeatherLookupResult> = {};
  for (const t of targets) {
    if (!t.date) continue;
    const key = getWeatherCacheKey(t.lat, t.lng, t.date);
    const cached = clientWeatherCache.get(key);
    if (cached && now - cached.savedAt < CLIENT_CACHE_TTL_MS) {
      out[key] = cached.result;
    }
  }
  return out;
}

export async function fetchMissingWeather(
  targets: WeatherQueryTarget[],
  signal?: AbortSignal,
): Promise<Record<string, WeatherLookupResult>> {
  const now = Date.now();
  const snapshot: Record<string, WeatherLookupResult> = {};
  const missingCoordKeys = new Set<string>();
  const missingTargets: WeatherQueryTarget[] = [];

  for (const t of targets) {
    if (!t.date || !Number.isFinite(t.lat) || !Number.isFinite(t.lng)) continue;
    const key = getWeatherCacheKey(t.lat, t.lng, t.date);
    const cached = clientWeatherCache.get(key);
    if (cached && now - cached.savedAt < CLIENT_CACHE_TTL_MS) {
      snapshot[key] = cached.result;
    } else {
      missingTargets.push(t);
      missingCoordKeys.add(getWeatherCoordKey(t.lat, t.lng));
    }
  }

  if (missingTargets.length === 0) {
    return snapshot;
  }

  const dates = missingTargets.map((t) => t.date).sort();
  const startDate = dates[0];
  const endDate = dates[dates.length - 1];
  const coordsList = Array.from(missingCoordKeys);

  // Chunk into batches of 40 unique coordinates
  const BATCH_SIZE = 40;
  for (let i = 0; i < coordsList.length; i += BATCH_SIZE) {
    const chunk = coordsList.slice(i, i + BATCH_SIZE);
    const params = new URLSearchParams({
      coords: chunk.join(';'),
      start: startDate,
      end: endDate,
    });

    const res = await fetch(`/api/weather?${params.toString()}`, { signal });
    if (!res.ok) {
      throw new Error(`天气接口返回异常 (${res.status})`);
    }
    const payload = (await res.json()) as WeatherApiResponse;
    const items = payload.items || {};
    const range = payload.range;

    for (const coordKey of chunk) {
      const byDate = items[coordKey] || {};
      // Cache every returned date for this coord so day swaps/reorders hit cache immediately
      for (const [dateStr, val] of Object.entries(byDate)) {
        const entry: CachedEntry = {
          result: {
            status: 'ok',
            data: {
              ...val,
              date: dateStr,
            },
          },
          savedAt: Date.now(),
        };
        clientWeatherCache.set(`${coordKey}::${dateStr}`, entry);
      }

      // Mark requested dates outside forecast/past window cleanly
      for (const t of missingTargets) {
        if (getWeatherCoordKey(t.lat, t.lng) !== coordKey) continue;
        const cacheKey = `${coordKey}::${t.date}`;
        if (clientWeatherCache.has(cacheKey)) {
          snapshot[cacheKey] = clientWeatherCache.get(cacheKey)!.result;
        } else if (range && (t.date < range.minDate || t.date > range.maxDate)) {
          const outEntry: CachedEntry = {
            result: { status: 'out-of-range' },
            savedAt: Date.now(),
          };
          clientWeatherCache.set(cacheKey, outEntry);
          snapshot[cacheKey] = outEntry.result;
        }
      }
    }
  }

  return snapshot;
}
