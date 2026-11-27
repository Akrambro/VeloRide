import crypto from 'node:crypto';
import type { StoredAccount } from './store.ts';

interface SupabaseSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: {
    id: string;
    email?: string;
  };
}

interface SupabaseAuthUser {
  id: string;
  email?: string;
}

interface SupabaseProfileRow {
  id: string;
  display_name: string;
  phone: string | null;
  role: 'rider' | 'driver' | 'ops';
}

export interface SupabaseCity {
  id: string;
  slug: string;
  name: string;
}

export interface SupabaseDriverApplication {
  id: string;
  city_id: string;
  vehicle_type: 'bike' | 'auto' | 'cab';
  vehicle_model: string;
  registration_number: string;
  status: 'pending_review' | 'approved' | 'rejected';
  review_note: string | null;
  created_at: string;
}

export interface OperationsDriverApplication {
  application_id: string;
  applicant_id: string;
  applicant_name: string;
  applicant_phone: string | null;
  city_name: string;
  vehicle_type: 'bike' | 'auto' | 'cab';
  vehicle_model: string;
  registration_number: string;
  license_document_path: string;
  vehicle_document_path: string;
  permit_document_path: string | null;
  created_at: string;
}

export type DriverApplicationDecision = 'approved' | 'rejected';

export interface DriverApplicationInput {
  cityId: string;
  vehicleType: 'bike' | 'auto' | 'cab';
  vehicleModel: string;
  registrationNumber: string;
  licenseDocumentPath: string;
  vehicleDocumentPath: string;
  permitDocumentPath: string | null;
}

export type DriverDocumentKind = 'license' | 'vehicle' | 'permit';

export class SupabaseRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'SupabaseRequestError';
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !anonKey || !serviceRoleKey) {
    throw new SupabaseRequestError('Supabase server configuration is incomplete.', 503);
  }
  return { url, anonKey, serviceRoleKey };
}

async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(10_000),
  });
  const body = await response.text();
  let data: unknown = null;
  if (body) {
    try {
      data = JSON.parse(body);
    } catch {
      throw new SupabaseRequestError('Supabase returned an invalid response.', 502);
    }
  }
  if (!response.ok) {
    const error = data as {
      msg?: string;
      message?: string;
      error_description?: string;
    } | null;
    throw new SupabaseRequestError(
      error?.msg || error?.message || error?.error_description || 'Supabase request failed.',
      response.status
    );
  }
  return data as T;
}

function authHeaders(apiKey: string, accessToken?: string): HeadersInit {
  return {
    apikey: apiKey,
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    'Content-Type': 'application/json',
  };
}

export async function signInWithSupabase(
  email: string,
  password: string
): Promise<SupabaseSession> {
  const { url, anonKey } = getSupabaseConfig();
  return requestJson<SupabaseSession>(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: authHeaders(anonKey),
    body: JSON.stringify({ email, password }),
  });
}

export async function signUpWithSupabase(
  email: string,
  password: string,
  displayName: string,
  phone: string
): Promise<{ session: SupabaseSession | null }> {
  const { url, anonKey } = getSupabaseConfig();
  const result = await requestJson<SupabaseSession & { session?: SupabaseSession | null }>(
    `${url}/auth/v1/signup`,
    {
      method: 'POST',
      headers: authHeaders(anonKey),
      body: JSON.stringify({
        email,
        password,
        data: { display_name: displayName, phone },
      }),
    }
  );
  return { session: result.session ?? (result.access_token ? result : null) };
}

export async function refreshSupabaseSession(refreshToken: string): Promise<SupabaseSession> {
  const { url, anonKey } = getSupabaseConfig();
  return requestJson<SupabaseSession>(`${url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: authHeaders(anonKey),
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
}

export async function signOutFromSupabase(accessToken: string): Promise<void> {
  const { url, anonKey } = getSupabaseConfig();
  const response = await fetch(`${url}/auth/v1/logout`, {
    method: 'POST',
    headers: authHeaders(anonKey, accessToken),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new SupabaseRequestError(body || 'Supabase sign-out failed.', response.status);
  }
}

export async function getSupabaseAccount(accessToken: string): Promise<StoredAccount> {
  const { url, anonKey, serviceRoleKey } = getSupabaseConfig();
  const user = await requestJson<SupabaseAuthUser>(`${url}/auth/v1/user`, {
    headers: authHeaders(anonKey, accessToken),
  });
  const profileUrl = new URL(`${url}/rest/v1/profiles`);
  profileUrl.searchParams.set('id', `eq.${user.id}`);
  profileUrl.searchParams.set('select', 'id,display_name,phone,role');
  const profiles = await requestJson<SupabaseProfileRow[]>(profileUrl.toString(), {
    headers: authHeaders(serviceRoleKey, serviceRoleKey),
  });
  const profile = profiles[0];
  if (
    !profile ||
    (profile.role !== 'rider' && profile.role !== 'driver' && profile.role !== 'ops')
  ) {
    throw new SupabaseRequestError('Your VeloRide profile is unavailable.', 403);
  }

  let activeDriverId: string | null = null;
  if (profile.role === 'driver') {
    const driverUrl = new URL(`${url}/rest/v1/driver_profiles`);
    driverUrl.searchParams.set('user_id', `eq.${user.id}`);
    driverUrl.searchParams.set('select', 'id');
    driverUrl.searchParams.set('limit', '1');
    const drivers = await requestJson<Array<{ id: string }>>(driverUrl.toString(), {
      headers: authHeaders(serviceRoleKey, serviceRoleKey),
    });
    activeDriverId = drivers[0]?.id ?? null;
  }

  return {
    id: profile.id,
    name: profile.display_name,
    email: user.email ?? '',
    phone: profile.phone ?? '',
    role: profile.role,
    activeDriverId,
    rating: 5,
    passwordHash: '',
    passwordSalt: '',
  };
}

export async function listEnabledCities(): Promise<SupabaseCity[]> {
  const { url, anonKey } = getSupabaseConfig();
  const citiesUrl = new URL(`${url}/rest/v1/cities`);
  citiesUrl.searchParams.set('select', 'id,slug,name');
  citiesUrl.searchParams.set('enabled', 'eq.true');
  citiesUrl.searchParams.set('order', 'name.asc');
  return requestJson<SupabaseCity[]>(citiesUrl.toString(), {
    headers: authHeaders(anonKey),
  });
}

export async function getDriverApplication(
  accessToken: string,
  userId: string
): Promise<SupabaseDriverApplication | null> {
  const { url, anonKey } = getSupabaseConfig();
  const applicationUrl = new URL(`${url}/rest/v1/driver_applications`);
  applicationUrl.searchParams.set(
    'select',
    'id,city_id,vehicle_type,vehicle_model,registration_number,status,review_note,created_at'
  );
  applicationUrl.searchParams.set('user_id', `eq.${userId}`);
  applicationUrl.searchParams.set('limit', '1');
  const applications = await requestJson<SupabaseDriverApplication[]>(applicationUrl.toString(), {
    headers: authHeaders(anonKey, accessToken),
  });
  return applications[0] ?? null;
}

export async function submitDriverApplication(
  accessToken: string,
  userId: string,
  application: DriverApplicationInput
): Promise<SupabaseDriverApplication> {
  const { url, anonKey } = getSupabaseConfig();
  const rows = await requestJson<SupabaseDriverApplication[]>(
    `${url}/rest/v1/driver_applications`,
    {
      method: 'POST',
      headers: {
        ...authHeaders(anonKey, accessToken),
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        user_id: userId,
        city_id: application.cityId,
        vehicle_type: application.vehicleType,
        vehicle_model: application.vehicleModel,
        registration_number: application.registrationNumber,
        license_document_path: application.licenseDocumentPath,
        vehicle_document_path: application.vehicleDocumentPath,
        permit_document_path: application.permitDocumentPath,
        status: 'pending_review',
      }),
    }
  );
  const created = rows[0];
  if (!created) {
    throw new SupabaseRequestError('Supabase did not confirm the driver application.', 502);
  }
  return created;
}

export async function listOperationsDriverApplications(
  accessToken: string
): Promise<OperationsDriverApplication[]> {
  const { url, anonKey } = getSupabaseConfig();
  return requestJson<OperationsDriverApplication[]>(
    `${url}/rest/v1/rpc/ops_list_driver_applications`,
    {
      method: 'POST',
      headers: authHeaders(anonKey, accessToken),
      body: '{}',
    }
  );
}

export async function reviewDriverApplication(
  accessToken: string,
  applicationId: string,
  decision: DriverApplicationDecision,
  reviewNote: string
): Promise<{ application_id: string; status: DriverApplicationDecision }> {
  const { url, anonKey } = getSupabaseConfig();
  return requestJson<{ application_id: string; status: DriverApplicationDecision }>(
    `${url}/rest/v1/rpc/review_driver_application`,
    {
      method: 'POST',
      headers: authHeaders(anonKey, accessToken),
      body: JSON.stringify({
        p_application_id: applicationId,
        p_decision: decision,
        p_review_note: reviewNote,
      }),
    }
  );
}

export async function getOperationsDriverDocumentUrl(
  accessToken: string,
  applicationId: string,
  kind: DriverDocumentKind
): Promise<string> {
  const applications = await listOperationsDriverApplications(accessToken);
  const application = applications.find((item) => item.application_id === applicationId);
  if (!application) {
    throw new SupabaseRequestError('Pending driver application not found.', 404);
  }

  const documentPath =
    kind === 'license'
      ? application.license_document_path
      : kind === 'vehicle'
        ? application.vehicle_document_path
        : application.permit_document_path;
  if (
    !documentPath ||
    !documentPath.startsWith(`${application.applicant_id}/${kind}-`) ||
    documentPath.includes('..') ||
    documentPath.includes('\\')
  ) {
    throw new SupabaseRequestError('The requested verification document is unavailable.', 404);
  }

  const { url, serviceRoleKey } = getSupabaseConfig();
  const encodedPath = documentPath.split('/').map(encodeURIComponent).join('/');
  const result = await requestJson<{ signedURL: string }>(
    `${url}/storage/v1/object/sign/driver-verification/${encodedPath}`,
    {
      method: 'POST',
      headers: authHeaders(serviceRoleKey, serviceRoleKey),
      body: JSON.stringify({ expiresIn: 300 }),
    }
  );
  if (!result.signedURL) {
    throw new SupabaseRequestError('Supabase did not return a document link.', 502);
  }
  return new URL(result.signedURL.replace(/^\/+/, ''), `${url}/storage/v1/`).toString();
}

export async function verifyDriverDocuments(
  userId: string,
  paths: string[]
): Promise<void> {
  const { url, serviceRoleKey } = getSupabaseConfig();
  await Promise.all(
    paths.map(async (path) => {
      if (!path.startsWith(`${userId}/`)) {
        throw new SupabaseRequestError('Verification documents must belong to your account.', 400);
      }
      const encodedPath = path.split('/').map(encodeURIComponent).join('/');
      try {
        await requestJson<unknown>(
          `${url}/storage/v1/object/info/driver-verification/${encodedPath}`,
          {
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
            },
          }
        );
      } catch (error) {
        if (error instanceof SupabaseRequestError && error.status === 404) {
          throw new SupabaseRequestError(
            'A verification document is missing. Please upload the documents again.',
            400
          );
        }
        throw error;
      }
    })
  );
}

export async function uploadDriverDocument(
  userId: string,
  kind: DriverDocumentKind,
  contentType: string,
  contents: Buffer
): Promise<string> {
  const mimeTypes = {
    'application/pdf': { extension: 'pdf', signature: Buffer.from('%PDF-') },
    'image/jpeg': { extension: 'jpg', signature: Buffer.from([0xff, 0xd8, 0xff]) },
    'image/png': {
      extension: 'png',
      signature: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    },
  } as const;
  const fileType = mimeTypes[contentType as keyof typeof mimeTypes];
  if (!fileType || !contents.subarray(0, fileType.signature.length).equals(fileType.signature)) {
    throw new SupabaseRequestError('Upload a valid PDF, JPEG, or PNG document.', 415);
  }
  if (contents.length === 0 || contents.length > 20 * 1024 * 1024) {
    throw new SupabaseRequestError('Document size must be between 1 byte and 20 MB.', 413);
  }

  const { url, serviceRoleKey } = getSupabaseConfig();
  const objectPath = `${userId}/${kind}-${crypto.randomUUID()}.${fileType.extension}`;
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const uploadBody = new Uint8Array(contents.length);
  uploadBody.set(contents);
  const response = await fetch(
    `${url}/storage/v1/object/driver-verification/${encodedPath}`,
    {
      method: 'POST',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': contentType,
        'x-upsert': 'false',
      },
      body: uploadBody,
      signal: AbortSignal.timeout(20_000),
    }
  );
  if (!response.ok) {
    const body = await response.text();
    throw new SupabaseRequestError(
      body || 'Unable to store the driver verification document.',
      response.status
    );
  }
  return objectPath;
}

export async function deleteDriverDocuments(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { url, serviceRoleKey } = getSupabaseConfig();
  await requestJson<unknown>(`${url}/storage/v1/object/driver-verification`, {
    method: 'DELETE',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes: paths }),
  });
}

export type { SupabaseSession };
