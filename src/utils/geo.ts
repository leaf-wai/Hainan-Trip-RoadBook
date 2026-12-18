import { DayPlan, MapMarkerPoint } from '../types/roadbook';

const EARTH_RADIUS_KM = 6371;

export function haversineDistanceKm(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Estimates road driving distance from straight-line distance using a coastal highway winding factor (~1.26x).
 */
export function estimateRoadDistanceKm(points: Array<{ lng: number; lat: number }>): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineDistanceKm(points[i - 1].lng, points[i - 1].lat, points[i].lng, points[i].lat);
  }
  return Math.round(total * 1.26);
}

export function estimateDrivingMinutes(distanceKm: number): number {
  if (distanceKm <= 0) return 0;
  // Average coastal highway + town driving speed ~56 km/h
  return Math.round((distanceKm / 56) * 60);
}

/**
 * Builds the ordered driving waypoints for a given day:
 * Starts from previous day's hotel (if set with coordinates) -> day's spots -> day's hotel (if set with coordinates).
 * If a day has no spots yet, includes any geolocated meals & hotel so the map always reflects user edits!
 */
export function getDayRouteWaypoints(
  days: DayPlan[],
  dayIndex: number,
): Array<{ lng: number; lat: number; name: string }> {
  const day = days[dayIndex];
  if (!day) return [];

  const waypoints: Array<{ lng: number; lat: number; name: string }> = [];

  // Connect seamlessly from previous day's hotel (next-day start point) or last spot
  if (dayIndex > 0) {
    const prevDay = days[dayIndex - 1];
    if (
      prevDay.hotel.name.trim() &&
      typeof prevDay.hotel.lng === 'number' &&
      typeof prevDay.hotel.lat === 'number'
    ) {
      waypoints.push({ lng: prevDay.hotel.lng, lat: prevDay.hotel.lat, name: prevDay.hotel.name });
    } else if (prevDay.spots.length > 0) {
      const lastPrev = prevDay.spots[prevDay.spots.length - 1];
      waypoints.push({ lng: lastPrev.lng, lat: lastPrev.lat, name: lastPrev.name });
    }
  }

  for (const spot of day.spots) {
    waypoints.push({ lng: spot.lng, lat: spot.lat, name: spot.name });
  }

  // If no spots exist on this day, still trace through geolocated meals so route updates visibly
  if (day.spots.length === 0) {
    const mealOrder = [day.meals.breakfast, day.meals.lunch, day.meals.dinner];
    for (const m of mealOrder) {
      if (m.name.trim() && typeof m.lng === 'number' && typeof m.lat === 'number') {
        waypoints.push({ lng: m.lng, lat: m.lat, name: m.name });
      }
    }
  }

  // Always end the day's driving leg at the evening hotel when set with valid coordinates
  if (day.hotel.name.trim() && typeof day.hotel.lng === 'number' && typeof day.hotel.lat === 'number') {
    const last = waypoints[waypoints.length - 1];
    if (!last || haversineDistanceKm(last.lng, last.lat, day.hotel.lng, day.hotel.lat) > 0.01) {
      waypoints.push({ lng: day.hotel.lng, lat: day.hotel.lat, name: day.hotel.name });
    }
  }

  return waypoints;
}

/**
 * Extracts all geolocated map markers (attractions, meals, hotels) across the itinerary.
 */
export function extractMapMarkers(days: DayPlan[]): MapMarkerPoint[] {
  const markers: MapMarkerPoint[] = [];

  days.forEach((day, dayIndex) => {
    day.spots.forEach((spot, spotIdx) => {
      markers.push({
        id: spot.id,
        dayId: day.id,
        dayIndex,
        dayColor: day.color,
        orderInDay: spotIdx + 1,
        category: 'attraction',
        name: spot.name,
        city: spot.city,
        address: spot.address,
        notes: spot.notes,
        timeSlot: spot.timeSlot,
        lng: spot.lng,
        lat: spot.lat,
      });
    });

    (['breakfast', 'lunch', 'dinner'] as const).forEach((mealKey) => {
      const meal = day.meals[mealKey];
      if (meal.name.trim() && typeof meal.lng === 'number' && typeof meal.lat === 'number') {
        markers.push({
          id: meal.id,
          dayId: day.id,
          dayIndex,
          dayColor: day.color,
          category: mealKey,
          name: meal.name,
          city: meal.city,
          address: meal.address,
          notes: meal.notes,
          lng: meal.lng,
          lat: meal.lat,
        });
      }
    });

    if (day.hotel.name.trim() && typeof day.hotel.lng === 'number' && typeof day.hotel.lat === 'number') {
      const nextDay = days[dayIndex + 1];
      markers.push({
        id: day.hotel.id,
        dayId: day.id,
        dayIndex,
        dayColor: day.color,
        category: 'hotel',
        name: day.hotel.name,
        city: day.hotel.city,
        address: day.hotel.address,
        notes: day.hotel.notes || day.hotel.priceRange,
        lng: day.hotel.lng,
        lat: day.hotel.lat,
        relatedDayIds: nextDay ? [day.id, nextDay.id] : [day.id],
        hotelRoles: {
          endOfDayIndex: dayIndex,
          endDayId: day.id,
          ...(nextDay ? { startOfDayIndex: dayIndex + 1, startDayId: nextDay.id } : {}),
        },
      });
    }
  });

  return markers;
}

const HAINAN_CITY_CENTERS: Array<{ city: string; lng: number; lat: number }> = [
  { city: '海口', lng: 110.3312, lat: 20.0319 },
  { city: '澄迈', lng: 110.0071, lat: 19.7371 },
  { city: '临高', lng: 109.6908, lat: 19.9124 },
  { city: '儋州', lng: 109.5768, lat: 19.5175 },
  { city: '洋浦', lng: 109.2050, lat: 19.7250 },
  { city: '昌江', lng: 109.0556, lat: 19.2981 },
  { city: '东方', lng: 108.6538, lat: 19.1019 },
  { city: '乐东', lng: 109.1733, lat: 18.7498 },
  { city: '三亚', lng: 109.5119, lat: 18.2528 },
  { city: '陵水', lng: 110.0372, lat: 18.5050 },
  { city: '万宁', lng: 110.3911, lat: 18.7953 },
  { city: '琼海', lng: 110.4667, lat: 19.2460 },
  { city: '文昌', lng: 110.7539, lat: 19.6129 },
  { city: '五指山', lng: 109.5169, lat: 18.7769 },
];

export function inferNearestHainanCity(lng: number, lat: number): string {
  let nearest = HAINAN_CITY_CENTERS[0];
  let minDist = Infinity;
  for (const c of HAINAN_CITY_CENTERS) {
    const d = haversineDistanceKm(lng, lat, c.lng, c.lat);
    if (d < minDist) {
      minDist = d;
      nearest = c;
    }
  }
  return nearest.city;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function addDaysToIsoDateStr(startDate: string, offsetDays: number): string {
  if (!startDate) return '';
  const parts = startDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateStr(startDate: string, offsetDays: number): string {
  if (!startDate) return '';
  const parts = startDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + offsetDays);
  const m = dt.getMonth() + 1;
  const d = dt.getDate();
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${m}月${d}日 ${weekdays[dt.getDay()]}`;
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
