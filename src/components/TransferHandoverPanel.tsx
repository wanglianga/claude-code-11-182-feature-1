import { useState } from 'react';
import type { TransferOrder } from '../types';
import { useLang, useSession } from '../state/store';
import { useTransferStore } from '../state/transfer-store';
import RequestLog from './RequestLog';

/**
 * 取还车台换车交接：站员分别留存
 *  1) 原车保管单（入库库位/里程/电量/保管备注）
 *  2) 新车领钥单（钥匙标签/柜号/押金使用费/领钥备注）
 * 两份凭证同时落库后工单才标记 handled。
 */
export default function TransferHandoverPanel({ order }: { order: TransferOrder }) {
  const { t, lang } = useLang();
  const { session } = useSession();
  const { handleOrder } = useTransferStore();
  const [storageBay, setStorageBay] = useState(`BAY-${order.stationId}-01`);
  const [mileageKm, setMileageKm] = useState(12840);
  const [batteryPct, setBatteryPct] = useState(18);
  const [custodyNote, setCustodyNote] = useState('');
  const [keyTag, setKeyTag] = useState(`KEY-${order.newVehicleSnapshot.cabinetNo}`);
  const [keyNote, setKeyNote] = useState('');
  const [error, setError] = useState('');

  const submit = () => {
    if (!storageBay.trim() || !keyTag.trim()) {
      setError(lang === 'ar' ? 'يرجى إكمال خانة الحفظ وبطاقة المفتاح' : '请填写原车停放库位与新车钥匙标签');
      return;
    }
    handleOrder(
      order.id,
      {
        vehicleId: order.disabledVehicleId,
        plate: order.disabledVehiclePlate,
        storageBay: storageBay.trim(),
        mileageKm: Number(mileageKm) || 0,
        batteryPct: Math.min(100, Math.max(0, Number(batteryPct) || 0)),
        note: custodyNote.trim(),
      },
      {
        vehicleId: order.newVehicleSnapshot.id,
        plate: order.newVehicleSnapshot.plate,
        keyTag: keyTag.trim(),
        cabinetNo: order.newVehicleSnapshot.cabinetNo,
        deposit: order.newVehicleSnapshot.deposit,
        usageFee: order.newVehicleSnapshot.usageFee,
        note: keyNote.trim(),
      },
    );
  };

  if (order.status === 'handled' && order.custody && order.keyIssue) {
    return (
      <div className="card detail-panel" data-testid={`handled-panel-${order.id}`}>
        <div className="notice-banner ok" data-testid={`handled-banner-${order.id}`}>
          ✓ {t('transfer.staff.handled')}（{order.id} · {session?.displayName ?? ''}）
        </div>

        <section className="voucher" data-testid={`custody-voucher-${order.id}`}>
          <h2 className="section-title">🅿️ {t('transfer.staff.custodyTitle')}</h2>
          <div className="detail-meta-grid">
            <div><div className="dm-k">{t('transfer.staff.disabled')}</div><div className="dm-v rect-code">{order.disabledVehicleId} · {order.disabledVehiclePlate}</div></div>
            <div><div className="dm-k">{t('transfer.staff.storageBay')}</div><div className="dm-v rect-code" data-testid="voucher-custody-bay">{order.custody.storageBay}</div></div>
            <div><div className="dm-k">{t('transfer.staff.mileage')}</div><div className="dm-v rect-code">{order.custody.mileageKm}</div></div>
            <div><div className="dm-k">{t('transfer.staff.battery')}</div><div className="dm-v rect-code">{order.custody.batteryPct}%</div></div>
          </div>
          {order.custody.note && <p className="small">{order.custody.note}</p>}
          <p className="small muted rect-code">{order.custody.atIso} · {order.custody.staffName}</p>
        </section>

        <section className="voucher" data-testid={`key-voucher-${order.id}`}>
          <h2 className="section-title">🔑 {t('transfer.staff.keyTitle')}</h2>
          <div className="detail-meta-grid">
            <div><div className="dm-k">{t('transfer.staff.newVehicle')}</div><div className="dm-v rect-code">{order.keyIssue.vehicleId} · {order.keyIssue.plate}</div></div>
            <div><div className="dm-k">{t('staff.keyTag')}</div><div className="dm-v rect-code" data-testid="voucher-key-tag">{order.keyIssue.keyTag}</div></div>
            <div><div className="dm-k">{t('customer.card.cabinet')}</div><div className="dm-v rect-code">{order.keyIssue.cabinetNo}</div></div>
            <div><div className="dm-k">{t('customer.card.deposit')} / {t('customer.card.fee')}</div><div className="dm-v rect-code">¥{order.keyIssue.deposit} / ¥{order.keyIssue.usageFee}</div></div>
          </div>
          {order.keyIssue.note && <p className="small">{order.keyIssue.note}</p>}
          <p className="small muted rect-code">{order.keyIssue.atIso} · {order.keyIssue.staffName}</p>
        </section>

        <RequestLog requests={order.mapRequests} testId={`order-request-log-${order.id}`} />
      </div>
    );
  }

  return (
    <div className="card detail-panel" data-testid={`transfer-handover-panel-${order.id}`}>
      <div className="detail-meta-grid">
        <div><div className="dm-k">工单</div><div className="dm-v rect-code">{order.id}</div></div>
        <div><div className="dm-k">{t('transfer.staff.disabled')}</div><div className="dm-v rect-code">{order.disabledVehicleId} · {order.disabledVehiclePlate}</div></div>
        <div><div className="dm-k">{t('transfer.staff.station')}</div><div className="dm-v">{order.stationName}</div></div>
        <div><div className="dm-k">{t('transfer.staff.line')}</div><div className="dm-v rect-code" data-testid="panel-line">{order.selectedLineId ?? t('transfer.staff.noLine')}</div></div>
        <div><div className="dm-k">{t('transfer.staff.newVehicle')}</div><div className="dm-v rect-code">{order.newVehicleSnapshot.id} · {order.newVehicleSnapshot.plate}</div></div>
        <div><div className="dm-k">{t('transfer.caseId')}</div><div className="dm-v rect-code">{order.caseId}</div></div>
      </div>

      <section className="voucher" data-testid="custody-form">
        <h2 className="section-title">🅿️ {t('transfer.staff.custodyTitle')}</h2>
        <div className="form-grid-2">
          <label>
            <span className="field-label">{t('transfer.staff.storageBay')}</span>
            <input className="input" data-testid="custody-bay" value={storageBay} onChange={(e) => setStorageBay(e.target.value)} />
          </label>
          <label>
            <span className="field-label">{t('transfer.staff.mileage')}</span>
            <input className="input" type="number" min={0} data-testid="custody-mileage" value={mileageKm} onChange={(e) => setMileageKm(Number(e.target.value))} />
          </label>
          <label>
            <span className="field-label">{t('transfer.staff.battery')}</span>
            <input className="input" type="number" min={0} max={100} data-testid="custody-battery" value={batteryPct} onChange={(e) => setBatteryPct(Number(e.target.value))} />
          </label>
          <label>
            <span className="field-label">{t('transfer.staff.custodyNote')}</span>
            <input className="input" data-testid="custody-note" value={custodyNote} onChange={(e) => setCustodyNote(e.target.value)} />
          </label>
        </div>
      </section>

      <section className="voucher" data-testid="key-form">
        <h2 className="section-title">🔑 {t('transfer.staff.keyTitle')}</h2>
        <div className="form-grid-2">
          <label>
            <span className="field-label">{t('transfer.staff.keyTag')}</span>
            <input className="input" data-testid="key-tag" value={keyTag} onChange={(e) => setKeyTag(e.target.value)} />
          </label>
          <label>
            <span className="field-label">{t('transfer.staff.keyNote')}</span>
            <input className="input" data-testid="key-note" value={keyNote} onChange={(e) => setKeyNote(e.target.value)} />
          </label>
        </div>
      </section>

      <RequestLog requests={order.mapRequests} testId={`order-request-log-${order.id}`} />

      {error && <div className="notice-banner warn" role="alert" data-testid="transfer-form-error">⚠ {error}</div>}
      <div className="action-row">
        <button type="button" className="btn btn-primary btn-lg" data-testid="submit-transfer-handover" onClick={submit}>
          {t('transfer.staff.submit')}
        </button>
      </div>
    </div>
  );
}
