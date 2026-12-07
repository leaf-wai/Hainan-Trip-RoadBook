export const ROADBOOK_KV_KEY = 'roadbook:default';
export const AMAP_CONFIG_KV_KEY = 'amap:config';
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

export const AMAP_PLUGINS = [
  'AMap.Driving',
  'AMap.PlaceSearch',
  'AMap.AutoComplete',
  'AMap.Geocoder',
  'AMap.Scale',
  'AMap.ToolBar',
].join(',');

export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function scriptResponse(jsCode, status = 200) {
  return new Response(jsCode, {
    status,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      const err = new Error('PAYLOAD_TOO_LARGE');
      err.status = 413;
      throw err;
    }
  }

  const rawText = await request.text();
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    const err = new Error('PAYLOAD_TOO_LARGE');
    err.status = 413;
    throw err;
  }

  if (!rawText.trim()) {
    return {};
  }

  try {
    return JSON.parse(rawText);
  } catch {
    const err = new Error('INVALID_JSON');
    err.status = 400;
    throw err;
  }
}

export async function getServerAmapSecrets(env) {
  let stored = {};
  if (env?.ROADBOOK_KV) {
    try {
      stored = (await env.ROADBOOK_KV.get(AMAP_CONFIG_KV_KEY, 'json')) || {};
    } catch {
      stored = {};
    }
  }

  const key = String(stored.key || env?.AMAP_KEY || env?.VITE_AMAP_KEY || '').trim();
  const securityJsCode = String(
    stored.securityJsCode || env?.AMAP_SECURITY_CODE || env?.VITE_AMAP_SECURITY_CODE || '',
  ).trim();
  const useRealDriving = typeof stored.useRealDriving === 'boolean' ? stored.useRealDriving : true;
  const updatedAt = stored.updatedAt || null;

  return { key, securityJsCode, useRealDriving, updatedAt };
}

export async function getPublicAmapStatus(env) {
  const secrets = await getServerAmapSecrets(env);
  return {
    configured: Boolean(secrets.key),
    hasSecurityCode: Boolean(secrets.securityJsCode),
    useRealDriving: secrets.useRealDriving,
    updatedAt: secrets.updatedAt,
  };
}
