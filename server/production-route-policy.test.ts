import assert from 'node:assert/strict';
import test from 'node:test';
import { isProductionApiRouteEnabled } from './production-route-policy.ts';

test('allows only implemented production auth and driver onboarding endpoints', () => {
  assert.equal(isProductionApiRouteEnabled('POST', '/api/auth/login'), true);
  assert.equal(isProductionApiRouteEnabled('GET', '/api/driver/cities'), true);
  assert.equal(isProductionApiRouteEnabled('POST', '/api/driver/application-documents'), true);
  assert.equal(isProductionApiRouteEnabled('GET', '/api/state'), false);
  assert.equal(isProductionApiRouteEnabled('POST', '/api/rides/request'), false);
});

test('allows operations review endpoints only with valid application IDs and methods', () => {
  const applicationId = '123e4567-e89b-42d3-a456-426614174000';
  assert.equal(isProductionApiRouteEnabled('GET', '/api/ops/driver-applications'), true);
  assert.equal(
    isProductionApiRouteEnabled(
      'GET',
      `/api/ops/driver-applications/${applicationId}/documents/license`
    ),
    true
  );
  assert.equal(
    isProductionApiRouteEnabled(
      'POST',
      `/api/ops/driver-applications/${applicationId}/review`
    ),
    true
  );
  assert.equal(
    isProductionApiRouteEnabled('POST', '/api/ops/driver-applications/not-a-uuid/review'),
    false
  );
  assert.equal(
    isProductionApiRouteEnabled(
      'DELETE',
      `/api/ops/driver-applications/${applicationId}/review`
    ),
    false
  );
});
