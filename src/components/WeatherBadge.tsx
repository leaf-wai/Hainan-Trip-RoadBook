import React from 'react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
} from 'lucide-react';
import {
  WeatherIconKind,
  WeatherLookupResult,
  describeWmoCode,
} from '../services/weatherService';

interface WeatherBadgeProps {
  spotId: string;
  spotName: string;
  weather?: WeatherLookupResult;
}

function renderWeatherIcon(kind: WeatherIconKind, className: string) {
  switch (kind) {
    case 'sun':
      return <Sun className={className} />;
    case 'partly-cloudy':
      return <CloudSun className={className} />;
    case 'cloudy':
      return <Cloud className={className} />;
    case 'fog':
      return <CloudFog className={className} />;
    case 'drizzle':
      return <CloudDrizzle className={className} />;
    case 'rain':
    case 'heavy-rain':
      return <CloudRain className={className} />;
    case 'snow':
      return <CloudSnow className={className} />;
    case 'thunder':
      return <CloudLightning className={className} />;
  }
}

export const WeatherBadge: React.FC<WeatherBadgeProps> = ({ spotId, spotName, weather }) => {
  if (!weather) return null;

  if (weather.status === 'loading') {
    return (
      <span
        data-spot-weather={spotId}
        data-weather-status="loading"
        className="inline-flex shrink-0 items-center rounded-md border border-slate-200/70 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 animate-pulse"
      >
        天气...
      </span>
    );
  }

  if (weather.status === 'out-of-range') {
    return (
      <span
        data-spot-weather={spotId}
        data-weather-status="out-of-range"
        title={`${spotName}：仅支持查询近 16 天天气预报（及近 90 天历史天气）`}
        className="inline-flex shrink-0 items-center rounded-md border border-slate-200/70 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-400"
      >
        未出预报
      </span>
    );
  }

  if (weather.status === 'error') {
    return null;
  }

  const { data } = weather;
  const pres = describeWmoCode(data.code);
  const tempText = `${data.tMin}~${data.tMax}°C`;
  const kindLabel = data.isPast ? '历史天气' : '天气预报';
  const rainPart =
    !data.isPast && typeof data.rainProb === 'number' ? `｜降水概率 ${data.rainProb}%` : '';
  const tooltip = `${data.date} ${kindLabel} · ${spotName}\n${pres.label}｜${tempText}${rainPart}\n数据来源：Open-Meteo`;

  return (
    <span
      data-spot-weather={spotId}
      data-weather-status="ok"
      title={tooltip}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
        data.isPast ? 'border-dashed opacity-85' : ''
      } ${pres.pillClass}`}
    >
      {renderWeatherIcon(pres.icon, `h-3 w-3 shrink-0 ${pres.iconClass}`)}
      {data.isPast && <span className="font-normal opacity-75">历史</span>}
      <span>{pres.label}</span>
      <span className="tabular-nums">{tempText}</span>
    </span>
  );
};
