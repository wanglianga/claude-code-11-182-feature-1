export type Lang = 'zh' | 'ar';

export type Role = 'customer' | 'staff' | 'dispatcher';

export type AccountRole = 'staff' | 'dispatcher';

export interface Account {
  username: string;
  password: string;
  role: AccountRole;
  displayName: string;
  displayNameAr: string;
}

export interface Session {
  username: string;
  role: AccountRole;
  displayName: string;
}

export type VehicleFieldKey = 'vehicle' | 'cabinet' | 'deposit' | 'fee';

export interface Vehicle {
  id: string;
  /** 车牌 / 车辆编号 */
  plate: string;
  plateAr: string;
  /** 车型名称（中文） */
  name: string;
  nameAr: string;
  /** 柜号（钥匙柜 / 储物柜编号） */
  cabinetNo: string;
  /** 押金，单位 CNY */
  deposit: number;
  /** 使用费（本单报价），单位 CNY */
  usageFee: number;
  /** 费率说明 */
  rateText: string;
  rateTextAr: string;
}

export interface CheckEvent {
  vehicleId: string;
  field: VehicleFieldKey;
  /** 交错核对的全局顺序，从 1 开始 */
  order: number;
  /** 相对导航起点的毫秒时间戳 */
  atMs: number;
}

export type EntryMode = 'fallback' | 'detail';

export type ReceiptStatus = 'confirmed' | 'handed_over' | 'released' | 'rejected';

export interface ConditionItem {
  key: string;
  state: 'ok' | 'issue' | 'na';
  note?: string;
}

export interface VehicleHandover {
  vehicleId: string;
  keyHanded: boolean;
  keyTag: string;
  condition: ConditionItem[];
  damageNote: string;
}

export interface HandoverRecord {
  staffUsername: string;
  staffName: string;
  atMs: number;
  atIso: string;
  keyCount: number;
  vehicles: VehicleHandover[];
}

export interface ReleaseRecord {
  dispatcherUsername: string;
  dispatcherName: string;
  atMs: number;
  atIso: string;
  decision: 'released' | 'rejected';
  gate: string;
  note: string;
}

export interface ResourceRow {
  url: string;
  file: string;
  kind: 'document' | 'script' | 'stylesheet' | 'font' | 'image' | 'other';
  initiatorType: string;
  startTime: number;
  duration: number;
  transferSize: number;
  encodedBodySize: number;
  decodedBodySize: number;
}

export interface RectSnapshot {
  tMs: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShiftDelta {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  maxAbs: number;
}

export interface EntryProfile {
  mode: EntryMode;
  labelKey: string;
  actionableAtMs: number | null;
  confirmClickedAtMs: number | null;
  resources: ResourceRow[];
  totalTransferBytes: number;
  fontBytes: number;
  ctaBaseline: RectSnapshot | null;
  ctaBeforeFont: RectSnapshot | null;
  ctaAfterFont: RectSnapshot | null;
  shift: ShiftDelta | null;
}

export interface FontAuditReport {
  lang: Lang;
  marks: Record<string, number>;
  resources: ResourceRow[];
  ctaHistory: RectSnapshot[];
  fallbackFont: { status: string; requestedAtMs: number | null; readyAtMs: number | null; files: string[] };
  detailFont: { status: 'idle' | 'waiting' | 'loading' | 'ready' | 'timeout' | 'skipped-zh'; requestedAtMs: number | null; loadedAtMs: number | null; delayMs: number; files: string[] };
  entries: Record<EntryMode, EntryProfile>;
  landmarkRects: { id: string; before: RectSnapshot | null; after: RectSnapshot | null }[];
  printCalls: number;
  generatedAtMs: number;
}

export interface Receipt {
  id: string;
  createdAtIso: string;
  createdAtMs: number;
  lang: Lang;
  customerName: string;
  customerPhone: string;
  stationName: string;
  stationNameAr: string;
  vehicles: Vehicle[];
  checks: CheckEvent[];
  entryMode: EntryMode;
  totals: { deposit: number; usage: number; grand: number };
  status: ReceiptStatus;
  handover?: HandoverRecord;
  release?: ReleaseRecord;
  seed?: boolean;
  /** 确认时刻的审计快照；完整实时审计见 window.__STATION_AUDIT__ */
  auditSnapshot?: FontAuditReport;
}

// ============================ 原车停用 · 换车（同站 / 异站接驳） ============================

/** 方案类型：同站换车不查接驳；异站换车才需要查接驳线路。 */
export type TransferKind = 'same_station' | 'cross_station';

export type LineState = 'open' | 'closed';

/** 接驳线路上的一个上下车点（接驳点）。 */
export interface TransferStop {
  id: string;
  name: string;
  nameAr: string;
  /** 相对站点的示意坐标（0–100），用于 SVG 地图标记 */
  x: number;
  y: number;
}

/** 接驳线路：主干 + 支线；支线可能关闭，关闭后该线路不可选。 */
export interface TransferLine {
  id: string;
  name: string;
  nameAr: string;
  trunkId: string;
  branchId: string;
  state: LineState;
  closedReasonZh: string;
  closedReasonAr: string;
  stops: TransferStop[];
}

/** 可换车车辆（同站或异站库存）。 */
export interface TransferVehicle {
  id: string;
  plate: string;
  plateAr: string;
  name: string;
  nameAr: string;
  cabinetNo: string;
  deposit: number;
  usageFee: number;
  available: boolean;
}

/** 换车方案（列表接口返回的轻量数据，保证 1 秒内可选）。 */
export interface TransferPlan {
  id: string;
  kind: TransferKind;
  stationId: string;
  stationName: string;
  stationNameAr: string;
  district: string;
  districtAr: string;
  /** 同站方案无接驳线路；异站方案给出线路摘要 */
  lines: { id: string; name: string; nameAr: string; state: LineState }[];
  vehicles: TransferVehicle[];
  etaMinutes: number;
  distanceKm: number;
}

/** 地图细节中的指定标记（查看地图时必须认出）。 */
export interface MapMarker {
  id: string;
  kind: 'origin' | 'target' | 'stop' | 'closed' | 'depot';
  name: string;
  nameAr: string;
  x: number;
  y: number;
}

/** 地图细节响应：原始响应体 ≥ 5 MiB，gzip 后 ≤ 2.5 MiB；含主干/支线/标记。 */
export interface MapDetailResponse {
  schema: 'station-map-detail-v1';
  planId: string;
  stationId: string;
  generatedAtIso: string;
  trunk: { id: string; name: string; nameAr: string; points: { x: number; y: number }[] };
  lines: TransferLine[];
  markers: MapMarker[];
  /** 指定标记 id（验收时要求用户/脚本认出它） */
  designatedMarkerId: string;
  /** 底图瓦片索引（大响应体的主要来源，高重复文本可被 gzip 高效压缩） */
  tiles: { id: string; z: number; ix: number; iy: number; payload: string }[];
  tileCount: number;
  rawBytes: number;
}

/** 地图细节首行覆盖层（轻量，弱网先到达；5MiB 瓦片在后续流式行）。 */
export interface MapOverlay {
  schema: 'station-map-overlay-v1';
  planId: string;
  lineId: string;
  stationId: string;
  station: { id: string; name: string; nameAr: string; district: string; districtAr: string };
  trunk: { id: string; name: string; nameAr: string; points: { x: number; y: number }[] };
  branch: { id: string; points: { x: number; y: number }[] };
  lines: TransferLine[];
  markers: MapMarker[];
  designatedMarkerId: string;
}

/** 周边接驳方案（异站“看周边”时返回）。 */
export interface NearbyOption {
  optionId: string;
  stationId: string;
  stationName: string;
  stationNameAr: string;
  district: string;
  districtAr: string;
  lineId: string;
  lineName: string;
  lineNameAr: string;
  lineState: LineState;
  etaMinutes: number;
}

export interface NearbyResponse {
  schema: 'station-nearby-v1';
  planId: string;
  options: NearbyOption[];
}

/** 一条真实地图请求的留痕（用于核对“实请求、等待”）。 */
export interface MapRequestLog {
  seq: number;
  atMs: number;
  atIso: string;
  url: string;
  kind: 'plans' | 'detail' | 'nearby';
  planId: string;
  lineId?: string;
  params: Record<string, string>;
  status: number;
  ok: boolean;
  /** 等待毫秒（发起至响应头/体返回） */
  waitedMs: number;
  /** 解压后响应体字节 */
  decodedBytes: number;
  /** 网络传输字节（gzip 后） */
  transferBytes: number;
  aborted: boolean;
  /** 该响应中需要认出的指定标记 */
  designatedMarkerId?: string;
}

/** 原车保管记录（站员在取还车台留存）。 */
export interface CustodyRecord {
  staffUsername: string;
  staffName: string;
  atMs: number;
  atIso: string;
  vehicleId: string;
  plate: string;
  storageBay: string;
  mileageKm: number;
  batteryPct: number;
  note: string;
}

/** 新车领钥记录（站员在取还车台留存）。 */
export interface NewKeyIssueRecord {
  staffUsername: string;
  staffName: string;
  atMs: number;
  atIso: string;
  vehicleId: string;
  plate: string;
  keyTag: string;
  cabinetNo: string;
  deposit: number;
  usageFee: number;
  note: string;
}

/** 一次换车的完整工单。 */
export interface TransferOrder {
  id: string;
  caseId: string;
  createdAtMs: number;
  createdAtIso: string;
  lang: Lang;
  customerName: string;
  disabledVehicleId: string;
  disabledVehicleName: string;
  disabledReason: string;
  planId: string;
  kind: TransferKind;
  stationId: string;
  stationName: string;
  /** 异站选定的有效接驳线路（同站为 null） */
  selectedLineId: string | null;
  /** 近邻回看 / 周边查看次数与请求留痕 */
  mapRequests: MapRequestLog[];
  nearbyViewed: boolean;
  /** 地图细节中认出的指定标记 */
  recognizedMarkerId: string | null;
  /** 选中的新车 */
  newVehicleId: string;
  newVehicleName: string;
  /** 新车完整快照（站员领钥单直接使用，避免跨请求依赖目录接口） */
  newVehicleSnapshot: TransferVehicle;
  /** 停用原车车牌（取自已确认回执目录） */
  disabledVehiclePlate: string;
  status: 'selecting' | 'confirmed' | 'handled';
  custody?: CustodyRecord;
  keyIssue?: NewKeyIssueRecord;
  handledAtMs?: number;
}
