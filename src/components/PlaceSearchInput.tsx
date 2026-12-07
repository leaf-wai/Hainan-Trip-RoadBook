import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Search, Sparkles } from 'lucide-react';
import { PoiSuggestion } from '../types/roadbook';
import { getLoadedAMap, searchHainanPois } from '../services/amapService';

interface PlaceSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelectPoi: (poi: PoiSuggestion) => void;
  preferredCategory?: 'attraction' | 'food' | 'hotel';
  placeholder?: string;
  className?: string;
  compact?: boolean;
}

export const PlaceSearchInput: React.FC<PlaceSearchInputProps> = ({
  value,
  onChange,
  onSelectPoi,
  preferredCategory,
  placeholder = '搜索海南地点或直接输入名称...',
  className = '',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<PoiSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      const list = await searchHainanPois(value, preferredCategory);
      if (active) {
        setResults(list);
        setLoading(false);
      }
    }, 140);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [value, open, preferredCategory]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search
          className={`pointer-events-none absolute left-2.5 text-slate-400 ${
            compact ? 'h-3.5 w-3.5' : 'h-4 w-4'
          }`}
        />
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          className={`w-full rounded-lg border border-slate-200 bg-white text-slate-800 placeholder:text-slate-400 focus:border-[#0E6B74] focus:outline-none focus:ring-2 focus:ring-[#0E6B74]/15 transition ${
            compact ? 'py-1.5 pl-8 pr-2.5 text-xs' : 'py-2 pl-9 pr-3 text-sm'
          }`}
        />
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          {loading && results.length === 0 ? (
            <div className="px-3 py-3 text-center text-xs text-slate-400">正在搜索地点...</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-500 leading-relaxed">
              {getLoadedAMap()
                ? '高德未搜到该地点，可换关键词或点击右侧「地图选点」定位'
                : '内置库未匹配到该地点。配置右上角「高德地图 Key」后可搜索全国/海南全量任意地点，或直接点右侧「地图选点」定位'}
            </div>
          ) : (
            <>
              {!getLoadedAMap() && (
                <div className="mb-1 rounded-lg bg-amber-50/90 px-2.5 py-1.5 text-[11px] text-amber-800 border border-amber-100">
                  当前为内置 80+ 精选地点库 · 配置高德 Key 后可实时搜索任意机场/商店/小区/街道
                </div>
              )}
              {results.map((poi) => (
                <button
                  key={poi.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelectPoi(poi);
                    setOpen(false);
                  }}
                  className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-teal-50/80 transition"
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0E6B74]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-800">{poi.name}</span>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {poi.city}
                      </span>
                      {poi.source === 'amap' && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-50 px-1 py-0.5 text-[10px] font-medium text-emerald-700">
                          <Sparkles className="h-2.5 w-2.5" />
                          高德
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-slate-500">
                      {poi.tag ? `${poi.tag} · ` : ''}
                      {poi.address}
                    </div>
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
};
