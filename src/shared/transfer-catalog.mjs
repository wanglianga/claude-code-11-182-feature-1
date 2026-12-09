/**
 * 换车业务共享目录（纯 ESM JavaScript）：
 * - 浏览器端由 Vite 打包进前端（类型见同目录 transfer-catalog.d.mts）；
 * - Node 端由 server.mjs / server-map.mjs 直接 import，保证前后端站点、
 *   线路、标记、车辆数据只有一份事实来源，不允许漂移。
 *
 * 拓扑约定：SVG 视口 100×100，主干（trunk）为多条接驳线共用的走廊，
 * 支线（branch）从主干分叉；支线关闭时该线路 state=closed，前端不可选。
 */

export const DISABLED_CASE = {
  caseId: 'CASE-2401',
  vehicleId: 'VH-101',
  reasonZh: '动力电池采样异常，本站停用待检修',
  reasonAr: 'خلل في أخذ عينات بطارية الجهد العالي؛ المركبة متوقفة للصيانة في هذه المحطة',
};

export const STATIONS = [
  {
    id: 'ST01',
    name: '海湾共享车辆站（3 号网点）',
    nameAr: 'محطة الخليج للسيارات المشتركة (الفرع 3)',
    district: '滨海区',
    districtAr: 'حي بينهاي',
  },
  {
    id: 'ST02',
    name: '滨河西路共享车辆站（7 号网点）',
    nameAr: 'محطة بينخه الغربية للسيارات المشتركة (الفرع 7)',
    district: '滨海区',
    districtAr: 'حي بينهاي',
  },
  {
    id: 'ST03',
    name: '云桥枢纽共享车辆站（12 号网点）',
    nameAr: 'محطة يونتشياو المحورية للسيارات المشتركة (الفرع 12)',
    district: '云桥区',
    districtAr: 'حي يونتشياو',
  },
  {
    id: 'ST04',
    name: '滨河东路共享车辆站（9 号网点）',
    nameAr: 'محطة بينخه الشرقية للسيارات المشتركة (الفرع 9)',
    district: '滨海区',
    districtAr: 'حي بينهاي',
  },
  {
    id: 'ST05',
    name: '云桥西地铁站网点（15 号网点）',
    nameAr: 'محطة مترو يونتشياو الغربية (الفرع 15)',
    district: '云桥区',
    districtAr: 'حي يونتشياو',
  },
];

export const TRUNKS = [
  {
    id: 'TRUNK-BH',
    name: '滨海主干走廊',
    nameAr: 'ممر بينهاي الرئيسي',
    points: [
      { x: 8, y: 82 },
      { x: 26, y: 70 },
      { x: 44, y: 58 },
      { x: 60, y: 46 },
      { x: 78, y: 34 },
    ],
  },
  {
    id: 'TRUNK-YQ',
    name: '云桥城际主干',
    nameAr: 'خط يونتشياو بين المدن الرئيسي',
    points: [
      { x: 6, y: 90 },
      { x: 24, y: 74 },
      { x: 42, y: 60 },
      { x: 58, y: 44 },
      { x: 74, y: 30 },
    ],
  },
];

/**
 * 异站一（ST02）：两条接驳线共用 TRUNK-BH，其中 LN-02 的支线 BR-B 关闭。
 * 异站二（ST03，另一城区）：两条接驳线均开放。
 */
export const LINES = [
  {
    id: 'LN-01',
    name: '滨河快线 A（滨河西路支线）',
    nameAr: 'خط بينخه السريع A (فرع طريق بينخه الغربي)',
    trunkId: 'TRUNK-BH',
    branchId: 'BR-A',
    state: 'open',
    closedReasonZh: '',
    closedReasonAr: '',
    branchPoints: [
      { x: 60, y: 46 },
      { x: 72, y: 52 },
      { x: 84, y: 58 },
    ],
    stops: [
      { id: 'MK-ORIGIN', name: '3 号网点正门接驳点', nameAr: 'نقطة نقل الباب الرئيسي للفرع 3', x: 8, y: 82 },
      { id: 'MK-TRUNK-1', name: '共用主干 · 滨河中路口', nameAr: 'الجذع المشترك · تقاطع طريق بينخه الأوسط', x: 44, y: 58 },
      { id: 'MK-TARGET-02', name: '7 号网点正门接驳点', nameAr: 'نقطة نقل الباب الرئيسي للفرع 7', x: 86, y: 60 },
    ],
  },
  {
    id: 'LN-02',
    name: '滨河慢线 B（云塔支线）',
    nameAr: 'خط بينخه البطيء B (فرع يونتا)',
    trunkId: 'TRUNK-BH',
    branchId: 'BR-B',
    state: 'closed',
    closedReasonZh: '云塔支线道岔施工，支线关闭，本站不可经此换乘',
    closedReasonAr: 'أعمال تحويلات على فرع يونتا؛ الفرع مغلق ولا يمكن الانتقال عبره إلى هذه المحطة',
    branchPoints: [
      { x: 60, y: 46 },
      { x: 66, y: 36 },
      { x: 72, y: 26 },
    ],
    stops: [
      { id: 'MK-ORIGIN', name: '3 号网点正门接驳点', nameAr: 'نقطة نقل الباب الرئيسي للفرع 3', x: 8, y: 82 },
      { id: 'MK-TRUNK-1', name: '共用主干 · 滨河中路口', nameAr: 'الجذع المشترك · تقاطع طريق بينخه الأوسط', x: 44, y: 58 },
      { id: 'MK-CLOSED-B', name: '云塔支线关闭点（施工围挡）', nameAr: 'نقطة إغلاق فرع يونتا (حواجز أعمال البناء)', x: 66, y: 36 },
    ],
  },
  {
    id: 'LN-03',
    name: '云桥城际线（P3 枢纽支线）',
    nameAr: 'خط يونتشياو بين المدن (فرع المحور P3)',
    trunkId: 'TRUNK-YQ',
    branchId: 'BR-C',
    state: 'open',
    closedReasonZh: '',
    closedReasonAr: '',
    branchPoints: [
      { x: 74, y: 30 },
      { x: 86, y: 24 },
      { x: 94, y: 18 },
    ],
    stops: [
      { id: 'MK-ORIGIN-YQ', name: '城际班车站接驳点', nameAr: 'نقطة نقل حافلات بين المدن', x: 6, y: 90 },
      { id: 'MK-YQ-TRUNK', name: '云桥主干 · 城南道口', nameAr: 'الجذع الرئيسي ليونتشياو · معبر جنوب المدينة', x: 42, y: 60 },
      { id: 'MK-TARGET-03', name: '云桥枢纽 P3 接驳点', nameAr: 'نقطة نقل المحور P3 في يونتشياو', x: 94, y: 18 },
    ],
  },
  {
    id: 'LN-04',
    name: '云桥夜班线（南广场支线）',
    nameAr: 'خط يونتشياو الليلي (فرع الساحة الجنوبية)',
    trunkId: 'TRUNK-YQ',
    branchId: 'BR-D',
    state: 'open',
    closedReasonZh: '',
    closedReasonAr: '',
    branchPoints: [
      { x: 58, y: 44 },
      { x: 60, y: 28 },
      { x: 72, y: 14 },
    ],
    stops: [
      { id: 'MK-ORIGIN-YQ', name: '城际班车站接驳点', nameAr: 'نقطة نقل حافلات بين المدن', x: 6, y: 90 },
      { id: 'MK-YQ-TRUNK', name: '云桥主干 · 城南道口', nameAr: 'الجذع الرئيسي ليونتشياو · معبر جنوب المدينة', x: 42, y: 60 },
      { id: 'MK-TARGET-04', name: '南广场夜班接驳点', nameAr: 'نقطة النقل الليلية بالساحة الجنوبية', x: 72, y: 14 },
    ],
  },
];

export const TRANSFER_VEHICLES = [
  // 同站库存（ST01）
  { id: 'VH-301', plate: '京A·G4102', plateAr: 'بكين A · G4102', name: '星航纯电轿车 C', nameAr: 'سيارة كهربائية ستار C', cabinetNo: 'L-07-18', deposit: 500, usageFee: 48, available: true, stationId: 'ST01' },
  { id: 'VH-302', plate: '京B·H5520', plateAr: 'بكين B · H5520', name: '山海混动旅行车 D', nameAr: 'سيارة ستيشن هجينة شانهاي D', cabinetNo: 'L-12-15', deposit: 800, usageFee: 64, available: true, stationId: 'ST01' },
  { id: 'VH-303', plate: '京A·J7781', plateAr: 'بكين A · J7781', name: '星航纯电轿车 E（保养中）', nameAr: 'سيارة كهربائية ستار E (قيد الصيانة)', cabinetNo: 'L-07-21', deposit: 500, usageFee: 48, available: false, stationId: 'ST01' },
  // 异站一库存（ST02）
  { id: 'VH-401', plate: '滨C·K2046', plateAr: 'بين C · K2046', name: '滨河纯电轿车 F', nameAr: 'سيارة بينخه الكهربائية F', cabinetNo: 'L-21-03', deposit: 520, usageFee: 50, available: true, stationId: 'ST02' },
  { id: 'VH-402', plate: '滨C·M3318', plateAr: 'بين C · M3318', name: '滨河混动 SUV G', nameAr: 'سيارة دفع رباعي هجينة بينخه G', cabinetNo: 'L-21-09', deposit: 760, usageFee: 60, available: true, stationId: 'ST02' },
  // 异站二库存（ST03，另一城区）
  { id: 'VH-501', plate: '云D·N6609', plateAr: 'يون D · N6609', name: '云桥纯电轿车 H', nameAr: 'سيارة يونتشياو الكهربائية H', cabinetNo: 'L-33-02', deposit: 540, usageFee: 52, available: true, stationId: 'ST03' },
  { id: 'VH-502', plate: '云D·P8842', plateAr: 'يون D · P8842', name: '云桥混动 SUV I', nameAr: 'سيارة دفع رباعي هجينة يونتشياو I', cabinetNo: 'L-33-11', deposit: 820, usageFee: 66, available: true, stationId: 'ST03' },
];

/** 方案轻量摘要：列表接口只下发这些字段，保证弱网下列表 1 秒内可选。 */
export const PLANS = [
  {
    id: 'P-SAME-1',
    kind: 'same_station',
    stationId: 'ST01',
    etaMinutes: 5,
    distanceKm: 0.3,
    lineIds: [],
  },
  {
    id: 'P-CROSS-1',
    kind: 'cross_station',
    stationId: 'ST02',
    etaMinutes: 35,
    distanceKm: 8.4,
    lineIds: ['LN-01', 'LN-02'],
  },
  {
    id: 'P-CROSS-2',
    kind: 'cross_station',
    stationId: 'ST03',
    etaMinutes: 62,
    distanceKm: 19.6,
    lineIds: ['LN-03', 'LN-04'],
  },
];

export const NEARBY = [
  {
    planId: 'P-CROSS-1',
    options: [
      { optionId: 'NB-101', stationId: 'ST02', lineId: 'LN-01', etaMinutes: 35 },
      { optionId: 'NB-102', stationId: 'ST04', lineId: 'LN-05', etaMinutes: 41 },
      { optionId: 'NB-103', stationId: 'ST02', lineId: 'LN-02', etaMinutes: null },
    ],
  },
  {
    planId: 'P-CROSS-2',
    options: [
      { optionId: 'NB-201', stationId: 'ST03', lineId: 'LN-03', etaMinutes: 62 },
      { optionId: 'NB-202', stationId: 'ST05', lineId: 'LN-06', etaMinutes: 70 },
      { optionId: 'NB-203', stationId: 'ST03', lineId: 'LN-04', etaMinutes: 75 },
    ],
  },
];

const EXTRA_NEARBY_LINES = [
  { id: 'LN-05', name: '滨河东路接驳线', nameAr: 'خط نقل طريق بينخه الشرقي', state: 'open' },
  { id: 'LN-06', name: '云桥西地铁接驳线', nameAr: 'خط نقل مترو يونتشياو الغربي', state: 'open' },
];

function stationById(id) {
  const s = STATIONS.find((x) => x.id === id);
  if (!s) throw new Error(`unknown station ${id}`);
  return s;
}

function lineById(id) {
  const l = LINES.find((x) => x.id === id);
  if (!l) throw new Error(`unknown line ${id}`);
  return l;
}

function lineSummary(line) {
  return { id: line.id, name: line.name, nameAr: line.nameAr, state: line.state };
}

/** /api/map/plans 响应体（轻量）。 */
export function buildPlansPayload() {
  const plans = PLANS.map((p) => {
    const station = stationById(p.stationId);
    return {
      id: p.id,
      kind: p.kind,
      stationId: station.id,
      stationName: station.name,
      stationNameAr: station.nameAr,
      district: station.district,
      districtAr: station.districtAr,
      lines: p.lineIds.map((id) => lineSummary(lineById(id))),
      vehicles: TRANSFER_VEHICLES.filter((v) => v.stationId === p.stationId).map(
        ({ stationId: _stationId, ...rest }) => rest,
      ),
      etaMinutes: p.etaMinutes,
      distanceKm: p.distanceKm,
    };
  });
  return {
    schema: 'station-transfer-plans-v1',
    caseId: DISABLED_CASE.caseId,
    disabled: {
      vehicleId: DISABLED_CASE.vehicleId,
      reasonZh: DISABLED_CASE.reasonZh,
      reasonAr: DISABLED_CASE.reasonAr,
    },
    plans,
  };
}

/**
 * 构造地图细节中的“矢量覆盖层”部分（首块下发，体积小，弱网下 1.5s 内可读）。
 * 大块瓦片由服务端在后续 NDJSON 行追加，整轮响应原始体仍 ≥ 5 MiB。
 */
export function buildOverlay(planId, lineId) {
  const plan = PLANS.find((p) => p.id === planId);
  if (!plan) throw new Error(`unknown plan ${planId}`);
  const planLines = plan.lineIds.map(lineById);
  const line = lineId ? planLines.find((l) => l.id === lineId) : planLines[0];
  if (!line) throw new Error(`line ${lineId} not in plan ${planId}`);
  const trunk = TRUNKS.find((t) => t.id === line.trunkId);
  const station = stationById(plan.stationId);

  const markers = [];
  for (const stop of line.stops) {
    let kind = 'stop';
    if (stop.id.startsWith('MK-ORIGIN')) kind = 'origin';
    else if (stop.id.startsWith('MK-TARGET')) kind = 'target';
    else if (stop.id.startsWith('MK-CLOSED')) kind = 'closed';
    markers.push({ id: stop.id, kind, name: stop.name, nameAr: stop.nameAr, x: stop.x, y: stop.y });
  }
  markers.push({
    id: `MK-DEPOT-${plan.stationId}`,
    kind: 'depot',
    name: `${station.name} · 车辆存放场`,
    nameAr: `${station.nameAr} · ساحة إيواء المركبات`,
    x: 92,
    y: 88,
  });
  const designatedMarkerId =
    line.state === 'closed'
      ? line.stops.find((s) => s.id.startsWith('MK-CLOSED'))?.id ?? line.stops[0].id
      : line.stops.find((s) => s.id.startsWith('MK-TARGET'))?.id ?? line.stops[line.stops.length - 1].id;

  return {
    schema: 'station-map-overlay-v1',
    planId,
    lineId: line.id,
    stationId: plan.stationId,
    station,
    trunk: { id: trunk.id, name: trunk.name, nameAr: trunk.nameAr, points: trunk.points },
    branch: { id: line.branchId, points: line.branchPoints },
    lines: planLines.map((l) => ({
      id: l.id,
      name: l.name,
      nameAr: l.nameAr,
      trunkId: l.trunkId,
      branchId: l.branchId,
      state: l.state,
      closedReasonZh: l.closedReasonZh,
      closedReasonAr: l.closedReasonAr,
      stops: l.stops,
    })),
    markers,
    designatedMarkerId,
  };
}

/** /api/map/nearby 响应体。 */
export function buildNearbyPayload(planId) {
  const plan = PLANS.find((p) => p.id === planId);
  if (!plan) throw new Error(`unknown plan ${planId}`);
  const entry = NEARBY.find((n) => n.planId === planId);
  const options = (entry ? entry.options : []).map((o) => {
    const station = stationById(o.stationId);
    const known = LINES.find((l) => l.id === o.lineId);
    const extra = EXTRA_NEARBY_LINES.find((l) => l.id === o.lineId);
    const lineName = known ? known.name : extra.name;
    const lineNameAr = known ? known.nameAr : extra.nameAr;
    const state = known ? known.state : extra.state;
    return {
      optionId: o.optionId,
      stationId: station.id,
      stationName: station.name,
      stationNameAr: station.nameAr,
      district: station.district,
      districtAr: station.districtAr,
      lineId: o.lineId,
      lineName,
      lineNameAr,
      lineState: state,
      etaMinutes: o.etaMinutes,
    };
  });
  return { schema: 'station-nearby-v1', planId, options };
}
