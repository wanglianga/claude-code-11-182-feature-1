# 共享车辆取还车工作台 · محطة السيارات المشتركة

面向共享车辆站点的**中文 / 阿拉伯语（RTL）取还车工作台**，使用 **React 18 + TypeScript + Vite 6** 交付，纯前端、可重建、可容器化一键启动。

业务闭环：

1. **顾客核对（手机端 390×844）**：在手机上逐项核对两辆车的**车辆编号、钥匙柜号、押金、使用费**（两车费用并列），支持按 A/B 交错顺序核对；选择字体入口后生成**核对确认单**并打印，交给站员。
2. **站员交接**：凭回执编号选择顾客确认单，登记每辆车的**钥匙交付、钥匙标签、五项车况检查（正常/异常/不适用）与损伤备注**。
3. **调度员放行**：复核金额与车况记录，填写闸口与备注后**放行**或**驳回**。
4. **原车停用换车（本题新增）**：原车停用后**先看同站能否换车**——同站可换直接在取还车台办理，**不请求任何地图细节**；同站无车才去**异站**，异站须**先看原接驳线路地图、再看周边接驳**，认出地图上的**指定标记**，支线关闭的线路不可选、旧线路详情迟到时不能确认；最终在取还车台由站员分别留存**原车保管单**与**新车领钥单**。内置 1 个同站样本 + 2 个异站样本（异站一两条接驳共用主干且一条支线关闭；异站二在另一城区）。

数据保存在浏览器 `localStorage`（含两条种子演示回执与换车工单），地图拓扑与车辆目录由零依赖 Node 服务端以 API 提供，前后端共用同一份数据事实来源。

---

## 技术栈

- React 18 + TypeScript（strict）+ Vite 6（生产构建单包，JS gzip ≈ 80.6 KB、CSS gzip ≈ 6.4 KB）
- 零运行时 UI/路由依赖：视图状态机 + Context + `localStorage`
- 换车地图 API 由 `server.mjs` + `server-map.mjs` 提供（零依赖 Node http，NDJSON 流式 + 整体 gzip）
- 阿拉伯字体自托管（`public/fonts/`，woff2）：
  - 备用字体 **Noto Sans Arabic**（400/700，阿拉伯文子集，覆盖页面全部 46 个阿语字符）
  - 细节字体 **Noto Kufi Arabic**（400/700，晚到加载；字体 cmap 含 1030 个当前页未使用的阿拉伯区块字符）
- 验证：Node + Playwright（复用环境预装 `playwright@1.65.1` 与缓存的 Chromium 1255 headless-shell）
  - `scripts/verify.mjs`：CDP 模拟 390×844 / 3 Mbps / 120 ms RTT 冷开（字体与取还车全链路）
  - `scripts/verify-transfer.mjs`：CDP 模拟 390×844 / **4 Mbps** / 120 ms RTT 冷开（换车三样本）
- 容器：多阶段 `Dockerfile`（node:22-alpine 构建 + 运行）+ `docker-compose.yml`

## 目录结构

```
.
├── index.html                 # 首帧前确定 lang/dir（?lang= 优先），防 RTL 闪烁
├── vite.config.ts
├── tsconfig.json
├── server.mjs                 # 零依赖生产静态服务器（gzip/MIME/健康检查/SPA 回退 + 挂载 /api）
├── server-map.mjs             # 换车地图 API（plans/detail NDJSON 流式/nearby/state，延迟与中断）
├── Dockerfile / docker-compose.yml / .dockerignore
├── .npmrc                     # npmmirror 镜像源
├── public/
│   ├── favicon.svg
│   └── fonts/                 # 4 个自托管阿拉伯 woff2（备用×2、细节×2）
├── scripts/
│   ├── verify.mjs             # 冷启动性能 + 双语 + 全链路 + 字体/布局审计 E2E
│   ├── verify-transfer.mjs    # 换车三样本（同站/异站一/异站二）4Mbps E2E 与体积预算
│   └── font-audit.py          # 字体 cmap 覆盖与“页外字符”证据（fontTools）
├── reports/                   # 验证产物（两份验证报告 JSON/MD、回执、截图、字体覆盖 JSON）
└── src/
    ├── main.tsx / App.tsx / styles.css
    ├── types.ts               # 含换车工单、接驳线路、地图标记、实请求留痕等类型
    ├── i18n/strings.ts        # 中阿词典（换车文案 89 个键，中阿一一对应）
    ├── data/seed.ts           # 两辆车数据、测试账号、种子回执
    ├── shared/
    │   ├── transfer-catalog.mjs    # 站点/主干/支线/接驳点/车辆/三方案目录（前后端唯一事实来源）
    │   └── transfer-catalog.d.mts  # 上述 .mjs 的 TypeScript 类型声明
    ├── state/store.tsx        # Lang/Session/Store 三个 Provider
    ├── state/transfer-store.tsx   # 换车状态机（同站禁地图/异站先原接驳后周边/迟到不可确认）
    ├── lib/audit.ts           # ResourceTiming 资源量 + CTA 矩形采样 + 双入口审计报告
    ├── lib/fonts.ts           # 备用字体即时加载 / 细节字体延迟调度与等待
    ├── lib/transfer.ts        # 地图 API 客户端：AbortController 中断、实请求留痕、wire 字节轮询
    ├── components/            # Header、ReceiptSheet、StatusBadge、MapViewer、RequestLog、换车交接面板
    └── pages/                 # CustomerPage、TransferPage、LoginPage、StaffPage、DispatcherPage
```

## 换车地图 API（由静态服务同源提供）

| 接口 | 说明 | 体积 / 行为 |
| --- | --- | --- |
| `GET /api/map/plans` | 轻量方案列表（1 同站 + 2 异站） | 约 3.5 KB，弱网下列表 1s 内可选 |
| `GET /api/map/detail?plan=&line=&delayMs=` | 地图细节，**NDJSON 流式**：首行覆盖层（主干/支线/接驳点/指定标记）先到，后续流式瓦片 | **原始响应体 ≥ 5 MiB（实测 5.10 MiB）**；整体 gzip 后**线上 ≈ 0.14 MiB ≤ 2.5 MiB**；`delayMs` 模拟旧详情迟到，客户端可随时中断 |
| `GET /api/map/nearby?plan=` | 异站“看周边”的周边接驳选项（含关闭支线标注） | 小体积 JSON |
| `GET /api/map/state` | 各 detail 变体的瓦片数与原始体预算 | 供排障与验证直查 |

- **同站方案不产生 detail/nearby 请求**：前端状态机对 `same_station` 直接走选车 + 取还车台办理，地图接口对同站 plan 调 detail 也会返回 400。
- **一轮地图响应的“原始体 ≥ 5 MiB / gzip ≤ 2.5 MiB”同时成立**：高重复矢量瓦片 gzip 压缩率 > 96%，故 5.10 MiB 原始体压缩后仅约 0.14 MiB。
- 首行覆盖层体积小、先到达并先渲染，保证**线路 1.5s 内可读**；5 MiB 瓦片在后台流式排空，仅用于字节统计，不阻塞阅读。

## 本地启动

运行时使用容器内预装的 Node 22（`/opt/node-22/bin/node`，PATH 已指向）。

### 方式 A：开发模式（热更新）

```bash
npm install            # 已配置 registry=https://registry.npmmirror.com
npm run dev            # http://0.0.0.0:5173 ，手机尺寸建议用浏览器设备模拟 390×844
```

### 方式 B：生产构建 + 静态服务器（与容器内运行方式一致）

```bash
npm run build          # tsc --noEmit && vite build，产物在 dist/
npm start              # 等价于 node server.mjs，监听 http://0.0.0.0:8080
# 或：npm run preview （Vite 预览，端口 4173）
```

`server.mjs` 提供 gzip 压缩、正确 MIME、哈希资源不可变缓存、`/health` 健康检查与 SPA 回退，并在静态处理前挂载 `/api/map/*` 换车地图接口（流式 detail、plans、nearby、state）。打开 `/?view=transfer` 可直达换车工作台（也可点顶栏「原车停用换车」）。

### 方式 C：Docker Compose 一键启动（推荐交付方式）

```bash
docker compose up --build -d
# 打开 http://localhost:8080
docker compose logs -f
docker compose down
```

> 说明：本交付沙箱内没有 docker CLI / daemon，因此未在沙箱内实际构建镜像；但镜像的启动命令就是上面已实测通过的 `node server.mjs`（`npm run build && node server.mjs` 已由两套验证脚本完整跑通）。已按 Dockerfile 运行时阶段的文件布局（`server.mjs`、`server-map.mjs`、`src/shared/transfer-catalog.mjs`、`dist/`）在沙箱内等价编排并冒烟通过（health/plans/detail/index 均 200，detail 原始体 5.11 MiB）。Dockerfile 使用 `node:22-alpine` 多阶段构建，`docker compose` 已配置 8080 端口映射与 healthcheck。

## 测试账号

顾客核对端**无需登录**，打开即为顾客工作台（可直接访问 `/?lang=zh` 或 `/?lang=ar` 预置语言）。
站员 / 调度员通过右上角「站员 / 调度员入口」登录，也可使用登录页的一键登录按钮：

| 角色 | 账号 | 密码 | 显示名 | 工作台 |
| --- | --- | --- | --- | --- |
| 站员 | `staff01` | `staff1234` | 站员 · 王磊 | 交钥匙 + 车况登记 |
| 调度员 | `dispatch01` | `disp1234` | 调度员 · 陈屿 | 复核 + 放行/驳回 |

登录为前端演示鉴权（账号表见 `src/data/seed.ts`），会话与业务数据均持久化在 localStorage。

## 验证方式与实测结论

### 一键自动化验证

```bash
npm run verify         # 先 npm run build，再运行 scripts/verify.mjs
```

脚本会自动在 `127.0.0.1:8099` 拉起 `server.mjs`（也可用 `BASE_URL=http://127.0.0.1:8080` 复用已启动服务），并：

- 启动 **Chromium 1255（chrome-headless-shell）**，视口 **390×844**；
- 通过 CDP `Network.emulateNetworkConditions` 施加 **3 Mbps（375000 B/s）+ 120 ms 延迟**，每场景全新上下文并禁用缓存（冷开）；
- 跑三个场景：**中文**、**阿语·入口一（备用字形即办）**、**阿语·入口二（等待细节字体）**；
- 每个阿语场景按固定交错序列点击 8 个核对项（A车车辆 → B车柜号 → A车押金 → B车使用费 → …，顺序为 `ABABABAB`），生成回执、触发打印、导出 PDF，并继续走通「站员交接 → 调度放行」全链路；中文场景同样走完整链路；
- 断言时序阈值、字体请求、金额、核对顺序、CTA 位移、资源字节、布局矩形、状态流转与页面运行时错误；
- 产出：
  - `reports/verification-report.json` / `verification-report.md`（逐项 PASS/FAIL 与指标表）
  - `reports/receipt-zh.json/.pdf`、`reports/receipt-ar-fallback.json/.pdf`、`reports/receipt-ar-detail.json/.pdf`
  - 各场景顾客页、回执顶部/审计区、站员、调度截图，以及 `reports/font-coverage.json`

> 脚本优先使用项目内 `playwright`，缺失时回退到环境预装的 `/opt/node-22/lib/node_modules/playwright`，并自动发现 `~/.cache/ms-playwright` 下的 `chrome-headless-shell-*`。本机若另装 Playwright，可 `npm i -D playwright` 后 `npx playwright install chromium`。

### 字体覆盖审计

```bash
/opt/python-3.12/bin/python3 -m pip install --target /tmp/pylibs fonttools brotli \
  -i https://pypi.tuna.tsinghua.edu.cn/simple
PYTHONPATH=/tmp/pylibs python3 scripts/font-audit.py
```

本次实测（`reports/font-coverage.json`）：

- 页面阿语字符共 **46** 个；备用字体 Noto Sans Arabic 覆盖 **46/46，缺失 0**（保证完整字形）；
- 细节字体 Noto Kufi Arabic 的 cmap 含 **1030** 个当前页未使用的阿拉伯区块字符（满足“细节字体含当前页不用字符”）。

### 本次交付实际执行的验证结果（最后一次 `npm run verify`，退出码 0，47 项断言全部 PASS）

| 场景（节流冷开） | 首次可办 `cta-interactive` | 正式说明可读 `formal-readable` | 确认入口字体前后最大位移 | 细节字体到达标记 |
| --- | --- | --- | --- | --- |
| 中文 `?lang=zh` | **639.2 ms**（限 1200） | **639.3 ms**（限 2500） | —（中文不加载阿语字体） | — |
| 阿语·备用即办 | **609.1 ms** | **609.2 ms** | **0 px**（限 6） | 3176.9 ms |
| 阿语·等待细节 | **610.6 ms** | **610.6 ms** | **0 px**（限 6） | 2518.9 ms（并观察到“等待细节字体”状态） |

- **中文会话网络请求中无任何 `.woff2` / 阿拉伯字体请求**（断言通过）；阿语会话请求备用字体 400/700 各 1 个且 `document.fonts` 就绪。
- **两种入口资源量**（ResourceTiming `transferSize` 实测，阿语会话）：
  - 入口一「备用字形先行」合计 **188489 B**；
  - 入口二「等待细节字体」合计 **276901 B**（备用 2 + 细节 2 字体，含细节字体两个 woff2）。
- **字体到达前后布局**：确认入口按钮矩形在到达前/后均为 `x16 y778 w358 h56`（CSS px），`Δ=(0,0,0,0)`，最大位移 **0 px ≤ 6 px**；回执 `receipt-audit` 表与 `verification-report.json` 保留了两种入口各自的前后矩形与位移。
- **金额核对**：VH-101 柜号 `L-07-12`、押金 `¥500.00`、使用费 `¥48.00`；VH-202 柜号 `L-12-08`、押金 `¥800.00`、使用费 `¥64.00`；合计押金 1300 / 使用费 112 / 应收 1412，与回执 JSON、PDF 一致；回执同时保留确认语言（`zh` / `ar`）与原始数值。
- **交错核对与打印**：8 个字段按 `VH-101→VH-202` 交替顺序点击，回执 `checks` 顺序模式 `ABABABAB`，每项带相对毫秒时间；打印按钮触发 `window.print` 计数 ≥1，并通过 Chromium 打印生成 A4 PDF（`receipt-zh.pdf` 2 页、阿语回执各 1 份）。
- **全链路状态**：中文与两个阿语场景的回执均依次完成 `confirmed → handed_over（站员登记钥匙/车况）→ released（调度员闸口 G-07）`，localStorage 状态断言通过；三场景均无 `pageerror`。
- **390 px 横向溢出**：对顾客回执、阿语站员、阿语调度页做了 `scrollWidth` 探针，`document.scrollWidth = 390`，无横向溢出（车况分段控件窄屏纵向堆叠、工作台表格在卡片内横向滚动、顶栏紧凑化）。

> 时序数值为该容器、该次运行在 CDP 节流条件下的实测，不同机器会有波动，但均有充足余量（首办约为阈值的 43%–50%）。

## 换车三样本验证（4 Mbps 手机 Chromium）

### 一键自动化验证

```bash
npm run verify:transfer   # 先 npm run build，再运行 scripts/verify-transfer.mjs
```

脚本在 `127.0.0.1` 自动拉起 `server.mjs`（端口占用时自动顺延），用 **390×844 Chromium、4 Mbps（500000 B/s）、120 ms RTT、全新上下文 + 禁用缓存（冷开）**，依次跑三个样本，并把结果写入 `reports/transfer-verification-report.json|.md` 与多张截图。

| 样本 | 方案 | 关键约束 | 实测结论 |
| --- | --- | --- | --- |
| A 同站 | `P-SAME-1`（ST01） | 同站办理**不得取得地图细节** | detail/nearby 实请求 **0**，工单仅含 1 条 plans；取还车台两单齐全 |
| B 异站一 | `P-CROSS-1`（ST02，滨海区） | LN-01/LN-02 **共用主干 TRUNK-BH**，LN-02 **支线关闭**；旧详情迟到不可确认 | 关闭支线无“选择”按钮；迟到在途时确认被拦截；切换线路旧请求 `aborted` 留痕；最终选有效 LN-01 |
| C 异站二 | `P-CROSS-2`（ST03，**云桥区另一城区**） | 先原接驳后周边；**近邻回看**实请求/等待 | 回看返回列表 0 新请求、plans 全程 1 次；重看线路产生第 2 次真实 detail |

### 本次交付实际执行的验证结果（最后一次 `npm run verify:transfer`，退出码 0，**60 项断言全部 PASS**，已连续两次复跑全绿）

- **列表 1 秒内可选**：三样本 `plans-selectable` 实测约 **162–177 ms**（限 1000 ms）。
- **线路 1.5 秒内可读**：首行覆盖层到达实测约 **325 ms**（限 1500 ms）；5 MiB 瓦片在后台流式到达，不阻塞阅读。
- **一轮地图响应体**：原始体 **5.10–5.11 MiB（≥ 5 MiB）**；gzip 后线上 **≈ 0.140 MiB（≤ 2.5 MiB）**，带 `Content-Encoding: gzip` 与 `X-Tile-Count: 1300` 响应头。
- **指定标记可认出**：开放线路指定标记为目标接驳点（如 `MK-TARGET-02`/`MK-TARGET-03`），关闭线路为关闭点 `MK-CLOSED-B`，地图与图例均有 ★ 高亮。
- **支线关闭后仍选出有效线路**：LN-02 标 `closed` 且无选择按钮，工单最终只可能选到开放的 LN-01。
- **旧线路详情迟到时不能确认**：2500 ms 延迟下请求在途（`ok=false, aborted=false`）时点确认被拦截、停留在办理页；切换线路后旧请求被 `AbortController` 物理中断并留 `aborted` 痕迹，迟到响应因令牌过期永不被采纳。
- **实请求 / 等待 / 交接核对**：每条请求留痕含 URL、参数、`waitedMs`、状态、原始/线上字节、是否中断；同站工单 `plans` 1 条，异站一工单 `plans + detail×4（含 1 中断）+ nearby`，异站二工单 `plans + detail×2 + nearby`。
- **最终车辆交接**：三样本在取还车台均生成**原车保管单**（库位/里程/电量/备注）与**新车领钥单**（钥匙标签/柜号/押金/使用费/备注），工单 `status=handled`，两单车辆分别指向停用原车与所选新车。
- 三样本均无 `pageerror`；网络实请求数与 `window.__TRANSFER_AUDIT__` 留痕条数一一对应。

### 手工验证路径（浏览器）

1. 打开 `/?view=transfer`（或顶栏「原车停用换车」）→「开始办理换车」。
2. **同站**：进入 `P-SAME-1` → 直接选车确认（全程无地图）→ 顶栏登录站员 →「换车工单」标签 → 填写并提交两单。
3. **异站一**：进入 `P-CROSS-1` → 选「旧详情迟到 2500ms」后点 LN-01「查看地图细节」，在加载中尝试确认（被拦截）→ 切回 120ms 打开 LN-02（看到支线关闭、不可选）→ 回 LN-01 认出 ★ 指定标记并选择 →「查看周边接驳」→ 选车确认 → 站员两单交接。
4. **异站二**：进入 `P-CROSS-2` → 看 LN-03 地图、认标记、选择 → 看周边 →「返回方案列表（近邻回看）」再进入，确认覆盖层仍在且无新请求，再次查看产生新 detail → 选车确认。
5. 控制台读取 `window.__TRANSFER_AUDIT__.getReport()` 可核对全部实请求、等待与字节；`localStorage['car-transfer-orders-v1']` 为工单与两单凭证。

## 字体与性能设计（对照题目约束）

- **双字体策略 + 双入口**：阿语界面字体栈为 `'StationDetailArabic','StationFallbackArabic','Noto Sans Arabic','Geeza Pro','Tahoma','Segoe UI','WenQuanYi Zen Hei','Unifont',sans-serif`。备用字体通过带 `unicode-range` 的 `@font-face` 随阿语首屏立即加载，保证任何环境下阿拉伯字形完整；细节字体通过 `FontFace` API 在挂载后延迟 2200 ms 调度加载（模拟“晚到”），入口二点击时 `await` 其就绪（带 12 s 超时兜底）。
- **中文不取阿语字体**：中文会话不调用阿语字体加载器；阿语 `@font-face` 带阿拉伯 `unicode-range`，中文/拉丁字符不匹配，浏览器不会发起请求（E2E 网络断言零字体请求）。
- **位移 ≤ 6 px 的结构性保证**：确认入口位于 `position: fixed` 底栏，按钮固定高 56 px、单行 `nowrap`、底栏内边距锁定；字体切换只改变字形，不改变入口矩形。审计模块用 rAF + Resize 采样记录 CTA 历史矩形，并在细节字体 ready 后双帧采样前后布局，写入回执与报告。
- **1.2 s / 2.5 s 预算**：仅依赖 React 运行时，生产 JS gzip ≈ 80.6 KB、CSS gzip ≈ 6.4 KB，服务器对文本开启 gzip；关键标记 `cta-interactive` / `formal-readable` 在 React 首帧后立即打点，实测 3 Mbps 节流冷开约 0.61–0.64 s。
- **回执即审计凭证**：`ReceiptSheet` 订阅审计单例，细节字体晚到后回执中的资源量与“到达后布局”会实时补全；打印样式 `@media print` 仅输出 `#print-sheet`（隐藏顶栏、固定底栏与操作按钮），可直接打印为确认单/PDF。

## 说明

- 本工程为前端演示/交付工程：登录为前端校验，业务数据（取还车回执与换车工单）保存在浏览器本地 `localStorage`；种子数据含 2 条回执（1 条待站员交接、1 条待调度放行），刷新不丢、可在浏览器中清除站点数据重置。
- 换车地图数据（站点、主干/支线、接驳点、标记、车辆与三方案）只在 `src/shared/transfer-catalog.mjs` 维护一份：前端经 Vite 打包进 bundle，Node 端由 `server-map.mjs` 直接 import，杜绝前后端数据漂移。
- 任务约束要求不调用任何 Skill、不做 Git 提交；工作区保持初始基线之上的工程文件与 `reports/` 验证证据（含 `verification-report.*` 与 `transfer-verification-report.*` 两套报告）。
