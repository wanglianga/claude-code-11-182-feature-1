import type { MapMarker, MapOverlay } from '../types';
import { useLang } from '../state/store';
import type { StringKey } from '../i18n/strings';

const MARKER_KIND_LABEL: Record<MapMarker['kind'], StringKey> = {
  origin: 'transfer.marker.origin',
  target: 'transfer.marker.target',
  stop: 'transfer.marker.stop',
  closed: 'transfer.marker.closed',
  depot: 'transfer.marker.depot',
};

function pointsToPolyline(points: { x: number; y: number }[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ');
}

/**
 * 地图覆盖层查看器：只渲染随首行到达的轻量覆盖层（主干/支线/接驳点/指定标记），
 * 不渲染持续到达的 5MiB 瓦片，保证弱网下线路与标记 1.5s 内可读。
 */
export default function MapViewer({ overlay, testIdPrefix }: { overlay: MapOverlay; testIdPrefix: string }) {
  const { lang, t } = useLang();
  const currentLine = overlay.lines.find((l) => l.id === overlay.lineId) ?? overlay.lines[0];
  const isClosed = currentLine?.state === 'closed';
  const trunk = overlay.trunk;
  const branch = overlay.branch;

  return (
    <div className="map-viewer" data-testid={`${testIdPrefix}-map`}>
      <div className="map-meta">
        <span className="badge" data-testid={`${testIdPrefix}-trunk`}>
          {t('transfer.commonTrunk')}：{lang === 'ar' ? trunk.nameAr : trunk.name}
        </span>
        <span className={`badge ${isClosed ? 'rejected' : 'released'}`} data-testid={`${testIdPrefix}-state`}>
          {isClosed ? `✕ ${t('transfer.branchClosed')}` : `✓ ${t('transfer.branchOpen')}`}
        </span>
      </div>

      <svg className="map-svg" viewBox="0 0 100 100" role="img" aria-label={lang === 'ar' ? currentLine?.nameAr : currentLine?.name}>
        {/* 主干（多条接驳线共用的走廊） */}
        <polyline
          className="map-trunk"
          points={pointsToPolyline(trunk.points)}
          fill="none"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* 当前线路支线 */}
        <polyline
          className={isClosed ? 'map-branch closed' : 'map-branch open'}
          points={pointsToPolyline([...trunk.points.slice(-1), ...branch.points])}
          fill="none"
          strokeWidth="1.2"
          strokeDasharray={isClosed ? '2.4 2' : 'none'}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {overlay.markers.map((m) => {
          const designated = m.id === overlay.designatedMarkerId;
          return (
            <g key={m.id} className={`map-marker kind-${m.kind}${designated ? ' designated' : ''}`} data-testid={`${testIdPrefix}-marker-${m.id}`}>
              {designated && <circle cx={m.x} cy={m.y} r="4.6" className="marker-ring" />}
              <circle cx={m.x} cy={m.y} r="2.4" className="marker-dot" />
              <text x={m.x} y={m.y - 3.6} className="marker-text" textAnchor="middle">
                {lang === 'ar' ? m.nameAr : m.name}
              </text>
            </g>
          );
        })}
      </svg>

      <ul className="map-legend" data-testid={`${testIdPrefix}-legend`}>
        {overlay.markers.map((m) => (
          <li key={m.id} className={m.id === overlay.designatedMarkerId ? 'is-designated' : ''} data-testid={`${testIdPrefix}-legend-${m.id}`}>
            <span className={`legend-dot kind-${m.kind}`} aria-hidden="true" />
            <span>{t(MARKER_KIND_LABEL[m.kind])}：{lang === 'ar' ? m.nameAr : m.name}</span>
            {m.id === overlay.designatedMarkerId && <span className="badge released">★ {t('transfer.designatedMarker')}</span>}
          </li>
        ))}
      </ul>

      {isClosed && (
        <div className="notice-banner warn" data-testid={`${testIdPrefix}-closed-reason`}>
          {t('transfer.closedReason')}：{lang === 'ar' ? currentLine.closedReasonAr : currentLine.closedReasonZh}
        </div>
      )}
    </div>
  );
}
