import { getPublicAmapStatus, jsonResponse } from '../../server/cf-utils.mjs';

export async function onRequestGet({ env }) {
  const status = await getPublicAmapStatus(env);
  return jsonResponse({
    ok: true,
    runtime: 'cloudflare-pages',
    kvBound: Boolean(env?.ROADBOOK_KV),
    amapConfigured: status.configured,
  });
}
