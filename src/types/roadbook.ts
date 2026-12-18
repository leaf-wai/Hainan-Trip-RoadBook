export type PlaceCategory = 'attraction' | 'breakfast' | 'lunch' | 'dinner' | 'hotel';

export interface Coordinates {
  lng: number;
  lat: number;
}

export interface SpotItem {
  id: string;
  name: string;
  city: string;
  address?: string;
  lng: number;
  lat: number;
  timeSlot?: string;
  tag?: string;
  notes?: string;
}

export type MealType = 'breakfast' | 'lunch' | 'dinner';

export interface MealItem {
  id: string;
  mealType: MealType;
  name: string;
  city?: string;
  address?: string;
  lng?: number;
  lat?: number;
  notes?: string;
}

export interface HotelItem {
  id: string;
  name: string;
  city?: string;
  address?: string;
  lng?: number;
  lat?: number;
  priceRange?: string;
  notes?: string;
}

export interface DayPlan {
  id: string;
  title: string;
  region: string;
  color: string;
  summary?: string;
  spots: SpotItem[];
  meals: {
    breakfast: MealItem;
    lunch: MealItem;
    dinner: MealItem;
  };
  hotel: HotelItem;
}

export interface RoadbookData {
  title: string;
  subtitle: string;
  startDate: string;
  days: DayPlan[];
}

export interface RoutePlan {
  id: string;
  name: string;
  tag?: string;
  updatedAt: string;
  roadbook: RoadbookData;
}

export interface RoadbookWorkspace {
  version: 2;
  activePlanId: string;
  plans: RoutePlan[];
}

export interface PoiSuggestion {
  id: string;
  name: string;
  city: string;
  address: string;
  category: 'attraction' | 'food' | 'hotel';
  tag?: string;
  lng: number;
  lat: number;
  source: 'builtin' | 'amap';
}

export interface AmapServerStatus {
  configured: boolean;
  hasSecurityCode: boolean;
  useRealDriving: boolean;
  updatedAt: string | null;
}

export interface AmapConfigInput {
  key?: string;
  securityJsCode?: string;
  useRealDriving: boolean;
}

export interface MapLayerVisibility {
  spots: boolean;
  meals: boolean;
  hotels: boolean;
  route: boolean;
}

export interface MapMarkerPoint {
  id: string;
  dayId: string;
  dayIndex: number;
  dayColor: string;
  orderInDay?: number;
  category: PlaceCategory;
  name: string;
  city?: string;
  address?: string;
  notes?: string;
  timeSlot?: string;
  lng: number;
  lat: number;
  relatedDayIds?: string[];
  hotelRoles?: {
    endOfDayIndex: number;
    endDayId: string;
    startOfDayIndex?: number;
    startDayId?: string;
  };
}

export interface MapPickRequest {
  dayId: string;
  targetType: 'new-spot' | 'breakfast' | 'lunch' | 'dinner' | 'hotel';
  label: string;
}

export interface DayRouteMetrics {
  distanceKm: number;
  durationMin: number;
  isRealDriving: boolean;
}

export interface SpotWeatherData {
  code: number;
  tMin: number;
  tMax: number;
  rainProb: number | null;
  isPast: boolean;
  date: string;
}
