import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getOperationsDriverDocumentUrl,
  getSupabaseAccount,
  listOperationsDriverApplications,
  reviewDriverApplication,
  submitDriverApplication,
  SupabaseRequestError,
  uploadDriverDocument,
  verifyDriverDocuments,
} from './supabase.ts';

const configKeys = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
] as const;

test('resolves authenticated Supabase users with the server-only service key', async () => {
  const previousEnv = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; headers: Headers }> = [];
  process.env.SUPABASE_URL = 'https://veloride-test.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, headers });
    if (url.endsWith('/auth/v1/user')) {
      return Response.json({ id: 'user-123', email: 'rider@example.com' });
    }
    return Response.json([
      { id: 'user-123', display_name: 'Test Rider', phone: null, role: 'rider' },
    ]);
  };

  try {
    const account = await getSupabaseAccount('user-access-token');

    assert.equal(account.id, 'user-123');
    assert.equal(account.name, 'Test Rider');
    assert.equal(account.role, 'rider');
    assert.equal(requests[0].headers.get('apikey'), 'test-anon-key');
    assert.equal(requests[0].headers.get('authorization'), 'Bearer user-access-token');
    assert.equal(requests[1].headers.get('apikey'), 'test-service-role-key');
    assert.equal(requests[1].headers.get('authorization'), 'Bearer test-service-role-key');
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of configKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('resolves Supabase operations profiles without a driver profile', async () => {
  const previousEnv = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  process.env.SUPABASE_URL = 'https://veloride-test.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  globalThis.fetch = async (input) =>
    String(input).endsWith('/auth/v1/user')
      ? Response.json({ id: 'ops-123', email: 'ops@example.com' })
      : Response.json([
          { id: 'ops-123', display_name: 'Operations', phone: null, role: 'ops' },
        ]);

  try {
    const account = await getSupabaseAccount('ops-access-token');

    assert.equal(account.id, 'ops-123');
    assert.equal(account.role, 'ops');
    assert.equal(account.activeDriverId, null);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of configKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('lists and reviews driver applications using the operations user token', async () => {
  const previousEnv = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  process.env.SUPABASE_URL = 'https://veloride-test.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith('/rpc/ops_list_driver_applications')) {
      return Response.json([
        {
          application_id: 'application-1',
          applicant_id: 'user-123',
          applicant_name: 'Test Applicant',
          applicant_phone: null,
          city_name: 'Delhi',
          vehicle_type: 'bike',
          vehicle_model: 'Test Bike',
          registration_number: 'DL01AB1234',
          license_document_path: 'user-123/license-11111111-1111-4111-8111-111111111111.pdf',
          vehicle_document_path: 'user-123/vehicle-22222222-2222-4222-8222-222222222222.pdf',
          permit_document_path: null,
          created_at: '2026-01-01T00:00:00Z',
        },
      ]);
    }
    return Response.json({ application_id: 'application-1', status: 'approved' });
  };

  try {
    const applications = await listOperationsDriverApplications('ops-access-token');
    const reviewed = await reviewDriverApplication(
      'ops-access-token',
      'application-1',
      'approved',
      ''
    );

    assert.equal(applications[0].applicant_name, 'Test Applicant');
    assert.deepEqual(reviewed, { application_id: 'application-1', status: 'approved' });
    assert.equal(requests[0].url, 'https://veloride-test.supabase.co/rest/v1/rpc/ops_list_driver_applications');
    assert.equal(requests[1].url, 'https://veloride-test.supabase.co/rest/v1/rpc/review_driver_application');

    for (const request of requests) {
      const headers = new Headers(request.init?.headers);
      assert.equal(headers.get('apikey'), 'test-anon-key');
      assert.equal(headers.get('authorization'), 'Bearer ops-access-token');
    }
    assert.deepEqual(JSON.parse(String(requests[1].init?.body)), {
      p_application_id: 'application-1',
      p_decision: 'approved',
      p_review_note: '',
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of configKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('signs only documents from an active operations review queue', async () => {
  const previousEnv = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; headers: Headers; init?: RequestInit }> = [];
  process.env.SUPABASE_URL = 'https://veloride-test.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, headers: new Headers(init?.headers), init });
    if (url.endsWith('/rpc/ops_list_driver_applications')) {
      return Response.json([
        {
          application_id: 'application-1',
          applicant_id: 'user-123',
          applicant_name: 'Test Applicant',
          applicant_phone: null,
          city_name: 'Delhi',
          vehicle_type: 'bike',
          vehicle_model: 'Test Bike',
          registration_number: 'DL01AB1234',
          license_document_path: 'user-123/license-11111111-1111-4111-8111-111111111111.pdf',
          vehicle_document_path: 'user-123/vehicle-22222222-2222-4222-8222-222222222222.pdf',
          permit_document_path: null,
          created_at: '2026-01-01T00:00:00Z',
        },
      ]);
    }
    return Response.json({
      signedURL:
        '/object/sign/driver-verification/user-123/license-11111111-1111-4111-8111-111111111111.pdf?token=short-lived',
    });
  };

  try {
    const signedUrl = await getOperationsDriverDocumentUrl(
      'ops-access-token',
      'application-1',
      'license'
    );

    assert.equal(
      signedUrl,
      'https://veloride-test.supabase.co/storage/v1/object/sign/driver-verification/user-123/license-11111111-1111-4111-8111-111111111111.pdf?token=short-lived'
    );
    assert.equal(requests.length, 2);
    assert.equal(requests[0].headers.get('authorization'), 'Bearer ops-access-token');
    assert.equal(
      requests[1].url,
      'https://veloride-test.supabase.co/storage/v1/object/sign/driver-verification/user-123/license-11111111-1111-4111-8111-111111111111.pdf'
    );
    assert.equal(requests[1].headers.get('apikey'), 'test-service-role-key');
    assert.deepEqual(JSON.parse(String(requests[1].init?.body)), { expiresIn: 300 });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of configKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('uploads only correctly signed verification files to the private bucket', async () => {
  const previousEnv = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  process.env.SUPABASE_URL = 'https://veloride-test.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    return new Response(null, { status: 200 });
  };

  try {
    await assert.rejects(
      uploadDriverDocument('user-123', 'license', 'application/pdf', Buffer.from('not a PDF')),
      (error: unknown) => {
        assert.ok(error instanceof SupabaseRequestError);
        assert.equal(error.status, 415);
        return true;
      }
    );
    assert.equal(requests.length, 0);

    const path = await uploadDriverDocument(
      'user-123',
      'license',
      'application/pdf',
      Buffer.from('%PDF-test')
    );
    assert.match(
      path,
      /^user-123\/license-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/i
    );
    assert.equal(
      requests[0].url,
      `https://veloride-test.supabase.co/storage/v1/object/driver-verification/${path}`
    );
    const headers = new Headers(requests[0].init?.headers);
    assert.equal(headers.get('apikey'), 'test-service-role-key');
    assert.equal(headers.get('content-type'), 'application/pdf');
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of configKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('submits driver applications with the authenticated user token', async () => {
  const previousEnv = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  process.env.SUPABASE_URL = 'https://veloride-test.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return Response.json([
      {
        id: 'application-1',
        city_id: 'city-1',
        vehicle_type: 'bike',
        vehicle_model: 'Test Bike',
        registration_number: 'DL01AB1234',
        status: 'pending_review',
        review_note: null,
        created_at: '2026-01-01T00:00:00Z',
      },
    ]);
  };

  try {
    const application = await submitDriverApplication('user-access-token', 'user-123', {
      cityId: 'city-1',
      vehicleType: 'bike',
      vehicleModel: 'Test Bike',
      registrationNumber: 'DL01AB1234',
      licenseDocumentPath: 'user-123/license-document.pdf',
      vehicleDocumentPath: 'user-123/vehicle-document.pdf',
      permitDocumentPath: null,
    });

    assert.equal(application.id, 'application-1');
    assert.equal(requestUrl, 'https://veloride-test.supabase.co/rest/v1/driver_applications');
    const headers = new Headers(requestInit?.headers);
    assert.equal(headers.get('apikey'), 'test-anon-key');
    assert.equal(headers.get('authorization'), 'Bearer user-access-token');
    assert.equal(headers.get('prefer'), 'return=representation');
    assert.deepEqual(JSON.parse(String(requestInit?.body)), {
      user_id: 'user-123',
      city_id: 'city-1',
      vehicle_type: 'bike',
      vehicle_model: 'Test Bike',
      registration_number: 'DL01AB1234',
      license_document_path: 'user-123/license-document.pdf',
      vehicle_document_path: 'user-123/vehicle-document.pdf',
      permit_document_path: null,
      status: 'pending_review',
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of configKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('requires application documents to exist in the private storage bucket', async () => {
  const previousEnv = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; headers: Headers }> = [];
  process.env.SUPABASE_URL = 'https://veloride-test.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), headers: new Headers(init?.headers) });
    return Response.json({ name: 'verification-document.pdf' });
  };

  try {
    await verifyDriverDocuments('user-123', [
      'user-123/license-document.pdf',
      'user-123/vehicle-document.pdf',
    ]);
    assert.equal(requests.length, 2);
    assert.ok(
      requests.every((request) =>
        request.url.startsWith(
          'https://veloride-test.supabase.co/storage/v1/object/info/driver-verification/user-123/'
        )
      )
    );
    assert.ok(
      requests.every((request) => request.headers.get('apikey') === 'test-service-role-key')
    );

    globalThis.fetch = async () => Response.json({ message: 'Object not found' }, { status: 404 });
    await assert.rejects(
      verifyDriverDocuments('user-123', ['user-123/license-missing.pdf']),
      (error: unknown) => {
        assert.ok(error instanceof SupabaseRequestError);
        assert.equal(error.status, 400);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of configKeys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
