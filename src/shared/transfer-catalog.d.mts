import type {
  LineState,
  MapMarker,
  MapOverlay,
  NearbyResponse,
  TransferLine,
  TransferPlan,
  TransferStop,
  TransferVehicle,
} from '../types';

export type { MapOverlay };

export interface DisabledCase {
  caseId: string;
  vehicleId: string;
  reasonZh: string;
  reasonAr: string;
}

export interface StationInfo {
  id: string;
  name: string;
  nameAr: string;
  district: string;
  districtAr: string;
}

export interface TrunkInfo {
  id: string;
  name: string;
  nameAr: string;
  points: { x: number; y: number }[];
}

export interface CatalogLine extends Omit<TransferLine, 'stops'> {
  branchPoints: { x: number; y: number }[];
  stops: TransferStop[];
}

export interface CatalogVehicle extends TransferVehicle {
  stationId: string;
}

export interface PlansPayload {
  schema: 'station-transfer-plans-v1';
  caseId: string;
  disabled: { vehicleId: string; reasonZh: string; reasonAr: string };
  plans: TransferPlan[];
}

export const DISABLED_CASE: DisabledCase;
export const STATIONS: StationInfo[];
export const TRUNKS: TrunkInfo[];
export const LINES: CatalogLine[];
export const TRANSFER_VEHICLES: CatalogVehicle[];
export const PLANS: {
  id: string;
  kind: 'same_station' | 'cross_station';
  stationId: string;
  etaMinutes: number;
  distanceKm: number;
  lineIds: string[];
}[];
export function buildPlansPayload(): PlansPayload;
export function buildOverlay(planId: string, lineId?: string | null): MapOverlay;
export function buildNearbyPayload(planId: string): NearbyResponse;
