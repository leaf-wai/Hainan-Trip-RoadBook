import { HAINAN_CURATED_POIS } from '../data/hainanPois';
import { PoiSuggestion } from '../types/roadbook';
import { haversineDistanceKm, inferNearestHainanCity } from '../utils/geo';

declare global {
  interface Window {
    _AMapSecurityConfig?: {
      securityJsCode?: string;
      serviceHost?: string;
    };
    __AMAP_LOADER_ERROR__?: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    AMap?: any;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let loadedAMap: any = null;
let loadedVersion = '';

export function getLoadedAMap() {
  return loadedAMap;
}

export function resetLoadedAMap() {
  loadedAMap = null;
  loadedVersion = '';
  const existing = document.getElementById('amap-server-loader-script');
  if (existing) {
    existing.remove();
  }
}

/**
 * Loads AMap JS API 2.0 via our backend proxy (/api/amap-loader) and configures
 * window._AMapSecurityConfig.serviceHost so securityJsCode NEVER leaves the server.
 */
export async function loadAMapSDKFromServer(versionTag: string) {
  if (loadedAMap && loadedVersion === versionTag) {
    return loadedAMap;
  }

  // Configure official AMap security proxy endpoint (jscode injected on server)
  window._AMapSecurityConfig = {
    serviceHost: `${window.location.origin}/api/amap-service`,
  };
  window.__AMAP_LOADER_ERROR__ = undefined;

  // Remove any stale script element
  const existing = document.getElementById('amap-server-loader-script');
  if (existing) {
    existing.remove();
  }

  // Reset global AMap if reloading with a new key
  if (loadedVersion && loadedVersion !== versionTag) {
    loadedAMap = null;
    try {
      delete window.AMap;
    } catch {
      window.AMap = undefined;
    }
  }

  const AMap = await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = 'amap-server-loader-script';
    script.async = true;
    script.src = `/api/amap-loader?v=${encodeURIComponent(versionTag || String(Date.now()))}`;

    script.onload = () => {
      if (window.__AMAP_LOADER_ERROR__) {
        reject(new Error(window.__AMAP_LOADER_ERROR__));
        return;
      }

      // Wait briefly for AMap main runtime to register on window.AMap
      let attempts = 0;
      const checkReady = () => {
        if (window.__AMAP_LOADER_ERROR__) {
          reject(new Error(window.__AMAP_LOADER_ERROR__));
          return;
        }
        if (window.AMap && typeof window.AMap.Map === 'function') {
          resolve(window.AMap);
          return;
        }
        attempts++;
        if (attempts > 60) {
          reject(new Error('AMAP_INIT_TIMEOUT'));
          return;
        }
        window.setTimeout(checkReady, 100);
      };
      checkReady();
    };

    script.onerror = () => {
      reject(new Error('AMAP_SCRIPT_LOAD_FAILED'));
    };

    document.head.appendChild(script);
  });

  loadedAMap = AMap;
  loadedVersion = versionTag;
  return AMap;
}

export interface DrivingResult {
  path: Array<[number, number]>;
  distanceKm: number;
  durationMin: number;
}

const drivingCache = new Map<string, DrivingResult>();

export async function planAMapDrivingRoute(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  AMap: any,
  waypoints: Array<{ lng: number; lat: number }>,
): Promise<DrivingResult | null> {
  if (!AMap || waypoints.length < 2) return null;

  const cacheKey = waypoints
    .map((p) => `${p.lng.toFixed(4)},${p.lat.toFixed(4)}`)
    .join('|');
  const cached = drivingCache.get(cacheKey);
  if (cached) return cached;

  return new Promise((resolve) => {
    try {
      const driving = new AMap.Driving({
        policy: AMap.DrivingPolicy?.LEAST_TIME ?? 0,
      });

      const origin = new AMap.LngLat(waypoints[0].lng, waypoints[0].lat);
      const destination = new AMap.LngLat(
        waypoints[waypoints.length - 1].lng,
        waypoints[waypoints.length - 1].lat,
      );
      const mids = waypoints
        .slice(1, -1)
        .slice(0, 14)
        .map((p) => new AMap.LngLat(p.lng, p.lat));

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      driving.search(origin, destination, { waypoints: mids }, (status: string, result: any) => {
        if (status === 'complete' && result?.routes?.[0]) {
          const route = result.routes[0];
          const path: Array<[number, number]> = [];
          if (Array.isArray(route.steps)) {
            for (const step of route.steps) {
              if (Array.isArray(step.path)) {
                for (const pt of step.path) {
                  const lng = typeof pt.getLng === 'function' ? pt.getLng() : pt.lng ?? pt[0];
                  const lat = typeof pt.getLat === 'function' ? pt.getLat() : pt.lat ?? pt[1];
                  if (typeof lng === 'number' && typeof lat === 'number') {
                    path.push([lng, lat]);
                  }
                }
              }
            }
          }
          if (path.length >= 2) {
            const drivingRes: DrivingResult = {
              path,
              distanceKm: Math.round((route.distance || 0) / 1000),
              durationMin: Math.round((route.time || 0) / 60),
            };
            drivingCache.set(cacheKey, drivingRes);
            resolve(drivingRes);
            return;
          }
        }
        resolve(null);
      });
    } catch {
      resolve(null);
    }
  });
}

export async function searchHainanPois(
  keyword: string,
  preferredCategory?: 'attraction' | 'food' | 'hotel',
): Promise<PoiSuggestion[]> {
  const q = keyword.trim().toLowerCase();

  let builtinMatches = HAINAN_CURATED_POIS.filter((poi) => {
    if (!q) {
      return preferredCategory ? poi.category === preferredCategory : true;
    }
    return (
      poi.name.toLowerCase().includes(q) ||
      poi.city.toLowerCase().includes(q) ||
      poi.address.toLowerCase().includes(q) ||
      (poi.tag && poi.tag.toLowerCase().includes(q))
    );
  });

  if (preferredCategory) {
    builtinMatches = [...builtinMatches].sort((a, b) => {
      if (a.category === preferredCategory && b.category !== preferredCategory) return -1;
      if (a.category !== preferredCategory && b.category === preferredCategory) return 1;
      return 0;
    });
  }

  if (loadedAMap && q.length >= 1) {
    const keywordTrimmed = keyword.trim();

    const searchViaPlaceSearch = new Promise<PoiSuggestion[]>((resolve) => {
      try {
        const placeSearch = new loadedAMap.PlaceSearch({
          city: '海南省',
          citylimit: false,
          pageSize: 10,
          type: '',
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        placeSearch.search(keywordTrimmed, (status: string, result: any) => {
          if (status === 'complete' && Array.isArray(result?.poiList?.pois)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const list: PoiSuggestion[] = result.poiList.pois
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              .filter((p: any) => p.location)
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              .map((p: any) => ({
                id: `amap-ps-${p.id}`,
                name: p.name,
                city: (p.cityname || p.adname || '海南').replace(/[省市县]$/, ''),
                address: p.address || `${p.cityname || ''}${p.adname || ''}`,
                category: preferredCategory || 'attraction',
                tag: p.type ? String(p.type).split(';')[0] : '高德地点',
                lng: typeof p.location.getLng === 'function' ? p.location.getLng() : p.location.lng,
                lat: typeof p.location.getLat === 'function' ? p.location.getLat() : p.location.lat,
                source: 'amap' as const,
              }));
            resolve(list);
            return;
          }
          resolve([]);
        });
      } catch {
        resolve([]);
      }
    });

    const searchViaAutoComplete = new Promise<PoiSuggestion[]>((resolve) => {
      try {
        const autoComplete = new loadedAMap.AutoComplete({
          city: '海南省',
          citylimit: false,
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        autoComplete.search(keywordTrimmed, (status: string, result: any) => {
          if (status === 'complete' && Array.isArray(result?.tips)) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const list: PoiSuggestion[] = result.tips
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              .filter((t: any) => t.location && t.name)
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              .map((t: any, idx: number) => ({
                id: `amap-ac-${t.id || idx}-${t.name}`,
                name: t.name,
                city:
                  String(t.district || '海南')
                    .replace(/^海南省/, '')
                    .replace(/[省市县区].*$/, '') || '海南',
                address:
                  typeof t.address === 'string' && t.address.trim()
                    ? `${t.district || ''}${t.address}`
                    : t.district || '',
                category: preferredCategory || 'attraction',
                tag: '高德智能联想',
                lng: typeof t.location.getLng === 'function' ? t.location.getLng() : t.location.lng,
                lat: typeof t.location.getLat === 'function' ? t.location.getLat() : t.location.lat,
                source: 'amap' as const,
              }));
            resolve(list);
            return;
          }
          resolve([]);
        });
      } catch {
        resolve([]);
      }
    });

    const [psMatches, acMatches] = await Promise.all([searchViaPlaceSearch, searchViaAutoComplete]);

    const seen = new Set<string>();
    const merged: PoiSuggestion[] = [];
    for (const item of [...psMatches, ...acMatches, ...builtinMatches]) {
      const key = item.name.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    return merged.slice(0, 14);
  }

  return builtinMatches.slice(0, 14);
}

export async function reverseGeocodeHainan(
  lng: number,
  lat: number,
): Promise<{
  name: string;
  city: string;
  address: string;
  suggestedCategory?: 'attraction' | 'food' | 'hotel';
  matchedPoi?: boolean;
}> {
  const fallbackCity = inferNearestHainanCity(lng, lat);
  const fallbackAddress = `海南省${fallbackCity}（${lng.toFixed(4)}, ${lat.toFixed(4)}）`;

  // Check if user clicked close to a curated Hainan POI (useful in preview mode & as fast fallback)
  let nearestPoi: PoiSuggestion | null = null;
  let nearestDistKm = Infinity;
  for (const poi of HAINAN_CURATED_POIS) {
    const dist = haversineDistanceKm(lng, lat, poi.lng, poi.lat);
    if (dist < nearestDistKm) {
      nearestDistKm = dist;
      nearestPoi = poi;
    }
  }

  const localFallback =
    nearestPoi && nearestDistKm <= 2.5
      ? {
          name: nearestPoi.name,
          city: nearestPoi.city,
          address: nearestPoi.address,
          suggestedCategory: nearestPoi.category,
          matchedPoi: true,
        }
      : {
          name: `${fallbackCity}地图选点`,
          city: fallbackCity,
          address: fallbackAddress,
          matchedPoi: false,
        };

  if (!loadedAMap) {
    return localFallback;
  }

  return new Promise((resolve) => {
    try {
      const geocoder = new loadedAMap.Geocoder({ radius: 1000, extensions: 'all' });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      geocoder.getAddress([lng, lat], (status: string, result: any) => {
        if (status === 'complete' && result?.regeocode) {
          const re = result.regeocode;
          const comp = re.addressComponent || {};
          const city = (comp.city || comp.district || fallbackCity).replace(/[市县区]$/, '');
          const firstPoi = Array.isArray(re.pois) && re.pois[0] ? re.pois[0] : null;
          const poiTypeStr = String(firstPoi?.type || '');
          let suggestedCategory: 'attraction' | 'food' | 'hotel' | undefined;
          if (/餐饮|美食|小吃|咖啡|茶艺/.test(poiTypeStr)) {
            suggestedCategory = 'food';
          } else if (/住宿|酒店|宾馆|民宿|度假村/.test(poiTypeStr)) {
            suggestedCategory = 'hotel';
          } else if (firstPoi?.name) {
            suggestedCategory = 'attraction';
          }

          resolve({
            name: firstPoi?.name || comp.township || localFallback.name,
            city: city || fallbackCity,
            address: re.formattedAddress || fallbackAddress,
            suggestedCategory,
            matchedPoi: Boolean(firstPoi?.name),
          });
          return;
        }
        resolve(localFallback);
      });
    } catch {
      resolve(localFallback);
    }
  });
}
