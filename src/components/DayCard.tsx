import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BedDouble,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Flag,
  GripVertical,
  MapPin,
  Navigation,
  Plus,
  Trash2,
  Utensils,
  X,
  Coffee,
  Sun,
  Moon,
} from 'lucide-react';
import {
  DayPlan,
  DayRouteMetrics,
  HotelItem,
  MapPickRequest,
  MealItem,
  MealType,
  PoiSuggestion,
  SpotItem,
} from '../types/roadbook';
import { addDaysToDateStr, addDaysToIsoDateStr, formatDuration, generateId } from '../utils/geo';
import { PlaceSearchInput } from './PlaceSearchInput';
import { useFlipList } from '../hooks/useFlipList';
import { WeatherLookupResult, getWeatherCacheKey } from '../services/weatherService';
import { WeatherBadge } from './WeatherBadge';

export interface PendingSpotDraft {
  name: string;
  city: string;
  address: string;
  tag: string;
  timeSlot: string;
  notes: string;
  lng: string;
  lat: string;
}

export interface DraggedSpotRef {
  dayId: string;
  spotId: string;
}

interface DayCardProps {
  day: DayPlan;
  dayIndex: number;
  startDate: string;
  isSelected: boolean;
  canDelete: boolean;
  hasNextDay: boolean;
  previousDayHotel?: HotelItem;
  metrics?: DayRouteMetrics;
  weatherMap?: Record<string, WeatherLookupResult>;
  focusedMarkerId: string | null;
  activePickRequest: MapPickRequest | null;
  draggedSpot: DraggedSpotRef | null;
  onDragSpotStart: (ref: DraggedSpotRef | null) => void;
  onReorderSpot: (
    fromDayId: string,
    fromSpotId: string,
    toDayId: string,
    toSpotId: string | null,
    live?: boolean,
  ) => void;
  draggedDayId: string | null;
  draggedDayIndex: number;
  onDragDayStart: (dayId: string | null) => void;
  onReorderDay: (fromDayId: string, toDayId: string, live?: boolean) => void;
  pickedSpotDraft: { dayId: string; name: string; city: string; address: string; lng: number; lat: number } | null;
  onConsumePickedSpotDraft: () => void;
  onSelectDay: (dayId: string) => void;
  onFocusMarker: (markerId: string) => void;
  onUpdateDayMeta: (dayId: string, patch: Partial<Pick<DayPlan, 'title' | 'region' | 'summary'>>) => void;
  onDeleteDay: (dayId: string) => void;
  onAddSpot: (dayId: string, spot: SpotItem) => void;
  onUpdateSpot: (dayId: string, spotId: string, patch: Partial<SpotItem>) => void;
  onDeleteSpot: (dayId: string, spotId: string) => void;
  onReverseSpots: (dayId: string) => void;
  onUpdateMeal: (dayId: string, mealType: MealType, patch: Partial<MealItem>) => void;
  onClearMeal: (dayId: string, mealType: MealType) => void;
  onUpdateHotel: (dayId: string, patch: Partial<HotelItem>) => void;
  onClearHotel: (dayId: string) => void;
  onStartMapPick: (request: MapPickRequest) => void;
}

const EMPTY_DRAFT: PendingSpotDraft = {
  name: '',
  city: '海口',
  address: '',
  tag: '自驾打卡',
  timeSlot: '',
  notes: '',
  lng: '',
  lat: '',
};

const MEAL_CONFIG: Array<{
  key: MealType;
  label: string;
  icon: React.FC<{ className?: string }>;
  accent: string;
  placeholder: string;
}> = [
  {
    key: 'breakfast',
    label: '早餐',
    icon: Coffee,
    accent: 'text-amber-600 bg-amber-50 border-amber-200/80',
    placeholder: '搜索或输入早餐店（如：老爸茶、抱罗粉）',
  },
  {
    key: 'lunch',
    label: '午餐',
    icon: Sun,
    accent: 'text-orange-600 bg-orange-50 border-orange-200/80',
    placeholder: '搜索或输入午餐餐厅（如：糟粕醋、烤乳猪）',
  },
  {
    key: 'dinner',
    label: '晚餐',
    icon: Moon,
    accent: 'text-rose-600 bg-rose-50 border-rose-200/80',
    placeholder: '搜索或输入晚餐餐厅（如：椰子鸡、海鲜排档）',
  },
];

export const DayCard: React.FC<DayCardProps> = ({
  day,
  dayIndex,
  startDate,
  isSelected,
  canDelete,
  hasNextDay,
  previousDayHotel,
  metrics,
  weatherMap,
  focusedMarkerId,
  activePickRequest,
  draggedSpot,
  onDragSpotStart,
  onReorderSpot,
  draggedDayId,
  draggedDayIndex,
  onDragDayStart,
  onReorderDay,
  pickedSpotDraft,
  onConsumePickedSpotDraft,
  onSelectDay,
  onFocusMarker,
  onUpdateDayMeta,
  onDeleteDay,
  onAddSpot,
  onUpdateSpot,
  onDeleteSpot,
  onReverseSpots,
  onUpdateMeal,
  onClearMeal,
  onUpdateHotel,
  onClearHotel,
  onStartMapPick,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [addingSpot, setAddingSpot] = useState(false);
  const [spotDraft, setSpotDraft] = useState<PendingSpotDraft>(EMPTY_DRAFT);
  const [editingSpotId, setEditingSpotId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [dragOverEmpty, setDragOverEmpty] = useState(false);

  const spotIds = useMemo(() => day.spots.map((s) => s.id), [day.spots]);
  const registerSpotNode = useFlipList(spotIds, 'y', 200);

  const isDraggingThisDay = draggedDayId === day.id;

  const isDayDragEvent = (e: React.DragEvent): boolean =>
    Boolean(draggedDayId) || Array.from(e.dataTransfer.types).includes('application/x-hainan-day');

  const extractDraggedDayId = (e: React.DragEvent): string | null => {
    try {
      const fromData = e.dataTransfer.getData('application/x-hainan-day');
      if (fromData) return fromData;
    } catch {
      // ignore
    }
    return draggedDayId;
  };

  const hasStartHotel = Boolean(
    previousDayHotel &&
      previousDayHotel.name.trim() &&
      typeof previousDayHotel.lng === 'number' &&
      typeof previousDayHotel.lat === 'number',
  );

  const hasEndHotel = Boolean(
    day.hotel.name.trim() &&
      typeof day.hotel.lng === 'number' &&
      typeof day.hotel.lat === 'number',
  );

  const extractDragPayload = (e: React.DragEvent): DraggedSpotRef | null => {
    try {
      const raw = e.dataTransfer.getData('application/x-hainan-spot');
      if (raw) {
        const parsed = JSON.parse(raw) as DraggedSpotRef;
        if (parsed?.dayId && parsed?.spotId) return parsed;
      }
    } catch {
      // ignore
    }
    return draggedSpot;
  };

  const dateText = addDaysToDateStr(startDate, dayIndex);
  const isoDate = addDaysToIsoDateStr(startDate, dayIndex);

  // When user picked a location on the map for a new spot in this day, auto-fill the form
  useEffect(() => {
    if (pickedSpotDraft && pickedSpotDraft.dayId === day.id) {
      setAddingSpot(true);
      setExpanded(true);
      setSpotDraft((prev) => ({
        ...prev,
        name: prev.name.trim() ? prev.name : pickedSpotDraft.name,
        city: pickedSpotDraft.city,
        address: pickedSpotDraft.address,
        lng: String(pickedSpotDraft.lng),
        lat: String(pickedSpotDraft.lat),
      }));
      setFormError('');
      onConsumePickedSpotDraft();
    }
  }, [pickedSpotDraft, day.id, onConsumePickedSpotDraft]);

  const handleSelectSpotPoi = (poi: PoiSuggestion) => {
    setSpotDraft((prev) => ({
      ...prev,
      name: poi.name,
      city: poi.city,
      address: poi.address,
      tag: poi.tag || prev.tag,
      lng: String(poi.lng),
      lat: String(poi.lat),
    }));
    setFormError('');
  };

  const handleSubmitNewSpot = (e: React.FormEvent) => {
    e.preventDefault();
    const name = spotDraft.name.trim();
    const lng = parseFloat(spotDraft.lng);
    const lat = parseFloat(spotDraft.lat);

    if (!name) {
      setFormError('请输入景点名称');
      return;
    }
    if (Number.isNaN(lng) || Number.isNaN(lat)) {
      setFormError('请从下拉列表选择景点，或点击「地图选点」确定坐标，以便实时显示在地图上');
      return;
    }

    const newSpot: SpotItem = {
      id: generateId('spot'),
      name,
      city: spotDraft.city.trim() || '海南',
      address: spotDraft.address.trim(),
      tag: spotDraft.tag.trim() || '自驾打卡',
      timeSlot: spotDraft.timeSlot.trim(),
      notes: spotDraft.notes.trim(),
      lng,
      lat,
    };

    onAddSpot(day.id, newSpot);
    setSpotDraft(EMPTY_DRAFT);
    setAddingSpot(false);
    setFormError('');
  };

  return (
    <section
      data-day-id={day.id}
      onDragOver={(e) => {
        if (!isDayDragEvent(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (draggedDayId && draggedDayId !== day.id && draggedDayIndex !== -1) {
          const rect = e.currentTarget.getBoundingClientRect();
          const midY = rect.top + rect.height * 0.5;
          const crossed =
            (draggedDayIndex < dayIndex && e.clientY >= midY - 12) ||
            (draggedDayIndex > dayIndex && e.clientY <= midY + 12);
          if (crossed) {
            onReorderDay(draggedDayId, day.id, true);
          }
        }
      }}
      onDrop={(e) => {
        if (!isDayDragEvent(e)) return;
        e.preventDefault();
        const fromId = extractDraggedDayId(e);
        if (fromId && fromId !== day.id) {
          onReorderDay(fromId, day.id, false);
        }
        onDragDayStart(null);
      }}
      className={`rounded-2xl border bg-white shadow-xs transition-colors ${
        isDraggingThisDay
          ? 'border-2 border-dashed border-[#E86A33] bg-orange-50/35 shadow-md ring-2 ring-[#E86A33]/20'
          : isSelected
            ? 'border-[#0E6B74]/60 ring-2 ring-[#0E6B74]/12 shadow-md'
            : 'border-slate-200/85 hover:border-slate-300'
      }`}
    >
      {/* Day Header */}
      <div className="flex items-start gap-2.5 p-4 pb-3">
        <div
          data-day-drag-handle={day.id}
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('application/x-hainan-day', day.id);
            e.dataTransfer.setData('text/plain', `Day ${dayIndex + 1}: ${day.title}`);
            onDragDayStart(day.id);
          }}
          onDragEnd={() => {
            onDragDayStart(null);
          }}
          className="flex shrink-0 items-center gap-1 cursor-grab active:cursor-grabbing group/daydrag"
          title="按住实时拖动整天行程交换顺序"
        >
          <GripVertical className="h-4 w-4 text-slate-300 group-hover/daydrag:text-[#E86A33] transition" />
          <button
            type="button"
            onClick={() => onSelectDay(day.id)}
            className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl text-white shadow-xs transition hover:scale-105"
            style={{ backgroundColor: day.color }}
            title="点击聚焦当天路线 · 按住可拖动交换整天顺序"
          >
            <span className="text-[10px] font-medium leading-none opacity-85">DAY</span>
            <span className="text-base font-bold leading-tight">{dayIndex + 1}</span>
          </button>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={day.title}
              onChange={(e) => onUpdateDayMeta(day.id, { title: e.target.value })}
              className="w-full truncate rounded-md bg-transparent px-1 -ml-1 text-[15px] font-bold text-[#172326] hover:bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E6B74]/20"
              placeholder={`第 ${dayIndex + 1} 天行程标题`}
            />
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
            {dateText && <span className="font-medium text-slate-600">{dateText}</span>}
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3 text-[#0E6B74]" />
              {day.spots.length} 个景点
            </span>
            {metrics && metrics.distanceKm > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-[#0E6B74]">
                <Navigation className="h-2.5 w-2.5" />
                {metrics.isRealDriving ? '' : '约 '}
                {metrics.distanceKm} km · {formatDuration(metrics.durationMin)}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canDelete && (
            <button
              type="button"
              onClick={() => onDeleteDay(day.id)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
              title="删除这一天"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 transition"
            title={expanded ? '折叠当天详情' : '展开当天详情'}
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-4 border-t border-slate-100 px-4 pb-4 pt-3">
          {/* Day Summary Input */}
          <input
            type="text"
            value={day.summary || ''}
            onChange={(e) => onUpdateDayMeta(day.id, { summary: e.target.value })}
            placeholder="添加当天自驾贴士或路线概要..."
            className="w-full rounded-lg bg-[#FAF8F4] px-3 py-1.5 text-xs text-slate-600 placeholder:text-slate-400 border border-transparent focus:border-slate-200 focus:bg-white focus:outline-none transition"
          />

          {/* Section 1: Scenic Spots / Attractions */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-700">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: day.color }}
                />
                行程景点与途经点
                <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                  拖动交换顺序
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {day.spots.length >= 2 && (
                  <button
                    type="button"
                    data-reverse-spots={day.id}
                    onClick={() => onReverseSpots(day.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0E6B74]/40 hover:bg-teal-50/70 hover:text-[#0E6B74] transition"
                    title="将当天景点顺序一键首尾倒序并实时更新地图"
                  >
                    <ArrowUpDown className="h-3 w-3" />
                    一键倒序
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAddingSpot((v) => !v);
                    setFormError('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-[#0E6B74] hover:bg-teal-100 transition"
                >
                  {addingSpot ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {addingSpot ? '收起' : '添加景点'}
                </button>
              </div>
            </div>

            {/* Inline Add Spot Panel */}
            {addingSpot && (
              <form
                onSubmit={handleSubmitNewSpot}
                className="mb-3 rounded-xl border border-[#0E6B74]/25 bg-[#F4F9F9] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0E6B74]">新增景点（实时同步到地图）</span>
                  <button
                    type="button"
                    onClick={() =>
                      onStartMapPick({
                        dayId: day.id,
                        targetType: 'new-spot',
                        label: `Day ${dayIndex + 1} 新景点`,
                      })
                    }
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                      activePickRequest?.dayId === day.id && activePickRequest.targetType === 'new-spot'
                        ? 'bg-[#E86A33] text-white'
                        : 'bg-white text-[#0E6B74] border border-[#0E6B74]/30 hover:bg-teal-50'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    在地图上选点
                  </button>
                </div>

                <PlaceSearchInput
                  value={spotDraft.name}
                  onChange={(val) => setSpotDraft((p) => ({ ...p, name: val }))}
                  onSelectPoi={handleSelectSpotPoi}
                  preferredCategory="attraction"
                  placeholder="搜索任意地点（景点、机场、港口、夜市、咖啡馆、商场...）"
                />

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={spotDraft.timeSlot}
                    onChange={(e) => setSpotDraft((p) => ({ ...p, timeSlot: e.target.value }))}
                    placeholder="游玩时间（如 14:00 - 16:00）"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#0E6B74] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={spotDraft.city}
                    onChange={(e) => setSpotDraft((p) => ({ ...p, city: e.target.value }))}
                    placeholder="所在市县（如 三亚）"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#0E6B74] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={spotDraft.lng}
                    onChange={(e) => setSpotDraft((p) => ({ ...p, lng: e.target.value }))}
                    placeholder="经度 Lng（选点自动填）"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono focus:border-[#0E6B74] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={spotDraft.lat}
                    onChange={(e) => setSpotDraft((p) => ({ ...p, lat: e.target.value }))}
                    placeholder="纬度 Lat（选点自动填）"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono focus:border-[#0E6B74] focus:outline-none"
                  />
                </div>

                <input
                  type="text"
                  value={spotDraft.notes}
                  onChange={(e) => setSpotDraft((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="景点攻略 / 停车与拍照贴士（可选）"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#0E6B74] focus:outline-none"
                />

                {formError && <p className="text-[11px] font-medium text-rose-600">{formError}</p>}

                <div className="flex justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAddingSpot(false);
                      setFormError('');
                    }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/70 transition"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0E6B74] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[#0B565D] transition"
                  >
                    添加到当天并更新地图
                  </button>
                </div>
              </form>
            )}

            {/* Previous Day Hotel -> Today's Auto Starting Point */}
            {hasStartHotel && previousDayHotel && (
              <button
                type="button"
                onClick={() => onFocusMarker(previousDayHotel.id)}
                className={`mb-2 flex w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition ${
                  focusedMarkerId === previousDayHotel.id
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-900 shadow-xs'
                    : 'border-emerald-200/80 bg-emerald-50/55 text-emerald-900 hover:bg-emerald-50'
                }`}
                title="点击在地图上定位今日出发酒店"
              >
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  <Flag className="h-2.5 w-2.5" />
                  出发点
                </span>
                <span className="truncate font-semibold">{previousDayHotel.name}</span>
                <span className="ml-auto shrink-0 text-[10.5px] text-emerald-700/85">
                  前晚酒店 · 自动衔接
                </span>
              </button>
            )}

            {/* Spot Timeline List (Live real-time drag-and-drop reorder / swap) */}
            {day.spots.length === 0 ? (
              <div
                onDragOver={(e) => {
                  if (isDayDragEvent(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverEmpty(true);
                  if (draggedSpot && draggedSpot.dayId !== day.id) {
                    onReorderSpot(draggedSpot.dayId, draggedSpot.spotId, day.id, null, true);
                    setDragOverEmpty(false);
                  }
                }}
                onDragLeave={() => setDragOverEmpty(false)}
                onDrop={(e) => {
                  if (isDayDragEvent(e)) return;
                  e.preventDefault();
                  setDragOverEmpty(false);
                  const payload = extractDragPayload(e);
                  if (payload && payload.dayId !== day.id) {
                    onReorderSpot(payload.dayId, payload.spotId, day.id, null, false);
                  }
                  onDragSpotStart(null);
                }}
                className={`rounded-xl border border-dashed py-5 text-center text-xs transition ${
                  dragOverEmpty
                    ? 'border-[#0E6B74] bg-teal-50/70 text-[#0E6B74] font-semibold'
                    : 'border-slate-200 bg-slate-50/70 text-slate-400'
                }`}
              >
                {dragOverEmpty
                  ? '松开鼠标即可将该景点移动到今天'
                  : '当天暂无景点，点击上方「添加景点」或从其他天数拖动景点到此'}
              </div>
            ) : (
              <div className="space-y-2">
                {day.spots.map((spot, spotIdx) => {
                  const isFocused = focusedMarkerId === spot.id;
                  const isEditing = editingSpotId === spot.id;
                  const isDraggingSelf = draggedSpot?.spotId === spot.id;

                  return (
                    <div
                      key={spot.id}
                      ref={registerSpotNode(spot.id)}
                      data-spot-id={spot.id}
                      draggable={!isEditing}
                      onDragStart={(e) => {
                        if (isEditing) {
                          e.preventDefault();
                          return;
                        }
                        e.stopPropagation();
                        const payload: DraggedSpotRef = { dayId: day.id, spotId: spot.id };
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('application/x-hainan-spot', JSON.stringify(payload));
                        e.dataTransfer.setData('text/plain', spot.name);
                        onDragSpotStart(payload);
                      }}
                      onDragOver={(e) => {
                        if (isDayDragEvent(e)) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (!draggedSpot || draggedSpot.spotId === spot.id) return;

                        const fromIdx = day.spots.findIndex((s) => s.id === draggedSpot.spotId);
                        if (fromIdx === -1) {
                          // Cross-day live move immediately on hover
                          onReorderSpot(draggedSpot.dayId, draggedSpot.spotId, day.id, spot.id, true);
                          return;
                        }

                        // Same-day live move with midpoint threshold to prevent height-mismatch jitter
                        const rect = e.currentTarget.getBoundingClientRect();
                        const midY = rect.top + rect.height * 0.5;
                        const crossed =
                          (fromIdx < spotIdx && e.clientY >= midY - 6) ||
                          (fromIdx > spotIdx && e.clientY <= midY + 6);
                        if (crossed) {
                          onReorderSpot(draggedSpot.dayId, draggedSpot.spotId, day.id, spot.id, true);
                        }
                      }}
                      onDrop={(e) => {
                        if (isDayDragEvent(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        const payload = extractDragPayload(e);
                        if (payload && payload.spotId !== spot.id) {
                          onReorderSpot(payload.dayId, payload.spotId, day.id, spot.id, false);
                        }
                        onDragSpotStart(null);
                      }}
                      onDragEnd={() => {
                        setDragOverEmpty(false);
                        onDragSpotStart(null);
                      }}
                      onClick={() => onFocusMarker(spot.id)}
                      className={`group rounded-xl border p-2.5 select-none transition-colors ${
                        isEditing ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
                      } ${
                        isDraggingSelf
                          ? 'border-2 border-dashed border-[#0E6B74] bg-teal-50/75 shadow-sm ring-2 ring-[#0E6B74]/20'
                          : isFocused
                            ? 'border-[#0E6B74] bg-teal-50/60 shadow-xs'
                            : 'border-slate-200/80 bg-white hover:border-teal-300 hover:bg-[#FAFDFD]'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <div
                          className="mt-1 shrink-0 text-slate-300 group-hover:text-[#0E6B74] transition"
                          title="按住拖动交换景点顺序"
                        >
                          <GripVertical className="h-4 w-4" />
                        </div>

                        <div
                          className="mt-0.5 flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white shadow-xs"
                          style={{ backgroundColor: day.color }}
                        >
                          {spotIdx + 1}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-slate-800">{spot.name}</span>
                            {isoDate && weatherMap && (
                              <WeatherBadge
                                spotId={spot.id}
                                spotName={spot.name}
                                weather={weatherMap[getWeatherCacheKey(spot.lat, spot.lng, isoDate)]}
                              />
                            )}
                            {spot.city && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                {spot.city}
                              </span>
                            )}
                            {spot.tag && (
                              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-[#0E6B74]">
                                {spot.tag}
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            {spot.timeSlot && (
                              <span className="inline-flex items-center gap-0.5 text-[#0E6B74] font-medium">
                                <Clock className="h-3 w-3" />
                                {spot.timeSlot}
                              </span>
                            )}
                            {spot.address && <span className="truncate">{spot.address}</span>}
                          </div>

                          {isEditing ? (
                            <div
                              className="mt-2 space-y-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  value={spot.timeSlot || ''}
                                  onChange={(e) =>
                                    onUpdateSpot(day.id, spot.id, { timeSlot: e.target.value })
                                  }
                                  placeholder="时间段"
                                  className="rounded border border-slate-200 px-2 py-1 text-xs focus:border-[#0E6B74] focus:outline-none"
                                />
                                <input
                                  type="text"
                                  value={spot.tag || ''}
                                  onChange={(e) =>
                                    onUpdateSpot(day.id, spot.id, { tag: e.target.value })
                                  }
                                  placeholder="标签"
                                  className="rounded border border-slate-200 px-2 py-1 text-xs focus:border-[#0E6B74] focus:outline-none"
                                />
                              </div>
                              <input
                                type="text"
                                value={spot.notes || ''}
                                onChange={(e) =>
                                  onUpdateSpot(day.id, spot.id, { notes: e.target.value })
                                }
                                placeholder="备注与攻略..."
                                className="w-full rounded border border-slate-200 px-2 py-1 text-xs focus:border-[#0E6B74] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setEditingSpotId(null)}
                                className="rounded bg-[#0E6B74] px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                完成编辑
                              </button>
                            </div>
                          ) : (
                            spot.notes && (
                              <p
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setEditingSpotId(spot.id);
                                }}
                                className="mt-1 text-xs text-slate-600 leading-relaxed"
                                title="双击可编辑备注"
                              >
                                {spot.notes}
                              </p>
                            )
                          )}
                        </div>

                        {/* Spot Quick Actions */}
                        <div
                          className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onDeleteSpot(day.id, spot.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="删除该景点"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Today's Hotel -> Auto Endpoint (& Next Day Start Point) */}
            {hasEndHotel && (
              <button
                type="button"
                onClick={() => onFocusMarker(day.hotel.id)}
                className={`mt-2 flex w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition ${
                  focusedMarkerId === day.hotel.id
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-950 shadow-xs'
                    : 'border-indigo-200/80 bg-indigo-50/55 text-indigo-950 hover:bg-indigo-50'
                }`}
                title="点击在地图上定位当日终点酒店"
              >
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  <BedDouble className="h-2.5 w-2.5" />
                  终点
                </span>
                <span className="truncate font-semibold">{day.hotel.name}</span>
                <span className="ml-auto shrink-0 text-[10.5px] text-indigo-700/85">
                  {hasNextDay ? `当日终点 · Day ${dayIndex + 2} 出发点` : '当日终点酒店'}
                </span>
              </button>
            )}
          </div>

          {/* Section 2: Daily Three Meals (一日三餐) */}
          <div className="rounded-xl border border-amber-200/70 bg-[#FFFBF5] p-3">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-amber-900">
              <Utensils className="h-3.5 w-3.5 text-amber-600" />
              一日三餐安排
              <span className="ml-auto text-[11px] font-normal text-amber-700/80">
                搜索餐厅或地图选点后实时标点
              </span>
            </div>

            <div className="space-y-2.5">
              {MEAL_CONFIG.map(({ key, label, icon: Icon, accent, placeholder }) => {
                const meal = day.meals[key];
                const hasCoords = typeof meal.lng === 'number' && typeof meal.lat === 'number';
                const isPicking =
                  activePickRequest?.dayId === day.id && activePickRequest.targetType === key;

                return (
                  <div
                    key={key}
                    className={`rounded-lg border bg-white p-2 transition ${
                      focusedMarkerId === meal.id
                        ? 'border-amber-500 ring-1 ring-amber-300'
                        : 'border-amber-100'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold ${accent}`}
                      >
                        <Icon className="h-3 w-3" />
                        {label}
                      </span>

                      <PlaceSearchInput
                        value={meal.name}
                        onChange={(val) => onUpdateMeal(day.id, key, { name: val })}
                        onSelectPoi={(poi) =>
                          onUpdateMeal(day.id, key, {
                            name: poi.name,
                            city: poi.city,
                            address: poi.address,
                            lng: poi.lng,
                            lat: poi.lat,
                          })
                        }
                        preferredCategory="food"
                        placeholder={placeholder}
                        compact
                        className="flex-1"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          onStartMapPick({
                            dayId: day.id,
                            targetType: key,
                            label: `Day ${dayIndex + 1} ${label}`,
                          })
                        }
                        className={`shrink-0 rounded-md p-1.5 transition ${
                          isPicking
                            ? 'bg-[#E86A33] text-white'
                            : 'text-slate-400 hover:bg-amber-50 hover:text-amber-700'
                        }`}
                        title={`在地图上为${label}选点`}
                      >
                        <Crosshair className="h-3.5 w-3.5" />
                      </button>

                      {hasCoords && meal.name.trim() && (
                        <button
                          type="button"
                          onClick={() => onFocusMarker(meal.id)}
                          className="shrink-0 rounded-md bg-amber-50 px-1.5 py-1 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 transition"
                          title="在地图上定位该餐厅"
                        >
                          定位
                        </button>
                      )}

                      {(meal.name.trim() || meal.notes?.trim() || hasCoords) && (
                        <button
                          type="button"
                          onClick={() => onClearMeal(day.id, key)}
                          className="shrink-0 rounded-md p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-500 transition"
                          title={`清空${label}并移除地图标点`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      value={meal.notes || ''}
                      onChange={(e) => onUpdateMeal(day.id, key, { notes: e.target.value })}
                      placeholder="推荐菜品 / 人均预算 / 备注..."
                      className="mt-1.5 w-full rounded bg-slate-50/80 px-2 py-1 text-[11px] text-slate-600 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-amber-300"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 3: Hotel Accommodation (住宿酒店) */}
          <div
            className={`rounded-xl border p-3 transition ${
              focusedMarkerId === day.hotel.id
                ? 'border-indigo-400 bg-indigo-50/60 ring-1 ring-indigo-200'
                : 'border-indigo-200/70 bg-[#F7F8FE]'
            }`}
          >
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                <BedDouble className="h-3.5 w-3.5 text-indigo-600" />
                当晚住宿酒店
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onStartMapPick({
                      dayId: day.id,
                      targetType: 'hotel',
                      label: `Day ${dayIndex + 1} 住宿酒店`,
                    })
                  }
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    activePickRequest?.dayId === day.id && activePickRequest.targetType === 'hotel'
                      ? 'bg-[#E86A33] text-white'
                      : 'bg-white text-indigo-700 border border-indigo-200 hover:bg-indigo-50'
                  }`}
                >
                  <Crosshair className="h-3 w-3" />
                  地图选点
                </button>
                {typeof day.hotel.lng === 'number' &&
                  typeof day.hotel.lat === 'number' &&
                  day.hotel.name.trim() && (
                    <button
                      type="button"
                      onClick={() => onFocusMarker(day.hotel.id)}
                      className="rounded-md bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-700 transition"
                    >
                      地图查看
                    </button>
                  )}
                {(day.hotel.name.trim() || day.hotel.lng) && (
                  <button
                    type="button"
                    onClick={() => onClearHotel(day.id)}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-500 transition"
                    title="清空酒店并从地图移除"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <PlaceSearchInput
                value={day.hotel.name}
                onChange={(val) => onUpdateHotel(day.id, { name: val })}
                onSelectPoi={(poi) =>
                  onUpdateHotel(day.id, {
                    name: poi.name,
                    city: poi.city,
                    address: poi.address,
                    lng: poi.lng,
                    lat: poi.lat,
                  })
                }
                preferredCategory="hotel"
                placeholder="搜索海南酒店或民宿名称（选择后实时连入当晚终点轨迹）"
                compact
              />

              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={day.hotel.priceRange || ''}
                  onChange={(e) => onUpdateHotel(day.id, { priceRange: e.target.value })}
                  placeholder="预算如 ¥600/晚"
                  className="rounded-lg border border-indigo-100 bg-white px-2.5 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
                />
                <input
                  type="text"
                  value={day.hotel.notes || ''}
                  onChange={(e) => onUpdateHotel(day.id, { notes: e.target.value })}
                  placeholder="停车/早餐/预订备注..."
                  className="col-span-2 rounded-lg border border-indigo-100 bg-white px-2.5 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
