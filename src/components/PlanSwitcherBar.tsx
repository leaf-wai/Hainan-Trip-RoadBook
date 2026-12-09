import React from 'react';
import { FolderKanban, Plus, Route } from 'lucide-react';
import { RoutePlan } from '../types/roadbook';

interface PlanSwitcherBarProps {
  plans: RoutePlan[];
  activePlanId: string;
  onSelectPlan: (planId: string) => void;
  onOpenManager: () => void;
}

export const PlanSwitcherBar: React.FC<PlanSwitcherBarProps> = ({
  plans,
  activePlanId,
  onSelectPlan,
  onOpenManager,
}) => {
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-3.5 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-slate-500 pr-0.5">
          <Route className="h-3.5 w-3.5 text-[#0E6B74]" />
          方案
        </span>
        {plans.map((plan) => {
          const isActive = plan.id === activePlanId;
          return (
            <button
              key={plan.id}
              type="button"
              data-plan-tab-id={plan.id}
              onClick={() => onSelectPlan(plan.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition border max-w-[175px] ${
                isActive
                  ? 'border-[#0E6B74] bg-teal-50/90 text-[#0E6B74] shadow-2xs'
                  : 'border-slate-200/90 bg-[#FAF8F4] text-slate-600 hover:bg-slate-100 hover:text-slate-800'
              }`}
              title={`${plan.name}（${plan.roadbook.days.length} 天）`}
            >
              <span className="truncate">{plan.name}</span>
              <span
                className={`shrink-0 rounded px-1 py-0.2 text-[10px] font-bold ${
                  isActive ? 'bg-[#0E6B74] text-white' : 'bg-slate-200/80 text-slate-600'
                }`}
              >
                {plan.roadbook.days.length}天
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenManager}
          className="inline-flex items-center gap-1 rounded-lg border border-[#0E6B74]/30 bg-teal-50/70 px-2 py-1 text-[11px] font-semibold text-[#0E6B74] hover:bg-teal-100/80 transition"
          title="新建、复制、重命名或对比多个路线方案"
        >
          {plans.length > 1 ? (
            <>
              <FolderKanban className="h-3.5 w-3.5" />
              <span>管理 ({plans.length})</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              <span>新方案</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
