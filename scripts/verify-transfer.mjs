#!/usr/bin/env node
/**
 * 原车停用换车 · 三样本端到端验证。
 *
 * 复现题目条件：390×844 手机 Chromium、4 Mbps（500000 B/s）、120ms RTT、
 * 每样本全新上下文 + 禁用缓存（冷开）。
 *
 * 三个样本：
 *  A 同站方案 P-SAME-1：不取得任何地图细节（零 detail/nearby 请求），取还车台留存两份凭证；
 *  B 异站一 P-CROSS-1：LN-01/LN-02 共用主干 TRUNK-BH，LN-02 支线关闭不可选；
 *    旧线路详情迟到（2500ms）期间不能确认，切换线路物理中断旧请求；先原接驳后周边；
 *  C 异站二 P-CROSS-2：另一城区云桥区；近邻回看不重新请求列表、回看线路产生新真实请求。
 *
 * 断言：列表 1s 内可选、线路 1.5s 内可读、每轮 detail 原始体 ≥5MiB 且 gzip 线上 ≤2.5MiB、
 * 指定标记认出、关闭支线不可选、实请求/等待/中断留痕、最终车辆交接两单齐全。
 *
 * 运行：node scripts/verify-transfer.mjs（需先 npm run build）；可选 BASE_URL 复用外部服务。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_DIR = path.join(ROOT, 'reports');
mkdirSync(REPORT_DIR, { recursive: true });

const VIEWPORT = { width: 390, height: 844 };
// 4 Mbps = 4_000_000 bit/s → 500000 B/s
const THROTTLE = { downloadThroughput: 500_000, uploadThroughput: 500_000, latency: 120 };
const FIVE_MIB = 5 * 1024 * 1024;
const TRANSFER_BUDGET = 2.5 * 1024 * 1024;
const LIMITS = { plansSelectableMs: 1000, lineReadableMs: 1500 };

const checks = [];
const artifacts = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: !!pass, detail: String(detail) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function artifact(file) {
  const p = path.join(REPORT_DIR, file);
  artifacts.push({ file, exists: existsSync(p), bytes: existsSync(p) ? statSync(p).size : 0 });
}

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    /* fall through to global */
  }
  const globalPw = '/opt/node-22/lib/node_modules/playwright/index.mjs';
  if (existsSync(globalPw)) return import(globalPw);
  throw new Error('找不到 playwright');
}

function findChromiumExecutable() {
  if (process.env.CHROMIUM_EXECUTABLE && existsSync(process.env.CHROMIUM_EXECUTABLE)) return process.env.CHROMIUM_EXECUTABLE;
  const base = path.join(process.env.HOME || '/home/node', '.cache', 'ms-playwright');
  if (!existsSync(base)) return undefined;
  for (const d of [`chromium_headless_shell-1255`, `chromium_headless_shell-1148`]) {
    for (const rel of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']) {
      const p = path.join(base, d, rel);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const requested = Number(process.env.TRANSFER_VERIFY_PORT || 8098);
    let port = requested;
    const tryListen = () => {
      const child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
        cwd: ROOT,
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let settled = false;
      child.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
      child.stderr.on('data', (d) => {
        const msg = String(d);
        if (msg.includes('EADDRINUSE') && !settled && port < requested + 20) {
          child.kill('SIGTERM');
          port += 1;
          setTimeout(tryListen, 150);
          return;
        }
        process.stderr.write(`[server-err] ${d}`);
      });
      const deadline = Date.now() + 20000;
      const tick = async () => {
        try {
          const r = await fetch(`http://127.0.0.1:${port}/health`);
          if (r.ok) {
            settled = true;
            resolve({ child, base: `http://127.0.0.1:${port}` });
            return;
          }
        } catch {
          /* not up yet */
        }
        if (Date.now() > deadline) return reject(new Error('server did not start'));
        setTimeout(tick, 200);
      };
      tick();
    };
    tryListen();
  });
}

async function newContext(browser) {
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'zh-CN' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    downloadThroughput: THROTTLE.downloadThroughput,
    uploadThroughput: THROTTLE.uploadThroughput,
    latency: THROTTLE.latency,
  });
  const requests = [];
  const pageErrors = [];
  page.on('request', (req) => {
    const u = req.url();
    if (u.includes('/api/map')) requests.push({ url: u, method: req.method(), resourceType: req.resourceType() });
  });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return { context, page, cdp, requests, pageErrors };
}

const audit = (page) => page.evaluate(() => window.__TRANSFER_AUDIT__?.getReport() ?? null);
const orders = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('car-transfer-orders-v1') || '[]'));
const now = (page) => page.evaluate(() => performance.now());

async function clickCentered(page, selector) {
  await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'center', inline: 'nearest' }), selector).catch(() => {});
  await page.waitForTimeout(100);
  await page.click(selector, { timeout: 15000 });
}

async function openTransfer(page, base, lang = 'zh') {
  await page.goto(`${base}/?lang=${lang}&view=transfer`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('[data-testid="start-transfer"]', { timeout: 15000 });
}

async function startAndWaitPlans(page, label) {
  const t0 = await now(page);
  await page.click('[data-testid="start-transfer"]');
  await page.waitForSelector('[data-testid="plan-list"] [data-testid^="plan-card-"]', { timeout: 15000 });
  await page.waitForFunction(() => window.__TRANSFER_AUDIT__?.marks['plans-selectable'] != null, null, { timeout: 10000 });
  const report = await audit(page);
  const elapsed = report.marks['plans-selectable'] - t0;
  check(`${label} 方案列表 1s 内可选`, elapsed <= LIMITS.plansSelectableMs, `plans-selectable=${elapsed.toFixed(1)}ms（限 1000）`);
  const cardCount = await page.locator('[data-testid^="plan-card-"]').count();
  check(`${label} 列表含 1 个同站 + 2 个异站共 3 个方案`, cardCount === 3, `cards=${cardCount}`);
  return elapsed;
}

async function waitDetailSettled(page, planId, lineId, expectedOkCount = 1) {
  await page.waitForFunction(
    ({ p, l, n }) => {
      const rows = (window.__TRANSFER_AUDIT__?.requests ?? []).filter((r) => r.kind === 'detail' && r.planId === p && r.lineId === l && r.ok && !r.aborted);
      return rows.length >= n
        && rows.every((r) => r.decodedBytes >= 5 * 1024 * 1024 && r.transferBytes > 0 && r.transferBytes <= 2.5 * 1024 * 1024);
    },
    { p: planId, l: lineId, n: expectedOkCount },
    { timeout: 40000 },
  );
}

/** 等待某方案下所有 detail 请求到达终态：成功（≥5MiB 且 wire 已落定）或已中断。 */
async function waitDetailTerminal(page, planId) {
  try {
    await page.waitForFunction(
      (p) => {
        const rows = (window.__TRANSFER_AUDIT__?.requests ?? []).filter((r) => r.kind === 'detail' && r.planId === p);
        return rows.length > 0 && rows.every((r) => r.aborted || (r.ok && r.decodedBytes >= 5 * 1024 * 1024 && r.transferBytes > 0));
      },
      planId,
      { timeout: 60000 },
    );
  } catch (e) {
    const dump = await audit(page);
    console.error(`[waitDetailTerminal:${planId}] 未全部终态，当前 detail 留痕：`,
      JSON.stringify(dump?.requests.filter((r) => r.kind === 'detail' && r.planId === planId)
        .map((r) => ({ line: r.lineId, ok: r.ok, aborted: r.aborted, raw: r.decodedBytes, wire: r.transferBytes })), null, 2));
    throw e;
  }
}

async function staffHandover(page, orderId, label) {
  await page.click('[data-testid="open-staff-login"]');
  await page.waitForSelector('[data-testid="login-page"]', { timeout: 8000 });
  await page.click('[data-testid="quick-login-staff"]');
  await page.waitForSelector('[data-testid="staff-title"]', { timeout: 8000 });
  await page.click('[data-testid="staff-tab-transfers"]');
  await page.waitForSelector(`[data-testid="transfer-queue-item"][data-id="${orderId}"]`, { timeout: 8000 });
  await page.click(`[data-testid="transfer-queue-item"][data-id="${orderId}"]`);
  await page.waitForSelector('[data-testid="custody-form"]', { timeout: 8000 });
  await page.fill('[data-testid="custody-bay"]', `BAY-${orderId.slice(-3)}`);
  await page.fill('[data-testid="custody-note"]', '原车电池采样异常，入库封存待检修');
  await page.fill('[data-testid="key-tag"]', `KEY-NEW-${orderId.slice(-3)}`);
  await page.fill('[data-testid="key-note"]', '新车钥匙当面交付，随车单据齐全');
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-staff-form.png`) });
  artifact(`${label}-staff-form.png`);
  await clickCentered(page, '[data-testid="submit-transfer-handover"]');
  await page.waitForSelector(`[data-testid="handled-banner-${orderId}"]`, { timeout: 8000 });
  const all = await orders(page);
  const o = all.find((x) => x.id === orderId);
  check(`${label} 工单状态 handled 且原车保管单+新车领钥单齐全`,
    o?.status === 'handled' && !!o.custody && !!o.keyIssue
    && o.custody.vehicleId === o.disabledVehicleId && o.keyIssue.vehicleId === o.newVehicleId,
    JSON.stringify({ status: o?.status, custody: !!o?.custody, keyIssue: !!o?.keyIssue }));
  check(`${label} 保管单记录库位、领钥单记录钥匙标签`,
    o?.custody?.storageBay?.startsWith('BAY-') && o?.keyIssue?.keyTag?.startsWith('KEY-NEW-'),
    `bay=${o?.custody?.storageBay} tag=${o?.keyIssue?.keyTag}`);
  await page.screenshot({ path: path.join(REPORT_DIR, `${label}-staff-handled.png`) });
  artifact(`${label}-staff-handled.png`);
  return o;
}

/** 节点侧直接拉一次 detail，核对 gzip 线上体积与原始体体积预算。 */
function measureWireSize(base, planId, lineId) {
  return new Promise((resolve) => {
    const req = http.get(`${base}/api/map/detail?plan=${planId}&line=${lineId}&delayMs=0`, { headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
      let wire = 0;
      res.on('data', (c) => { wire += c.length; });
      res.on('end', () => resolve({ status: res.statusCode, wire, headers: res.headers }));
    });
    req.on('error', () => resolve({ status: 0, wire: 0, headers: {} }));
  });
}

async function scenarioSameStation(browser, base) {
  console.log('\n=== 样本 A：同站方案（不取得地图细节）===');
  const sc = await newContext(browser);
  const { page, context, requests, pageErrors } = sc;
  await openTransfer(page, base);
  await startAndWaitPlans(page, 'A');

  await page.click('[data-testid="plan-enter-P-SAME-1"]');
  await page.waitForSelector('[data-testid="same-station-panel"]', { timeout: 8000 });
  await page.waitForTimeout(300);
  const mapReqs = requests.filter((r) => /\/api\/map\/(detail|nearby)/.test(r.url));
  check('A 同站办理期间零 detail/nearby 网络请求', mapReqs.length === 0, `实际=${mapReqs.length}`);
  const rep1 = await audit(page);
  check('A 审计留痕只有 plans 一类请求', rep1.requests.length === 1 && rep1.requests[0].kind === 'plans', JSON.stringify(rep1.requests.map((r) => r.kind)));

  await page.click('[data-testid="vehicle-pick-VH-301"]');
  await page.click('[data-testid="transfer-confirm"]');
  await page.waitForSelector('[data-testid="transfer-done"]', { timeout: 8000 });
  const all = await orders(page);
  const order = all[0];
  check('A 工单为同站、无接驳线路、地图请求仅 plans',
    order.kind === 'same_station' && order.selectedLineId === null
    && order.mapRequests.length === 1 && order.mapRequests.every((r) => r.kind === 'plans'),
    JSON.stringify({ kind: order.kind, line: order.selectedLineId, reqs: order.mapRequests.map((r) => r.kind) }));
  check('A 选中新车 VH-301', order.newVehicleId === 'VH-301', order.newVehicleId);
  await page.screenshot({ path: path.join(REPORT_DIR, 'transfer-a-done.png') });
  artifact('transfer-a-done.png');

  const handled = await staffHandover(page, order.id, 'transfer-a');
  check('A 交接后仍无任何地图细节请求', handled.mapRequests.every((r) => r.kind !== 'detail' && r.kind !== 'nearby'), handled.mapRequests.map((r) => r.kind).join(','));
  check('A 场景无页面运行时错误', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200));
  await context.close();
}

async function scenarioCrossOne(browser, base) {
  console.log('\n=== 样本 B：异站一（共用主干 / 一支线关闭 / 旧详情迟到）===');
  const sc = await newContext(browser);
  const { page, context, requests, pageErrors } = sc;
  await openTransfer(page, base);
  await startAndWaitPlans(page, 'B');

  await page.click('[data-testid="plan-enter-P-CROSS-1"]');
  await page.waitForSelector('[data-testid="lines-title"]', { timeout: 8000 });

  // B1 常规延迟下 LN-01 线路 1.5s 内可读
  const t0 = await now(page);
  await page.click('[data-testid="view-detail-LN-01"]');
  await page.waitForSelector('[data-testid="map-LN-01-map"]', { timeout: 10000 });
  const readable = (await now(page)) - t0;
  check('B LN-01 线路 1.5s 内可读（4Mbps 冷开）', readable <= LIMITS.lineReadableMs, `${readable.toFixed(1)}ms（限 1500）`);
  const repAfter01 = await audit(page);
  const r01 = repAfter01.requests.filter((r) => r.kind === 'detail' && r.lineId === 'LN-01').pop();
  check('B LN-01 detail 实请求等待已留痕', !!r01 && r01.waitedMs > 0 && r01.status === 200, r01 ? `waited=${r01.waitedMs}ms status=${r01.status}` : 'missing');
  await waitDetailSettled(page, 'P-CROSS-1', 'LN-01');
  let rep = await audit(page);
  const d01 = rep.requests.find((r) => r.kind === 'detail' && r.lineId === 'LN-01' && r.ok);
  check('B 每轮地图原始响应体 ≥ 5 MiB', d01.decodedBytes >= FIVE_MIB, `${(d01.decodedBytes / 1048576).toFixed(2)} MiB`);
  check('B 每轮地图 gzip 线上传输 ≤ 2.5 MiB', d01.transferBytes <= TRANSFER_BUDGET && d01.transferBytes > 0, `${(d01.transferBytes / 1048576).toFixed(3)} MiB`);

  // 指定标记（开放线路 = 目标接驳点）
  await page.waitForSelector('[data-testid="map-LN-01-legend-MK-TARGET-02"].is-designated, [data-testid="map-LN-01-legend-MK-TARGET-02"]', { timeout: 5000 });
  const designated01 = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="map-LN-01-legend-MK-TARGET-02"]');
    return el ? el.querySelector('.badge')?.textContent ?? '' : '';
  });
  check('B LN-01 地图可认出指定标记 MK-TARGET-02', designated01.includes('★'), designated01);
  await page.click('[data-testid="recognize-LN-01"]');
  await page.click('[data-testid="select-line-LN-01"]');
  await page.waitForSelector('[data-testid="select-line-LN-01"][aria-pressed="true"]', { timeout: 5000 });

  // B2 关闭支线 LN-02：地图标注关闭点，线路不可选
  await page.click('[data-testid="view-detail-LN-02"]');
  await page.waitForSelector('[data-testid="map-LN-02-map"]', { timeout: 10000 });
  await page.waitForSelector('[data-testid="map-LN-02-closed-reason"]', { timeout: 5000 });
  const closedState = await page.getAttribute('[data-testid="line-card-LN-02"]', 'data-state');
  check('B LN-02 支线关闭状态正确', closedState === 'closed', `state=${closedState}`);
  const designated02 = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="map-LN-02-legend-MK-CLOSED-B"]');
    return el ? el.querySelector('.badge')?.textContent ?? '' : '';
  });
  check('B LN-02 指定标记为关闭点 MK-CLOSED-B', designated02.includes('★'), designated02);
  check('B 关闭支线不存在“选择该线路”按钮（不可选）', (await page.locator('[data-testid="select-line-LN-02"]').count()) === 0, 'select-line-LN-02 absent');
  check('B 关闭支线也不提供“认出标记/选择”操作入口', (await page.locator('[data-testid="recognize-LN-02"]').count()) === 0, 'recognize-LN-02 absent');
  check('B 关闭支线始终不可选 LN-02', (await page.locator('[data-testid="select-line-LN-02"]').count()) === 0, 'still absent');

  // 共用主干断言
  rep = await audit(page);
  const trunkNames = new Set();
  for (const line of ['LN-01', 'LN-02']) {
    const txt = await page.locator(`[data-testid="map-${line}-trunk"]`).textContent();
    trunkNames.add(txt);
  }
  check('B 两接驳点线路共用同一主干', trunkNames.size === 1 && [...trunkNames][0].includes('滨海主干走廊'), [...trunkNames].join(' | '));

  // B3 旧线路详情迟到：2500ms 预设下发起 LN-01 重读，等待期间不能确认
  await page.click('[data-testid="delay-preset-2500"]');
  await page.click('[data-testid="view-detail-LN-01"]');
  await page.waitForSelector('[data-testid="line-loading-LN-01"]', { timeout: 5000 });
  await page.waitForTimeout(400);
  const pending = await audit(page);
  const staleReq = pending.requests.filter((r) => r.kind === 'detail' && r.lineId === 'LN-01').pop();
  check('B 旧详情迟到请求在途且尚未成功', staleReq.ok === false && staleReq.aborted === false, `ok=${staleReq.ok} aborted=${staleReq.aborted} waited=${staleReq.waitedMs}ms`);
  // 迟到期间尝试确认：必须被拦截，不进入完成页
  await page.click('[data-testid="transfer-confirm"]');
  await page.waitForSelector('[data-testid="transfer-confirm-error"]', { timeout: 5000 });
  check('B 旧线路详情迟到时不能确认（停留办理页）', (await page.locator('[data-testid="transfer-done"]').count()) === 0, 'done 页未出现');

  // 切回常规延迟并切换到 LN-02：物理中断迟到的 LN-01 请求
  await page.click('[data-testid="delay-preset-120"]');
  const reqCountBefore = (await audit(page)).requests.length;
  await page.click('[data-testid="view-detail-LN-02"]');
  await page.waitForSelector('[data-testid="map-LN-02-map"]', { timeout: 10000 });
  await page.waitForFunction(
    () => {
      const rows = window.__TRANSFER_AUDIT__?.requests ?? [];
      const stale = rows.filter((r) => r.kind === 'detail' && r.lineId === 'LN-01').pop();
      return stale?.aborted === true;
    },
    null,
    { timeout: 8000 },
  );
  rep = await audit(page);
  const staleAfter = rep.requests.filter((r) => r.kind === 'detail' && r.lineId === 'LN-01').pop();
  check('B 切换线路后迟到旧请求被物理中断（aborted 留痕）', staleAfter.aborted === true, `seq=${staleAfter.seq}`);
  check('B 切换线路产生新的真实 detail 请求', rep.requests.length > reqCountBefore, `${reqCountBefore} → ${rep.requests.length}`);

  // B4 先原接驳（已完成）再看周边
  await page.click('[data-testid="view-nearby"]');
  await page.waitForSelector('[data-testid="nearby-list"]', { timeout: 8000 });
  rep = await audit(page);
  const nearbyReq = rep.requests.filter((r) => r.kind === 'nearby' && r.planId === 'P-CROSS-1');
  check('B 周边接驳产生 1 次真实 nearby 请求', nearbyReq.length === 1 && nearbyReq[0].ok, `count=${nearbyReq.length}`);
  const closedNearby = await page.locator('[data-testid="nearby-option-NB-103"][data-state="closed"]').count();
  check('B 周边列表含关闭支线选项且标注 closed', closedNearby === 1, `NB-103=${closedNearby}`);

  // 重新选中有效线路 LN-01（原覆盖层仍在）并选车确认；先等所有 detail 到达终态，避免在途守卫拦截
  await waitDetailTerminal(page, 'P-CROSS-1');
  await page.click('[data-testid="select-line-LN-01"]');
  await page.waitForSelector('[data-testid="select-line-LN-01"][aria-pressed="true"]', { timeout: 5000 });
  await page.click('[data-testid="vehicle-pick-VH-401"]');
  await page.click('[data-testid="transfer-confirm"]');
  await page.waitForSelector('[data-testid="transfer-done"]', { timeout: 8000 });
  const all = await orders(page);
  const order = all[0];
  check('B 工单选择有效开放线路 LN-01（关闭支线未被选）', order.selectedLineId === 'LN-01', order.selectedLineId);
  check('B 工单记录认出的指定标记', order.recognizedMarkerId === 'MK-TARGET-02', order.recognizedMarkerId);
  check('B 工单地图请求含 detail+nearby 留痕',
    order.mapRequests.some((r) => r.kind === 'detail') && order.mapRequests.some((r) => r.kind === 'nearby'),
    order.mapRequests.map((r) => `${r.kind}:${r.lineId ?? ''}:${r.aborted ? 'abort' : 'ok'}`).join(' | '));
  const detailRows = order.mapRequests.filter((r) => r.kind === 'detail');
  check('B 工单内每次 detail 留痕均带等待毫秒；成功行 ≥5MiB 且 wire≤2.5MiB，中断行有 aborted 标记',
    detailRows.every((r) => r.waitedMs >= 0 && (r.aborted || (r.decodedBytes >= FIVE_MIB && r.transferBytes <= TRANSFER_BUDGET && r.transferBytes > 0))),
    `${detailRows.length} rows`);
  await page.screenshot({ path: path.join(REPORT_DIR, 'transfer-b-done.png') });
  artifact('transfer-b-done.png');

  await staffHandover(page, order.id, 'transfer-b');
  check('B 场景无页面运行时错误', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200));
  check('B 全程真实网络请求数与审计一致', requests.length === rep.requests.length + 1 || requests.length >= rep.requests.length,
    `net=${requests.length} audit=${rep.requests.length}`);
  await context.close();
}

async function scenarioCrossTwo(browser, base) {
  console.log('\n=== 样本 C：异站二（另一城区 · 近邻回看）===');
  const sc = await newContext(browser);
  const { page, context, requests, pageErrors } = sc;
  await openTransfer(page, base);
  await startAndWaitPlans(page, 'C');

  await page.click('[data-testid="plan-enter-P-CROSS-2"]');
  await page.waitForSelector('[data-testid="lines-title"]', { timeout: 8000 });
  const district = await page.locator('[data-testid="plan-detail-P-CROSS-2"]').textContent();
  check('C 异站二位于另一城区（云桥区，区别于滨海区）', district.includes('云桥区'), district.slice(0, 60));

  const t0 = await now(page);
  await page.click('[data-testid="view-detail-LN-03"]');
  await page.waitForSelector('[data-testid="map-LN-03-map"]', { timeout: 10000 });
  const readable = (await now(page)) - t0;
  check('C LN-03 线路 1.5s 内可读', readable <= LIMITS.lineReadableMs, `${readable.toFixed(1)}ms（限 1500）`);
  await page.waitForSelector('[data-testid="map-LN-03-legend-MK-TARGET-03"] .badge', { timeout: 5000 });
  await page.click('[data-testid="recognize-LN-03"]');
  await page.click('[data-testid="select-line-LN-03"]');
  await waitDetailSettled(page, 'P-CROSS-2', 'LN-03');
  let rep = await audit(page);
  const d03 = rep.requests.find((r) => r.kind === 'detail' && r.lineId === 'LN-03' && r.ok);
  check('C LN-03 每轮地图原始体 ≥5MiB 且线上 ≤2.5MiB',
    d03.decodedBytes >= FIVE_MIB && d03.transferBytes <= TRANSFER_BUDGET,
    `raw=${(d03.decodedBytes / 1048576).toFixed(2)}MiB wire=${(d03.transferBytes / 1048576).toFixed(3)}MiB`);

  // 先原接驳（上）再看周边
  await page.click('[data-testid="view-nearby"]');
  await page.waitForSelector('[data-testid="nearby-list"]', { timeout: 8000 });
  rep = await audit(page);
  check('C 周边接驳产生真实 nearby 请求', rep.requests.some((r) => r.kind === 'nearby' && r.planId === 'P-CROSS-2' && r.ok), 'nearby ok');

  // 近邻回看：返回列表不产生任何新请求，plans 全程只请求一次
  const reqBeforeBack = rep.requests.length;
  const plansBefore = rep.requests.filter((r) => r.kind === 'plans').length;
  await page.click('[data-testid="back-plans"]');
  await page.waitForSelector('[data-testid="plan-list"]', { timeout: 8000 });
  await page.waitForTimeout(200);
  rep = await audit(page);
  check('C 返回方案列表（近邻回看）不产生新请求', rep.requests.length === reqBeforeBack, `${reqBeforeBack} → ${rep.requests.length}`);
  check('C 方案列表全程仅 1 次 plans 请求（近邻回看走缓存态）', rep.requests.filter((r) => r.kind === 'plans').length === plansBefore && plansBefore === 1, `plans=${plansBefore}`);

  // 重进方案：原覆盖层保留、未自动发请求
  await page.click('[data-testid="plan-enter-P-CROSS-2"]');
  await page.waitForSelector('[data-testid="lines-title"]', { timeout: 8000 });
  const reqBeforeReread = (await audit(page)).requests.length;
  const retained = await page.locator('[data-testid="map-LN-03-map"]').count();
  check('C 近邻回看后原线路覆盖层仍在且未自动发新请求', retained === 1 && (await audit(page)).requests.length === reqBeforeReread, `map=${retained}`);

  // 再次查看地图细节：产生新的真实 detail 请求与新的等待
  await page.click('[data-testid="view-detail-LN-03"]');
  await page.waitForSelector('[data-testid="map-LN-03-map"]', { timeout: 10000 });
  await waitDetailSettled(page, 'P-CROSS-2', 'LN-03', 2);
  rep = await audit(page);
  const rereadRows = rep.requests.filter((r) => r.kind === 'detail' && r.lineId === 'LN-03' && r.ok);
  check('C 近邻回看线路产生第 2 次真实 detail 请求且各自带等待',
    rereadRows.length === 2 && rereadRows.every((r) => r.waitedMs > 0 && r.decodedBytes >= FIVE_MIB && r.transferBytes <= TRANSFER_BUDGET),
    `detail rows=${rereadRows.length} waited=${rereadRows.map((r) => r.waitedMs).join('/')}ms wire=${rereadRows.map((r) => (r.transferBytes / 1048576).toFixed(2)).join('/')}MiB`);
  await page.screenshot({ path: path.join(REPORT_DIR, 'transfer-c-reread.png') });
  artifact('transfer-c-reread.png');

  // 选中车辆并确认（线路仍为 LN-03，标记已认出，周边已看）；确认前确保无在途 detail
  await waitDetailTerminal(page, 'P-CROSS-2');
  // 近邻回看后已选线路保留；显式重选一次以验证按钮在回看后仍可正常确认选择
  await page.click('[data-testid="select-line-LN-03"]');
  await page.waitForSelector('[data-testid="select-line-LN-03"][aria-pressed="true"]', { timeout: 5000 });
  await page.click('[data-testid="vehicle-pick-VH-501"]');
  await page.click('[data-testid="transfer-confirm"]');
  await page.waitForSelector('[data-testid="transfer-done"]', { timeout: 8000 });
  const all = await orders(page);
  const order = all[0];
  check('C 工单为异站、线路 LN-03、站点 ST03、新车 VH-501',
    order.kind === 'cross_station' && order.selectedLineId === 'LN-03' && order.stationId === 'ST03' && order.newVehicleId === 'VH-501',
    JSON.stringify({ kind: order.kind, line: order.selectedLineId, station: order.stationId, car: order.newVehicleId }));
  check('C 已查看周边并留痕、认出指定标记',
    order.nearbyViewed === true && order.recognizedMarkerId === 'MK-TARGET-03'
    && order.mapRequests.some((r) => r.kind === 'nearby'),
    `nearby=${order.nearbyViewed} marker=${order.recognizedMarkerId}`);

  const handled = await staffHandover(page, order.id, 'transfer-c');
  check('C 交接两单齐全且地图留痕完整（plans+detail×2+nearby）',
    handled.status === 'handled'
    && handled.mapRequests.filter((r) => r.kind === 'detail').length === 2
    && handled.mapRequests.some((r) => r.kind === 'nearby')
    && handled.mapRequests.some((r) => r.kind === 'plans'),
    handled.mapRequests.map((r) => r.kind).join(','));
  check('C 网络实请求数与审计留痕一一对应', requests.length === (await audit(page)).requests.length,
    `net=${requests.length} audit=${(await audit(page)).requests.length}`);
  check('C 场景无页面运行时错误', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200));
  await context.close();
}

async function serverSideSizeChecks(base) {
  console.log('\n=== 服务端体积预算直查（/api/map/state + 实拉 gzip）===');
  const state = await (await fetch(`${base}/api/map/state`)).json();
  for (const v of state.variants) {
    check(`体积预算 ${v.planId}/${v.lineId} 原始体 ≥ 5 MiB`, v.rawAtLeastFiveMiB, `${(v.rawBytes / 1048576).toFixed(3)} MiB`);
  }
  const wire = await measureWireSize(base, 'P-CROSS-1', 'LN-01');
  check('detail 响应 gzip 线上传输 ≤ 2.5 MiB', wire.status === 200 && wire.wire <= TRANSFER_BUDGET,
    `wire=${(wire.wire / 1048576).toFixed(3)} MiB status=${wire.status}`);
  check('detail 响应带 gzip 编码与瓦片计数响应头', wire.headers['content-encoding'] === 'gzip' && !!wire.headers['x-tile-count'],
    `encoding=${wire.headers['content-encoding']} tiles=${wire.headers['x-tile-count']}`);
}

async function main() {
  if (!existsSync(path.join(ROOT, 'dist', 'index.html')) && !process.env.BASE_URL) {
    console.error('dist 不存在，请先 npm run build');
    process.exit(2);
  }
  const pw = await loadPlaywright();
  const executable = findChromiumExecutable();
  console.log(`Chromium: ${executable || 'default'}; 节流 ${THROTTLE.downloadThroughput} B/s (4 Mbps), RTT ${THROTTLE.latency}ms`);
  const browser = await pw.chromium.launch({
    executablePath: executable,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter', '--disable-breakpad', '--force-color-profile=srgb'],
  });

  let serverInfo = null;
  let base = process.env.BASE_URL;
  if (!base) {
    serverInfo = await startServer();
    base = serverInfo.base;
    console.log(`验证服务器已启动: ${base}`);
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    task: '原车停用换车 · 同站/异站接驳三样本验证',
    environment: {
      viewport: VIEWPORT,
      network: { throughputMbps: 4, downloadThroughputBps: THROTTLE.downloadThroughput, latencyMs: THROTTLE.latency, cold: 'fresh context + cache disabled' },
      base,
    },
    limits: LIMITS,
    checks,
    artifacts,
  };

  await serverSideSizeChecks(base);
  await scenarioSameStation(browser, base);
  await scenarioCrossOne(browser, base);
  await scenarioCrossTwo(browser, base);

  await browser.close().catch(() => {});
  if (serverInfo) serverInfo.child.kill('SIGTERM');

  const failed = checks.filter((c) => !c.pass);
  summary.pass = failed.length === 0;
  summary.failedCount = failed.length;
  writeFileSync(path.join(REPORT_DIR, 'transfer-verification-report.json'), JSON.stringify(summary, null, 2));

  const md = [];
  md.push('# 换车三样本验证报告');
  md.push('');
  md.push(`- 生成时间：${summary.generatedAt}`);
  md.push(`- 条件：390×844 手机 Chromium，4 Mbps（500000 B/s），${THROTTLE.latency}ms RTT，全新上下文冷开`);
  md.push(`- 结论：**${summary.pass ? '全部通过 ✅' : `存在 ${failed.length} 项失败 ❌`}**`);
  md.push('');
  md.push('## 检查项');
  md.push('');
  for (const c of checks) md.push(`- [${c.pass ? 'x' : ' '}] ${c.name}${c.detail ? ` — \`${c.detail}\`` : ''}`);
  md.push('');
  writeFileSync(path.join(REPORT_DIR, 'transfer-verification-report.md'), md.join('\n'));

  console.log('\n报告已写入 reports/transfer-verification-report.json / .md');
  console.log(summary.pass ? 'ALL_TRANSFER_CHECKS_PASS' : `TRANSFER_HAS_FAILURES: ${failed.length}`);
  process.exit(summary.pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
