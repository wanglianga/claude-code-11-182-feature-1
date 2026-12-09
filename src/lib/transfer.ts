/**
 * 换车地图 API 客户端 + 实请求审计单例。
 *
 * 职责：
 * - 封装 /api/map/plans、/api/map/detail（NDJSON 流式）、/api/map/nearby；
 * - 每一次真实请求都留痕（URL、参数、状态、等待毫秒、解压/传输字节、是否中断），
 *   供界面与自动化验证核对“实请求、等待、近邻回看”；
 * - detail 首行覆盖层到达即 resolve（线路先可读），瓦片在后台继续排空以统计整轮字节；
 * - 每次 detail 返回独立 AbortController；切换线路会中断旧请求，迟到响应因令牌过期被忽略，
 *   因此“旧线路详情迟到”永远不可能确认当前选择。
 */
import type { MapRequestLog, MapOverlay, NearbyResponse } from '../types';
import type { PlansPayload } from '../shared/transfer-catalog.d.mts';

type Listener = () => void;

interface TransferAuditWindow extends Window {
  __TRANSFER_AUDIT__?: TransferAuditImpl;
}

function nowMs(): number {
  return Math.round(performance.now() * 100) / 100;
}

class TransferAuditImpl {
  requests: MapRequestLog[] = [];
  marks: Record<string, number> = {};
  private listeners = new Set<Listener>();
  private seq = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      (window as TransferAuditWindow).__TRANSFER_AUDIT__ = this;
    }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  mark(name: string): void {
    if (this.marks[name] == null) {
      this.marks[name] = nowMs();
      this.emit();
    }
  }

  nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  addRequest(partial: Omit<MapRequestLog, 'seq'>): MapRequestLog {
    const row: MapRequestLog = { seq: this.nextSeq(), ...partial };
    this.requests.push(row);
    this.emit();
    return row;
  }

  patchRequest(seq: number, patch: Partial<MapRequestLog>): void {
    const row = this.requests.find((r) => r.seq === seq);
    if (!row) return;
    Object.assign(row, patch);
    this.emit();
  }

  clear(): void {
    this.requests = [];
    this.marks = {};
    this.seq = 0;
    this.emit();
  }

  forPlan(planId: string): MapRequestLog[] {
    return this.requests.filter((r) => r.planId === planId);
  }

  getReport() {
    return { marks: { ...this.marks }, requests: this.requests.map((r) => ({ ...r })) };
  }
}

export const transferAudit = new TransferAuditImpl();

function absoluteUrl(url: string): string {
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return url;
  }
}

function wireBytesFor(url: string): number {
  try {
    const entries = performance.getEntriesByName(absoluteUrl(url), 'resource') as PerformanceResourceTiming[];
    const last = entries[entries.length - 1];
    return last?.transferSize || 0;
  } catch {
    return 0;
  }
}

/**
 * 流结束后 ResourceTiming 条目可能尚未落定（transferSize 短暂为 0）。
 * 轮询等待其给出真实 gzip 线上字节；超时则回退到 encodedBodySize / 原始字节。
 */
async function wireBytesWhenSettled(url: string, fallback: number): Promise<number> {
  const abs = absoluteUrl(url);
  for (let i = 0; i < 25; i += 1) {
    const bytes = wireBytesFor(url);
    if (bytes > 0) return bytes;
    await new Promise((r) => setTimeout(r, 80));
  }
  try {
    const entries = performance.getEntriesByName(abs, 'resource') as PerformanceResourceTiming[];
    const last = entries[entries.length - 1];
    return last?.encodedBodySize || fallback;
  } catch {
    return fallback;
  }
}

function buildUrl(path: string, params: Record<string, string | number>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) q.set(k, String(v));
  return `${path}?${q.toString()}`;
}

async function fetchJson<T>(kind: MapRequestLog['kind'], planId: string, path: string, params: Record<string, string | number>): Promise<T> {
  const url = buildUrl(path, params);
  const start = nowMs();
  const log = transferAudit.addRequest({
    atMs: start,
    atIso: new Date().toISOString(),
    url,
    kind,
    planId,
    params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    status: 0,
    ok: false,
    waitedMs: 0,
    decodedBytes: 0,
    transferBytes: 0,
    aborted: false,
  });
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const text = await res.text();
    transferAudit.patchRequest(log.seq, {
      status: res.status,
      ok: res.ok,
      waitedMs: Math.round((nowMs() - start) * 100) / 100,
      decodedBytes: byteLength(text),
      transferBytes: wireBytesFor(url) || byteLength(text),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return JSON.parse(text) as T;
  } catch (err) {
    transferAudit.patchRequest(log.seq, {
      waitedMs: Math.round((nowMs() - start) * 100) / 100,
      aborted: (err as Error).name === 'AbortError',
    });
    throw err;
  }
}

/** 文本字节长度（浏览器无 Buffer，走 TextEncoder 真实 UTF-8 字节）。 */
function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function fetchPlans(): Promise<PlansPayload> {
  transferAudit.mark('transfer-view-enter');
  return fetchJson<PlansPayload>('plans', '__all__', '/api/map/plans', {});
}

export function fetchNearby(planId: string): Promise<NearbyResponse> {
  return fetchJson<NearbyResponse>('nearby', planId, '/api/map/nearby', { plan: planId });
}

export interface ActiveDetail {
  seq: number;
  /** 首行覆盖层到达即 resolve（弱网下线路 1.5s 内可读的承诺）。 */
  overlayPromise: Promise<MapOverlay>;
  /** 整轮瓦片排空后的字节统计。 */
  completed: Promise<{ rawBytes: number; transferBytes: number; aborted: boolean }>;
  abort: () => void;
}

/**
 * 打开一次地图细节流。delayMs 控制首字节延迟（模拟旧线路详情迟到）；
 * 调用方负责令牌比对，过期响应不得用于确认。
 */
export function openDetail(planId: string, lineId: string, delayMs: number): ActiveDetail {
  const params: Record<string, string | number> = { plan: planId, line: lineId, delayMs };
  const url = buildUrl('/api/map/detail', params);
  const start = nowMs();
  const controller = new AbortController();
  // addRequest 内部统一分配 seq，必须用返回行的 seq 做后续 patch（不能再单独取号）。
  const log = transferAudit.addRequest({
    atMs: start,
    atIso: new Date().toISOString(),
    url,
    kind: 'detail',
    planId,
    lineId,
    params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    status: 0,
    ok: false,
    waitedMs: 0,
    decodedBytes: 0,
    transferBytes: 0,
    aborted: false,
  });
  const seq = log.seq;

  let settled = false;
  // 整轮流式读取共享的字节计数：首行循环与后台 drainRest 都累加同一对象。
  const stats = { decodedBytes: 0 };

  const overlayPromise = (async (): Promise<MapOverlay> => {
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/x-ndjson' } });
      transferAudit.patchRequest(seq, { status: res.status, ok: res.ok });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let overlay: MapOverlay | null = null;

      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        stats.decodedBytes += value.byteLength;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const row = JSON.parse(line) as { type: string; overlay?: MapOverlay; rawBytes?: number };
          if (row.type === 'overlay' && row.overlay) {
            overlay = row.overlay;
            transferAudit.patchRequest(seq, {
              waitedMs: Math.round((nowMs() - start) * 100) / 100,
              designatedMarkerId: row.overlay.designatedMarkerId,
            });
          }
        }
        if (overlay) break;
      }

      // 覆盖层已得到：先 resolve，瓦片在后台继续排空以统计整轮 5MiB 响应。
      if (!overlay) throw new Error('stream ended before overlay');
      const overlayValue = overlay;
      void drainRest(reader, decoder, buffer, stats).then(async () => {
        settled = true;
        if (controller.signal.aborted) {
          // 后台排空期间被切换/近邻回看中断：必须留 aborted，不能按成功标记（字节也不完整）。
          transferAudit.patchRequest(seq, {
            aborted: true,
            ok: false,
            decodedBytes: stats.decodedBytes,
            transferBytes: wireBytesFor(url),
          });
          return;
        }
        const wire = await wireBytesWhenSettled(url, stats.decodedBytes);
        transferAudit.patchRequest(seq, {
          decodedBytes: stats.decodedBytes,
          transferBytes: wire,
          ok: true,
        });
      });
      return overlayValue;
    } catch (err) {
      settled = true;
      const aborted = (err as Error).name === 'AbortError';
      transferAudit.patchRequest(seq, {
        aborted,
        ok: false,
        waitedMs: Math.round((nowMs() - start) * 100) / 100,
        decodedBytes: stats.decodedBytes,
        transferBytes: wireBytesFor(url),
      });
      throw err;
    }
  })();

  const completed = new Promise<{ rawBytes: number; transferBytes: number; aborted: boolean }>((resolve) => {
    overlayPromise.then(
      () => {
        const tick = () => {
          const row = transferAudit.requests.find((r) => r.seq === seq);
          if (settled || row?.aborted) {
            resolve({ rawBytes: row?.decodedBytes ?? stats.decodedBytes, transferBytes: row?.transferBytes ?? 0, aborted: !!row?.aborted });
          } else {
            setTimeout(tick, 120);
          }
        };
        tick();
      },
      () => resolve({ rawBytes: stats.decodedBytes, transferBytes: wireBytesFor(url), aborted: true }),
    );
  });

  return {
    seq,
    overlayPromise,
    completed,
    abort: () => {
      if (!settled) controller.abort();
    },
  };
}

async function drainRest(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  initialBuffer: string,
  stats: { decodedBytes: number },
): Promise<void> {
  let buffer = initialBuffer;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      stats.decodedBytes += value.byteLength;
      buffer += decoder.decode(value, { stream: true });
      // 仅维持有界缓冲：瓦片行无需保留，逐行丢弃。
      const nl = buffer.lastIndexOf('\n');
      if (nl >= 0) buffer = buffer.slice(nl + 1);
    }
  } catch {
    /* 中断时返回已收到字节（已在 stats 中累计） */
  }
}

/** 供弱网档位选择的延迟预设（毫秒）。 */
export const DETAIL_DELAY_PRESETS = [
  { value: 120, labelKey: 'net.fast' as const },
  { value: 1500, labelKey: 'net.slow' as const },
  { value: 2500, labelKey: 'net.stale' as const },
];

export function utf8Bytes(text: string): number {
  return byteLength(text);
}
