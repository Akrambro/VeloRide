import { memo, useEffect, useState } from 'react';
import {
  Briefcase,
  Heart,
  Home,
  LogOut,
  MapPin,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { PRESET_LOCATIONS } from '../data/places';
import type {
  AppSnapshot,
  DriverEntity,
  EmergencyContact,
  PlacePoint,
  SavedPlace,
  UserProfile,
} from '../types/mobility';
import { PlaceSearchInput } from './PlaceSearchInput';

interface AccountViewProps {
  user: UserProfile | null;
  driverApplicationsEnabled: boolean;
  demoAuthEnabled: boolean;
  registrationEnabled: boolean;
  drivers: DriverEntity[];
  favoriteDriverIds: string[];
  savedPlaces: SavedPlace[];
  emergencyContacts: EmergencyContact[];
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  applySnapshot: (snap: Partial<AppSnapshot>) => void;
  setAuthenticatedSession: (token: string | null, snapshot?: AppSnapshot) => void;
}

interface DriverCity {
  id: string;
  name: string;
}

interface DriverApplication {
  id: string;
  city_id: string;
  vehicle_type: 'bike' | 'auto' | 'cab';
  vehicle_model: string;
  registration_number: string;
  status: 'pending_review' | 'approved' | 'rejected';
  review_note: string | null;
}

export const AccountView = memo(function AccountView({
  user,
  driverApplicationsEnabled,
  demoAuthEnabled,
  registrationEnabled,
  drivers,
  favoriteDriverIds,
  savedPlaces,
  emergencyContacts,
  apiFetch,
  applySnapshot,
  setAuthenticatedSession,
}: AccountViewProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState<'rider' | 'driver'>('rider');
  const [authBusy, setAuthBusy] = useState(false);
  const [driverCities, setDriverCities] = useState<DriverCity[]>([]);
  const [driverApplication, setDriverApplication] = useState<DriverApplication | null>(null);
  const [applicationLoaded, setApplicationLoaded] = useState(false);
  const [applicationLoadError, setApplicationLoadError] = useState<string | null>(null);
  const [applicationCityId, setApplicationCityId] = useState('');
  const [applicationVehicleType, setApplicationVehicleType] = useState<'bike' | 'auto' | 'cab'>(
    'bike'
  );
  const [applicationVehicleModel, setApplicationVehicleModel] = useState('');
  const [applicationRegistration, setApplicationRegistration] = useState('');
  const [licenseFile, setLicenseFile] = useState<File | null>(null);
  const [vehicleFile, setVehicleFile] = useState<File | null>(null);
  const [permitFile, setPermitFile] = useState<File | null>(null);
  const [applicationBusy, setApplicationBusy] = useState(false);

  const [profileName, setProfileName] = useState(user?.name ?? '');
  const [profilePhone, setProfilePhone] = useState(user?.phone ?? '');
  const [profileBusy, setProfileBusy] = useState(false);

  const [newPlaceTag, setNewPlaceTag] = useState<SavedPlace['tag']>('Home');
  const [newPlacePoint, setNewPlacePoint] = useState<PlacePoint>(PRESET_LOCATIONS[0]);
  const [placeBusy, setPlaceBusy] = useState(false);

  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactRel, setContactRel] = useState('');
  const [contactBusy, setContactBusy] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setProfileName(user?.name ?? '');
    setProfilePhone(user?.phone ?? '');
  }, [user]);

  useEffect(() => {
    if (!user || !driverApplicationsEnabled || user.role !== 'rider') {
      setDriverCities([]);
      setDriverApplication(null);
      setApplicationLoaded(false);
      setApplicationLoadError(null);
      return;
    }
    let active = true;
    setApplicationLoadError(null);
    Promise.all([
      apiFetch<{ cities: DriverCity[] }>('/api/driver/cities'),
      apiFetch<{ application: DriverApplication | null }>('/api/driver/application'),
    ])
      .then(([cityData, applicationData]) => {
        if (!active) return;
        setDriverCities(cityData.cities);
        setApplicationCityId((current) => current || cityData.cities[0]?.id || '');
        setDriverApplication(applicationData.application);
        setApplicationLoaded(true);
      })
      .catch((err: unknown) => {
        if (active) {
          setApplicationLoaded(true);
          setApplicationLoadError(
            err instanceof Error ? err.message : 'Unable to load driver application.'
          );
        }
      });
    return () => {
      active = false;
    };
  }, [apiFetch, driverApplicationsEnabled, user]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = (await res.json()) as {
        token?: string;
        snapshot?: AppSnapshot;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Sign in failed.');
      if (!data.snapshot) throw new Error('Sign-in response was incomplete.');
      setAuthenticatedSession(data.token ?? null, data.snapshot);
      setLoginPassword('');
      setNotice('Signed in successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName,
          email: regEmail,
          phone: regPhone,
          password: regPassword,
          role: regRole,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        snapshot?: AppSnapshot;
        confirmationRequired?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      setRegPassword('');
      if (data.confirmationRequired) {
        setNotice(data.message || 'Check your email to confirm your account, then sign in.');
        return;
      }
      if (!data.snapshot) throw new Error('Registration response was incomplete.');
      setAuthenticatedSession(data.token ?? null, data.snapshot);
      setNotice(
        regRole === 'driver'
          ? driverApplicationsEnabled
            ? 'Account created. Complete your driver application below for manual review.'
            : 'Demo driver account created.'
          : 'Account created and signed in.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setError(null);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out.');
      return;
    }
    setAuthenticatedSession(null);
    applySnapshot({ user: null });
    setNotice('Signed out.');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/account/profile', {
        method: 'PUT',
        body: JSON.stringify({ name: profileName, phone: profilePhone }),
      });
      applySnapshot(data.snapshot);
      setNotice('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleAddPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlaceBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/account/places', {
        method: 'POST',
        body: JSON.stringify({
          tag: newPlaceTag,
          label: newPlacePoint.label,
          lat: newPlacePoint.lat,
          lng: newPlacePoint.lng,
        }),
      });
      applySnapshot(data.snapshot);
      setNotice(`Saved "${newPlaceTag}" address.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save place.');
    } finally {
      setPlaceBusy(false);
    }
  };

  const handleDeletePlace = async (placeId: string) => {
    const data = await apiFetch<{ snapshot: AppSnapshot }>(`/api/account/places/${placeId}`, {
      method: 'DELETE',
    });
    applySnapshot(data.snapshot);
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/account/contacts', {
        method: 'POST',
        body: JSON.stringify({
          name: contactName,
          phone: contactPhone,
          relationship: contactRel,
        }),
      });
      applySnapshot(data.snapshot);
      setContactName('');
      setContactPhone('');
      setContactRel('');
      setNotice('Emergency contact added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add emergency contact.');
    } finally {
      setContactBusy(false);
    }
  };

  const handleSubmitDriverApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseFile || !vehicleFile) {
      setError('Upload your driving licence and vehicle registration document.');
      return;
    }
    const files: Array<{ kind: 'license' | 'vehicle' | 'permit'; file: File }> = [
      { kind: 'license', file: licenseFile },
      { kind: 'vehicle', file: vehicleFile },
      ...(permitFile ? [{ kind: 'permit' as const, file: permitFile }] : []),
    ];
    if (
      files.some(
        ({ file }) =>
          !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type) ||
          file.size < 1 ||
          file.size > 20 * 1024 * 1024
      )
    ) {
      setError('Documents must be PDF, JPEG, or PNG files no larger than 20 MB.');
      return;
    }

    setApplicationBusy(true);
    setError(null);
    setNotice(null);
    const uploadedPaths: string[] = [];
    try {
      for (const { kind, file } of files) {
        const result = await apiFetch<{ path: string }>(
          `/api/driver/application-documents/${kind}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': file.type },
            body: file,
          }
        );
        uploadedPaths.push(result.path);
      }
      const documentPath = (kind: 'license' | 'vehicle' | 'permit') => {
        const index = files.findIndex((entry) => entry.kind === kind);
        return index >= 0 ? uploadedPaths[index] : null;
      };
      const licenseDocumentPath = documentPath('license');
      const vehicleDocumentPath = documentPath('vehicle');
      if (!licenseDocumentPath || !vehicleDocumentPath) {
        throw new Error('Document upload response was incomplete.');
      }
      const result = await apiFetch<{ application: DriverApplication }>('/api/driver/application', {
        method: 'POST',
        body: JSON.stringify({
          cityId: applicationCityId,
          vehicleType: applicationVehicleType,
          vehicleModel: applicationVehicleModel,
          registrationNumber: applicationRegistration,
          licenseDocumentPath,
          vehicleDocumentPath,
          permitDocumentPath: documentPath('permit'),
        }),
      });
      setDriverApplication(result.application);
      setLicenseFile(null);
      setVehicleFile(null);
      setPermitFile(null);
      setNotice('Driver application submitted for manual review.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to submit driver application.';
      if (uploadedPaths.length > 0) {
        try {
          await apiFetch('/api/driver/application-documents', {
            method: 'DELETE',
            body: JSON.stringify({ paths: uploadedPaths }),
          });
        } catch {
          setError(`${message} Uploaded documents could not be cleaned up; contact support.`);
          return;
        }
      }
      setError(message);
    } finally {
      setApplicationBusy(false);
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    const data = await apiFetch<{ snapshot: AppSnapshot }>(
      `/api/account/contacts/${contactId}`,
      { method: 'DELETE' }
    );
    applySnapshot(data.snapshot);
  };

  const handleToggleFavorite = async (driverId: string) => {
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/account/favorites/toggle', {
        method: 'POST',
        body: JSON.stringify({ driverId }),
      });
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update favorite captain.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Account & Safety</h1>
        <p className="text-xs text-slate-500">
          Manage your profile, saved pickup addresses, and SOS emergency contacts
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-5">
          {user ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                    {user.role === 'driver' ? 'Captain Partner Account' : 'Rider Account'}
                  </div>
                  <h2 className="mt-0.5 text-lg font-bold text-slate-900">{user.name}</h2>
                  <div className="text-xs text-slate-500">
                    {user.email} · ★ {user.rating.toFixed(2)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">Full Name</label>
                  <input
                    type="text"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">Phone Number</label>
                  <input
                    type="text"
                    required
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={profileBusy}
                  className="min-h-[40px] w-full rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {profileBusy ? 'Saving...' : 'Save Profile Changes'}
                </button>
              </form>

            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`flex-1 rounded-md py-1.5 font-semibold ${
                    authMode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Sign In
                </button>
                {registrationEnabled && (
                  <button
                    type="button"
                    onClick={() => setAuthMode('register')}
                    className={`flex-1 rounded-md py-1.5 font-semibold ${
                      authMode === 'register'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Create Account
                  </button>
                )}
              </div>

              {authMode === 'login' || !registrationEnabled ? (
                <form onSubmit={handleLogin} className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Email</label>
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Password</label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="min-h-[42px] w-full rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {authBusy ? 'Signing In...' : 'Sign In'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Full Name</label>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Email</label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Phone</label>
                    <input
                      type="text"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="+91 98450 00000"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">
                      Password (min 6 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Account Type</label>
                    <select
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value as 'rider' | 'driver')}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      <option value="rider">Rider</option>
                      {(driverApplicationsEnabled || demoAuthEnabled) && (
                        <option value="driver">Captain Partner (Driver)</option>
                      )}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="min-h-[42px] w-full rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {authBusy ? 'Creating Account...' : 'Create Account'}
                  </button>
                </form>
              )}
              {!registrationEnabled && (
                <p className="text-center text-xs text-slate-500">
                  This pilot is invite-only. Contact VeloRide operations to request access.
                </p>
              )}

            </div>
          )}

          {user?.role === 'rider' && driverApplicationsEnabled && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Apply to Drive</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Submit your vehicle details and documents. Applications are reviewed before driver
                  access is granted.
                </p>
              </div>

              {driverApplication ? (
                <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs">
                  <div className="font-semibold capitalize text-blue-900">
                    Application: {driverApplication.status.replaceAll('_', ' ')}
                  </div>
                  <p className="text-blue-800">
                    {driverApplication.status === 'pending_review'
                      ? 'Your documents are awaiting manual review.'
                      : driverApplication.status === 'approved'
                        ? 'Approved. Sign out and back in to access the Driver workspace.'
                        : 'Your application was not approved. Contact VeloRide support for next steps.'}
                  </p>
                  {driverApplication.review_note && (
                    <p className="text-blue-800">Review note: {driverApplication.review_note}</p>
                  )}
                </div>
              ) : applicationLoadError ? (
                <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {applicationLoadError}
                </p>
              ) : !applicationLoaded ? (
                <p className="text-xs text-slate-500">Loading application options...</p>
              ) : driverCities.length === 0 ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Driver applications are not available until a pilot city is enabled.
                </p>
              ) : (
                <form onSubmit={handleSubmitDriverApplication} className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Pilot City</label>
                    <select
                      required
                      value={applicationCityId}
                      onChange={(e) => setApplicationCityId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      {driverCities.map((city) => (
                        <option key={city.id} value={city.id}>
                          {city.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">Vehicle Type</label>
                      <select
                        value={applicationVehicleType}
                        onChange={(e) =>
                          setApplicationVehicleType(e.target.value as 'bike' | 'auto' | 'cab')
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                      >
                        <option value="bike">Bike</option>
                        <option value="auto">Auto</option>
                        <option value="cab">Cab</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">Vehicle Model</label>
                      <input
                        required
                        maxLength={120}
                        value={applicationVehicleModel}
                        onChange={(e) => setApplicationVehicleModel(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">
                      Registration Number
                    </label>
                    <input
                      required
                      minLength={3}
                      maxLength={32}
                      value={applicationRegistration}
                      onChange={(e) => setApplicationRegistration(e.target.value.toUpperCase())}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">
                        Driving Licence (required)
                      </label>
                      <input
                        required
                        type="file"
                        accept="application/pdf,image/jpeg,image/png"
                        onChange={(e) => setLicenseFile(e.target.files?.[0] ?? null)}
                        className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1.5"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-medium text-slate-600">
                        Vehicle Registration (required)
                      </label>
                      <input
                        required
                        type="file"
                        accept="application/pdf,image/jpeg,image/png"
                        onChange={(e) => setVehicleFile(e.target.files?.[0] ?? null)}
                        className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1.5"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">
                      Commercial Permit (optional)
                    </label>
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      onChange={(e) => setPermitFile(e.target.files?.[0] ?? null)}
                      className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1.5"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    PDF, JPEG, or PNG only; each file must be 20 MB or smaller. Documents are stored
                    privately for verification.
                  </p>
                  <button
                    type="submit"
                    disabled={applicationBusy || !applicationCityId}
                    className="min-h-[40px] w-full rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {applicationBusy ? 'Submitting application...' : 'Submit for Review'}
                  </button>
                </form>
              )}
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-6 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Saved Places</h2>

            <div className="space-y-2">
              {savedPlaces.map((place) => (
                <div
                  key={place.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                      {place.tag === 'Home' ? (
                        <Home className="h-4 w-4" />
                      ) : place.tag === 'Work' ? (
                        <Briefcase className="h-4 w-4" />
                      ) : (
                        <Star className="h-4 w-4" />
                      )}
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900">{place.tag}</div>
                      <div className="text-slate-600">{place.label}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete saved place"
                    onClick={() => handleDeletePlace(place.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleAddPlace}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs"
            >
              <div className="flex items-center gap-2 font-semibold text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-blue-600" />
                <span>Add or Update Address</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={newPlaceTag}
                  onChange={(e) => setNewPlaceTag(e.target.value as SavedPlace['tag'])}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900"
                >
                  <option value="Home">Home</option>
                  <option value="Work">Work</option>
                  <option value="Favorite">Favorite</option>
                </select>
                <div className="sm:col-span-2">
                  <PlaceSearchInput
                    label="Address"
                    value={newPlacePoint}
                    savedPlaces={[]}
                    onSelect={setNewPlacePoint}
                    dotColorClass="bg-blue-600"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={placeBusy}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{placeBusy ? 'Saving...' : 'Save Address'}</span>
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900">Safety SOS Emergency Contacts</h2>
            </div>

            <div className="space-y-2">
              {emergencyContacts.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
                  Add trusted contacts to receive live GPS alerts if you trigger Safety SOS during
                  a trip.
                </div>
              ) : (
                emergencyContacts.map((contact) => (
                  <div
                    key={contact.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {contact.name} ·{' '}
                        <span className="font-normal text-slate-500">{contact.relationship}</span>
                      </div>
                      <div className="font-mono text-slate-600">{contact.phone}</div>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete emergency contact"
                      onClick={() => handleDeleteContact(contact.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleAddContact}
              className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-4"
            >
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contact name"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91 98..."
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
              />
              <input
                type="text"
                value={contactRel}
                onChange={(e) => setContactRel(e.target.value)}
                placeholder="Relationship"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={contactBusy}
                className="min-h-[38px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {contactBusy ? 'Adding...' : 'Add Contact'}
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Heart className="h-4 w-4 text-rose-600" />
                <h2 className="text-sm font-bold text-slate-900">Favorite Captains &amp; Gear</h2>
              </div>
              <span className="text-xs text-slate-500">
                {favoriteDriverIds.length} prioritized on dispatch
              </span>
            </div>

            <div className="space-y-2">
              {drivers.map((drv) => {
                const isFav = favoriteDriverIds.includes(drv.id);
                const gearLabels = [
                  drv.dualHelmetVerified ? 'Dual Helmet' : null,
                  drv.dashcamEquipped ? 'Dashcam' : null,
                  drv.womenFriendly ? 'Women-Friendly' : null,
                ].filter(Boolean);
                return (
                  <div
                    key={drv.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {drv.name} · ★ {drv.rating.toFixed(2)} · {drv.vehicleType.toUpperCase()}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {drv.vehicleModel} · {drv.plateNumber}
                        {gearLabels.length > 0 ? ` · ${gearLabels.join(' · ')}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(drv.id)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        isFav
                          ? 'border-rose-300 bg-rose-50 text-rose-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-600 text-rose-600' : ''}`} />
                      <span>{isFav ? 'Favorited' : 'Favorite'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
