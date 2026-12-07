import {
  AMAP_CONFIG_KV_KEY,
  getPublicAmapStatus,
  getServerAmapSecrets,
  jsonResponse,
  readJsonBody,
} from '../../server/cf-utils.mjs';

const MISSING_KV_MSG =
  '尚未绑定 KV 命名空间 ROADBOOK_KV，无法在线写入配置；请先绑定 ROADBOOK_KV，或在 Cloudflare Pages 环境变量中设置 AMAP_KEY 与 AMAP_SECURITY_CODE';

export async function onRequestGet({ env }) {
  try {
    return jsonResponse(await getPublicAmapStatus(env));
  } catch (err) {
    console.error('[CF AMap Config GET Error]', err);
    return jsonResponse({ error: '获取高德配置状态失败' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env?.ROADBOOK_KV) {
    return jsonResponse({ error: MISSING_KV_MSG }, 503);
  }

  try {
    const body = await readJsonBody(request);
    const current = await getServerAmapSecrets(env);

    const nextKey =
      typeof body.key === 'string' && body.key.trim() ? body.key.trim() : current.key;
    const nextSecurityCode =
      typeof body.securityJsCode === 'string' && body.securityJsCode.trim()
        ? body.securityJsCode.trim()
        : current.securityJsCode;
    const nextUseRealDriving =
      typeof body.useRealDriving === 'boolean' ? body.useRealDriving : current.useRealDriving;

    await env.ROADBOOK_KV.put(
      AMAP_CONFIG_KV_KEY,
      JSON.stringify({
        key: nextKey,
        securityJsCode: nextSecurityCode,
        useRealDriving: nextUseRealDriving,
        updatedAt: new Date().toISOString(),
      }),
    );

    return jsonResponse(await getPublicAmapStatus(env));
  } catch (err) {
    if (err?.status === 413) {
      return jsonResponse({ error: '请求体过大' }, 413);
    }
    if (err?.status === 400) {
      return jsonResponse({ error: '无效的 JSON 请求体' }, 400);
    }
    console.error('[CF AMap Config POST Error]', err);
    return jsonResponse({ error: '保存高德配置失败' }, 500);
  }
}

export async function onRequestDelete({ env }) {
  if (!env?.ROADBOOK_KV) {
    return jsonResponse({ error: MISSING_KV_MSG }, 503);
  }

  try {
    await env.ROADBOOK_KV.delete(AMAP_CONFIG_KV_KEY);
    return jsonResponse(await getPublicAmapStatus(env));
  } catch (err) {
    console.error('[CF AMap Config DELETE Error]', err);
    return jsonResponse({ error: '清除高德配置失败' }, 500);
  }
}
