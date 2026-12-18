import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchBatchDailyWeather } from './weather-utils.mjs';

const weatherCache = new Map();
const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
const WEATHER_CACHE_MAX_ENTRIES = 200;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const ROADBOOK_FILE = path.join(DATA_DIR, 'roadbook.json');
const AMAP_CONFIG_FILE = path.join(DATA_DIR, 'amap-config.json');

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '127.0.0.1';

fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function atomicWriteJson(filePath, data, sensitive = false) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
    encoding: 'utf-8',
    mode: sensitive ? 0o600 : 0o644,
  });
  fs.renameSync(tmpPath, filePath);
  if (sensitive) {
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // ignore on platforms without POSIX chmod
    }
  }
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getServerAmapSecrets() {
  const stored = readJsonSafe(AMAP_CONFIG_FILE) || {};
  const key = (stored.key || process.env.AMAP_KEY || process.env.VITE_AMAP_KEY || '').trim();
  const securityJsCode = (
    stored.securityJsCode ||
    process.env.AMAP_SECURITY_CODE ||
    process.env.VITE_AMAP_SECURITY_CODE ||
    ''
  ).trim();
  const useRealDriving = typeof stored.useRealDriving === 'boolean' ? stored.useRealDriving : true;
  const updatedAt = stored.updatedAt || null;

  return { key, securityJsCode, useRealDriving, updatedAt };
}

function getPublicAmapStatus() {
  const secrets = getServerAmapSecrets();
  return {
    configured: Boolean(secrets.key),
    hasSecurityCode: Boolean(secrets.securityJsCode),
    useRealDriving: secrets.useRealDriving,
    updatedAt: secrets.updatedAt,
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readRequestBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handleAmapSecurityProxy(req, res, urlObj) {
  const { securityJsCode } = getServerAmapSecrets();
  const subPath = urlObj.pathname.replace(/^\/(?:_AMapService|api\/amap-service)/, '') || '/';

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
    const body =
      req.method && !['GET', 'HEAD'].includes(req.method.toUpperCase())
        ? await readRequestBody(req)
        : undefined;

    const upstreamRes = await fetch(upstreamUrl.toString(), {
      method: req.method || 'GET',
      headers: {
        'User-Agent': req.headers['user-agent'] || 'HainanRoadbookServer/1.0',
        Accept: req.headers['accept'] || '*/*',
        ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
      },
      body,
    });

    const arrayBuf = await upstreamRes.arrayBuffer();
    const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
    res.writeHead(upstreamRes.status, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    res.end(Buffer.from(arrayBuf));
  } catch (err) {
    console.error('[AMap Proxy Error]', err);
    sendJson(res, 502, { error: '高德代理服务请求失败' });
  }
}

async function handleAmapLoaderScript(res) {
  const { key } = getServerAmapSecrets();
  if (!key) {
    sendJson(res, 404, { error: '服务端尚未配置高德地图 Key' });
    return;
  }

  const plugins = [
    'AMap.Driving',
    'AMap.PlaceSearch',
    'AMap.AutoComplete',
    'AMap.Geocoder',
    'AMap.Scale',
    'AMap.ToolBar',
  ].join(',');

  const upstreamUrl = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=${encodeURIComponent(plugins)}`;

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'HainanRoadbookServer/1.0',
      },
    });
    const scriptText = await upstreamRes.text();

    if (!upstreamRes.ok || scriptText.includes('Error key!')) {
      res.writeHead(400, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end('window.__AMAP_LOADER_ERROR__ = "INVALID_KEY";');
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(scriptText);
  } catch (err) {
    console.error('[AMap Loader Error]', err);
    res.writeHead(502, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end('window.__AMAP_LOADER_ERROR__ = "NETWORK_ERROR";');
  }
}

function serveStaticDist(req, res, urlObj) {
  if (!fs.existsSync(DIST_DIR)) {
    sendJson(res, 404, { error: 'Not Found' });
    return;
  }

  const cleanPath = decodeURIComponent(urlObj.pathname);
  let targetPath = path.join(DIST_DIR, cleanPath === '/' ? 'index.html' : cleanPath);
  if (!targetPath.startsWith(DIST_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    targetPath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(targetPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const method = (req.method || 'GET').toUpperCase();

  try {
    // 1. Official AMap JS API 2.0 Security Proxy (injects jscode server-side)
    if (
      urlObj.pathname.startsWith('/_AMapService') ||
      urlObj.pathname.startsWith('/api/amap-service')
    ) {
      await handleAmapSecurityProxy(req, res, urlObj);
      return;
    }

    // 2. Server-side Roadbook CRUD (supports both v2 multi-plan workspace and legacy v1 single plan)
    if (urlObj.pathname === '/api/roadbook') {
      const isValidRoadbookPayload = (payload) => {
        if (!payload || typeof payload !== 'object') return false;
        if (Array.isArray(payload.plans) && payload.plans.length > 0) {
          return payload.plans.every(
            (p) =>
              p &&
              typeof p.id === 'string' &&
              p.roadbook &&
              Array.isArray(p.roadbook.days) &&
              p.roadbook.days.length > 0,
          );
        }
        return Array.isArray(payload.days) && payload.days.length > 0;
      };

      if (method === 'GET') {
        const stored = readJsonSafe(ROADBOOK_FILE);
        sendJson(res, 200, {
          exists: isValidRoadbookPayload(stored),
          data: stored,
        });
        return;
      }

      if (method === 'PUT') {
        const rawBuf = await readRequestBody(req);
        const parsed = JSON.parse(rawBuf.toString('utf-8'));
        if (!isValidRoadbookPayload(parsed)) {
          sendJson(res, 400, { error: '无效的路书数据结构' });
          return;
        }
        atomicWriteJson(ROADBOOK_FILE, parsed, false);
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }
    }

    // 3. Server-side AMap API Key & Security Code (NEVER returns raw secrets!)
    if (urlObj.pathname === '/api/amap-config') {
      if (method === 'GET') {
        sendJson(res, 200, getPublicAmapStatus());
        return;
      }

      if (method === 'POST') {
        const rawBuf = await readRequestBody(req);
        const body = JSON.parse(rawBuf.toString('utf-8') || '{}');
        const current = getServerAmapSecrets();

        const nextKey =
          typeof body.key === 'string' && body.key.trim() ? body.key.trim() : current.key;
        const nextSecurityCode =
          typeof body.securityJsCode === 'string' && body.securityJsCode.trim()
            ? body.securityJsCode.trim()
            : current.securityJsCode;
        const nextUseRealDriving =
          typeof body.useRealDriving === 'boolean' ? body.useRealDriving : current.useRealDriving;

        atomicWriteJson(
          AMAP_CONFIG_FILE,
          {
            key: nextKey,
            securityJsCode: nextSecurityCode,
            useRealDriving: nextUseRealDriving,
            updatedAt: new Date().toISOString(),
          },
          true,
        );

        sendJson(res, 200, getPublicAmapStatus());
        return;
      }

      if (method === 'DELETE') {
        if (fs.existsSync(AMAP_CONFIG_FILE)) {
          fs.unlinkSync(AMAP_CONFIG_FILE);
        }
        sendJson(res, 200, getPublicAmapStatus());
        return;
      }
    }

    // 4. Server-proxied AMap JS Loader Script (key never returned in API JSON)
    if (
      (urlObj.pathname === '/api/amap-loader' || urlObj.pathname === '/api/amap-loader.js') &&
      method === 'GET'
    ) {
      await handleAmapLoaderScript(res);
      return;
    }

    // 4b. Weather batch query endpoint (Open-Meteo proxy with 30-min in-memory cache)
    if (urlObj.pathname === '/api/weather' && method === 'GET') {
      const coordsParam = urlObj.searchParams.get('coords') || '';
      const startDate = urlObj.searchParams.get('start') || '';
      const endDate = urlObj.searchParams.get('end') || '';
      const cacheKey = `${coordsParam}|${startDate}|${endDate}`;
      const cached = weatherCache.get(cacheKey);
      const now = Date.now();
      if (cached && now - cached.savedAt < WEATHER_CACHE_TTL_MS) {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=1800',
        });
        res.end(cached.body);
        return;
      }

      try {
        const result = await fetchBatchDailyWeather({ coordsParam, startDate, endDate });
        const body = JSON.stringify(result);
        if (weatherCache.size >= WEATHER_CACHE_MAX_ENTRIES) {
          const oldestKey = weatherCache.keys().next().value;
          if (oldestKey) weatherCache.delete(oldestKey);
        }
        weatherCache.set(cacheKey, { body, savedAt: now });
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=1800',
        });
        res.end(body);
      } catch (err) {
        console.error('[Weather Proxy Error]', err);
        sendJson(res, 502, { error: '查询天气服务失败' });
      }
      return;
    }

    // 5. Health check
    if (urlObj.pathname === '/api/health' && method === 'GET') {
      sendJson(res, 200, { ok: true, amapConfigured: getPublicAmapStatus().configured });
      return;
    }

    // 6. Serve production static files if dist/ exists
    serveStaticDist(req, res, urlObj);
  } catch (err) {
    console.error('[Server Error]', err);
    sendJson(res, 500, { error: '服务端内部错误' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Hainan Roadbook API Server running at http://${HOST}:${PORT}`);
});
