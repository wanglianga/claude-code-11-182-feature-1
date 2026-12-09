import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  CustodyRecord,
  Lang,
  MapOverlay,
  MapRequestLog,
  NearbyResponse,
  NewKeyIssueRecord,
  TransferOrder,
  TransferPlan,
} from '../types';
import type { PlansPayload } from '../shared/transfer-catalog.d.mts';
import { DISABLED_CASE } from '../shared/transfer-catalog.mjs';
import { VEHICLES } from '../data/seed';
import { fetchNearby, fetchPlans, openDetail, transferAudit, type ActiveDetail } from '../lib/transfer';
import { useLang, useSession } from './store';

const ORDERS_KEY = 'car-transfer-orders-v1';

export type TransferPhase = 'intro' | 'plans' | 'plan' | 'done';

interface LineView {
  loading: boolean;
  overlay: MapOverlay | null;
  recognized: boolean;
  error: string | null;
  seq: number | null;
}

const lineKey = (planId: string, lineId: string) => `${planId}__${lineId}`;

function loadOrders(): TransferOrder[] {
  try {
    const raw = localStorage.getItem(ORDERS_KEY);
    const parsed = raw ? (JSON.parse(raw) as TransferOrder[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function nextOrderId(existing: TransferOrder[]): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const seq = existing.filter((o) => o.id.startsWith(`XCH-${ymd}`)).length + 1;
  return `XCH-${ymd}-${String(seq).padStart(3, '0')}`;
}

interface ConfirmInput {
  plan: TransferPlan;
  lineId: string | null;
  newVehicleId: string;
  nearbyViewed: boolean;
  recognizedMarkerId: string | null;
  requests: MapRequestLog[];
}

interface TransferStoreCtx {
  phase: TransferPhase;
  plansPayload: PlansPayload | null;
  plansError: string | null;
  plansLoading: boolean;
  plansReadyAtMs: number | null;
  startTransfer: () => Promise<void>;
  backToPlans: () => void;
  resetAll: () => void;

  selectedPlanId: string | null;
  selectPlan: (planId: string) => void;
  lineViews: Record<string, LineView>;
  selectedLineId: string | null;
  selectLine: (planId: string, lineId: string) => void;
  openLineDetail: (planId: string, lineId: string, delayMs: number) => Promise<void>;
  recognizeMarker: (planId: string, lineId: string) => void;
  detailDelayMs: number;
  setDetailDelayMs: (ms: number) => void;

  nearby: Record<string, NearbyResponse>;
  nearbyLoading: boolean;
  viewNearby: (planId: string) => Promise<void>;
  nearbyViewedPlans: Record<string, boolean>;

  orders: TransferOrder[];
  confirmOrder: (input: ConfirmInput) => TransferOrder;
  handleOrder: (orderId: string, custody: Omit<CustodyRecord, 'staffUsername' | 'staffName' | 'atMs' | 'atIso'>, keyIssue: Omit<NewKeyIssueRecord, 'staffUsername' | 'staffName' | 'atMs' | 'atIso'>) => void;
  requestsForPlan: (planId: string) => MapRequestLog[];
}

const TransferStoreContext = createContext<TransferStoreCtx | null>(null);

export function TransferProvider({ children }: { children: ReactNode }) {
  const { lang } = useLang();
  const { session } = useSession();
  const [phase, setPhase] = useState<TransferPhase>('intro');
  const [plansPayload, setPlansPayload] = useState<PlansPayload | null>(null);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansReadyAtMs, setPlansReadyAtMs] = useState<number | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [lineViews, setLineViews] = useState<Record<string, LineView>>({});
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [nearby, setNearby] = useState<Record<string, NearbyResponse>>({});
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyViewedPlans, setNearbyViewedPlans] = useState<Record<string, boolean>>({});
  const [orders, setOrders] = useState<TransferOrder[]>(loadOrders);
  const [detailDelayMs, setDetailDelayMs] = useState(120);

  // 每次打开 detail 递增令牌；旧请求的迟到响应一律忽略，且物理中断连接。
  const tokenRef = useRef(0);
  const activeRef = useRef<ActiveDetail | null>(null);
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;

  const persistOrders = (next: TransferOrder[]) => {
    setOrders(next);
    try {
      localStorage.setItem(ORDERS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const resetAll = useCallback(() => {
    activeRef.current?.abort();
    activeRef.current = null;
    tokenRef.current += 1;
    transferAudit.clear();
    setPhase('intro');
    setPlansPayload(null);
    setPlansError(null);
    setPlansReadyAtMs(null);
    setSelectedPlanId(null);
    setLineViews({});
    setSelectedLineId(null);
    setNearby({});
    setNearbyViewedPlans({});
  }, []);

  const startTransfer = useCallback(async () => {
    setPlansLoading(true);
    setPlansError(null);
    const t0 = performance.now();
    try {
      const payload = await fetchPlans();
      setPlansPayload(payload);
      setPlansReadyAtMs(Math.round((performance.now() - t0) * 100) / 100);
      transferAudit.mark('plans-selectable');
      setPhase('plans');
    } catch (err) {
      setPlansError((err as Error).message);
    } finally {
      setPlansLoading(false);
    }
  }, []);

  const backToPlans = useCallback(() => {
    // 近邻回看：返回列表不重新请求 plans（缓存命中），中断在途 detail；
    // 已选线路、已读覆盖层与认出标记均保留，重进方案后无需重选。
    activeRef.current?.abort();
    activeRef.current = null;
    setSelectedPlanId(null);
    setPhase('plans');
  }, []);

  const selectPlan = useCallback((planId: string) => {
    setSelectedPlanId(planId);
    setSelectedLineId(null);
    setPhase('plan');
  }, []);

  const patchView = (key: string, patch: Partial<LineView>) => {
    setLineViews((prev) => ({ ...prev, [key]: { ...(prev[key] ?? { loading: false, overlay: null, recognized: false, error: null, seq: null }), ...patch } }));
  };

  const openLineDetail = useCallback(
    async (planId: string, lineId: string, delayMs: number) => {
      const key = lineKey(planId, lineId);
      // 切换线路/近邻回看：中断上一个 detail，迟到响应不可能再影响界面与确认。
      activeRef.current?.abort();
      const token = tokenRef.current + 1;
      tokenRef.current = token;
      const active = openDetail(planId, lineId, delayMs);
      activeRef.current = active;
      patchView(key, { loading: true, error: null, seq: active.seq });
      try {
        const overlay = await active.overlayPromise;
        if (tokenRef.current !== token) return; // 旧线路详情迟到：直接丢弃，不写入状态
        patchView(key, { loading: false, overlay, error: null, seq: active.seq });
        transferAudit.mark(`line-readable:${key}`);
      } catch (err) {
        const aborted = (err as Error).name === 'AbortError';
        if (tokenRef.current !== token) {
          // 被切换/近邻回看中的旧请求：清掉 loading（有覆盖层则保留已读内容），标记中断留痕。
          setLineViews((prev) => {
            const cur = prev[key];
            if (!cur) return prev;
            return { ...prev, [key]: { ...cur, loading: false, error: aborted ? 'aborted' : (err as Error).message } };
          });
          return;
        }
        patchView(key, { loading: false, error: aborted ? 'aborted' : (err as Error).message });
      }
    },
    [],
  );

  const recognizeMarker = useCallback((planId: string, lineId: string) => {
    const key = lineKey(planId, lineId);
    setLineViews((prev) => {
      const view = prev[key];
      if (!view?.overlay) return prev;
      return { ...prev, [key]: { ...view, recognized: true } };
    });
  }, []);

  const selectLine = useCallback((planId: string, lineId: string) => {
    const view = lineViews[lineKey(planId, lineId)];
    // 仅当覆盖层已到达、标记已认出且线路开放时才允许选中（关闭支线/迟到详情均不可确认）。
    if (!view?.overlay || !view.recognized) return;
    const line = view.overlay.lines.find((l) => l.id === lineId);
    if (!line || line.state === 'closed') return;
    setSelectedLineId(lineId);
  }, [lineViews]);

  const viewNearby = useCallback(async (planId: string) => {
    if (nearby[planId]) {
      setNearbyViewedPlans((prev) => ({ ...prev, [planId]: true }));
      return;
    }
    setNearbyLoading(true);
    try {
      const res = await fetchNearby(planId);
      setNearby((prev) => ({ ...prev, [planId]: res }));
      setNearbyViewedPlans((prev) => ({ ...prev, [planId]: true }));
    } finally {
      setNearbyLoading(false);
    }
  }, [nearby]);

  const confirmOrder = useCallback(
    (input: ConfirmInput): TransferOrder => {
      const plan = input.plan;
      const vehicle = plan.vehicles.find((v) => v.id === input.newVehicleId);
      const disabledVehicle = VEHICLES.find((v) => v.id === DISABLED_CASE.vehicleId);
      const order: TransferOrder = {
        id: nextOrderId(orders),
        caseId: DISABLED_CASE.caseId,
        createdAtMs: Date.now(),
        createdAtIso: new Date().toISOString(),
        lang: langRef.current,
        customerName: '',
        disabledVehicleId: DISABLED_CASE.vehicleId,
        disabledVehicleName: disabledVehicle ? (langRef.current === 'ar' ? disabledVehicle.nameAr : disabledVehicle.name) : DISABLED_CASE.vehicleId,
        disabledVehiclePlate: disabledVehicle ? disabledVehicle.plate : DISABLED_CASE.vehicleId,
        disabledReason: langRef.current === 'ar' ? DISABLED_CASE.reasonAr : DISABLED_CASE.reasonZh,
        planId: plan.id,
        kind: plan.kind,
        stationId: plan.stationId,
        stationName: langRef.current === 'ar' ? plan.stationNameAr : plan.stationName,
        selectedLineId: input.lineId,
        mapRequests: input.requests,
        nearbyViewed: input.nearbyViewed,
        recognizedMarkerId: input.recognizedMarkerId,
        newVehicleId: input.newVehicleId,
        newVehicleName: vehicle ? (langRef.current === 'ar' ? vehicle.nameAr : vehicle.name) : input.newVehicleId,
        newVehicleSnapshot: vehicle as TransferOrder['newVehicleSnapshot'],
        status: 'confirmed',
      };
      persistOrders([order, ...orders]);
      setPhase('done');
      return order;
    },
    [orders],
  );

  const handleOrder = useCallback(
    (orderId: string, custody: Omit<CustodyRecord, 'staffUsername' | 'staffName' | 'atMs' | 'atIso'>, keyIssue: Omit<NewKeyIssueRecord, 'staffUsername' | 'staffName' | 'atMs' | 'atIso'>) => {
      setOrders((prev) => {
        const next = prev.map((o) => {
          if (o.id !== orderId) return o;
          const base = {
            staffUsername: session?.username ?? 'staff01',
            staffName: session?.displayName ?? '站员 · 王磊',
            atMs: Date.now(),
            atIso: new Date().toISOString(),
          };
          return {
            ...o,
            status: 'handled' as const,
            handledAtMs: Date.now(),
            custody: { ...base, ...custody },
            keyIssue: { ...base, ...keyIssue },
          };
        });
        try {
          localStorage.setItem(ORDERS_KEY, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [session],
  );

  const requestsForPlan = useCallback((planId: string) => transferAudit.forPlan(planId), []);

  const value = useMemo<TransferStoreCtx>(
    () => ({
      phase,
      plansPayload,
      plansError,
      plansLoading,
      plansReadyAtMs,
      startTransfer,
      backToPlans,
      resetAll,
      selectedPlanId,
      selectPlan,
      lineViews,
      selectedLineId,
      selectLine,
      openLineDetail,
      recognizeMarker,
      detailDelayMs,
      setDetailDelayMs,
      nearby,
      nearbyLoading,
      viewNearby,
      nearbyViewedPlans,
      orders,
      confirmOrder,
      handleOrder,
      requestsForPlan,
    }),
    [phase, plansPayload, plansError, plansLoading, plansReadyAtMs, startTransfer, backToPlans, resetAll, selectedPlanId, selectPlan, lineViews, selectedLineId, selectLine, openLineDetail, recognizeMarker, detailDelayMs, nearby, nearbyLoading, viewNearby, nearbyViewedPlans, orders, confirmOrder, handleOrder, requestsForPlan],
  );

  return <TransferStoreContext.Provider value={value}>{children}</TransferStoreContext.Provider>;
}

export function useTransferStore(): TransferStoreCtx {
  const ctx = useContext(TransferStoreContext);
  if (!ctx) throw new Error('useTransferStore must be used within TransferProvider');
  return ctx;
}
