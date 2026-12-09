import React, { useMemo, useState } from 'react';
import {
  BedDouble,
  Check,
  Compass,
  Copy,
  FilePlus2,
  FolderKanban,
  MapPin,
  Navigation,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { RoutePlan } from '../types/roadbook';
import {
  estimateDrivingMinutes,
  estimateRoadDistanceKm,
  formatDuration,
  getDayRouteWaypoints,
} from '../utils/geo';

export type NewPlanTemplate = 'duplicate-current' | 'blank' | 'classic-7d' | 'east-5d';

interface PlanManagerModalProps {
  open: boolean;
  plans: RoutePlan[];
  activePlanId: string;
  onClose: () => void;
  onSelectPlan: (planId: string) => void;
  onCreatePlan: (template: NewPlanTemplate, customName?: string) => void;
  onDuplicatePlan: (planId: string) => void;
  onRenamePlan: (planId: string, newName: string) => void;
  onDeletePlan: (planId: string) => void;
}

function computePlanStats(plan: RoutePlan) {
  const days = plan.roadbook.days;
  let spots = 0;
  let hotels = 0;
  let distanceKm = 0;

  days.forEach((d, idx) => {
    spots += d.spots.length;
    if (d.hotel.name.trim()) hotels += 1;
    const waypoints = getDayRouteWaypoints(days, idx);
    distanceKm += estimateRoadDistanceKm(waypoints);
  });

  return {
    dayCount: days.length,
    spots,
    hotels,
    distanceKm,
    durationMin: estimateDrivingMinutes(distanceKm),
  };
}

export const PlanManagerModal: React.FC<PlanManagerModalProps> = ({
  open,
  plans,
  activePlanId,
  onClose,
  onSelectPlan,
  onCreatePlan,
  onDuplicatePlan,
  onRenamePlan,
  onDeletePlan,
}) => {
  const [newPlanName, setNewPlanName] = useState('');
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const planStatsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computePlanStats>>();
    for (const p of plans) {
      map.set(p.id, computePlanStats(p));
    }
    return map;
  }, [plans]);

  if (!open) return null;

  const handleQuickCreate = (template: NewPlanTemplate) => {
    onCreatePlan(template, newPlanName.trim() || undefined);
    setNewPlanName('');
  };

  const startRename = (plan: RoutePlan) => {
    setEditingPlanId(plan.id);
    setEditingName(plan.name);
  };

  const commitRename = (planId: string) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      onRenamePlan(planId, trimmed);
    }
    setEditingPlanId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="多路线方案管理与对比"
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-[#FAF8F4] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0E6B74] text-white">
              <FolderKanban className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">多路线方案管理与对比</h3>
              <p className="text-[11px] text-slate-500">
                可创建多个海南自驾备选方案横向对比天数与里程，一键切换实时同步地图
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Create New Plan Section */}
          <div className="rounded-2xl border border-teal-200/70 bg-[#F4F9F9] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0E6B74]">新建路线方案</span>
              <input
                type="text"
                value={newPlanName}
                onChange={(e) => setNewPlanName(e.target.value)}
                placeholder="可选：自定义新方案名称（如 亲子休闲版）"
                className="w-full sm:w-72 rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0E6B74] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleQuickCreate('duplicate-current')}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-[#0E6B74] hover:bg-teal-50/40 transition"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0E6B74]">
                  <Copy className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800">复制当前方案</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    基于正在编辑的行程创建副本，方便微调对比
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickCreate('blank')}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-[#0E6B74] hover:bg-teal-50/40 transition"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                  <FilePlus2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800">空白自定义方案</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    从空白 Day 1 起步，完全自由添加路线
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickCreate('east-5d')}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-[#0E6B74] hover:bg-teal-50/40 transition"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800">模板：东线 5 日精华慢游</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    海口 → 文昌 → 琼海 → 万宁 → 陵水 → 三亚
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleQuickCreate('classic-7d')}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-[#0E6B74] hover:bg-teal-50/40 transition"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-[#E86A33]">
                  <Compass className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800">模板：7 日环岛经典路线</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    海口 → 西线 → 三亚 → 东线 → 返回海口
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Existing Plans List & Comparison */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-700">
                已有路线方案（共 {plans.length} 个 · 全部自动保存至服务端）
              </h4>
            </div>

            <div className="space-y-2.5">
              {plans.map((plan) => {
                const isActive = plan.id === activePlanId;
                const stats = planStatsMap.get(plan.id)!;
                const isEditing = editingPlanId === plan.id;

                return (
                  <div
                    key={plan.id}
                    data-plan-card-id={plan.id}
                    className={`rounded-xl border p-3.5 transition ${
                      isActive
                        ? 'border-[#0E6B74] bg-teal-50/45 ring-2 ring-[#0E6B74]/12'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {isEditing ? (
                          <div className="flex flex-1 items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename(plan.id);
                                if (e.key === 'Escape') setEditingPlanId(null);
                              }}
                              className="w-full max-w-xs rounded-lg border border-[#0E6B74] bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => commitRename(plan.id)}
                              className="rounded-lg bg-[#0E6B74] p-1.5 text-white hover:bg-[#0B565D]"
                              title="确认重命名"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="truncate text-sm font-bold text-slate-900">
                              {plan.name}
                            </span>
                            {isActive && (
                              <span className="shrink-0 rounded-full bg-[#0E6B74] px-2 py-0.5 text-[10px] font-bold text-white">
                                当前方案
                              </span>
                            )}
                            {plan.tag && (
                              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                {plan.tag}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      {/* Plan Actions */}
                      <div className="flex shrink-0 items-center gap-1">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectPlan(plan.id);
                              onClose();
                            }}
                            className="rounded-lg bg-[#0E6B74] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0B565D] transition"
                          >
                            切换查看
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startRename(plan)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                          title="重命名方案"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicatePlan(plan.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-teal-50 hover:text-[#0E6B74] transition"
                          title="复制此方案"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {plans.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeletePlan(plan.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                            title="删除此方案"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Comparison Stats Row */}
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
                      <span className="font-semibold text-slate-800">{stats.dayCount} 天</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-[#0E6B74]" />
                        {stats.spots} 个景点
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <BedDouble className="h-3 w-3 text-indigo-600" />
                        {stats.hotels} 晚酒店
                      </span>
                      {stats.distanceKm > 0 && (
                        <span className="inline-flex items-center gap-1 font-medium text-[#0E6B74]">
                          <Navigation className="h-3 w-3" />
                          约 {stats.distanceKm} km · {formatDuration(stats.durationMin)}
                        </span>
                      )}
                      {plan.roadbook.startDate && (
                        <span className="text-slate-400">出发 {plan.roadbook.startDate}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50/70 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#172326] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
