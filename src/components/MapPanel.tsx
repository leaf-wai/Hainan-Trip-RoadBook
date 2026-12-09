import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Compass,
  Crosshair,
  KeyRound,
  Layers,
  MapPin,
  Maximize2,
  Navigation,
  Route,
  Utensils,
  BedDouble,
  AlertCircle,
  CheckCircle2,
  X,
  Activity,
  Plus,
  Loader2,
  Sparkles,
} from 'lucide-react';
import {
  AmapServerStatus,
  DayPlan,
  DayRouteMetrics,
  MapLayerVisibility,
  MapMarkerPoint,
  MapPickRequest,
  PlaceCategory,
} from '../types/roadbook';
import {
  estimateDrivingMinutes,
  estimateRoadDistanceKm,
  extractMapMarkers,
  getDayRouteWaypoints,
  haversineDistanceKm,
} from '../utils/geo';
import {
  loadAMapSDKFromServer,
  planAMapDrivingRoute,
  resetLoadedAMap,
  reverseGeocodeHainan,
} from '../services/amapService';

export interface MapQuickAddPayload {
  dayId: string;
  targetType: PlaceCategory;
  name: string;
  city: string;
  address: string;
  notes: string;
  lng: number;
  lat: number;
}

interface QuickAddDraft {
  lng: number;
  lat: number;
  name: string;
  city: string;
  address: string;
  notes: string;
  dayId: string;
  targetType: PlaceCategory;
  loading: boolean;
  fromHotspot?: boolean;
  matchedPoi?: boolean;
}

interface MapPanelProps {
  activePlanId: string;
  days: DayPlan[];
  selectedDayId: string | 'all';
  onSelectDay: (dayId: string | 'all') => void;
  focusedMarkerId: string | null;
  onFocusMarker: (markerId: string | null) => void;
  amapStatusInfo: AmapServerStatus;
  onOpenAmapConfig: () => void;
  pickRequest: MapPickRequest | null;
  onCancelPick: () => void;
  onMapPicked: (lng: number, lat: number) => void;
  onQuickAddPlace: (payload: MapQuickAddPayload) => void;
  onMetricsUpdate: (metrics: Record<string, DayRouteMetrics>) => void;
}

const HAINAN_CENTER: [number, number] = [109.75, 19.18]; // [lng, lat]
const HAINAN_CENTER_LATLNG: [number, number] = [19.18, 109.75]; // [lat, lng]

type MapTheme = 'normal' | 'whitesmoke' | 'dark' | 'satellite';

const PREVIEW_STANDARD_URL =
  'https://wprd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&style=7&scl=1&x={x}&y={y}&z={z}';
const PREVIEW_LIGHT_URL =
  'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}';
const PREVIEW_SATELLITE_URL =
  'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}';
const PREVIEW_ROADNET_URL =
  'https://webst0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}';

function getCategoryLabel(cat: MapMarkerPoint['category']): string {
  switch (cat) {
    case 'attraction':
      return '景点';
    case 'breakfast':
      return '早餐';
    case 'lunch':
      return '午餐';
    case 'dinner':
      return '晚餐';
    case 'hotel':
      return '住宿';
  }
}

function isMarkerActiveForDay(marker: MapMarkerPoint, selectedDayId: string | 'all'): boolean {
  if (selectedDayId === 'all') return true;
  if (marker.dayId === selectedDayId) return true;
  return Boolean(marker.relatedDayIds?.includes(selectedDayId));
}

function buildMarkerHtml(
  marker: MapMarkerPoint,
  isFocused: boolean,
  isDimmed: boolean,
  showLabel: boolean,
  selectedDayId: string | 'all',
): string {
  const opacity = isDimmed ? 'opacity:0.35;' : 'opacity:1;';
  const scale = isFocused ? 'transform:scale(1.18);z-index:999;' : '';

  if (marker.category === 'attraction') {
    const labelHtml =
      showLabel || isFocused
        ? `<div style="
          margin-top:3px;
          background:rgba(255,255,255,0.95);
          color:#172326;
          padding:2px 6px;
          border-radius:6px;
          font-size:11px;
          font-weight:600;
          box-shadow:0 2px 6px rgba(15,23,42,0.16);
          border:1px solid rgba(15,23,42,0.08);
          max-width:128px;
          overflow:hidden;
          text-overflow:ellipsis;
          white-space:nowrap;
        ">${escapeHtml(marker.name)}</div>`
        : '';

    return `
      <div class="roadbook-pin" title="${escapeHtml(marker.name)}" style="${opacity}${scale}display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
        <div style="
          background:${marker.dayColor};
          color:#fff;
          min-width:28px;
          height:26px;
          padding:0 6px;
          border-radius:999px;
          border:2.5px solid #fff;
          box-shadow:0 4px 12px rgba(15,23,42,0.28);
          display:flex;
          align-items:center;
          justify-content:center;
          font-size:11px;
          font-weight:700;
          letter-spacing:-0.02em;
          white-space:nowrap;
        ">D${marker.dayIndex + 1}·${marker.orderInDay ?? ''}</div>
        ${labelHtml}
      </div>
    `;
  }

  if (marker.category === 'hotel') {
    const roles = marker.hotelRoles;
    const isSelectedStart = Boolean(selectedDayId !== 'all' && roles?.startDayId === selectedDayId);
    const isSelectedEnd = Boolean(selectedDayId !== 'all' && roles?.endDayId === selectedDayId);

    let badgeText = '宿';
    let badgeBg = '#312E81';
    let badgeShadow = 'rgba(49,46,129,0.38)';
    let titleTip = `住宿：${marker.name}`;

    if (isSelectedStart && roles?.startOfDayIndex !== undefined) {
      badgeText = `起 · D${roles.startOfDayIndex + 1}出发`;
      badgeBg = '#059669';
      badgeShadow = 'rgba(5,150,105,0.42)';
      titleTip = `Day ${roles.startOfDayIndex + 1} 出发点（前晚住宿）：${marker.name}`;
    } else if (isSelectedEnd && roles) {
      badgeText = `终 · D${roles.endOfDayIndex + 1}住宿`;
      badgeBg = '#4338CA';
      badgeShadow = 'rgba(67,56,202,0.42)';
      titleTip = `Day ${roles.endOfDayIndex + 1} 终点（当晚住宿）：${marker.name}`;
    } else if (roles?.startOfDayIndex !== undefined) {
      badgeText = '宿·终/起';
      titleTip = `Day ${roles.endOfDayIndex + 1} 终点 / Day ${roles.startOfDayIndex + 1} 出发点：${marker.name}`;
    } else if (roles) {
      badgeText = '宿·终';
      titleTip = `Day ${roles.endOfDayIndex + 1} 终点：${marker.name}`;
    }

    const hotelLabelHtml =
      showLabel || isFocused
        ? `<div style="
          margin-top:3px;
          background:${isSelectedStart ? 'rgba(5,150,105,0.95)' : 'rgba(49,46,129,0.94)'};
          color:#fff;
          padding:2px 6px;
          border-radius:5px;
          font-size:10.5px;
          font-weight:600;
          box-shadow:0 2px 6px rgba(15,23,42,0.2);
          max-width:136px;
          overflow:hidden;
          text-overflow:ellipsis;
          white-space:nowrap;
        ">${escapeHtml(marker.name)}</div>`
        : '';

    return `
      <div class="roadbook-pin" title="${escapeHtml(titleTip)}" style="${opacity}${scale}display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
        <div style="
          background:${badgeBg};
          color:#fff;
          height:25px;
          padding:0 7px;
          border-radius:8px;
          border:2px solid #fff;
          box-shadow:0 3px 10px ${badgeShadow};
          display:flex;
          align-items:center;
          justify-content:center;
          font-size:10.5px;
          font-weight:700;
          white-space:nowrap;
        ">${badgeText}</div>
        ${hotelLabelHtml}
      </div>
    `;
  }

  // Meal marker (breakfast / lunch / dinner)
  const mealChar = marker.category === 'breakfast' ? '早' : marker.category === 'lunch' ? '午' : '晚';
  const mealBg = marker.category === 'breakfast' ? '#D97706' : marker.category === 'lunch' ? '#EA580C' : '#B45309';

  return `
    <div class="roadbook-pin" title="${escapeHtml(marker.name)}" style="${opacity}${scale}display:flex;flex-direction:column;align-items:center;">
      <div style="
        background:${mealBg};
        color:#fff;
        width:22px;
        height:22px;
        border-radius:999px;
        border:2px solid #fff;
        box-shadow:0 3px 8px rgba(180,83,9,0.3);
        display:flex;
        align-items:center;
        justify-content:center;
        font-size:10px;
        font-weight:700;
      ">${mealChar}</div>
    </div>
  `;
}

function buildPopupHtml(marker: MapMarkerPoint): string {
  const catLabel = getCategoryLabel(marker.category);
  const amapNavUrl = `https://uri.amap.com/marker?position=${marker.lng},${marker.lat}&name=${encodeURIComponent(marker.name)}&src=hainan-roadbook&coordinate=gaode&callnative=1`;
  const hotelRolesHtml =
    marker.category === 'hotel' && marker.hotelRoles
      ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:5px;">
          <span style="background:#EEF2FF;color:#3730A3;border:1px solid #C7D2FE;font-size:10.5px;font-weight:700;padding:1px 6px;border-radius:6px;">
            🏁 Day ${marker.hotelRoles.endOfDayIndex + 1} 终点
          </span>
          ${
            marker.hotelRoles.startOfDayIndex !== undefined
              ? `<span style="background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;font-size:10.5px;font-weight:700;padding:1px 6px;border-radius:6px;">
                  🚩 Day ${marker.hotelRoles.startOfDayIndex + 1} 出发点
                </span>`
              : ''
          }
        </div>`
      : '';

  return `
    <div style="min-width:210px;max-width:268px;font-family:'Noto Sans SC',system-ui,sans-serif;line-height:1.45;">
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
        <span style="background:${marker.dayColor};color:#fff;font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;">Day ${marker.dayIndex + 1}</span>
        <span style="background:#F1F5F9;color:#475569;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;">${catLabel}</span>
        ${marker.city ? `<span style="color:#64748B;font-size:11px;">${escapeHtml(marker.city)}</span>` : ''}
      </div>
      ${hotelRolesHtml}
      <div style="font-size:14px;font-weight:700;color:#0F172A;margin-bottom:3px;">${escapeHtml(marker.name)}</div>
      ${marker.timeSlot ? `<div style="font-size:11px;color:#0E6B74;font-weight:600;margin-bottom:2px;">⏰ ${escapeHtml(marker.timeSlot)}</div>` : ''}
      ${marker.address ? `<div style="font-size:12px;color:#64748B;margin-bottom:4px;">📍 ${escapeHtml(marker.address)}</div>` : ''}
      ${marker.notes ? `<div style="font-size:12px;color:#334155;background:#F8FAFC;padding:6px 8px;border-radius:6px;margin-bottom:8px;border:1px solid #E2E8F0;">${escapeHtml(marker.notes)}</div>` : ''}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;">
        <span style="font-size:10px;color:#94A3B8;font-family:monospace;">${marker.lng.toFixed(4)}, ${marker.lat.toFixed(4)}</span>
        <a href="${amapNavUrl}" target="_blank" rel="noopener noreferrer" style="
          display:inline-flex;align-items:center;gap:4px;
          background:#0E6B74;color:#fff;text-decoration:none;
          font-size:11px;font-weight:600;padding:4px 9px;border-radius:6px;
        ">高德导航 ↗</a>
      </div>
    </div>
  `;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const MapPanel: React.FC<MapPanelProps> = ({
  activePlanId,
  days,
  selectedDayId,
  onSelectDay,
  focusedMarkerId,
  onFocusMarker,
  amapStatusInfo,
  onOpenAmapConfig,
  pickRequest,
  onCancelPick,
  onMapPicked,
  onQuickAddPlace,
  onMetricsUpdate,
}) => {
  const amapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletContainerRef = useRef<HTMLDivElement | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapInstanceRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapSdkRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapOverlaysRef = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapInfoWindowRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapSatelliteLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapRoadNetLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapTrafficLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const amapTempPinRef = useRef<any>(null);

  const leafletMapRef = useRef<L.Map | null>(null);
  const leafletLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const leafletBaseTileRef = useRef<L.TileLayer | null>(null);
  const leafletRoadNetTileRef = useRef<L.TileLayer | null>(null);
  const leafletTempPinRef = useRef<L.Marker | null>(null);
  const leafletMarkerMapRef = useRef<Map<string, L.Marker>>(new Map());

  const [engineMode, setEngineMode] = useState<'preview' | 'amap'>('preview');
  const [amapStatus, setAmapStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [amapErrorMsg, setAmapErrorMsg] = useState<string>('');
  const [mapTheme, setMapTheme] = useState<MapTheme>('normal');
  const [showTraffic, setShowTraffic] = useState(false);
  const [quickAdd, setQuickAdd] = useState<QuickAddDraft | null>(null);
  const [layers, setLayers] = useState<MapLayerVisibility>({
    spots: true,
    meals: true,
    hotels: true,
    route: true,
  });

  // Keep latest callbacks & state in refs so map click listeners never stale
  const pickRequestRef = useRef(pickRequest);
  const onMapPickedRef = useRef(onMapPicked);
  const daysRef = useRef(days);
  const selectedDayIdRef = useRef(selectedDayId);
  const lastMarkerClickAtRef = useRef(0);
  const lastHotspotClickAtRef = useRef(0);
  const quickAddReqSeqRef = useRef(0);

  useEffect(() => {
    pickRequestRef.current = pickRequest;
    onMapPickedRef.current = onMapPicked;
    daysRef.current = days;
    selectedDayIdRef.current = selectedDayId;
  }, [pickRequest, onMapPicked, days, selectedDayId]);

  const suggestDayIdForPoint = (lng: number, lat: number): string => {
    const currentDays = daysRef.current;
    if (currentDays.length === 0) return '';
    const sel = selectedDayIdRef.current;
    if (sel !== 'all' && currentDays.some((d) => d.id === sel)) {
      return sel;
    }

    let bestDayId = currentDays[0].id;
    let minDist = Infinity;
    for (const d of currentDays) {
      for (const s of d.spots) {
        const dist = haversineDistanceKm(lng, lat, s.lng, s.lat);
        if (dist < minDist) {
          minDist = dist;
          bestDayId = d.id;
        }
      }
      if (d.hotel.name.trim() && typeof d.hotel.lng === 'number' && typeof d.hotel.lat === 'number') {
        const dist = haversineDistanceKm(lng, lat, d.hotel.lng, d.hotel.lat);
        if (dist < minDist) {
          minDist = dist;
          bestDayId = d.id;
        }
      }
    }
    return bestDayId;
  };

  const openQuickAddAt = async (
    lng: number,
    lat: number,
    preset?: { name?: string; fromHotspot?: boolean },
  ) => {
    const seq = ++quickAddReqSeqRef.current;
    const defaultDayId = suggestDayIdForPoint(lng, lat);
    const initialName = preset?.name?.trim() || '';

    setQuickAdd({
      lng,
      lat,
      name: initialName,
      city: '',
      address: `${lng.toFixed(4)}, ${lat.toFixed(4)}`,
      notes: '',
      dayId: defaultDayId,
      targetType: 'attraction',
      loading: true,
      fromHotspot: preset?.fromHotspot,
    });

    const geo = await reverseGeocodeHainan(lng, lat);
    if (quickAddReqSeqRef.current !== seq) return;

    const autoType: PlaceCategory =
      geo.suggestedCategory === 'hotel'
        ? 'hotel'
        : geo.suggestedCategory === 'food'
          ? 'lunch'
          : 'attraction';

    setQuickAdd((prev) => {
      if (!prev || prev.lng !== lng || prev.lat !== lat) return prev;
      return {
        ...prev,
        name: prev.name.trim() ? prev.name : geo.name,
        city: geo.city,
        address: geo.address,
        targetType: preset?.fromHotspot ? autoType : prev.targetType === 'attraction' ? autoType : prev.targetType,
        loading: false,
        matchedPoi: geo.matchedPoi,
      };
    });
  };

  const openQuickAddRef = useRef(openQuickAddAt);
  useEffect(() => {
    openQuickAddRef.current = openQuickAddAt;
  });

  // Dismiss quick-add popup on Escape key, plan switch, or explicit pick mode
  useEffect(() => {
    setQuickAdd(null);
  }, [activePlanId, pickRequest]);

  useEffect(() => {
    if (!quickAdd) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickAdd(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickAdd]);

  const allMarkers = useMemo(() => extractMapMarkers(days), [days]);

  const visibleMarkers = useMemo(() => {
    return allMarkers.filter((m) => {
      if (m.category === 'attraction' && !layers.spots) return false;
      if ((m.category === 'breakfast' || m.category === 'lunch' || m.category === 'dinner') && !layers.meals)
        return false;
      if (m.category === 'hotel' && !layers.hotels) return false;
      return true;
    });
  }, [allMarkers, layers]);

  const markerCounts = useMemo(() => {
    let spots = 0;
    let meals = 0;
    let hotels = 0;
    for (const m of allMarkers) {
      if (m.category === 'attraction') spots++;
      else if (m.category === 'hotel') hotels++;
      else meals++;
    }
    return { spots, meals, hotels };
  }, [allMarkers]);

  // 1. Load Official AMap SDK via server proxy when configured on server
  useEffect(() => {
    let cancelled = false;

    if (!amapStatusInfo.configured) {
      setEngineMode('preview');
      setAmapStatus('idle');
      setAmapErrorMsg('');
      resetLoadedAMap();
      if (amapInstanceRef.current) {
        amapInstanceRef.current.destroy();
        amapInstanceRef.current = null;
      }
      return;
    }

    setAmapStatus('loading');
    setAmapErrorMsg('');

    const versionTag = `${amapStatusInfo.updatedAt || 'env'}-${amapStatusInfo.hasSecurityCode}`;
    loadAMapSDKFromServer(versionTag)
      .then((AMap) => {
        if (cancelled || !AMap) return;
        amapSdkRef.current = AMap;
        setEngineMode('amap');
        setAmapStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('AMap SDK load error:', err);
        setEngineMode('preview');
        setAmapStatus('error');
        setAmapErrorMsg('服务端保存的高德 Key 加载失败或无效，已自动切换至预览底图，请重新核对 Key 与安全密钥。');
      });

    return () => {
      cancelled = true;
    };
  }, [amapStatusInfo.configured, amapStatusInfo.hasSecurityCode, amapStatusInfo.updatedAt]);

  // 2. Initialize Leaflet Preview Map when in preview mode
  useEffect(() => {
    if (engineMode !== 'preview' || !leafletContainerRef.current) return;

    if (!leafletMapRef.current) {
      const map = L.map(leafletContainerRef.current, {
        center: HAINAN_CENTER_LATLNG,
        zoom: 9,
        minZoom: 7,
        maxZoom: 18,
        zoomControl: false,
      });

      L.control.zoom({ position: 'bottomright' }).addTo(map);
      L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);

      const tileUrl =
        mapTheme === 'satellite'
          ? PREVIEW_SATELLITE_URL
          : mapTheme === 'whitesmoke'
            ? PREVIEW_LIGHT_URL
            : PREVIEW_STANDARD_URL;

      const tileLayer = L.tileLayer(tileUrl, {
        subdomains: ['1', '2', '3', '4'],
        attribution: '高德地图高清瓦片预览 · 海南环岛自驾路书',
      }).addTo(map);

      leafletBaseTileRef.current = tileLayer;
      if (mapTheme === 'satellite') {
        leafletRoadNetTileRef.current = L.tileLayer(PREVIEW_ROADNET_URL, {
          subdomains: ['1', '2', '3', '4'],
          zIndex: 5,
        }).addTo(map);
      }
      leafletLayerGroupRef.current = L.layerGroup().addTo(map);

      map.on('click', (e: L.LeafletMouseEvent) => {
        const lng = Number(e.latlng.lng.toFixed(6));
        const lat = Number(e.latlng.lat.toFixed(6));
        if (pickRequestRef.current) {
          onMapPickedRef.current(lng, lat);
          return;
        }
        if (Date.now() - lastMarkerClickAtRef.current < 220) {
          return;
        }
        openQuickAddRef.current(lng, lat);
      });

      leafletMapRef.current = map;
    }

    return () => {
      if (engineMode !== 'preview' && leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletLayerGroupRef.current = null;
        leafletBaseTileRef.current = null;
        leafletRoadNetTileRef.current = null;
      }
    };
  }, [engineMode]);

  // Cleanup Leaflet on unmount
  useEffect(() => {
    return () => {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
      if (amapInstanceRef.current) {
        amapInstanceRef.current.destroy();
        amapInstanceRef.current = null;
      }
    };
  }, []);

  // 3. Initialize Official AMap Map instance when in amap mode
  useEffect(() => {
    if (engineMode !== 'amap' || !amapContainerRef.current || !amapSdkRef.current) return;

    const AMap = amapSdkRef.current;

    if (!amapInstanceRef.current) {
      const map = new AMap.Map(amapContainerRef.current, {
        zoom: 9,
        center: HAINAN_CENTER,
        viewMode: '3D',
        pitch: 0,
        isHotspot: true,
        showBuildingBlock: true,
        showLabel: true,
        features: ['bg', 'road', 'building', 'point'],
        mapStyle:
          mapTheme === 'whitesmoke'
            ? 'amap://styles/whitesmoke'
            : mapTheme === 'dark'
              ? 'amap://styles/dark'
              : 'amap://styles/normal',
      });

      map.addControl(new AMap.Scale());
      map.addControl(new AMap.ToolBar({ position: 'RB' }));

      amapInfoWindowRef.current = new AMap.InfoWindow({
        offset: new AMap.Pixel(0, -24),
        closeWhenClickMap: true,
      });

      // Clicking a native AMap POI hotspot on the vector map opens quick-add with official POI name
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      map.on('hotspotclick', (e: any) => {
        if (!e?.lnglat) return;
        const lng = Number(e.lnglat.getLng().toFixed(6));
        const lat = Number(e.lnglat.getLat().toFixed(6));
        lastHotspotClickAtRef.current = Date.now();
        if (pickRequestRef.current) {
          onMapPickedRef.current(lng, lat);
          return;
        }
        openQuickAddRef.current(lng, lat, { name: e.name, fromHotspot: true });
      });

      // Clicking any spot on the map opens quick-add prompt (or returns coordinates in pick mode)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      map.on('click', (e: any) => {
        if (!e?.lnglat) return;
        const lng = Number(e.lnglat.getLng().toFixed(6));
        const lat = Number(e.lnglat.getLat().toFixed(6));
        if (pickRequestRef.current) {
          onMapPickedRef.current(lng, lat);
          return;
        }
        if (
          Date.now() - lastMarkerClickAtRef.current < 220 ||
          Date.now() - lastHotspotClickAtRef.current < 220
        ) {
          return;
        }
        openQuickAddRef.current(lng, lat);
      });

      amapInstanceRef.current = map;
    }
  }, [engineMode, amapStatus]);

  // 4. Sync map theme (Standard / Light / Dark / Satellite+RoadNet) & Traffic across both engines
  useEffect(() => {
    if (engineMode === 'preview' && leafletMapRef.current && leafletBaseTileRef.current) {
      const map = leafletMapRef.current;
      const nextUrl =
        mapTheme === 'satellite'
          ? PREVIEW_SATELLITE_URL
          : mapTheme === 'whitesmoke'
            ? PREVIEW_LIGHT_URL
            : PREVIEW_STANDARD_URL;
      leafletBaseTileRef.current.setUrl(nextUrl);

      if (mapTheme === 'satellite') {
        if (!leafletRoadNetTileRef.current) {
          leafletRoadNetTileRef.current = L.tileLayer(PREVIEW_ROADNET_URL, {
            subdomains: ['1', '2', '3', '4'],
            zIndex: 5,
          }).addTo(map);
        }
      } else if (leafletRoadNetTileRef.current) {
        map.removeLayer(leafletRoadNetTileRef.current);
        leafletRoadNetTileRef.current = null;
      }
    }

    if (engineMode === 'amap' && amapInstanceRef.current && amapSdkRef.current) {
      const AMap = amapSdkRef.current;
      const map = amapInstanceRef.current;

      if (mapTheme === 'satellite') {
        if (!amapSatelliteLayerRef.current) {
          amapSatelliteLayerRef.current = new AMap.TileLayer.Satellite();
        }
        if (!amapRoadNetLayerRef.current) {
          amapRoadNetLayerRef.current = new AMap.TileLayer.RoadNet();
        }
        map.add([amapSatelliteLayerRef.current, amapRoadNetLayerRef.current]);
      } else {
        if (amapSatelliteLayerRef.current) {
          map.remove(amapSatelliteLayerRef.current);
        }
        if (amapRoadNetLayerRef.current) {
          map.remove(amapRoadNetLayerRef.current);
        }
        const styleUri =
          mapTheme === 'whitesmoke'
            ? 'amap://styles/whitesmoke'
            : mapTheme === 'dark'
              ? 'amap://styles/dark'
              : 'amap://styles/normal';
        map.setMapStyle(styleUri);
      }

      if (showTraffic) {
        if (!amapTrafficLayerRef.current) {
          amapTrafficLayerRef.current = new AMap.TileLayer.Traffic({
            autoRefresh: true,
            interval: 180,
          });
        }
        map.add(amapTrafficLayerRef.current);
      } else if (amapTrafficLayerRef.current) {
        map.remove(amapTrafficLayerRef.current);
      }
    }
  }, [mapTheme, showTraffic, engineMode]);

  // 5. Render Markers & Routes in real time (Leaflet preview mode)
  useEffect(() => {
    if (engineMode !== 'preview' || !leafletMapRef.current || !leafletLayerGroupRef.current) return;

    const group = leafletLayerGroupRef.current;
    group.clearLayers();
    leafletMarkerMapRef.current.clear();

    const nextMetrics: Record<string, DayRouteMetrics> = {};

    // Draw day polylines first
    days.forEach((day, dayIndex) => {
      const waypoints = getDayRouteWaypoints(days, dayIndex);
      const dist = estimateRoadDistanceKm(waypoints);
      nextMetrics[day.id] = {
        distanceKm: dist,
        durationMin: estimateDrivingMinutes(dist),
        isRealDriving: false,
      };

      if (!layers.route || waypoints.length < 2) return;

      const isSelected = selectedDayId === 'all' || selectedDayId === day.id;
      const latlngs: [number, number][] = waypoints.map((w) => [w.lat, w.lng]);

      // Outer white casing for crisp map legibility
      L.polyline(latlngs, {
        color: '#ffffff',
        weight: isSelected ? 7 : 4,
        opacity: isSelected ? 0.88 : 0.25,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);

      // Colored day route line
      L.polyline(latlngs, {
        color: day.color,
        weight: isSelected ? 4.2 : 2.5,
        opacity: isSelected ? 0.95 : 0.28,
        dashArray: isSelected ? undefined : '6 6',
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);

      // Add directional arrowheads on each segment midpoint to make route direction clear
      if (isSelected) {
        for (let i = 0; i < waypoints.length - 1; i++) {
          const a = waypoints[i];
          const b = waypoints[i + 1];
          const segDist = Math.hypot(b.lng - a.lng, b.lat - a.lat);
          if (segDist < 0.06) continue;
          const midLat = (a.lat + b.lat) / 2;
          const midLng = (a.lng + b.lng) / 2;
          const angleDeg = (Math.atan2(b.lng - a.lng, b.lat - a.lat) * 180) / Math.PI;
          const arrowIcon = L.divIcon({
            className: 'roadbook-arrow-icon',
            html: `<div style="
              width:18px;height:18px;border-radius:999px;
              background:${day.color};color:#fff;border:1.5px solid #fff;
              display:flex;align-items:center;justify-content:center;
              font-size:10px;font-weight:900;box-shadow:0 2px 6px rgba(0,0,0,0.25);
              transform:rotate(${angleDeg}deg);
            ">▲</div>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          });
          L.marker([midLat, midLng], { icon: arrowIcon, interactive: false }).addTo(group);
        }
      }
    });

    // Draw markers
    const showLabels = selectedDayId !== 'all';
    visibleMarkers.forEach((m) => {
      const isActive = isMarkerActiveForDay(m, selectedDayId);
      const isDimmed = !isActive;
      const isFocused = focusedMarkerId === m.id;
      const html = buildMarkerHtml(m, isFocused, isDimmed, showLabels && isActive, selectedDayId);

      const hasTextLabel = (showLabels && isActive) || isFocused;
      const isWideHotel = m.category === 'hotel';
      const icon = L.divIcon({
        className: 'roadbook-custom-div-icon',
        html,
        iconSize:
          (m.category === 'attraction' || isWideHotel) && hasTextLabel
            ? [140, 50]
            : isWideHotel
              ? [66, 26]
              : [36, 28],
        iconAnchor:
          (m.category === 'attraction' || isWideHotel) && hasTextLabel
            ? [70, 14]
            : isWideHotel
              ? [33, 13]
              : [18, 14],
        popupAnchor: [0, -14],
      });

      const marker = L.marker([m.lat, m.lng], {
        icon,
        zIndexOffset: isFocused
          ? 1000
          : isWideHotel && isActive
            ? 320
            : m.category === 'attraction'
              ? 200
              : 100,
      }).addTo(group);

      marker.bindPopup(buildPopupHtml(m), { maxWidth: 280 });
      marker.on('click', () => {
        lastMarkerClickAtRef.current = Date.now();
        setQuickAdd(null);
        onFocusMarker(m.id);
      });

      leafletMarkerMapRef.current.set(m.id, marker);
    });

    onMetricsUpdate(nextMetrics);
  }, [days, visibleMarkers, selectedDayId, focusedMarkerId, layers.route, engineMode]);

  // 6. Render Markers & Real Driving Routes in Official AMap Mode
  useEffect(() => {
    if (engineMode !== 'amap' || !amapInstanceRef.current || !amapSdkRef.current) return;

    let cancelled = false;
    const AMap = amapSdkRef.current;
    const map = amapInstanceRef.current;

    // Clear previous overlays
    if (amapOverlaysRef.current.length > 0) {
      map.remove(amapOverlaysRef.current);
      amapOverlaysRef.current = [];
    }

    const addedOverlays: unknown[] = [];

    // Draw markers immediately for instant feedback
    const showLabels = selectedDayId !== 'all';
    visibleMarkers.forEach((m) => {
      const isActive = isMarkerActiveForDay(m, selectedDayId);
      const isDimmed = !isActive;
      const isFocused = focusedMarkerId === m.id;
      const hasTextLabel = (showLabels && isActive) || isFocused;
      const isWideHotel = m.category === 'hotel';

      const marker = new AMap.Marker({
        position: [m.lng, m.lat],
        content: buildMarkerHtml(m, isFocused, isDimmed, showLabels && isActive, selectedDayId),
        offset:
          (m.category === 'attraction' || isWideHotel) && hasTextLabel
            ? new AMap.Pixel(-70, -14)
            : isWideHotel
              ? new AMap.Pixel(-33, -13)
              : new AMap.Pixel(-16, -14),
        zIndex: isFocused ? 200 : isWideHotel && isActive ? 160 : m.category === 'attraction' ? 120 : 100,
      });

      marker.on('click', () => {
        lastMarkerClickAtRef.current = Date.now();
        setQuickAdd(null);
        onFocusMarker(m.id);
        if (amapInfoWindowRef.current) {
          amapInfoWindowRef.current.setContent(buildPopupHtml(m));
          amapInfoWindowRef.current.open(map, [m.lng, m.lat]);
        }
      });

      map.add(marker);
      addedOverlays.push(marker);
    });

    // Compute and draw routes per day (using AMap.Driving when enabled, falling back cleanly to polyline)
    const renderRoutes = async () => {
      const nextMetrics: Record<string, DayRouteMetrics> = {};

      for (let dayIndex = 0; dayIndex < days.length; dayIndex++) {
        if (cancelled) return;
        const day = days[dayIndex];
        const waypoints = getDayRouteWaypoints(days, dayIndex);
        const fallbackDist = estimateRoadDistanceKm(waypoints);

        if (waypoints.length < 2) {
          nextMetrics[day.id] = { distanceKm: 0, durationMin: 0, isRealDriving: false };
          continue;
        }

        let path: Array<[number, number]> = waypoints.map((w) => [w.lng, w.lat]);
        let distanceKm = fallbackDist;
        let durationMin = estimateDrivingMinutes(fallbackDist);
        let isRealDriving = false;

        if (amapStatusInfo.useRealDriving) {
          const driving = await planAMapDrivingRoute(AMap, waypoints);
          if (cancelled) return;
          if (driving) {
            path = driving.path;
            distanceKm = driving.distanceKm;
            durationMin = driving.durationMin;
            isRealDriving = true;
          }
        }

        nextMetrics[day.id] = { distanceKm, durationMin, isRealDriving };

        if (layers.route) {
          const isSelected = selectedDayId === 'all' || selectedDayId === day.id;
          const polyline = new AMap.Polyline({
            path,
            strokeColor: day.color,
            strokeWeight: isSelected ? 6 : 3,
            strokeOpacity: isSelected ? 0.92 : 0.25,
            showDir: isSelected,
            lineJoin: 'round',
            lineCap: 'round',
            borderWeight: isSelected ? 1.5 : 0,
            isOutline: isSelected,
            outlineColor: '#ffffff',
            zIndex: isSelected ? 60 : 20,
          });
          map.add(polyline);
          addedOverlays.push(polyline);
        }
      }

      if (!cancelled) {
        amapOverlaysRef.current = addedOverlays;
        onMetricsUpdate(nextMetrics);
      }
    };

    amapOverlaysRef.current = addedOverlays;
    renderRoutes();

    return () => {
      cancelled = true;
    };
  }, [days, visibleMarkers, selectedDayId, focusedMarkerId, layers.route, engineMode, amapStatusInfo.useRealDriving]);

  // 6b. Render temporary pulsing target pin while Quick-Add card is open
  useEffect(() => {
    // Cleanup previous temp pins
    if (leafletTempPinRef.current && leafletMapRef.current) {
      leafletMapRef.current.removeLayer(leafletTempPinRef.current);
      leafletTempPinRef.current = null;
    }
    if (amapTempPinRef.current && amapInstanceRef.current) {
      amapInstanceRef.current.remove(amapTempPinRef.current);
      amapTempPinRef.current = null;
    }

    if (!quickAdd) return;

    const pinHtml = `
      <div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">
        <div style="
          width:26px;height:26px;border-radius:999px;
          background:#E86A33;border:3px solid #fff;
          box-shadow:0 0 0 6px rgba(232,106,51,0.28), 0 4px 12px rgba(15,23,42,0.3);
          display:flex;align-items:center;justify-content:center;
          color:#fff;font-size:15px;font-weight:800;line-height:1;
        ">+</div>
        ${
          quickAdd.name
            ? `<div style="
                margin-top:4px;background:#172326;color:#fff;
                padding:2px 7px;border-radius:6px;font-size:11px;font-weight:600;
                box-shadow:0 3px 8px rgba(15,23,42,0.25);
                max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
              ">${escapeHtml(quickAdd.name)}</div>`
            : ''
        }
      </div>
    `;

    if (engineMode === 'preview' && leafletMapRef.current) {
      const icon = L.divIcon({
        className: 'roadbook-custom-div-icon',
        html: pinHtml,
        iconSize: [150, 52],
        iconAnchor: [75, 13],
      });
      leafletTempPinRef.current = L.marker([quickAdd.lat, quickAdd.lng], {
        icon,
        zIndexOffset: 1500,
        interactive: false,
      }).addTo(leafletMapRef.current);
    }

    if (engineMode === 'amap' && amapInstanceRef.current && amapSdkRef.current) {
      const AMap = amapSdkRef.current;
      const pin = new AMap.Marker({
        position: [quickAdd.lng, quickAdd.lat],
        content: pinHtml,
        offset: new AMap.Pixel(-75, -13),
        zIndex: 300,
      });
      amapInstanceRef.current.add(pin);
      amapTempPinRef.current = pin;
    }

    return () => {
      if (leafletTempPinRef.current && leafletMapRef.current) {
        leafletMapRef.current.removeLayer(leafletTempPinRef.current);
        leafletTempPinRef.current = null;
      }
      if (amapTempPinRef.current && amapInstanceRef.current) {
        amapInstanceRef.current.remove(amapTempPinRef.current);
        amapTempPinRef.current = null;
      }
    };
  }, [quickAdd?.lng, quickAdd?.lat, quickAdd?.name, engineMode]);

  // 7. Fly to focused marker whenever user clicks a card in the itinerary
  useEffect(() => {
    if (!focusedMarkerId) return;
    const target = allMarkers.find((m) => m.id === focusedMarkerId);
    if (!target) return;

    if (engineMode === 'preview' && leafletMapRef.current) {
      leafletMapRef.current.flyTo([target.lat, target.lng], Math.max(leafletMapRef.current.getZoom(), 12), {
        duration: 0.65,
      });
      const markerObj = leafletMarkerMapRef.current.get(focusedMarkerId);
      if (markerObj) {
        setTimeout(() => markerObj.openPopup(), 250);
      }
    }

    if (engineMode === 'amap' && amapInstanceRef.current) {
      const map = amapInstanceRef.current;
      map.setZoomAndCenter(Math.max(map.getZoom(), 12), [target.lng, target.lat], false, 500);
      if (amapInfoWindowRef.current) {
        amapInfoWindowRef.current.setContent(buildPopupHtml(target));
        amapInfoWindowRef.current.open(map, [target.lng, target.lat]);
      }
    }
  }, [focusedMarkerId, engineMode]);

  // 8. Fit map view when switching selected day (includes previous day's hotel as today's start point!)
  const fitMapToBounds = (targetDayId: string | 'all') => {
    const pts = allMarkers.filter((m) => isMarkerActiveForDay(m, targetDayId));
    if (pts.length === 0) {
      if (engineMode === 'preview' && leafletMapRef.current) {
        leafletMapRef.current.flyTo(HAINAN_CENTER_LATLNG, 9, { duration: 0.6 });
      } else if (engineMode === 'amap' && amapInstanceRef.current) {
        amapInstanceRef.current.setZoomAndCenter(9, HAINAN_CENTER);
      }
      return;
    }

    if (engineMode === 'preview' && leafletMapRef.current) {
      if (pts.length === 1) {
        leafletMapRef.current.flyTo([pts[0].lat, pts[0].lng], 12, { duration: 0.6 });
      } else {
        const bounds = L.latLngBounds(pts.map((p) => [p.lat, p.lng] as [number, number]));
        leafletMapRef.current.fitBounds(bounds, { padding: [56, 56], maxZoom: 12 });
      }
    } else if (engineMode === 'amap' && amapInstanceRef.current) {
      amapInstanceRef.current.setFitView(null, false, [60, 60, 60, 60], 12);
    }
  };

  useEffect(() => {
    fitMapToBounds(selectedDayId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDayId, engineMode, activePlanId]);

  const toggleLayer = (key: keyof MapLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#E6EFF0]">
      {/* Map Containers */}
      <div
        ref={leafletContainerRef}
        className={`h-full w-full ${engineMode === 'preview' ? 'block' : 'hidden'} ${
          pickRequest ? 'cursor-crosshair' : ''
        }`}
      />
      <div
        ref={amapContainerRef}
        className={`h-full w-full ${engineMode === 'amap' ? 'block' : 'hidden'} ${
          pickRequest ? 'cursor-crosshair' : ''
        }`}
      />

      {/* Map Pick Mode Floating Banner */}
      {pickRequest && (
        <div className="pointer-events-auto absolute top-4 left-1/2 z-[1000] -translate-x-1/2">
          <div className="flex items-center gap-3 rounded-full bg-[#0E6B74] px-4 py-2.5 text-white shadow-xl ring-4 ring-[#0E6B74]/20">
            <Crosshair className="h-4 w-4 animate-pulse text-amber-300" />
            <span className="text-sm font-medium">
              地图选点模式：请点击地图任意位置为「{pickRequest.label}」定位
            </span>
            <button
              type="button"
              onClick={onCancelPick}
              className="ml-1 flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold hover:bg-white/25 transition"
            >
              <X className="h-3.5 w-3.5" />
              取消
            </button>
          </div>
        </div>
      )}

      {/* Top Left: Layer Filters & Loop Direction Indicator */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 z-[500] flex flex-col gap-2 max-w-[calc(100%-260px)]">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl bg-white/92 p-1.5 shadow-md backdrop-blur-md border border-slate-200/80">
          <button
            type="button"
            onClick={() => toggleLayer('route')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              layers.route
                ? 'bg-[#0E6B74] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            轨迹路线
          </button>
          <button
            type="button"
            onClick={() => toggleLayer('spots')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              layers.spots
                ? 'bg-teal-50 text-[#0E6B74] ring-1 ring-teal-200'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            景点 ({markerCounts.spots})
          </button>
          <button
            type="button"
            onClick={() => toggleLayer('meals')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              layers.meals
                ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <Utensils className="h-3.5 w-3.5" />
            三餐 ({markerCounts.meals})
          </button>
          <button
            type="button"
            onClick={() => toggleLayer('hotels')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              layers.hotels
                ? 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <BedDouble className="h-3.5 w-3.5" />
            住宿 ({markerCounts.hotels})
          </button>
        </div>

        {amapErrorMsg && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg bg-amber-50/95 px-3 py-2 text-xs text-amber-900 shadow-md border border-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>{amapErrorMsg}</span>
          </div>
        )}
      </div>

      {/* Top Right: AMap Status & Style Controls */}
      <div className="pointer-events-auto absolute top-3.5 right-3.5 z-[500] flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={onOpenAmapConfig}
          className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold shadow-md backdrop-blur-md transition border ${
            engineMode === 'amap'
              ? 'bg-emerald-50/95 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              : 'bg-white/92 text-slate-700 border-slate-200/80 hover:bg-teal-50 hover:text-[#0E6B74]'
          }`}
        >
          {engineMode === 'amap' ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              <span>高德 JS API 2.0 已激活</span>
            </>
          ) : (
            <>
              <KeyRound className="h-3.5 w-3.5 text-[#E86A33]" />
              <span>{amapStatus === 'loading' ? '正在连接高德...' : '配置高德 Key (真实驾车规划)'}</span>
            </>
          )}
        </button>

        <div className="flex items-center gap-1 rounded-xl bg-white/92 p-1 shadow-md backdrop-blur-md border border-slate-200/80">
          <div className="flex items-center gap-0.5 pr-1">
            <Layers className="ml-1.5 mr-1 h-3.5 w-3.5 text-[#0E6B74]" />
            {(
              [
                { id: 'normal', label: '标准' },
                { id: 'whitesmoke', label: '淡雅' },
                ...(engineMode === 'amap' ? [{ id: 'dark', label: '极夜' }] : []),
                { id: 'satellite', label: '卫星' },
              ] as Array<{ id: MapTheme; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMapTheme(opt.id)}
                className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                  mapTheme === opt.id
                    ? 'bg-[#0E6B74] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {engineMode === 'amap' && (
            <>
              <div className="h-4 w-px bg-slate-200" />
              <button
                type="button"
                onClick={() => setShowTraffic((v) => !v)}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                  showTraffic
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
                title="显示/隐藏高德实时路况"
              >
                <Activity className="h-3.5 w-3.5" />
                路况
              </button>
            </>
          )}

          <div className="h-4 w-px bg-slate-200" />
          <button
            type="button"
            onClick={() => fitMapToBounds(selectedDayId)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition"
            title="缩放至全部路线"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[#0E6B74]" />
            全览
          </button>
        </div>
      </div>

      {/* Map Click Quick-Add to Day Popover Card */}
      {quickAdd && !pickRequest && days.length > 0 && (
        <div
          role="dialog"
          aria-label="添加地图地点到行程"
          data-map-quick-add="true"
          className="pointer-events-auto absolute bottom-16 left-1/2 z-[950] w-[368px] max-w-[calc(100%-24px)] -translate-x-1/2 rounded-2xl border border-slate-200/90 bg-white/96 p-3.5 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E86A33] text-white shadow-xs">
                <Plus className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900">将此地点添加到行程</span>
                  {quickAdd.fromHotspot && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      <Sparkles className="h-2.5 w-2.5" />
                      高德地标
                    </span>
                  )}
                  {quickAdd.loading && (
                    <Loader2 className="h-3 w-3 animate-spin text-[#0E6B74]" />
                  )}
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  {quickAdd.address}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setQuickAdd(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
              title="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const finalName = quickAdd.name.trim() || `${quickAdd.city || '海南'}自选地点`;
              const targetDayId = days.some((d) => d.id === quickAdd.dayId)
                ? quickAdd.dayId
                : days[0].id;
              onQuickAddPlace({
                dayId: targetDayId,
                targetType: quickAdd.targetType,
                name: finalName,
                city: quickAdd.city || '海南',
                address: quickAdd.address,
                notes: quickAdd.notes.trim(),
                lng: quickAdd.lng,
                lat: quickAdd.lat,
              });
              setQuickAdd(null);
            }}
            className="mt-2.5 space-y-2.5"
          >
            {/* Place Name */}
            <input
              type="text"
              value={quickAdd.name}
              onChange={(e) => setQuickAdd((p) => (p ? { ...p, name: e.target.value } : null))}
              placeholder={quickAdd.loading ? '正在识别地点名称...' : '输入或修改地点名称'}
              className="w-full rounded-xl border border-slate-200 bg-[#FAF8F4] px-3 py-1.5 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:border-[#0E6B74] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E6B74]/15"
            />

            {/* Target Day Selector */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                <span>选择添加到哪一天</span>
                <span className="text-[10px] font-normal text-slate-400">
                  {(() => {
                    const idx = days.findIndex((d) => d.id === quickAdd.dayId);
                    return idx >= 0 ? `Day ${idx + 1} · ${days[idx].title}` : '';
                  })()}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {days.map((d, idx) => {
                  const active = quickAdd.dayId === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      data-quick-add-day={d.id}
                      onClick={() => setQuickAdd((p) => (p ? { ...p, dayId: d.id } : null))}
                      className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition border ${
                        active
                          ? 'border-transparent text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                      style={active ? { backgroundColor: d.color } : undefined}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: active ? '#fff' : d.color }}
                      />
                      D{idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Target Place Category */}
            <div className="grid grid-cols-5 gap-1">
              {(
                [
                  { id: 'attraction', label: '景点' },
                  { id: 'breakfast', label: '早餐' },
                  { id: 'lunch', label: '午餐' },
                  { id: 'dinner', label: '晚餐' },
                  { id: 'hotel', label: '住宿' },
                ] as Array<{ id: PlaceCategory; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-quick-add-type={opt.id}
                  onClick={() => setQuickAdd((p) => (p ? { ...p, targetType: opt.id } : null))}
                  className={`rounded-lg py-1 text-[11px] font-semibold transition border ${
                    quickAdd.targetType === opt.id
                      ? 'border-[#0E6B74] bg-teal-50 text-[#0E6B74]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Optional Notes */}
            <input
              type="text"
              value={quickAdd.notes}
              onChange={(e) => setQuickAdd((p) => (p ? { ...p, notes: e.target.value } : null))}
              placeholder="备注 / 游玩贴士（可选）"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-[#0E6B74] focus:outline-none"
            />

            <div className="flex items-center justify-between pt-0.5">
              <span className="text-[10px] font-mono text-slate-400">
                {quickAdd.lng.toFixed(4)}, {quickAdd.lat.toFixed(4)}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuickAdd(null)}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 transition"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#0E6B74] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[#0B565D] transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加到 Day {Math.max(1, days.findIndex((d) => d.id === quickAdd.dayId) + 1)}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Bottom Floating Day Route Legend */}
      <div className="pointer-events-none absolute bottom-5 inset-x-14 z-[500] flex justify-center">
        <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl bg-white/94 px-2.5 py-1.5 shadow-lg backdrop-blur-md border border-slate-200/80 no-scrollbar">
          <div className="flex items-center gap-1 pr-2 border-r border-slate-200 shrink-0">
            <Compass className="h-3.5 w-3.5 text-[#E86A33]" />
            <span className="text-[11px] font-bold text-slate-800 whitespace-nowrap">行程路线</span>
          </div>

          <button
            type="button"
            onClick={() => onSelectDay('all')}
            className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
              selectedDayId === 'all'
                ? 'bg-[#172326] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            全程 ({days.length}天)
          </button>

          {days.map((day, idx) => {
            const active = selectedDayId === day.id;
            return (
              <button
                key={day.id}
                type="button"
                onClick={() => onSelectDay(active ? 'all' : day.id)}
                className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                  active
                    ? 'text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
                style={active ? { backgroundColor: day.color } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: active ? '#ffffff' : day.color,
                  }}
                />
                D{idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle Active Route Cities Badge */}
      <div className="pointer-events-none absolute bottom-16 left-3.5 z-[400] hidden sm:flex items-center gap-1.5 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-medium text-slate-600 backdrop-blur-xs border border-slate-200/60 max-w-[360px]">
        <Navigation className="h-3 w-3 shrink-0 text-[#0E6B74]" />
        <span className="truncate">
          {(() => {
            const cities: string[] = [];
            for (const d of days) {
              for (const s of d.spots) {
                const c = s.city?.trim();
                if (c && cities[cities.length - 1] !== c) {
                  cities.push(c);
                }
              }
            }
            return cities.length > 0 ? cities.join(' → ') : '海南自驾行程轨迹';
          })()}
        </span>
      </div>
    </div>
  );
};
