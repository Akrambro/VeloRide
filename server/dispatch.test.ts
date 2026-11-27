import assert from 'node:assert/strict';
import test from 'node:test';
import { pickDispatchCandidate, selectDispatchCandidate } from './dispatch.ts';

test('does not dispatch to a candidate outside the service radius', () => {
  const result = pickDispatchCandidate(
    [{ driver: 'far-away', distanceMeters: 3000, score: 1 }],
    2500
  );

  assert.equal(result, null);
});

test('ranks eligible candidates while excluding candidates outside the radius', () => {
  const result = pickDispatchCandidate(
    [
      { driver: 'outside', distanceMeters: 3000, score: 1 },
      { driver: 'eligible-but-lower-score', distanceMeters: 1800, score: 20 },
      { driver: 'preferred', distanceMeters: 2200, score: 5 },
    ],
    2500
  );

  assert.equal(result, 'preferred');
});

const nowMs = 1_800_000_000_000;
const request = {
  cityId: 'delhi',
  vehicleTypes: ['auto'] as const,
  partySize: 2,
  maxPickupDistanceMeters: 3_500,
  maxLocationAgeMs: 30_000,
  nowMs,
};

function candidate(
  driverId: string,
  overrides: Partial<Parameters<typeof selectDispatchCandidate>[0][number]> = {}
) {
  return {
    driver: driverId,
    driverId,
    cityId: 'delhi',
    vehicleType: 'auto' as const,
    approved: true,
    online: true,
    available: true,
    activeRideId: null,
    availableSeats: 3,
    locationUpdatedAtMs: nowMs - 1_000,
    distanceMeters: 1_000,
    pickupEtaSeconds: 240,
    completedRidesInFairnessWindow: 2,
    lastAssignedAtMs: nowMs - 60_000,
    ...overrides,
  };
}

test('excludes drivers who are not approved, online, available, fresh, or free', () => {
  const result = selectDispatchCandidate(
    [
      candidate('pending', { approved: false }),
      candidate('offline', { online: false }),
      candidate('busy', { activeRideId: 'ride-active' }),
      candidate('stale', { locationUpdatedAtMs: nowMs - 31_000 }),
      candidate('wrong-city', { cityId: 'noida' }),
      candidate('no-capacity', { availableSeats: 1 }),
      candidate('eligible'),
    ],
    request
  );

  assert.equal(result, 'eligible');
});

test('ranks by proximity, then assignment fairness, ETA, and stable driver ID', () => {
  const result = selectDispatchCandidate(
    [
      candidate('nearest-busy', {
        distanceMeters: 900,
        completedRidesInFairnessWindow: 10,
      }),
      candidate('nearest-fair', {
        distanceMeters: 900,
        completedRidesInFairnessWindow: 1,
        lastAssignedAtMs: nowMs - 20_000,
      }),
      candidate('nearest-fair-older', {
        distanceMeters: 900,
        completedRidesInFairnessWindow: 1,
        lastAssignedAtMs: nowMs - 40_000,
      }),
      candidate('farther', { distanceMeters: 1_100, completedRidesInFairnessWindow: 0 }),
    ],
    request
  );

  assert.equal(result, 'nearest-fair-older');
});

test('rejects invalid dispatch configuration instead of silently matching', () => {
  assert.throws(
    () => selectDispatchCandidate([], { ...request, maxLocationAgeMs: 0 }),
    /Dispatch request parameters are invalid/
  );
});
