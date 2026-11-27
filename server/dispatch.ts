import type { VehicleType } from '../src/types/mobility.ts';

export interface DispatchCandidate<T> {
  driver: T;
  distanceMeters: number;
  score: number;
}

export interface DispatchRequest {
  cityId: string;
  vehicleTypes: readonly VehicleType[];
  partySize: number;
  maxPickupDistanceMeters: number;
  maxLocationAgeMs: number;
  nowMs: number;
}

export interface EligibleDispatchCandidate<T> {
  driver: T;
  driverId: string;
  cityId: string;
  vehicleType: VehicleType;
  approved: boolean;
  online: boolean;
  available: boolean;
  activeRideId: string | null;
  availableSeats: number;
  locationUpdatedAtMs: number;
  distanceMeters: number;
  pickupEtaSeconds: number;
  completedRidesInFairnessWindow: number;
  lastAssignedAtMs: number | null;
}

export function pickDispatchCandidate<T>(
  candidates: DispatchCandidate<T>[],
  maxRadiusMeters: number
): T | null {
  return (
    candidates
      .filter((candidate) => candidate.distanceMeters <= maxRadiusMeters)
      .sort((a, b) => a.score - b.score)[0]?.driver ?? null
  );
}

export function selectDispatchCandidate<T>(
  candidates: readonly EligibleDispatchCandidate<T>[],
  request: DispatchRequest
): T | null {
  if (!request.cityId.trim()) {
    throw new TypeError('Dispatch requires a city ID.');
  }
  if (
    request.vehicleTypes.length === 0 ||
    !Number.isInteger(request.partySize) ||
    request.partySize < 1 ||
    !Number.isFinite(request.maxPickupDistanceMeters) ||
    request.maxPickupDistanceMeters <= 0 ||
    !Number.isFinite(request.maxLocationAgeMs) ||
    request.maxLocationAgeMs <= 0 ||
    !Number.isFinite(request.nowMs)
  ) {
    throw new RangeError('Dispatch request parameters are invalid.');
  }

  const allowedVehicleTypes = new Set(request.vehicleTypes);
  const eligible = candidates.filter(
    (candidate) =>
      candidate.driverId.trim().length > 0 &&
      candidate.cityId === request.cityId &&
      allowedVehicleTypes.has(candidate.vehicleType) &&
      candidate.approved &&
      candidate.online &&
      candidate.available &&
      candidate.activeRideId === null &&
      Number.isInteger(candidate.availableSeats) &&
      candidate.availableSeats >= request.partySize &&
      Number.isFinite(candidate.locationUpdatedAtMs) &&
      candidate.locationUpdatedAtMs <= request.nowMs &&
      request.nowMs - candidate.locationUpdatedAtMs <= request.maxLocationAgeMs &&
      Number.isFinite(candidate.distanceMeters) &&
      candidate.distanceMeters >= 0 &&
      candidate.distanceMeters <= request.maxPickupDistanceMeters &&
      Number.isFinite(candidate.pickupEtaSeconds) &&
      candidate.pickupEtaSeconds >= 0 &&
      Number.isInteger(candidate.completedRidesInFairnessWindow) &&
      candidate.completedRidesInFairnessWindow >= 0 &&
      (candidate.lastAssignedAtMs === null ||
        (Number.isFinite(candidate.lastAssignedAtMs) &&
          candidate.lastAssignedAtMs <= request.nowMs))
  );

  eligible.sort(
    (a, b) =>
      a.distanceMeters - b.distanceMeters ||
      a.completedRidesInFairnessWindow - b.completedRidesInFairnessWindow ||
      (a.lastAssignedAtMs ?? Number.NEGATIVE_INFINITY) -
        (b.lastAssignedAtMs ?? Number.NEGATIVE_INFINITY) ||
      a.pickupEtaSeconds - b.pickupEtaSeconds ||
      a.driverId.localeCompare(b.driverId)
  );

  return eligible[0]?.driver ?? null;
}
