const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const MAX_POINTS_PER_REQUEST = 60;
const BATCH_CHUNK_SIZE = 40;
const PAST_DAYS_LIMIT = 90;
const FUTURE_DAYS_LIMIT = 15; // Open-Meteo supports 16 forecast days including today (today + 15)

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns YYYY-MM-DD for `new Date()` shifted to Asia/Shanghai (UTC+8).
 */
export function getShanghaiTodayIso(now = new Date()) {
  const d = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function shiftIsoDate(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function parseCoordsParam(coordsStr) {
  if (!coordsStr || typeof coordsStr !== 'string') return [];
  const seen = new Set();
  const points = [];
  for (const raw of coordsStr.split(';')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(',');
    if (parts.length !== 2) continue;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    points.push({ key, lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)) });
    if (points.length >= MAX_POINTS_PER_REQUEST) break;
  }
  return points;
}

/**
 * Fetches daily weather in batches from Open-Meteo for the given deduplicated points
 * and [startDate, endDate] inclusive range (clamped to Open-Meteo's supported window).
 */
export async function fetchBatchDailyWeather({ coordsParam, startDate, endDate }) {
  const today = getShanghaiTodayIso();
  const minDate = shiftIsoDate(today, -PAST_DAYS_LIMIT);
  const maxDate = shiftIsoDate(today, FUTURE_DAYS_LIMIT);
  const range = { today, minDate, maxDate };

  const points = parseCoordsParam(coordsParam);
  if (points.length === 0) {
    return { items: {}, range, source: 'open-meteo' };
  }

  const reqStart = ISO_DATE_RE.test(startDate || '') ? startDate : today;
  const reqEnd = ISO_DATE_RE.test(endDate || '') ? endDate : reqStart;
  const orderedStart = reqStart <= reqEnd ? reqStart : reqEnd;
  const orderedEnd = reqStart <= reqEnd ? reqEnd : reqStart;

  const clampedStart = orderedStart < minDate ? minDate : orderedStart;
  const clampedEnd = orderedEnd > maxDate ? maxDate : orderedEnd;

  // Entire requested date window is outside Open-Meteo's supported forecast/recent-past range
  if (clampedStart > clampedEnd) {
    return { items: {}, range, source: 'open-meteo' };
  }

  const items = {};

  for (let i = 0; i < points.length; i += BATCH_CHUNK_SIZE) {
    const chunk = points.slice(i, i + BATCH_CHUNK_SIZE);
    const url = new URL(OPEN_METEO_FORECAST_URL);
    url.searchParams.set('latitude', chunk.map((p) => p.lat.toFixed(2)).join(','));
    url.searchParams.set('longitude', chunk.map((p) => p.lng.toFixed(2)).join(','));
    url.searchParams.set(
      'daily',
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    );
    url.searchParams.set('timezone', 'Asia/Shanghai');
    url.searchParams.set('start_date', clampedStart);
    url.searchParams.set('end_date', clampedEnd);

    const res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'HainanRoadbookWeather/1.0',
      },
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const err = new Error(`Open-Meteo HTTP ${res.status}: ${errText.slice(0, 160)}`);
      err.status = 502;
      throw err;
    }

    const payload = await res.json();
    const list = Array.isArray(payload) ? payload : [payload];

    chunk.forEach((pt, idx) => {
      const entry = list[idx];
      const daily = entry?.daily;
      if (!daily || !Array.isArray(daily.time)) return;

      const byDate = {};
      for (let dIdx = 0; dIdx < daily.time.length; dIdx++) {
        const dateStr = daily.time[dIdx];
        const code = daily.weather_code?.[dIdx];
        const tMax = daily.temperature_2m_max?.[dIdx];
        const tMin = daily.temperature_2m_min?.[dIdx];
        const rainProbRaw = daily.precipitation_probability_max?.[dIdx];
        if (typeof code !== 'number' || typeof tMax !== 'number' || typeof tMin !== 'number') {
          continue;
        }
        byDate[dateStr] = {
          code,
          tMin: Math.round(tMin),
          tMax: Math.round(tMax),
          rainProb: typeof rainProbRaw === 'number' ? Math.round(rainProbRaw) : null,
          isPast: dateStr < today,
        };
      }
      items[pt.key] = byDate;
    });
  }

  return { items, range, source: 'open-meteo' };
}
