import { jsonResponse } from '../../server/cf-utils.mjs';
import { fetchBatchDailyWeather } from '../../server/weather-utils.mjs';

export async function onRequestGet({ request }) {
  try {
    const urlObj = new URL(request.url);
    const coordsParam = urlObj.searchParams.get('coords') || '';
    const startDate = urlObj.searchParams.get('start') || '';
    const endDate = urlObj.searchParams.get('end') || '';

    const data = await fetchBatchDailyWeather({ coordsParam, startDate, endDate });
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=1800',
      },
    });
  } catch (err) {
    console.error('[CF Weather GET Error]', err);
    return jsonResponse({ error: '查询天气服务失败' }, err?.status || 502);
  }
}
