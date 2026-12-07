import { getServerAmapSecrets, jsonResponse } from '../../../server/cf-utils.mjs';

export async function onRequest({ request, env }) {
  const { securityJsCode } = await getServerAmapSecrets(env);
  const urlObj = new URL(request.url);
  const subPath = urlObj.pathname.replace(/^\/api\/amap-service/, '') || '/';

  let upstreamBase = 'https://restapi.amap.com';
  if (subPath.startsWith('/v4/map/styles')) {
    upstreamBase = 'https://webapi.amap.com';
  } else if (subPath.startsWith('/v3/vectormap')) {
    upstreamBase = 'https://fmap01.amap.com';
  }

  const upstreamUrl = new URL(`${upstreamBase}${subPath}`);
  urlObj.searchParams.forEach((value, k) => {
    if (k.toLowerCase() !== 'jscode') {
      upstreamUrl.searchParams.append(k, value);
    }
  });
  if (securityJsCode) {
    upstreamUrl.searchParams.set('jscode', securityJsCode);
  }

  try {
    const method = (request.method || 'GET').toUpperCase();
    const hasBody = !['GET', 'HEAD'].includes(method);
    const body = hasBody ? await request.arrayBuffer() : undefined;

    const headers = new Headers({
      'User-Agent': request.headers.get('user-agent') || 'HainanRoadbookServer/1.0',
      Accept: request.headers.get('accept') || '*/*',
    });
    const contentTypeHeader = request.headers.get('content-type');
    if (contentTypeHeader) {
      headers.set('Content-Type', contentTypeHeader);
    }

    const upstreamRes = await fetch(upstreamUrl.toString(), {
      method,
      headers,
      body,
    });

    const responseBuf = await upstreamRes.arrayBuffer();
    const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';

    return new Response(responseBuf, {
      status: upstreamRes.status,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[CF AMap Proxy Error]', err);
    return jsonResponse({ error: '高德代理服务请求失败' }, 502);
  }
}
