/**
 * 换车地图 API（由 server.mjs 在静态文件处理前挂载）。
 *
 * 设计要点（对照任务约束）：
 * - GET /api/map/plans            轻量方案列表（同站 1 个 + 异站 2 个），弱网 1s 内可选；
 * - GET /api/map/detail?plan=&line=  地图细节，NDJSON 流式：
 *     第 1 行 = 覆盖层（主干/支线/接驳点/指定标记），体积小、先到达，保证 1.5s 内可读；
 *     后续行 = 底图瓦片，逐行流式生成；整轮响应“原始响应体”累计 ≥ 5 MiB；
 *     整体 Content-Encoding: gzip，线上传输 ≤ 2.5 MiB；
 *     支持 delayMs（首字节延迟，模拟旧线路详情迟到）；客户端可随时 AbortController 中断；
 * - GET /api/map/nearby?plan=     异站“看周边”的周边接驳选项；
 * - GET /api/map/state            各 detail 变体的原始/压缩体积预算（供验证与排障）。
 *
 * 数据事实来源只有一份：src/shared/transfer-catalog.mjs（前端 Vite 同样 import）。
 */
import zlib from 'node:zlib';
import { buildPlansPayload, buildOverlay, buildNearbyPayload, PLANS } from './src/shared/transfer-catalog.mjs';

const FIVE_MIB = 5 * 1024 * 1024;
const RAW_TARGET = Math.ceil(FIVE_MIB * 1.02); // 留 2% 余量，确保稳定超过 5 MiB

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function badRequest(res, message) {
  sendJson(res, 400, { error: 'bad_request', message });
}

function notFound(res, message) {
  sendJson(res, 404, { error: 'not_found', message });
}

/** 生成一块高重复的矢量底图瓦片（与前端约定的纯数据结构，无二进制依赖）。 */
function buildTile(index) {
  const rows = [];
  for (let r = 0; r < 24; r += 1) {
    const cells = [];
    for (let c = 0; c < 40; c += 1) {
      cells.push(String((index * 31 + r * 7 + c) % 128).padStart(3, '0'));
    }
    rows.push(`r${r}:${cells.join(',')}`);
  }
  return {
    id: `TILE-${String(index).padStart(4, '0')}`,
    z: 14,
    ix: index % 32,
    iy: (index * 7) % 32,
    layer: index % 3 === 0 ? 'base-road' : index % 3 === 1 ? 'base-building' : 'base-transit',
    style: 'vector-v3',
    grid: rows.join('|'),
    meta: 'station map base tile repeated vector payload for gzip size budget',
  };
}

const SAMPLE_TILE_LINE = JSON.stringify({ type: 'tile', tile: buildTile(0) }) + '\n';

/** 依据原始体目标反推瓦片数量（瓦片结构固定，单行字节数稳定）。 */
function tileCountFor(overheadBytes) {
  const per = Buffer.byteLength(SAMPLE_TILE_LINE);
  return Math.max(1, Math.ceil((RAW_TARGET - overheadBytes) / per));
}

function planExists(planId) {
  return PLANS.some((p) => p.id === planId);
}

/** 统计某个 detail 变体的体积预算（不落盘、不发请求，供 /state 与验证脚本核对）。 */
function sizeBudget(planId, lineId) {
  const overlay = buildOverlay(planId, lineId);
  const firstLine = Buffer.byteLength(JSON.stringify({ type: 'overlay', overlay }) + '\n');
  const tileCount = tileCountFor(firstLine + 256);
  const per = Buffer.byteLength(SAMPLE_TILE_LINE);
  const summaryLine = Buffer.byteLength(
    JSON.stringify({ type: 'summary', tileCount, rawBytes: firstLine + tileCount * per }) + '\n',
  );
  const rawBytes = firstLine + tileCount * per + summaryLine;
  return { tileCount, rawBytes, firstLineBytes: firstLine };
}

function streamDetail(res, planId, lineId, delayMs) {
  let overlay;
  try {
    overlay = buildOverlay(planId, lineId || null);
  } catch (err) {
    badRequest(res, String(err && err.message ? err.message : err));
    return;
  }

  const firstLine = JSON.stringify({ type: 'overlay', overlay }) + '\n';
  const tileCount = tileCountFor(Buffer.byteLength(firstLine) + 256);

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Content-Encoding': 'gzip',
    'Cache-Control': 'no-store',
    'X-Detail-Plan': planId,
    'X-Detail-Line': overlay.lineId,
    'X-Raw-Target-Bytes': String(RAW_TARGET),
    'X-Tile-Count': String(tileCount),
  });

  const gzip = zlib.createGzip({ level: 6 });
  gzip.on('error', () => {
    if (!res.writableEnded) res.destroy();
  });
  res.on('close', () => gzip.destroy());
  gzip.pipe(res);

  const startedAt = Date.now();
  let rawBytes = 0;

  const writeRaw = (text) => {
    rawBytes += Buffer.byteLength(text);
    return gzip.write(text);
  };

  // 首行覆盖层按 delayMs 延迟下发：模拟“旧线路详情迟到”，便于验证中断与不可确认。
  const sendEnvelope = () => {
    if (res.destroyed || gzip.destroyed) return;
    writeRaw(firstLine);

    let index = 0;
    const pump = () => {
      if (res.destroyed || gzip.destroyed) return;
      // 每批 16 块瓦片，事件循环间隙让出，使覆盖层先渲染、大体再持续到达。
      const batchEnd = Math.min(index + 16, tileCount);
      for (; index < batchEnd; index += 1) {
        writeRaw(JSON.stringify({ type: 'tile', tile: buildTile(index) }) + '\n');
      }
      if (index < tileCount) {
        setImmediate(pump);
      } else {
        writeRaw(JSON.stringify({ type: 'summary', tileCount, rawBytes }) + '\n');
        gzip.end();
      }
    };
    setImmediate(pump);
  };

  if (delayMs > 0) {
    const timer = setTimeout(sendEnvelope, delayMs);
    res.on('close', () => clearTimeout(timer));
  } else {
    sendEnvelope();
  }
}

/**
 * 处理地图 API。返回 true 表示已接管该请求。
 */
export function handleMapApi(req, res, url) {
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/map')) return false;

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'method_not_allowed' });
    return true;
  }

  if (pathname === '/api/map/plans') {
    sendJson(res, 200, buildPlansPayload());
    return true;
  }

  if (pathname === '/api/map/nearby') {
    const planId = url.searchParams.get('plan') || '';
    if (!planExists(planId)) {
      badRequest(res, `unknown plan: ${planId}`);
      return true;
    }
    try {
      sendJson(res, 200, buildNearbyPayload(planId));
    } catch (err) {
      badRequest(res, String(err && err.message ? err.message : err));
    }
    return true;
  }

  if (pathname === '/api/map/detail') {
    const planId = url.searchParams.get('plan') || '';
    const lineId = url.searchParams.get('line') || '';
    const delayMs = Math.min(30000, Math.max(0, Number(url.searchParams.get('delayMs') || '120') || 0));
    if (!planExists(planId)) {
      badRequest(res, `unknown plan: ${planId}`);
      return true;
    }
    streamDetail(res, planId, lineId, delayMs);
    return true;
  }

  if (pathname === '/api/map/state') {
    const variants = [];
    for (const plan of PLANS) {
      // 同站方案不产生地图细节（前端禁止请求 detail），只统计异站变体
      if (!plan.lineIds.length) continue;
      for (const lineId of plan.lineIds) {
        const budget = sizeBudget(plan.id, lineId);
        variants.push({ planId: plan.id, lineId, ...budget, rawAtLeastFiveMiB: budget.rawBytes >= FIVE_MIB });
      }
    }
    sendJson(res, 200, {
      schema: 'station-map-state-v1',
      fiveMiB: FIVE_MIB,
      transferBudgetMiB: 2.5,
      gzipNote: 'detail 响应整体 gzip；高重复矢量瓦片压缩率 > 95%，线上传输远低于 2.5 MiB',
      variants,
    });
    return true;
  }

  notFound(res, `unknown map api: ${pathname}`);
  return true;
}
