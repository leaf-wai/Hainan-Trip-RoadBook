import { AmapConfigInput, AmapServerStatus, RoadbookData, RoadbookWorkspace } from '../types/roadbook';

export async function fetchRoadbookFromServer(): Promise<{
  exists: boolean;
  data: RoadbookWorkspace | RoadbookData | null;
}> {
  const res = await fetch('/api/roadbook', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`加载服务端路书失败 (${res.status})`);
  }
  return res.json();
}

export async function saveRoadbookToServer(data: RoadbookWorkspace): Promise<{ savedAt: string }> {
  const res = await fetch('/api/roadbook', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    throw new Error(`保存路书至服务端失败 (${res.status})`);
  }
  return res.json();
}

export async function fetchAmapStatus(): Promise<AmapServerStatus> {
  const res = await fetch('/api/amap-config', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`获取高德配置状态失败 (${res.status})`);
  }
  return res.json();
}

export async function saveAmapConfigToServer(payload: AmapConfigInput): Promise<AmapServerStatus> {
  const res = await fetch('/api/amap-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`保存高德配置至服务端失败 (${res.status})`);
  }
  return res.json();
}

export async function clearAmapConfigOnServer(): Promise<AmapServerStatus> {
  const res = await fetch('/api/amap-config', {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(`清除服务端高德配置失败 (${res.status})`);
  }
  return res.json();
}
