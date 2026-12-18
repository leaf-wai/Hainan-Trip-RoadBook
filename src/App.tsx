import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Cloud,
  CloudOff,
  Compass,
  Download,
  Eraser,
  KeyRound,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Route,
  Upload,
  ListChecks,
  Undo2,
} from 'lucide-react';
import {
  DAY_COLORS,
  cloneRoadbookWithFreshIds,
  createBlankRoadbook,
  createDefaultRoadbook,
  createDefaultWorkspace,
  createEastCoastRoadbook,
  normalizeWorkspacePayload,
} from './data/defaultItinerary';
import {
  AmapConfigInput,
  AmapServerStatus,
  DayPlan,
  DayRouteMetrics,
  HotelItem,
  MapPickRequest,
  MealItem,
  MealType,
  RoadbookData,
  RoadbookWorkspace,
  RoutePlan,
  SpotItem,
} from './types/roadbook';
import { addDaysToIsoDateStr, formatDuration, generateId } from './utils/geo';
import { reverseGeocodeHainan } from './services/amapService';
import {
  WeatherLookupResult,
  WeatherQueryTarget,
  clearWeatherClientCache,
  fetchMissingWeather,
  getCachedWeatherSnapshot,
  getWeatherCacheKey,
} from './services/weatherService';
import {
  clearAmapConfigOnServer,
  fetchAmapStatus,
  fetchRoadbookFromServer,
  saveAmapConfigToServer,
  saveRoadbookToServer,
} from './services/apiClient';
import { MapPanel, MapQuickAddPayload } from './components/MapPanel';
import { DayCard, DraggedSpotRef } from './components/DayCard';
import { AmapConfigModal } from './components/AmapConfigModal';
import { PlanSwitcherBar } from './components/PlanSwitcherBar';
import { NewPlanTemplate, PlanManagerModal } from './components/PlanManagerModal';
import { useFlipList } from './hooks/useFlipList';

const LEGACY_STORAGE_KEYS = [
  'hainan_roadbook_data_v1',
  'hainan_roadbook_amap_config_v1',
];

const DEFAULT_AMAP_STATUS: AmapServerStatus = {
  configured: false,
  hasSecurityCode: false,
  useRealDriving: true,
  updatedAt: null,
};

interface ToastState {
  message: string;
  undoSnapshot?: RoadbookWorkspace;
}

export function App() {
  const [workspace, setWorkspace] = useState<RoadbookWorkspace>(createDefaultWorkspace);
  const [amapStatus, setAmapStatus] = useState<AmapServerStatus>(DEFAULT_AMAP_STATUS);
  const [syncState, setSyncState] = useState<'loading' | 'saving' | 'saved' | 'error'>('loading');
  const [hydratedFromServer, setHydratedFromServer] = useState(false);
  const [selectedDayId, setSelectedDayId] = useState<string | 'all'>('all');
  const [focusedMarkerId, setFocusedMarkerId] = useState<string | null>(null);
  const [routeMetrics, setRouteMetrics] = useState<Record<string, DayRouteMetrics>>({});
  const [weatherMap, setWeatherMap] = useState<Record<string, WeatherLookupResult>>({});
  const [weatherRefreshNonce, setWeatherRefreshNonce] = useState(0);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [pickRequest, setPickRequest] = useState<MapPickRequest | null>(null);
  const [draggedSpot, setDraggedSpot] = useState<DraggedSpotRef | null>(null);
  const [draggedDayId, setDraggedDayId] = useState<string | null>(null);
  const [pickedSpotDraft, setPickedSpotDraft] = useState<{
    dayId: string;
    name: string;
    city: string;
    address: string;
    lng: number;
    lat: number;
  } | null>(null);
  const [mobileTab, setMobileTab] = useState<'itinerary' | 'map'>('itinerary');
  const [toast, setToast] = useState<ToastState | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const itineraryEndRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const skipNextSaveRef = useRef(true);
  const dragSessionRef = useRef<{
    kind: 'spot' | 'day';
    snapshot: RoadbookWorkspace;
    itemLabel: string;
    moved: boolean;
    lastSwapKey: string;
    lastSwapAt: number;
  } | null>(null);

  const activePlan = useMemo(
    () => workspace.plans.find((p) => p.id === workspace.activePlanId) || workspace.plans[0],
    [workspace],
  );
  const roadbook = activePlan.roadbook;

  const dayIds = useMemo(() => roadbook.days.map((d) => d.id), [roadbook.days]);
  const registerDayPillNode = useFlipList(dayIds, 'x', 190);
  const registerDayCardNode = useFlipList(dayIds, 'y', 220);

  const setRoadbook = useCallback(
    (updater: RoadbookData | ((prev: RoadbookData) => RoadbookData)) => {
      setWorkspace((prevWs) => {
        const now = new Date().toISOString();
        return {
          ...prevWs,
          plans: prevWs.plans.map((p) => {
            if (p.id !== prevWs.activePlanId) return p;
            const nextRb = typeof updater === 'function' ? updater(p.roadbook) : updater;
            return {
              ...p,
              updatedAt: now,
              roadbook: nextRb,
            };
          }),
        };
      });
    },
    [],
  );

  const showToast = useCallback((message: string, undoSnapshot?: RoadbookWorkspace) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, undoSnapshot });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4500);
  }, []);

  // Purge any legacy browser localStorage keys so neither itinerary nor API key stays in browser storage
  useEffect(() => {
    try {
      for (const k of LEGACY_STORAGE_KEYS) {
        localStorage.removeItem(k);
      }
    } catch {
      // ignore
    }
  }, []);

  // Hydrate multi-plan workspace & AMap server status on mount
  useEffect(() => {
    let active = true;

    async function hydrate() {
      try {
        const [rbRes, amapRes] = await Promise.all([
          fetchRoadbookFromServer(),
          fetchAmapStatus(),
        ]);

        if (!active) return;

        setAmapStatus(amapRes);

        const normalized = rbRes.exists && rbRes.data ? normalizeWorkspacePayload(rbRes.data) : null;
        if (normalized) {
          skipNextSaveRef.current = true;
          setWorkspace(normalized);
          setSyncState('saved');
        } else {
          // Seed initial default multi-plan workspace onto the server
          const initial = createDefaultWorkspace();
          skipNextSaveRef.current = true;
          setWorkspace(initial);
          await saveRoadbookToServer(initial);
          if (active) setSyncState('saved');
        }
      } catch (err) {
        console.error('Server hydration error:', err);
        if (active) {
          setSyncState('error');
          showToast('连接后端存储服务失败，请确认服务端已启动');
        }
      } finally {
        if (active) setHydratedFromServer(true);
      }
    }

    hydrate();
    return () => {
      active = false;
    };
  }, [showToast]);

  // Persist multi-plan workspace changes to backend server (debounced, paused while actively dragging)
  useEffect(() => {
    if (!hydratedFromServer) return;
    if (draggedSpot || draggedDayId) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    setSyncState('saving');
    const timer = window.setTimeout(async () => {
      try {
        await saveRoadbookToServer(workspace);
        setSyncState('saved');
      } catch (err) {
        console.error('Save workspace failed:', err);
        setSyncState('error');
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [workspace, hydratedFromServer, draggedSpot, draggedDayId]);

  // Automatic weather fetching whenever active plan's spots, day order, or startDate changes
  const weatherTargets = useMemo<WeatherQueryTarget[]>(() => {
    if (!roadbook.startDate) return [];
    const list: WeatherQueryTarget[] = [];
    roadbook.days.forEach((d, idx) => {
      const isoDate = addDaysToIsoDateStr(roadbook.startDate, idx);
      if (!isoDate) return;
      for (const s of d.spots) {
        if (Number.isFinite(s.lat) && Number.isFinite(s.lng)) {
          list.push({ lat: s.lat, lng: s.lng, date: isoDate });
        }
      }
    });
    return list;
  }, [roadbook.days, roadbook.startDate]);

  const weatherSignature = useMemo(() => {
    const keys = new Set<string>();
    for (const t of weatherTargets) {
      keys.add(getWeatherCacheKey(t.lat, t.lng, t.date));
    }
    return Array.from(keys).sort().join('|');
  }, [weatherTargets]);

  useEffect(() => {
    if (!weatherSignature) {
      setWeatherLoading(false);
      return;
    }
    if (draggedSpot || draggedDayId) return;

    const cached = getCachedWeatherSnapshot(weatherTargets);
    const missingKeys: string[] = [];
    for (const t of weatherTargets) {
      const k = getWeatherCacheKey(t.lat, t.lng, t.date);
      if (!cached[k]) missingKeys.push(k);
    }

    if (missingKeys.length === 0) {
      setWeatherMap((prev) => ({ ...prev, ...cached }));
      setWeatherLoading(false);
      return;
    }

    // Show subtle loading pills for uncached spots
    setWeatherMap((prev) => {
      const next = { ...prev, ...cached };
      for (const k of missingKeys) {
        if (!next[k]) next[k] = { status: 'loading' };
      }
      return next;
    });

    const controller = new AbortController();
    let active = true;
    setWeatherLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const fetched = await fetchMissingWeather(weatherTargets, controller.signal);
        if (!active) return;
        setWeatherMap((prev) => ({ ...prev, ...fetched }));
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        console.error('Auto weather fetch failed:', err);
        setWeatherMap((prev) => {
          const next = { ...prev };
          for (const k of missingKeys) {
            if (next[k]?.status === 'loading') {
              next[k] = { status: 'error' };
            }
          }
          return next;
        });
      } finally {
        if (active) setWeatherLoading(false);
      }
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weatherSignature, weatherRefreshNonce, draggedSpot, draggedDayId]);

  const handleRefreshWeather = () => {
    clearWeatherClientCache();
    setWeatherMap({});
    setWeatherRefreshNonce((n) => n + 1);
    showToast('正在重新查询各景点当天天气...');
  };

  // --- Multi-Plan CRUD ---
  const handleSelectPlan = (planId: string) => {
    if (planId === workspace.activePlanId) return;
    const target = workspace.plans.find((p) => p.id === planId);
    if (!target) return;
    setWorkspace((prev) => ({ ...prev, activePlanId: planId }));
    setSelectedDayId('all');
    setFocusedMarkerId(null);
    setPickRequest(null);
    setRouteMetrics({});
    showToast(`已切换至「${target.name}」，地图轨迹已实时更新`);
  };

  const handleCreatePlan = (template: NewPlanTemplate, customName?: string) => {
    const planIndex = workspace.plans.length + 1;
    const now = new Date().toISOString();
    let nextRb: RoadbookData;
    let defaultName = `路线方案 ${planIndex}`;
    let tag = '自定义';

    if (template === 'duplicate-current') {
      nextRb = cloneRoadbookWithFreshIds(roadbook);
      defaultName = `${activePlan.name}（副本）`;
      tag = activePlan.tag || '方案副本';
    } else if (template === 'east-5d') {
      nextRb = createEastCoastRoadbook(roadbook.startDate);
      defaultName = '东线 5 日精华慢游';
      tag = '东线慢游';
    } else if (template === 'classic-7d') {
      nextRb = cloneRoadbookWithFreshIds(createDefaultRoadbook());
      nextRb.startDate = roadbook.startDate;
      defaultName = '7 日环岛经典路线';
      tag = '全岛环线';
    } else {
      defaultName = customName || `自定义方案 ${planIndex}`;
      nextRb = createBlankRoadbook(defaultName, roadbook.startDate);
      tag = '自由规划';
    }

    const finalName = customName || defaultName;
    const newPlan: RoutePlan = {
      id: generateId('plan'),
      name: finalName,
      tag,
      updatedAt: now,
      roadbook: {
        ...nextRb,
        title: customName ? customName : nextRb.title,
      },
    };

    setWorkspace((prev) => ({
      ...prev,
      activePlanId: newPlan.id,
      plans: [...prev.plans, newPlan],
    }));
    setSelectedDayId('all');
    setFocusedMarkerId(null);
    setPickRequest(null);
    setRouteMetrics({});
    setPlanModalOpen(false);
    showToast(`已新建并切换至「${finalName}」`);
  };

  const handleDuplicatePlan = (planId: string) => {
    const source = workspace.plans.find((p) => p.id === planId);
    if (!source) return;
    const copyName = `${source.name}（副本）`;
    const newPlan: RoutePlan = {
      id: generateId('plan'),
      name: copyName,
      tag: source.tag || '方案副本',
      updatedAt: new Date().toISOString(),
      roadbook: cloneRoadbookWithFreshIds(source.roadbook),
    };
    setWorkspace((prev) => ({
      ...prev,
      activePlanId: newPlan.id,
      plans: [...prev.plans, newPlan],
    }));
    setSelectedDayId('all');
    setFocusedMarkerId(null);
    setRouteMetrics({});
    showToast(`已复制生成「${copyName}」`);
  };

  const handleRenamePlan = (planId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setWorkspace((prev) => ({
      ...prev,
      plans: prev.plans.map((p) =>
        p.id === planId ? { ...p, name: trimmed, updatedAt: new Date().toISOString() } : p,
      ),
    }));
    showToast(`方案已重命名为「${trimmed}」`);
  };

  const handleDeletePlan = (planId: string) => {
    if (workspace.plans.length <= 1) return;
    const target = workspace.plans.find((p) => p.id === planId);
    if (!target) return;
    const snapshot = workspace;
    const remaining = workspace.plans.filter((p) => p.id !== planId);
    const nextActiveId =
      workspace.activePlanId === planId ? remaining[0].id : workspace.activePlanId;

    setWorkspace((prev) => ({
      ...prev,
      activePlanId: nextActiveId,
      plans: remaining,
    }));
    setSelectedDayId('all');
    setFocusedMarkerId(null);
    setRouteMetrics({});
    showToast(`已删除方案「${target.name}」`, snapshot);
  };

  // Aggregate summary stats
  const summaryStats = useMemo(() => {
    const totalSpots = roadbook.days.reduce((sum, d) => sum + d.spots.length, 0);
    const totalDistanceKm = Object.values(routeMetrics).reduce((sum, m) => sum + m.distanceKm, 0);
    const totalDurationMin = Object.values(routeMetrics).reduce((sum, m) => sum + m.durationMin, 0);
    return {
      totalDays: roadbook.days.length,
      totalSpots,
      totalDistanceKm,
      totalDurationMin,
    };
  }, [roadbook.days, routeMetrics]);

  // --- Day CRUD ---
  const handleAddDay = () => {
    const nextIndex = roadbook.days.length;
    const newDayId = generateId('day');
    const newDay: DayPlan = {
      id: newDayId,
      title: `第 ${nextIndex + 1} 天 · 自定义环岛行程`,
      region: '海南环岛',
      color: DAY_COLORS[nextIndex % DAY_COLORS.length],
      summary: '',
      spots: [],
      meals: {
        breakfast: { id: generateId('meal-b'), mealType: 'breakfast', name: '', notes: '' },
        lunch: { id: generateId('meal-l'), mealType: 'lunch', name: '', notes: '' },
        dinner: { id: generateId('meal-d'), mealType: 'dinner', name: '', notes: '' },
      },
      hotel: {
        id: generateId('hotel'),
        name: '',
        priceRange: '',
        notes: '',
      },
    };

    setRoadbook((prev) => ({
      ...prev,
      days: [...prev.days, newDay],
    }));
    setSelectedDayId(newDayId);
    showToast(`已新增 Day ${nextIndex + 1}，可继续添加景点、三餐与住宿`);
    setTimeout(() => {
      itineraryEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 80);
  };

  const handleDeleteDay = (dayId: string) => {
    if (roadbook.days.length <= 1) return;
    const snapshot = workspace;
    const targetIdx = roadbook.days.findIndex((d) => d.id === dayId);
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.filter((d) => d.id !== dayId),
    }));
    if (selectedDayId === dayId) {
      setSelectedDayId('all');
    }
    showToast(`已删除 Day ${targetIdx + 1}，地图轨迹已实时更新`, snapshot);
  };

  const handleUpdateDayMeta = (
    dayId: string,
    patch: Partial<Pick<DayPlan, 'title' | 'region' | 'summary'>>,
  ) => {
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) => (d.id === dayId ? { ...d, ...patch } : d)),
    }));
  };

  const handleDragDayStart = (dayId: string | null) => {
    if (dayId) {
      const idx = roadbook.days.findIndex((d) => d.id === dayId);
      dragSessionRef.current = {
        kind: 'day',
        snapshot: workspace,
        itemLabel: idx >= 0 ? `Day ${idx + 1}` : '行程',
        moved: false,
        lastSwapKey: '',
        lastSwapAt: 0,
      };
      setDraggedSpot(null);
      setDraggedDayId(dayId);
    } else {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      setDraggedDayId(null);
      if (session?.kind === 'day' && session.moved) {
        showToast(
          '已实时调整整天行程顺序，日期、酒店衔接与地图路线已同步更新',
          session.snapshot,
        );
      }
    }
  };

  const handleReorderDay = (fromDayId: string, toDayId: string, live = false) => {
    if (!fromDayId || !toDayId || fromDayId === toDayId) return;

    const now = Date.now();
    const session = dragSessionRef.current;
    if (!live && session?.kind === 'day' && session.moved) {
      // Already moved in real time during dragOver; avoid double-swapping on drop
      return;
    }
    if (live && session?.kind === 'day') {
      const swapKey = `${fromDayId}->${toDayId}`;
      const reverseKey = `${toDayId}->${fromDayId}`;
      if (
        (session.lastSwapKey === swapKey || session.lastSwapKey === reverseKey) &&
        now - session.lastSwapAt < 140
      ) {
        return;
      }
      session.lastSwapKey = swapKey;
      session.lastSwapAt = now;
      session.moved = true;
    }

    const currentFromIdx = roadbook.days.findIndex((d) => d.id === fromDayId);
    const currentToIdx = roadbook.days.findIndex((d) => d.id === toDayId);
    if (currentFromIdx === -1 || currentToIdx === -1 || currentFromIdx === currentToIdx) return;

    const snapshot = session?.kind === 'day' ? session.snapshot : workspace;
    setRoadbook((prev) => {
      const fromIdx = prev.days.findIndex((d) => d.id === fromDayId);
      const toIdx = prev.days.findIndex((d) => d.id === toDayId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const nextDays = [...prev.days];
      const [moved] = nextDays.splice(fromIdx, 1);
      nextDays.splice(toIdx, 0, moved);
      return {
        ...prev,
        days: nextDays,
      };
    });

    if (!live) {
      if (session?.kind === 'day') {
        session.moved = false; // Toast emitted immediately below
      }
      showToast(
        `已将原 Day ${currentFromIdx + 1} 调整至 Day ${currentToIdx + 1}，日期、酒店衔接与地图路线已实时更新`,
        snapshot,
      );
    }
  };

  // --- Spot CRUD ---
  const handleAddSpot = (dayId: string, spot: SpotItem) => {
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) =>
        d.id === dayId ? { ...d, spots: [...d.spots, spot] } : d,
      ),
    }));
    setFocusedMarkerId(spot.id);
    showToast(`已添加「${spot.name}」，地图轨迹已实时更新`);
  };

  const handleUpdateSpot = (dayId: string, spotId: string, patch: Partial<SpotItem>) => {
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) =>
        d.id === dayId
          ? {
              ...d,
              spots: d.spots.map((s) => (s.id === spotId ? { ...s, ...patch } : s)),
            }
          : d,
      ),
    }));
  };

  const handleDeleteSpot = (dayId: string, spotId: string) => {
    const snapshot = workspace;
    const spotName =
      roadbook.days.find((d) => d.id === dayId)?.spots.find((s) => s.id === spotId)?.name || '景点';
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) =>
        d.id === dayId ? { ...d, spots: d.spots.filter((s) => s.id !== spotId) } : d,
      ),
    }));
    if (focusedMarkerId === spotId) {
      setFocusedMarkerId(null);
    }
    showToast(`已删除「${spotName}」，地图轨迹已重新绘制`, snapshot);
  };

  const handleReverseSpots = (dayId: string) => {
    const targetIdx = roadbook.days.findIndex((d) => d.id === dayId);
    if (targetIdx === -1) return;
    const targetDay = roadbook.days[targetIdx];
    if (targetDay.spots.length < 2) return;

    const snapshot = workspace;
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) =>
        d.id === dayId ? { ...d, spots: [...d.spots].reverse() } : d,
      ),
    }));
    showToast(
      `已将 Day ${targetIdx + 1} 的 ${targetDay.spots.length} 个景点一键倒序，地图轨迹已实时更新`,
      snapshot,
    );
  };

  const handleDragSpotStart = (ref: DraggedSpotRef | null) => {
    if (ref) {
      const spotName =
        roadbook.days
          .find((d) => d.id === ref.dayId)
          ?.spots.find((s) => s.id === ref.spotId)?.name || '景点';
      dragSessionRef.current = {
        kind: 'spot',
        snapshot: workspace,
        itemLabel: spotName,
        moved: false,
        lastSwapKey: '',
        lastSwapAt: 0,
      };
      setDraggedDayId(null);
      setDraggedSpot(ref);
    } else {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      setDraggedSpot(null);
      if (session?.kind === 'spot' && session.moved) {
        showToast(`已调整「${session.itemLabel}」顺序，地图轨迹已实时更新`, session.snapshot);
      }
    }
  };

  const handleReorderSpot = (
    fromDayId: string,
    fromSpotId: string,
    toDayId: string,
    toSpotId: string | null,
    live = false,
  ) => {
    if (!fromSpotId || (toSpotId && fromSpotId === toSpotId)) return;

    const now = Date.now();
    const session = dragSessionRef.current;
    if (!live && session?.kind === 'spot' && session.moved) {
      // Already moved in real time during dragOver; avoid double-swapping on drop
      return;
    }
    if (live && session?.kind === 'spot') {
      const swapKey = `${fromSpotId}->${toDayId}:${toSpotId || 'end'}`;
      const reverseKey = `${toSpotId || 'end'}->${toDayId}:${fromSpotId}`;
      if (
        (session.lastSwapKey === swapKey || session.lastSwapKey === reverseKey) &&
        now - session.lastSwapAt < 120
      ) {
        return;
      }
      session.lastSwapKey = swapKey;
      session.lastSwapAt = now;
      session.moved = true;
    }

    // Locate the spot dynamically across all days (handles cross-day live moves cleanly)
    const actualFromDay =
      roadbook.days.find((d) => d.spots.some((s) => s.id === fromSpotId)) ||
      roadbook.days.find((d) => d.id === fromDayId);
    const currentToDayIdx = roadbook.days.findIndex((d) => d.id === toDayId);
    const movingSpotMeta = actualFromDay?.spots.find((s) => s.id === fromSpotId);
    if (!actualFromDay || !movingSpotMeta || currentToDayIdx === -1) return;

    const actualFromDayId = actualFromDay.id;
    const snapshot = session?.kind === 'spot' ? session.snapshot : workspace;

    setRoadbook((prev) => {
      const srcDay = prev.days.find((d) => d.spots.some((s) => s.id === fromSpotId));
      const dstDayIdx = prev.days.findIndex((d) => d.id === toDayId);
      if (!srcDay || dstDayIdx === -1) return prev;

      const movingSpot = srcDay.spots.find((s) => s.id === fromSpotId);
      if (!movingSpot) return prev;

      if (srcDay.id === toDayId) {
        const nextSpots = [...srcDay.spots];
        const fromIdx = nextSpots.findIndex((s) => s.id === fromSpotId);
        const toIdx = toSpotId ? nextSpots.findIndex((s) => s.id === toSpotId) : nextSpots.length - 1;
        if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
        const [removed] = nextSpots.splice(fromIdx, 1);
        nextSpots.splice(toIdx, 0, removed);

        return {
          ...prev,
          days: prev.days.map((d) => (d.id === srcDay.id ? { ...d, spots: nextSpots } : d)),
        };
      }

      // Cross-day live move
      return {
        ...prev,
        days: prev.days.map((d) => {
          if (d.id === srcDay.id) {
            return { ...d, spots: d.spots.filter((s) => s.id !== fromSpotId) };
          }
          if (d.id === toDayId) {
            const nextSpots = [...d.spots];
            const toIdx = toSpotId ? nextSpots.findIndex((s) => s.id === toSpotId) : nextSpots.length;
            nextSpots.splice(toIdx === -1 ? nextSpots.length : toIdx, 0, movingSpot);
            return { ...d, spots: nextSpots };
          }
          return d;
        }),
      };
    });

    if (actualFromDayId !== toDayId) {
      setDraggedSpot({ dayId: toDayId, spotId: fromSpotId });
    }

    if (!live) {
      if (session?.kind === 'spot') {
        session.moved = false; // Toast emitted immediately below
      }
      showToast(
        actualFromDayId === toDayId
          ? `已调整「${movingSpotMeta.name}」顺序，地图轨迹已实时更新`
          : `已将「${movingSpotMeta.name}」移至 Day ${currentToDayIdx + 1}，地图轨迹已实时更新`,
        snapshot,
      );
    }
  };

  // --- Meals & Hotel CRUD ---
  const handleUpdateMeal = (dayId: string, mealType: MealType, patch: Partial<MealItem>) => {
    let targetMealId: string | null = null;
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) => {
        if (d.id !== dayId) return d;
        const updatedMeal = { ...d.meals[mealType], ...patch };
        if (typeof patch.lng === 'number' && typeof patch.lat === 'number') {
          targetMealId = updatedMeal.id;
        }
        return {
          ...d,
          meals: {
            ...d.meals,
            [mealType]: updatedMeal,
          },
        };
      }),
    }));
    if (targetMealId) {
      setFocusedMarkerId(targetMealId);
    }
  };

  const handleClearMeal = (dayId: string, mealType: MealType) => {
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) => {
        if (d.id !== dayId) return d;
        const current = d.meals[mealType];
        return {
          ...d,
          meals: {
            ...d.meals,
            [mealType]: {
              id: current.id,
              mealType,
              name: '',
              notes: '',
              city: undefined,
              address: undefined,
              lng: undefined,
              lat: undefined,
            },
          },
        };
      }),
    }));
    showToast('已清空该餐点并同步移除地图标点');
  };

  const handleUpdateHotel = (dayId: string, patch: Partial<HotelItem>) => {
    let targetHotelId: string | null = null;
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) => {
        if (d.id !== dayId) return d;
        const updatedHotel = { ...d.hotel, ...patch };
        if (typeof patch.lng === 'number' && typeof patch.lat === 'number') {
          targetHotelId = updatedHotel.id;
        }
        return {
          ...d,
          hotel: updatedHotel,
        };
      }),
    }));
    if (targetHotelId) {
      setFocusedMarkerId(targetHotelId);
    }
  };

  const handleClearHotel = (dayId: string) => {
    setRoadbook((prev) => ({
      ...prev,
      days: prev.days.map((d) => {
        if (d.id !== dayId) return d;
        return {
          ...d,
          hotel: {
            id: d.hotel.id,
            name: '',
            priceRange: '',
            notes: '',
            city: undefined,
            address: undefined,
            lng: undefined,
            lat: undefined,
          },
        };
      }),
    }));
    showToast('已清空当晚酒店并实时更新地图');
  };

  // --- Map Pick Handler ---
  const handleStartMapPick = (req: MapPickRequest) => {
    setPickRequest(req);
    setMobileTab('map');
  };

  const handleMapPicked = useCallback(
    async (lng: number, lat: number) => {
      if (!pickRequest) return;
      const req = pickRequest;
      setPickRequest(null);

      const geo = await reverseGeocodeHainan(lng, lat);

      if (req.targetType === 'new-spot') {
        setPickedSpotDraft({
          dayId: req.dayId,
          name: geo.name,
          city: geo.city,
          address: geo.address,
          lng,
          lat,
        });
        setMobileTab('itinerary');
        showToast(`已拾取坐标「${geo.name}」，请确认并添加到行程`);
        return;
      }

      if (req.targetType === 'hotel') {
        setRoadbook((prev) => ({
          ...prev,
          days: prev.days.map((d) => {
            if (d.id !== req.dayId) return d;
            const nextHotel: HotelItem = {
              ...d.hotel,
              name: d.hotel.name.trim() ? d.hotel.name : geo.name,
              city: geo.city,
              address: geo.address,
              lng,
              lat,
            };
            setFocusedMarkerId(nextHotel.id);
            return { ...d, hotel: nextHotel };
          }),
        }));
        showToast(`已更新住宿酒店定位：${geo.city}`);
        return;
      }

      // Breakfast / Lunch / Dinner
      const mealType = req.targetType;
      setRoadbook((prev) => ({
        ...prev,
        days: prev.days.map((d) => {
          if (d.id !== req.dayId) return d;
          const prevMeal = d.meals[mealType];
          const nextMeal: MealItem = {
            ...prevMeal,
            name: prevMeal.name.trim() ? prevMeal.name : geo.name,
            city: geo.city,
            address: geo.address,
            lng,
            lat,
          };
          setFocusedMarkerId(nextMeal.id);
          return {
            ...d,
            meals: {
              ...d.meals,
              [mealType]: nextMeal,
            },
          };
        }),
      }));
      showToast(`已更新餐点地图定位：${geo.city}`);
    },
    [pickRequest, showToast],
  );

  const handleQuickAddPlaceFromMap = useCallback(
    (payload: MapQuickAddPayload) => {
      const targetDayIdx = roadbook.days.findIndex((d) => d.id === payload.dayId);
      if (targetDayIdx === -1) return;
      const dayLabel = `Day ${targetDayIdx + 1}`;
      const snapshot = workspace;

      if (payload.targetType === 'attraction') {
        const newSpot: SpotItem = {
          id: generateId('spot'),
          name: payload.name,
          city: payload.city || '海南',
          address: payload.address,
          tag: '地图点选',
          notes: payload.notes,
          lng: payload.lng,
          lat: payload.lat,
        };
        setRoadbook((prev) => ({
          ...prev,
          days: prev.days.map((d) =>
            d.id === payload.dayId ? { ...d, spots: [...d.spots, newSpot] } : d,
          ),
        }));
        setFocusedMarkerId(newSpot.id);
        showToast(`已将「${payload.name}」添加到 ${dayLabel} 景点`, snapshot);
        return;
      }

      if (payload.targetType === 'hotel') {
        const targetHotelId = roadbook.days[targetDayIdx].hotel.id;
        setRoadbook((prev) => ({
          ...prev,
          days: prev.days.map((d) =>
            d.id === payload.dayId
              ? {
                  ...d,
                  hotel: {
                    ...d.hotel,
                    name: payload.name,
                    city: payload.city || '海南',
                    address: payload.address,
                    notes: payload.notes || d.hotel.notes,
                    lng: payload.lng,
                    lat: payload.lat,
                  },
                }
              : d,
          ),
        }));
        setFocusedMarkerId(targetHotelId);
        showToast(`已将「${payload.name}」设为 ${dayLabel} 住宿酒店（当日终点 / 次日出发点）`, snapshot);
        return;
      }

      // Breakfast / Lunch / Dinner
      const mealType = payload.targetType;
      const mealLabelMap: Record<MealType, string> = {
        breakfast: '早餐',
        lunch: '午餐',
        dinner: '晚餐',
      };
      const targetMealId = roadbook.days[targetDayIdx].meals[mealType].id;
      setRoadbook((prev) => ({
        ...prev,
        days: prev.days.map((d) =>
          d.id === payload.dayId
            ? {
                ...d,
                meals: {
                  ...d.meals,
                  [mealType]: {
                    ...d.meals[mealType],
                    name: payload.name,
                    city: payload.city || '海南',
                    address: payload.address,
                    notes: payload.notes || d.meals[mealType].notes,
                    lng: payload.lng,
                    lat: payload.lat,
                  },
                },
              }
            : d,
        ),
      }));
      setFocusedMarkerId(targetMealId);
      showToast(`已将「${payload.name}」设为 ${dayLabel} ${mealLabelMap[mealType]}`, snapshot);
    },
    [roadbook.days, workspace, setRoadbook, showToast],
  );

  // --- Export / Import / Reset ---
  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activePlan.name || roadbook.title || '海南环岛多方案路书'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出全部 ${workspace.plans.length} 个路线方案 JSON`);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result)) as Record<string, unknown>;
        const snapshot = workspace;

        // Multi-plan workspace file
        if (raw && Array.isArray(raw.plans) && raw.plans.length > 0) {
          const normalized = normalizeWorkspacePayload(raw);
          if (normalized) {
            setWorkspace(normalized);
            setSelectedDayId('all');
            setFocusedMarkerId(null);
            setRouteMetrics({});
            showToast(`成功导入 ${normalized.plans.length} 个路线方案`, snapshot);
            return;
          }
        }

        // Single-plan roadbook file -> import cleanly as a new plan without overwriting existing plans
        if (raw && Array.isArray(raw.days) && raw.days.length > 0) {
          const importedRb = cloneRoadbookWithFreshIds(raw as unknown as RoadbookData);
          const importedPlan: RoutePlan = {
            id: generateId('plan'),
            name: importedRb.title?.trim() || `导入方案 ${workspace.plans.length + 1}`,
            tag: '导入方案',
            updatedAt: new Date().toISOString(),
            roadbook: importedRb,
          };
          setWorkspace((prev) => ({
            ...prev,
            activePlanId: importedPlan.id,
            plans: [...prev.plans, importedPlan],
          }));
          setSelectedDayId('all');
          setFocusedMarkerId(null);
          setRouteMetrics({});
          showToast(
            `已作为新方案导入「${importedPlan.name}」（共 ${importedRb.days.length} 天）`,
            snapshot,
          );
          return;
        }

        showToast('文件格式不正确，请选择本应用导出的路书 JSON');
      } catch {
        showToast('解析 JSON 失败，请检查文件内容');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClearAll = () => {
    const snapshot = workspace;
    const blankDay: DayPlan = {
      id: generateId('day'),
      title: '第 1 天 · 自定义环岛行程',
      region: '海南环岛',
      color: DAY_COLORS[0],
      summary: '',
      spots: [],
      meals: {
        breakfast: { id: generateId('meal-b'), mealType: 'breakfast', name: '', notes: '' },
        lunch: { id: generateId('meal-l'), mealType: 'lunch', name: '', notes: '' },
        dinner: { id: generateId('meal-d'), mealType: 'dinner', name: '', notes: '' },
      },
      hotel: {
        id: generateId('hotel'),
        name: '',
        priceRange: '',
        notes: '',
      },
    };
    setRoadbook((prev) => ({
      ...prev,
      days: [blankDay],
    }));
    setSelectedDayId('all');
    setFocusedMarkerId(null);
    setPickRequest(null);
    showToast(`已清空当前方案「${activePlan.name}」，可从空白 Day 1 自由规划`, snapshot);
  };

  const handleResetDefault = () => {
    const snapshot = workspace;
    setRoadbook(createDefaultRoadbook());
    setSelectedDayId('all');
    setFocusedMarkerId(null);
    setPickRequest(null);
    showToast(`已将当前方案恢复为默认 7 天海南环岛模板`, snapshot);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#FAF8F4] text-[#172326]">
      {/* Top Compact Editorial Header */}
      <header className="z-30 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200/85 bg-white/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0E6B74] to-[#0A4D54] text-white shadow-sm">
            <Compass className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={roadbook.title}
                onChange={(e) => setRoadbook((p) => ({ ...p, title: e.target.value }))}
                className="w-[190px] sm:w-[225px] rounded bg-transparent px-1 -ml-1 text-base font-bold text-[#172326] hover:bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E6B74]/20"
                style={{ fontFamily: "'Noto Serif SC', serif" }}
              />
              <span className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-[#E86A33] border border-orange-200/70">
                <Route className="h-3 w-3" />
                环岛自驾
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-slate-500">
              <label className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-800">
                <Calendar className="h-3 w-3 text-[#0E6B74]" />
                <span>出发:</span>
                <input
                  type="date"
                  value={roadbook.startDate}
                  onChange={(e) => setRoadbook((p) => ({ ...p, startDate: e.target.value }))}
                  className="bg-transparent font-medium text-slate-700 focus:outline-none cursor-pointer"
                />
              </label>
              <button
                type="button"
                onClick={handleRefreshWeather}
                disabled={weatherLoading || !roadbook.startDate}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-45 transition"
                title="自动查询各景点当天天气（支持未来 16 天预报及近 90 天历史），点击手动刷新"
              >
                <Cloud className={`h-3 w-3 ${weatherLoading ? 'animate-pulse' : ''}`} />
                <span className="hidden md:inline">{weatherLoading ? '查天气中' : '刷新天气'}</span>
              </button>
              <span className="hidden md:inline text-slate-300">|</span>
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <MapPin className="h-3 w-3 text-[#0E6B74]" />
                {summaryStats.totalDays} 天 · {summaryStats.totalSpots} 景点
              </span>
              {summaryStats.totalDistanceKm > 0 && (
                <span className="hidden sm:inline-flex items-center gap-1 font-medium text-[#0E6B74]">
                  <Navigation className="h-3 w-3" />
                  全程约 {summaryStats.totalDistanceKm} km · {formatDuration(summaryStats.totalDurationMin)}
                </span>
              )}
              <span
                className={`hidden xl:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                  syncState === 'error'
                    ? 'bg-rose-50 text-rose-600'
                    : syncState === 'saving' || syncState === 'loading'
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-emerald-50 text-emerald-700'
                }`}
                title="行程数据实时保存在服务端 server/data/roadbook.json"
              >
                {syncState === 'error' ? (
                  <>
                    <CloudOff className="h-3 w-3" />
                    服务端未连接
                  </>
                ) : syncState === 'saving' || syncState === 'loading' ? (
                  <>
                    <Cloud className="h-3 w-3 animate-pulse" />
                    正在同步...
                  </>
                ) : (
                  <>
                    <Cloud className="h-3 w-3" />
                    已存服务端
                  </>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Right Toolbar Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setConfigModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition border ${
              amapStatus.configured
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                : 'bg-[#FAF8F4] text-slate-700 border-slate-200 hover:bg-teal-50 hover:text-[#0E6B74]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {amapStatus.configured ? '高德 Key 已配置' : '高德地图配置'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
            title="导出路书 JSON"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">导出</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
            title="导入路书 JSON"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden md:inline">导入</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportJson}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex items-center gap-1 rounded-xl border border-rose-200/80 bg-rose-50/70 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition"
            title="一键清除所有预置天数、景点、三餐与住宿，从空白开始规划"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">一键清空</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefault}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-teal-50 hover:text-[#0E6B74] hover:border-teal-200 transition"
            title="恢复默认海南 7 日环岛路书模板"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">默认模板</span>
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher (< lg) */}
      <div className="flex shrink-0 border-b border-slate-200 bg-white p-1.5 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('itinerary')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
            mobileTab === 'itinerary'
              ? 'bg-[#0E6B74] text-white shadow-xs'
              : 'text-slate-600'
          }`}
        >
          <ListChecks className="h-4 w-4" />
          行程路书 ({roadbook.days.length}天)
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('map')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
            mobileTab === 'map'
              ? 'bg-[#0E6B74] text-white shadow-xs'
              : 'text-slate-600'
          }`}
        >
          <MapIcon className="h-4 w-4" />
          高德轨迹地图
        </button>
      </div>

      {/* Main Split Body: Left Itinerary Panel + Right Map Panel */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Pane: Itinerary Roadbook */}
        <aside
          className={`flex h-full w-full flex-col border-r border-slate-200/90 bg-[#FAF8F4] lg:w-[480px] xl:w-[520px] shrink-0 ${
            mobileTab === 'itinerary' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Multi-Route Plan Switcher Bar */}
          <PlanSwitcherBar
            plans={workspace.plans}
            activePlanId={activePlan.id}
            onSelectPlan={handleSelectPlan}
            onOpenManager={() => setPlanModalOpen(true)}
          />

          {/* Sticky Day Filter Strip inside Itinerary */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-[#FAF8F4]/95 px-3.5 py-2.5">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedDayId('all')}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  selectedDayId === 'all'
                    ? 'bg-[#172326] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                全部
              </button>
              {roadbook.days.map((d, idx) => {
                const active = selectedDayId === d.id;
                const isDraggingPill = draggedDayId === d.id;
                return (
                  <button
                    key={d.id}
                    ref={registerDayPillNode(d.id)}
                    type="button"
                    data-day-pill-id={d.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('application/x-hainan-day', d.id);
                      e.dataTransfer.setData('text/plain', `Day ${idx + 1}`);
                      handleDragDayStart(d.id);
                    }}
                    onDragOver={(e) => {
                      if (
                        !draggedDayId &&
                        !Array.from(e.dataTransfer.types).includes('application/x-hainan-day')
                      ) {
                        return;
                      }
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';

                      if (draggedDayId && draggedDayId !== d.id) {
                        const fromIdx = roadbook.days.findIndex((item) => item.id === draggedDayId);
                        const rect = e.currentTarget.getBoundingClientRect();
                        const midX = rect.left + rect.width * 0.5;
                        const crossed =
                          (fromIdx < idx && e.clientX >= midX - 4) ||
                          (fromIdx > idx && e.clientX <= midX + 4);
                        if (crossed) {
                          handleReorderDay(draggedDayId, d.id, true);
                        }
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const fromId =
                        e.dataTransfer.getData('application/x-hainan-day') || draggedDayId;
                      if (fromId && fromId !== d.id) {
                        handleReorderDay(fromId, d.id, false);
                      }
                      handleDragDayStart(null);
                    }}
                    onDragEnd={() => {
                      handleDragDayStart(null);
                    }}
                    onClick={() => setSelectedDayId(active ? 'all' : d.id)}
                    title="点击聚焦当天 · 按住可实时拖动交换整天顺序"
                    className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold border cursor-grab active:cursor-grabbing ${
                      isDraggingPill
                        ? 'opacity-70 border-dashed border-[#E86A33] bg-orange-50 text-[#E86A33] ring-2 ring-[#E86A33]/30'
                        : active
                          ? 'border-transparent text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                    style={active && !isDraggingPill ? { backgroundColor: d.color } : undefined}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: active && !isDraggingPill ? '#fff' : d.color,
                      }}
                    />
                    D{idx + 1}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleAddDay}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E86A33] px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs hover:bg-[#D55A24] transition"
            >
              <Plus className="h-3 w-3" />
              加一天
            </button>
          </div>

          {/* Scrollable Day Cards */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {roadbook.days.map((day, idx) => (
              <div key={day.id} ref={registerDayCardNode(day.id)}>
                <DayCard
                  day={day}
                  dayIndex={idx}
                  startDate={roadbook.startDate}
                  isSelected={selectedDayId === day.id}
                  canDelete={roadbook.days.length > 1}
                  hasNextDay={idx < roadbook.days.length - 1}
                  previousDayHotel={idx > 0 ? roadbook.days[idx - 1].hotel : undefined}
                  metrics={routeMetrics[day.id]}
                  weatherMap={weatherMap}
                  focusedMarkerId={focusedMarkerId}
                  activePickRequest={pickRequest}
                  draggedSpot={draggedSpot}
                  onDragSpotStart={handleDragSpotStart}
                  onReorderSpot={handleReorderSpot}
                  draggedDayId={draggedDayId}
                  draggedDayIndex={
                    draggedDayId ? roadbook.days.findIndex((item) => item.id === draggedDayId) : -1
                  }
                  onDragDayStart={handleDragDayStart}
                  onReorderDay={handleReorderDay}
                  pickedSpotDraft={pickedSpotDraft}
                  onConsumePickedSpotDraft={() => setPickedSpotDraft(null)}
                  onSelectDay={(id) =>
                    setSelectedDayId((prev) => (prev === id ? 'all' : id))
                  }
                  onFocusMarker={(markerId) => {
                    setFocusedMarkerId(markerId);
                    setMobileTab('map');
                  }}
                  onUpdateDayMeta={handleUpdateDayMeta}
                  onDeleteDay={handleDeleteDay}
                  onAddSpot={handleAddSpot}
                  onUpdateSpot={handleUpdateSpot}
                  onDeleteSpot={handleDeleteSpot}
                  onReverseSpots={handleReverseSpots}
                  onUpdateMeal={handleUpdateMeal}
                  onClearMeal={handleClearMeal}
                  onUpdateHotel={handleUpdateHotel}
                  onClearHotel={handleClearHotel}
                  onStartMapPick={handleStartMapPick}
                />
              </div>
            ))}

            {/* Bottom Add Day CTA */}
            <button
              type="button"
              onClick={handleAddDay}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300/90 bg-white/70 py-4 text-sm font-semibold text-slate-600 hover:border-[#0E6B74] hover:bg-teal-50/40 hover:text-[#0E6B74] transition"
            >
              <Plus className="h-4 w-4" />
              新增一天自驾行程（Day {roadbook.days.length + 1}）
            </button>

            <div ref={itineraryEndRef} className="h-4" />
          </div>
        </aside>

        {/* Right Pane: Interactive AMap / Preview Map */}
        <section
          className={`relative h-full flex-1 ${
            mobileTab === 'map' ? 'block' : 'hidden lg:block'
          }`}
        >
          <MapPanel
            activePlanId={activePlan.id}
            days={roadbook.days}
            selectedDayId={selectedDayId}
            onSelectDay={setSelectedDayId}
            focusedMarkerId={focusedMarkerId}
            onFocusMarker={setFocusedMarkerId}
            amapStatusInfo={amapStatus}
            onOpenAmapConfig={() => setConfigModalOpen(true)}
            pickRequest={pickRequest}
            onCancelPick={() => setPickRequest(null)}
            onMapPicked={handleMapPicked}
            onQuickAddPlace={handleQuickAddPlaceFromMap}
            onMetricsUpdate={setRouteMetrics}
          />
        </section>
      </main>

      {/* Multi-Plan Manager & Comparison Modal */}
      <PlanManagerModal
        open={planModalOpen}
        plans={workspace.plans}
        activePlanId={activePlan.id}
        onClose={() => setPlanModalOpen(false)}
        onSelectPlan={handleSelectPlan}
        onCreatePlan={handleCreatePlan}
        onDuplicatePlan={handleDuplicatePlan}
        onRenamePlan={handleRenamePlan}
        onDeletePlan={handleDeletePlan}
      />

      {/* AMap Key Configuration Modal (server-side storage, never shows secrets) */}
      <AmapConfigModal
        open={configModalOpen}
        status={amapStatus}
        onClose={() => setConfigModalOpen(false)}
        onSave={async (payload: AmapConfigInput) => {
          const updated = await saveAmapConfigToServer(payload);
          setAmapStatus(updated);
          showToast(
            updated.configured
              ? '高德密钥已保存至服务端（前端隐藏），正在加载高德地图...'
              : '配置已更新',
          );
        }}
        onClear={async () => {
          const updated = await clearAmapConfigOnServer();
          setAmapStatus(updated);
          showToast('已清除服务端高德密钥，已切换回预览底图模式');
        }}
      />

      {/* Toast Notification with Optional Undo */}
      {toast && (
        <div className="fixed bottom-5 left-4 z-[2500] max-w-sm animate-fade-in">
          <div className="flex items-center gap-3 rounded-xl bg-[#172326] px-4 py-2.5 text-xs font-medium text-white shadow-xl">
            <span>{toast.message}</span>
            {toast.undoSnapshot && (
              <button
                type="button"
                onClick={() => {
                  setWorkspace(toast.undoSnapshot!);
                  setToast(null);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-white/25 transition"
              >
                <Undo2 className="h-3 w-3" />
                撤销
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
