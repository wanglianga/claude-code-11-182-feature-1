import type { MapRequestLog } from '../types';
import { useLang } from '../state/store';
import type { StringKey } from '../i18n/strings';

function fmtBytes(n: number): string {
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

const KIND_KEY: Record<MapRequestLog['kind'], StringKey> = {
  plans: 'transfer.reqKind.plans',
  detail: 'transfer.reqKind.detail',
  nearby: 'transfer.reqKind.nearby',
};

/** 真实地图请求留痕表：每次实请求的参数、等待毫秒、响应字节与中断状态。 */
export default function RequestLog({ requests, testId }: { requests: MapRequestLog[]; testId: string }) {
  const { t } = useLang();
  return (
    <div className="request-log" data-testid={testId}>
      <h4>{t('transfer.requestLog')}（{requests.length}）</h4>
      {requests.length === 0 && <p className="small muted">—</p>}
      <table className="r-table">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>{t('receipt.audit.kind')}</th>
            <th>plan / line</th>
            <th className="num">{t('receipt.audit.transfer')}</th>
            <th className="num">raw</th>
            <th className="num">{t('transfer.waitMs')}</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {requests.map((r) => (
            <tr key={r.seq} data-testid={`${testId}-row-${r.seq}`} data-kind={r.kind} data-aborted={r.aborted ? '1' : '0'}>
              <td className="num rect-code">{r.seq}</td>
              <td>{t(KIND_KEY[r.kind])}</td>
              <td className="rect-code small">{r.planId}{r.lineId ? ` / ${r.lineId}` : ''}</td>
              <td className="num rect-code">{fmtBytes(r.transferBytes)}</td>
              <td className="num rect-code">{fmtBytes(r.decodedBytes)}</td>
              <td className="num rect-code">{r.waitedMs.toFixed(0)}</td>
              <td>
                {r.aborted ? (
                  <span className="badge rejected" data-testid={`${testId}-aborted-${r.seq}`}>✕ {t('transfer.abortedTag')}</span>
                ) : r.ok ? (
                  <span className="badge released">✓ {r.status}</span>
                ) : (
                  <span className="badge">…{r.status || ''}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
