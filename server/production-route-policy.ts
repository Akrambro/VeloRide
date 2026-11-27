const OPERATION_ID = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

const enabledProductionRoutes: Array<{ method: string; path: string | RegExp }> = [
  { method: 'GET', path: '/api/config' },
  { method: 'GET', path: '/api/health/live' },
  { method: 'GET', path: '/api/health/ready' },
  { method: 'POST', path: '/api/auth/login' },
  { method: 'POST', path: '/api/auth/register' },
  { method: 'POST', path: '/api/auth/logout' },
  { method: 'GET', path: '/api/auth/session' },
  { method: 'POST', path: '/api/auth/refresh' },
  { method: 'GET', path: '/api/driver/cities' },
  { method: 'GET', path: '/api/driver/application' },
  { method: 'POST', path: '/api/driver/application' },
  { method: 'POST', path: '/api/driver/application-documents' },
  { method: 'DELETE', path: '/api/driver/application-documents' },
  { method: 'GET', path: '/api/ops/driver-applications' },
  {
    method: 'GET',
    path: new RegExp(
      `^/api/ops/driver-applications/${OPERATION_ID}/documents/(license|vehicle|permit)$`,
      'i'
    ),
  },
  {
    method: 'POST',
    path: new RegExp(`^/api/ops/driver-applications/${OPERATION_ID}/review$`, 'i'),
  },
];

export function isProductionApiRouteEnabled(method: string, path: string): boolean {
  return enabledProductionRoutes.some(
    (route) =>
      route.method === method.toUpperCase() &&
      (typeof route.path === 'string' ? route.path === path : route.path.test(path))
  );
}
