import { useEffect, useMemo, useState } from 'react';
import type { TransferPlan } from '../types';
import { useLang } from '../state/store';
import { useTransferStore } from '../state/transfer-store';
import { transferAudit, DETAIL_DELAY_PRESETS } from '../lib/transfer';
import MapViewer from '../components/MapViewer';
import RequestLog from '../components/RequestLog';

function PlanCard({ plan, onEnter }: { plan: TransferPlan; onEnter: (id: string) => void }) {
  const { lang, t } = useLang();
  const available = plan.vehicles.filter((v) => v.available);
  const isSame = plan.kind === 'same_station';
  return (
    <section className={`card plan-card ${isSame ? 'plan-same' : 'plan-cross'}`} data-testid={`plan-card-${plan.id}`} data-kind={plan.kind}>
      <div className="plan-card-head">
        <span className={`badge ${isSame ? 'released' : ''}`} data-testid={`plan-kind-${plan.id}`}>
          {isSame ? t('transfer.kind.same') : t('transfer.kind.cross')}
        </span>
        <span className="muted small">{t('transfer.district')}：{lang === 'ar' ? plan.districtAr : plan.district}</span>
      </div>
      <h3 className="plan-station">{lang === 'ar' ? plan.stationNameAr : plan.stationName}</h3>
      <div className="plan-meta small muted">
        <span data-testid={`plan-eta-${plan.id}`}>{t('transfer.eta')}：{t('transfer.minutes', { n: plan.etaMinutes })}</span>
        <span>{t('transfer.distance')}：{t('transfer.km', { n: plan.distanceKm })}</span>
        <span data-testid={`plan-cars-${plan.id}`}>{t('transfer.availableCars', { n: available.length })}</span>
      </div>
      {plan.lines.length > 0 && (
        <div className="plan-lines small">
          {plan.lines.map((l) => (
            <span key={l.id} className={`badge ${l.state === 'closed' ? 'rejected' : 'released'}`} data-testid={`plan-line-${plan.id}-${l.id}`}>
              {lang === 'ar' ? l.nameAr : l.name} · {l.state === 'closed' ? t('transfer.branchClosed') : t('transfer.branchOpen')}
            </span>
          ))}
        </div>
      )}
      {isSame && <p className="small" style={{ color: 'var(--green-800)' }} data-testid={`same-note-${plan.id}`}>✓ {t('transfer.sameNoMap')}</p>}
      <button type="button" className="btn btn-primary" data-testid={`plan-enter-${plan.id}`} onClick={() => onEnter(plan.id)}>
        {t('transfer.enter')}
      </button>
    </section>
  );
}

function LineCard({ plan, lineId }: { plan: TransferPlan; lineId: string }) {
  const { lang, t } = useLang();
  const { lineViews, openLineDetail, recognizeMarker, selectLine, selectedLineId, detailDelayMs } = useTransferStore();
  const key = `${plan.id}__${lineId}`;
  const view = lineViews[key];
  const line = plan.lines.find((l) => l.id === lineId)!;
  const closed = line.state === 'closed';
  const overlay = view?.overlay ?? null;
  const loading = view?.loading ?? false;
  const recognized = view?.recognized ?? false;
  const selected = selectedLineId === lineId;
  const trunkName = overlay
    ? (lang === 'ar' ? overlay.trunk.nameAr : overlay.trunk.name)
    : (line.id === 'LN-01' || line.id === 'LN-02'
      ? (lang === 'ar' ? 'ممر بينهاي الرئيسي' : '滨海主干走廊')
      : (lang === 'ar' ? 'خط يونتشياو بين المدن الرئيسي' : '云桥城际主干'));

  return (
    <section className={`card line-card ${closed ? 'line-closed' : 'line-open'}`} data-testid={`line-card-${lineId}`} data-state={line.state}>
      <div className="plan-card-head">
        <h3 style={{ margin: 0, fontSize: 15 }}>{lang === 'ar' ? line.nameAr : line.name}</h3>
        <span className={`badge ${closed ? 'rejected' : 'released'}`} data-testid={`line-state-${lineId}`}>
          {closed ? `✕ ${t('transfer.branchClosed')}` : `✓ ${t('transfer.branchOpen')}`}
        </span>
      </div>
      <p className="small muted" style={{ margin: '6px 0' }}>
        {t('transfer.commonTrunk')}：{trunkName}
      </p>

      <div className="line-actions">
        <button
          type="button"
          className="btn btn-outline"
          data-testid={`view-detail-${lineId}`}
          onClick={() => void openLineDetail(plan.id, lineId, detailDelayMs)}
          aria-busy={loading}
        >
          {loading ? t('transfer.viewing') : overlay ? t('transfer.reread') : t('transfer.viewDetail')}
        </button>
        {overlay && !closed && (
          <>
            <button
              type="button"
              className={`btn ${recognized ? 'btn-ghost' : 'btn-amber'}`}
              data-testid={`recognize-${lineId}`}
              aria-pressed={recognized}
              onClick={() => recognizeMarker(plan.id, lineId)}
            >
              {recognized
                ? t('transfer.markerRecognized', { name: lang === 'ar' ? overlay.markers.find((m) => m.id === overlay.designatedMarkerId)?.nameAr ?? '' : overlay.markers.find((m) => m.id === overlay.designatedMarkerId)?.name ?? '' })
                : t('transfer.recognizeMarker')}
            </button>
            <button
              type="button"
              className={`btn ${selected ? 'btn-primary' : 'btn-outline'}`}
              data-testid={`select-line-${lineId}`}
              disabled={!recognized}
              aria-pressed={selected}
              onClick={() => selectLine(plan.id, lineId)}
            >
              {t('transfer.selectLine')}
            </button>
          </>
        )}
      </div>

      {loading && (
        <div className="line-loading" data-testid={`line-loading-${lineId}`}>
          <span className="cta-spinner" aria-hidden="true" /> {t('transfer.viewing')}
        </div>
      )}
      {view?.error === 'aborted' && (
        <div className="notice-banner warn" data-testid={`line-aborted-${lineId}`}>✕ {t('transfer.aborted')}</div>
      )}
      {overlay && (
        <div data-testid={`line-detail-${lineId}`}>
          <MapViewer overlay={overlay} testIdPrefix={`map-${lineId}`} />
          {closed && <p className="small" style={{ color: 'var(--danger)' }} data-testid={`closed-hint-${lineId}`}>✕ {t('transfer.lineClosedHint')}</p>}
        </div>
      )}
    </section>
  );
}

export default function TransferPage() {
  const { lang, t } = useLang();
  const store = useTransferStore();
  const {
    phase, plansPayload, plansError, plansLoading, startTransfer, selectPlan, backToPlans, resetAll,
    selectedPlanId, lineViews, selectedLineId, nearby, nearbyLoading, viewNearby, nearbyViewedPlans,
    detailDelayMs, setDetailDelayMs, confirmOrder, requestsForPlan, orders,
  } = store;
  const [pickedVehicle, setPickedVehicle] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState('');
  const [, setTick] = useState(0);

  useEffect(() => transferAudit.subscribe(() => setTick((v) => v + 1)), []);

  const selectedPlan: TransferPlan | null = useMemo(
    () => plansPayload?.plans.find((p) => p.id === selectedPlanId) ?? null,
    [plansPayload, selectedPlanId],
  );

  useEffect(() => {
    setPickedVehicle(null);
    setConfirmError('');
  }, [selectedPlanId]);

  if (phase === 'intro') {
    return (
      <main className="customer-page">
        <div className="phone-column">
          <section className="customer-hero">
            <span className="eyebrow" data-testid="transfer-eyebrow">{t('transfer.eyebrow')}</span>
            <h1 className="customer-title" data-testid="transfer-title">{t('transfer.title')}</h1>
          </section>
          <section className="formal-notice" data-testid="transfer-intro">
            {t('transfer.introBody')}
          </section>
          <div style={{ margin: '16px' }}>
            <button type="button" className="btn btn-primary btn-lg" data-testid="start-transfer" onClick={() => void startTransfer()}>
              {t('transfer.start')}
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (phase === 'plans') {
    return (
      <main className="customer-page">
        <div className="phone-column">
          <section className="customer-hero">
            <span className="eyebrow">{t('transfer.eyebrow')}</span>
            <h1 className="customer-title" data-testid="plans-title">{t('transfer.plansTitle')}</h1>
          </section>
          {plansPayload && (
            <div className="case-banner card" data-testid="disabled-case">
              <div className="small muted">{t('transfer.caseId')}：<span className="rect-code">{plansPayload.caseId}</span></div>
              <div className="small"><strong>{plansPayload.disabled.vehicleId}</strong> · {lang === 'ar' ? plansPayload.disabled.reasonAr : plansPayload.disabled.reasonZh}</div>
              <div className="small muted rect-code" data-testid="plans-ready-ms">plans-selectable@ {transferAudit.marks['plans-selectable']?.toFixed(1) ?? '—'} ms</div>
            </div>
          )}
          {plansLoading && <div className="card" data-testid="plans-loading"><span className="cta-spinner" aria-hidden="true" /> {t('transfer.loadingPlans')}</div>}
          {plansError && (
            <div className="notice-banner warn" data-testid="plans-error">
              {plansError}
              <button type="button" className="btn btn-amber" style={{ marginInlineStart: 8 }} onClick={() => void startTransfer()}>{t('transfer.retry')}</button>
            </div>
          )}
          <div className="plan-list" data-testid="plan-list">
            {plansPayload?.plans.map((p) => <PlanCard key={p.id} plan={p} onEnter={selectPlan} />)}
          </div>
        </div>
      </main>
    );
  }

  if (phase === 'done') {
    const order = orders[0];
    return (
      <main className="customer-page">
        <div className="phone-column">
          <section className="card" data-testid="transfer-done" style={{ marginTop: 16 }}>
            <h2 className="section-title">✓ {t('transfer.doneTitle')}</h2>
            {order && (
              <>
                <div className="audit-kv"><span className="k">工单</span><span className="v rect-code" data-testid="done-order-id">{order.id}</span></div>
                <div className="audit-kv"><span className="k">{t('transfer.staff.station')}</span><span className="v">{order.stationName}</span></div>
                <div className="audit-kv"><span className="k">{t('transfer.staff.line')}</span><span className="v rect-code" data-testid="done-line">{order.selectedLineId ?? t('transfer.staff.noLine')}</span></div>
                <div className="audit-kv"><span className="k">{t('transfer.staff.newVehicle')}</span><span className="v rect-code">{order.newVehicleId} · {order.newVehicleName}</span></div>
                <div className="audit-kv"><span className="k">地图实请求</span><span className="v rect-code" data-testid="done-request-count">{order.mapRequests.length}</span></div>
              </>
            )}
            <p className="small" style={{ margin: '10px 0' }}>{t('transfer.doneHint')}</p>
            <button type="button" className="btn btn-primary btn-lg" data-testid="new-transfer" onClick={resetAll}>
              {t('transfer.newTransfer')}
            </button>
          </section>
        </div>
      </main>
    );
  }

  // phase === 'plan'
  if (!selectedPlan) return null;
  const isSame = selectedPlan.kind === 'same_station';
  const planHasOverlay = selectedPlan.lines.some((l) => lineViews[`${selectedPlan.id}__${l.id}`]?.overlay);
  const nearbyData = nearby[selectedPlan.id];
  const nearbyViewed = !!nearbyViewedPlans[selectedPlan.id];
  const planRequests = requestsForPlan(selectedPlan.id);
  const shownRequests = isSame
    ? transferAudit.requests.filter((r) => r.kind === 'plans')
    : [...transferAudit.requests.filter((r) => r.kind === 'plans'), ...planRequests];
  const selectedView = selectedLineId ? lineViews[`${selectedPlan.id}__${selectedLineId}`] : null;

  const doConfirm = () => {
    if (!pickedVehicle) {
      setConfirmError(t('transfer.needVehicle'));
      return;
    }
    if (!isSame) {
      // 旧线路详情迟到：只要当前方案还有 detail 请求在途（未成功且未中断），一律禁止确认。
      const inFlight = transferAudit.requests.some(
        (r) => r.planId === selectedPlan.id && r.kind === 'detail' && !r.ok && !r.aborted,
      );
      if (inFlight) {
        setConfirmError(t('transfer.lateBlocked'));
        return;
      }
      if (!selectedLineId || !selectedView?.overlay) {
        setConfirmError(t('transfer.needLine'));
        return;
      }
      if (!selectedView.recognized) {
        setConfirmError(t('transfer.needMarker'));
        return;
      }
      if (!nearbyViewed) {
        setConfirmError(t('transfer.nearbyTitle'));
        return;
      }
    }
    setConfirmError('');
    // 工单留痕：同站只有 plans；异站为 plans + 该方案下全部实请求，按 seq 去重并保持时间顺序。
    const planRows = isSame ? [] : planRequests;
    const seen = new Set<number>();
    const attachedRequests = [...transferAudit.requests.filter((r) => r.kind === 'plans'), ...planRows]
      .filter((r) => {
        if (seen.has(r.seq)) return false;
        seen.add(r.seq);
        return true;
      })
      .sort((a, b) => a.seq - b.seq);
    confirmOrder({
      plan: selectedPlan,
      lineId: isSame ? null : selectedLineId,
      newVehicleId: pickedVehicle,
      nearbyViewed,
      recognizedMarkerId: selectedView?.overlay?.designatedMarkerId ?? null,
      requests: attachedRequests,
    });
  };

  return (
    <main className="customer-page">
      <div className="phone-column">
        <button type="button" className="btn btn-ghost" data-testid="back-plans" onClick={backToPlans} style={{ margin: '12px 16px 0' }}>
          ← {t('transfer.backPlans')}
        </button>

        <section className="card" style={{ margin: '12px 16px 0' }} data-testid={`plan-detail-${selectedPlan.id}`}>
          <div className="plan-card-head">
            <span className={`badge ${isSame ? 'released' : ''}`}>{isSame ? t('transfer.kind.same') : t('transfer.kind.cross')}</span>
            <span className="small muted">{lang === 'ar' ? selectedPlan.districtAr : selectedPlan.district}</span>
          </div>
          <h2 style={{ margin: '8px 0', fontSize: 17 }}>{lang === 'ar' ? selectedPlan.stationNameAr : selectedPlan.stationName}</h2>
        </section>

        {!isSame && (
          <section className="card" style={{ margin: '12px 16px 0' }} data-testid="delay-panel">
            <div className="field-label">{t('transfer.delayLabel')}</div>
            <div className="delay-options" role="radiogroup">
              {DETAIL_DELAY_PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  role="radio"
                  aria-checked={detailDelayMs === p.value}
                  className={`strategy-option ${detailDelayMs === p.value ? 'is-active' : ''}`}
                  data-testid={`delay-preset-${p.value}`}
                  onClick={() => setDetailDelayMs(p.value)}
                >
                  {t(p.labelKey)}
                </button>
              ))}
            </div>
            <p className="small muted">{t('transfer.lateHint')}</p>
          </section>
        )}

        {isSame ? (
          <section className="card" style={{ margin: '12px 16px 0' }} data-testid="same-station-panel">
            <div className="notice-banner ok">✓ {t('transfer.sameNoMap')}</div>
          </section>
        ) : (
          <>
            <section style={{ margin: '14px 16px 0' }}>
              <h2 className="section-title" data-testid="lines-title"><span className="num">1</span>{t('transfer.linesTitle')}</h2>
              {selectedPlan.lines.map((l) => <LineCard key={l.id} plan={selectedPlan} lineId={l.id} />)}
            </section>

            <section className="card" style={{ margin: '12px 16px 0' }} data-testid="nearby-panel">
              <h2 className="section-title"><span className="num">2</span>{t('transfer.nearbyTitle')}</h2>
              <button
                type="button"
                className="btn btn-outline"
                data-testid="view-nearby"
                disabled={!planHasOverlay || nearbyLoading}
                onClick={() => void viewNearby(selectedPlan.id)}
              >
                {nearbyLoading ? t('transfer.nearbyLoading') : t('transfer.viewNearby')}
              </button>
              {nearbyViewed && <span className="badge released" data-testid="nearby-viewed-badge" style={{ marginInlineStart: 8 }}>✓ {t('transfer.nearbyDone')}</span>}
              {nearbyData && (
                <ul className="nearby-list" data-testid="nearby-list">
                  {nearbyData.options.map((o) => (
                    <li key={o.optionId} className="nearby-item" data-testid={`nearby-option-${o.optionId}`} data-state={o.lineState}>
                      <span className={`badge ${o.lineState === 'closed' ? 'rejected' : 'released'}`}>{o.lineState === 'closed' ? t('transfer.branchClosed') : t('transfer.branchOpen')}</span>
                      <span>{lang === 'ar' ? o.stationNameAr : o.stationName} · {lang === 'ar' ? o.lineNameAr : o.lineName}</span>
                      <span className="muted small rect-code">{o.etaMinutes == null ? t('transfer.etaNull') : t('transfer.minutes', { n: o.etaMinutes })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        <section style={{ margin: '14px 16px 0' }}>
          <h2 className="section-title" data-testid="vehicle-title"><span className="num">{isSame ? '1' : '3'}</span>{t('transfer.vehicleTitle')}</h2>
          <div className="vehicle-pick-grid" data-testid="vehicle-pick-grid">
            {selectedPlan.vehicles.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`card vehicle-pick ${pickedVehicle === v.id ? 'is-picked' : ''}`}
                data-testid={`vehicle-pick-${v.id}`}
                aria-pressed={pickedVehicle === v.id}
                disabled={!v.available}
                onClick={() => setPickedVehicle(v.id)}
              >
                <div className="plan-card-head">
                  <span className="rect-code small">{v.id}</span>
                  <span className={`badge ${v.available ? 'released' : 'rejected'}`}>{v.available ? t('transfer.available') : t('transfer.unavailable')}</span>
                </div>
                <div>{lang === 'ar' ? v.nameAr : v.name}</div>
                <div className="small muted rect-code">{v.plate} · {v.cabinetNo}</div>
                <div className="small rect-code">¥{v.deposit.toFixed(2)} / ¥{v.usageFee.toFixed(2)}</div>
              </button>
            ))}
          </div>
        </section>

        <section className="card" style={{ margin: '14px 16px 0' }} data-testid="plan-request-panel">
          <RequestLog requests={shownRequests} testId="plan-request-log" />
          {!isSame && <p className="small muted">{t('transfer.tilesNote')}</p>}
        </section>

        {confirmError && <div className="notice-banner warn" role="alert" data-testid="transfer-confirm-error" style={{ margin: '12px 16px 0' }}>⚠ {confirmError}</div>}

        <div style={{ padding: '16px 16px 40px' }}>
          <button
            type="button"
            className="btn btn-primary btn-lg"
            data-testid="transfer-confirm"
            data-ready={isSame || (!!selectedLineId && nearbyViewed) ? '1' : '0'}
            onClick={doConfirm}
          >
            {t('transfer.confirm')}
          </button>
        </div>
      </div>
    </main>
  );
}
