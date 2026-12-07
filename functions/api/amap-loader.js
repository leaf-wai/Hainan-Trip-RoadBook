import {
  AMAP_PLUGINS,
  getServerAmapSecrets,
  jsonResponse,
  scriptResponse,
} from '../../server/cf-utils.mjs';

export async function onRequestGet({ env }) {
  const { key } = await getServerAmapSecrets(env);
  if (!key) {
    return jsonResponse({ error: '服务端尚未配置高德地图 Key' }, 404);
  }

  const upstreamUrl = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=${encodeURIComponent(AMAP_PLUGINS)}`;

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'HainanRoadbookServer/1.0',
      },
    });
    const scriptText = await upstreamRes.text();

    if (!upstreamRes.ok || scriptText.includes('Error key!')) {
      return scriptResponse('window.__AMAP_LOADER_ERROR__ = "INVALID_KEY";', 400);
    }

    return scriptResponse(scriptText, 200);
  } catch (err) {
    console.error('[CF AMap Loader Error]', err);
    return scriptResponse('window.__AMAP_LOADER_ERROR__ = "NETWORK_ERROR";', 502);
  }
}
