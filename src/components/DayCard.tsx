import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BedDouble,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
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
import { addDaysToDateStr, formatDuration, generateId } from '../utils/geo';
import { PlaceSearchInput } from './PlaceSearchInput';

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

interface DayCardProps {
  day: DayPlan;
  dayIndex: number;
  startDate: string;
  isSelected: boolean;
  canDelete: boolean;
  metrics?: DayRouteMetrics;
  focusedMarkerId: string | null;
  activePickRequest: MapPickRequest | null;
  pickedSpotDraft: { dayId: string; name: string; city: string; address: string; lng: number; lat: number } | null;
  onConsumePickedSpotDraft: () => void;
  onSelectDay: (dayId: string) => void;
  onFocusMarker: (markerId: string) => void;
  onUpdateDayMeta: (dayId: string, patch: Partial<Pick<DayPlan, 'title' | 'region' | 'summary'>>) => void;
  onDeleteDay: (dayId: string) => void;
  onAddSpot: (dayId: string, spot: SpotItem) => void;
  onUpdateSpot: (dayId: string, spotId: string, patch: Partial<SpotItem>) => void;
  onDeleteSpot: (dayId: string, spotId: string) => void;
  onMoveSpot: (dayId: string, spotId: string, direction: 'up' | 'down') => void;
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
  metrics,
  focusedMarkerId,
  activePickRequest,
  pickedSpotDraft,
  onConsumePickedSpotDraft,
  onSelectDay,
  onFocusMarker,
  onUpdateDayMeta,
  onDeleteDay,
  onAddSpot,
  onUpdateSpot,
  onDeleteSpot,
  onMoveSpot,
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

  const dateText = addDaysToDateStr(startDate, dayIndex);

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
      className={`rounded-2xl border bg-white shadow-xs transition-all ${
        isSelected
          ? 'border-[#0E6B74]/60 ring-2 ring-[#0E6B74]/12 shadow-md'
          : 'border-slate-200/85 hover:border-slate-300'
      }`}
    >
      {/* Day Header */}
      <div className="flex items-start gap-3 p-4 pb-3">
        <button
          type="button"
          onClick={() => onSelectDay(day.id)}
          className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl text-white shadow-xs transition hover:scale-105"
          style={{ backgroundColor: day.color }}
          title="点击在地图上聚焦当天路线"
        >
          <span className="text-[10px] font-medium leading-none opacity-85">DAY</span>
          <span className="text-base font-bold leading-tight">{dayIndex + 1}</span>
        </button>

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
              </div>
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

            {/* Spot Timeline List */}
            {day.spots.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-5 text-center text-xs text-slate-400">
                当天暂无景点，点击上方「添加景点」从海南精选库或地图选点添加
              </div>
            ) : (
              <div className="space-y-2">
                {day.spots.map((spot, spotIdx) => {
                  const isFocused = focusedMarkerId === spot.id;
                  const isEditing = editingSpotId === spot.id;

                  return (
                    <div
                      key={spot.id}
                      onClick={() => onFocusMarker(spot.id)}
                      className={`group cursor-pointer rounded-xl border p-2.5 transition ${
                        isFocused
                          ? 'border-[#0E6B74] bg-teal-50/60 shadow-xs'
                          : 'border-slate-200/80 bg-white hover:border-teal-300 hover:bg-[#FAFDFD]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div
                          className="mt-0.5 flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white shadow-xs"
                          style={{ backgroundColor: day.color }}
                        >
                          {spotIdx + 1}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-slate-800">{spot.name}</span>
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
                            disabled={spotIdx === 0}
                            onClick={() => onMoveSpot(day.id, spot.id, 'up')}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                            title="上移顺序"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={spotIdx === day.spots.length - 1}
                            onClick={() => onMoveSpot(day.id, spot.id, 'down')}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                            title="下移顺序"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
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
