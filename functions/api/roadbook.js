import { ROADBOOK_KV_KEY, jsonResponse, readJsonBody } from '../../server/cf-utils.mjs';

const MISSING_KV_MSG =
  '尚未在 Cloudflare Pages 中绑定 KV 命名空间 ROADBOOK_KV（Settings → Bindings → Add → KV namespace）';

export async function onRequestGet({ env }) {
  if (!env?.ROADBOOK_KV) {
    return jsonResponse({ error: MISSING_KV_MSG }, 503);
  }

  try {
    const stored = await env.ROADBOOK_KV.get(ROADBOOK_KV_KEY, 'json');
    return jsonResponse({
      exists: Boolean(stored && Array.isArray(stored.days) && stored.days.length > 0),
      data: stored,
    });
  } catch (err) {
    console.error('[CF Roadbook GET Error]', err);
    return jsonResponse({ error: '读取云端路书失败' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  if (!env?.ROADBOOK_KV) {
    return jsonResponse({ error: MISSING_KV_MSG }, 503);
  }

  try {
    const parsed = await readJsonBody(request);
    if (!parsed || !Array.isArray(parsed.days) || parsed.days.length === 0) {
      return jsonResponse({ error: '无效的路书数据结构' }, 400);
    }

    await env.ROADBOOK_KV.put(ROADBOOK_KV_KEY, JSON.stringify(parsed));
    return jsonResponse({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    if (err?.status === 413) {
      return jsonResponse({ error: '路书数据体积超出限制（最大 2MB）' }, 413);
    }
    if (err?.status === 400) {
      return jsonResponse({ error: '无效的 JSON 请求体' }, 400);
    }
    console.error('[CF Roadbook PUT Error]', err);
    return jsonResponse({ error: '保存云端路书失败' }, 500);
  }
}
