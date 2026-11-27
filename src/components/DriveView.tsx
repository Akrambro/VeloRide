import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  MessageSquare,
  Navigation,
  Power,
  Send,
  ShieldCheck,
  Star,
  Wallet,
} from 'lucide-react';
import { PRESET_LOCATIONS } from '../data/places';
import type {
  AppSnapshot,
  DemandZone,
  DriverEntity,
  RideEntity,
  UserProfile,
  VehicleType,
} from '../types/mobility';
import { DispatchMap } from './DispatchMap';

interface DriveViewProps {
  mapsApiKey: string;
  user: UserProfile | null;
  drivers: DriverEntity[];
  activeRide: RideEntity | null;
  queuedRideOffer: RideEntity | null;
  demandZones: DemandZone[];
  surgeMultiplier: number;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  applySnapshot: (snap: Partial<AppSnapshot>) => void;
}

const formatMoney = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function DriveView({
  mapsApiKey,
  user,
  drivers,
  activeRide,
  queuedRideOffer,
  demandZones,
  surgeMultiplier,
  apiFetch,
  applySnapshot,
}: DriveViewProps) {
  const [selectedDriverId, setSelectedDriverId] = useState<string>(
    user?.activeDriverId || drivers[0]?.id || 'drv-bike-1'
  );
  const [otpInput, setOtpInput] = useState('');
  const [deliveryOtpInput, setDeliveryOtpInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payoutNotice, setPayoutNotice] = useState<string | null>(null);
  const [chatText, setChatText] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());
  const [riderRating, setRiderRating] = useState<number>(5);

  useEffect(() => {
    if (user?.activeDriverId) {
      setSelectedDriverId(user.activeDriverId);
    }
  }, [user?.activeDriverId]);

  useEffect(() => {
    if (activeRide?.state !== 'offered') return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(timer);
  }, [activeRide?.state]);

  // Automatically follow the driver being offered or assigned to an active ride
  const focusedDriver = useMemo(() => {
    if (activeRide?.offerDriverId) {
      const offered = drivers.find((d) => d.id === activeRide.offerDriverId);
      if (offered) return offered;
    }
    if (activeRide?.driverId) {
      const assigned = drivers.find((d) => d.id === activeRide.driverId);
      if (assigned) return assigned;
    }
    return drivers.find((d) => d.id === selectedDriverId) ?? drivers[0] ?? null;
  }, [activeRide, drivers, selectedDriverId]);

  const offerSecondsRemaining = useMemo(() => {
    if (!activeRide?.offerExpiresAt || activeRide.state !== 'offered') return 0;
    return Math.max(0, Math.ceil((activeRide.offerExpiresAt - nowMs) / 1000));
  }, [activeRide, nowMs]);

  const currentNavStep = useMemo(() => {
    if (!activeRide || activeRide.navSteps.length === 0) return null;
    if (activeRide.state === 'accepted') {
      return {
        instruction: `Navigate to pickup: ${activeRide.pickup.label}`,
        distanceMeters: 650,
      };
    }
    if (activeRide.state === 'in_progress') {
      const idx = Math.min(
        activeRide.navSteps.length - 1,
        Math.floor(activeRide.progressPct * activeRide.navSteps.length)
      );
      return activeRide.navSteps[idx];
    }
    return null;
  }, [activeRide]);

  const hasZeroCommPass = Boolean(
    focusedDriver?.commissionPassExpiresAt && focusedDriver.commissionPassExpiresAt > Date.now()
  );

  const handleToggleOnline = async () => {
    if (!focusedDriver) return;
    setError(null);
    try {
      const isOnline = focusedDriver.status !== 'offline';
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/driver/status', {
        method: 'POST',
        body: JSON.stringify({
          driverId: focusedDriver.id,
          online: !isOnline,
        }),
      });
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleChangeVehicle = async (vehicleType: VehicleType) => {
    if (!focusedDriver) return;
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/driver/status', {
        method: 'POST',
        body: JSON.stringify({ driverId: focusedDriver.id, vehicleType }),
      });
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot switch vehicle mid-trip.');
    }
  };

  const handleDestinationFilter = async (label: string) => {
    if (!focusedDriver) return;
    setError(null);
    const destination = PRESET_LOCATIONS.find((p) => p.label === label) ?? null;
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/driver/destination-filter', {
        method: 'POST',
        body: JSON.stringify({
          driverId: focusedDriver.id,
          destination,
        }),
      });
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update destination filter.');
    }
  };

  const handleBuyDriverPass = async (duration: 'day' | 'week') => {
    if (!focusedDriver) return;
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/driver/pass', {
        method: 'POST',
        body: JSON.stringify({ driverId: focusedDriver.id, duration }),
      });
      applySnapshot(data.snapshot);
      setPayoutNotice(
        `Zero-Commission ${duration === 'week' ? '7-Day' : '24-Hr'} Pass active — keep 100% of fares.`
      );
      setTimeout(() => setPayoutNotice(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to activate pass.');
    }
  };

  const handleRideAction = async (
    action: 'accept' | 'decline' | 'arrived' | 'start' | 'complete' | 'driver-cancel'
  ) => {
    if (!activeRide) return;
    setBusy(true);
    setError(null);
    try {
      const body =
        action === 'accept'
          ? { driverId: focusedDriver?.id }
          : action === 'start'
          ? { otp: otpInput }
          : action === 'complete' && activeRide.bookingMode === 'parcel'
          ? { deliveryOtp: deliveryOtpInput }
          : {};
      const data = await apiFetch<{ snapshot: AppSnapshot }>(
        `/api/rides/${activeRide.id}/${action}`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      );
      applySnapshot(data.snapshot);
      if (action === 'start') setOtpInput('');
      if (action === 'complete') setDeliveryOtpInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleQueuedAction = async (action: 'accept' | 'decline') => {
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/driver/queued-action', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process queued ride.');
    }
  };

  const handleInstantPayout = async () => {
    if (!focusedDriver) return;
    setError(null);
    try {
      const data = await apiFetch<{ paidCents: number; snapshot: AppSnapshot }>(
        '/api/driver/payout',
        {
          method: 'POST',
          body: JSON.stringify({ driverId: focusedDriver.id }),
        }
      );
      applySnapshot(data.snapshot);
      setPayoutNotice(`Instant bank payout of ${formatMoney(data.paidCents)} initiated.`);
      setTimeout(() => setPayoutNotice(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payout failed.');
    }
  };

  const handleSendChat = async () => {
    if (!activeRide || !chatText.trim()) return;
    const data = await apiFetch<{ snapshot: AppSnapshot }>(
      `/api/rides/${activeRide.id}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text: chatText.trim(), senderRole: 'driver' }),
      }
    );
    applySnapshot(data.snapshot);
    setChatText('');
  };

  const handleRateRider = async () => {
    if (!activeRide) return;
    const data = await apiFetch<{ snapshot: AppSnapshot }>(
      `/api/rides/${activeRide.id}/rate`,
      {
        method: 'POST',
        body: JSON.stringify({ rating: riderRating, byRole: 'driver' }),
      }
    );
    applySnapshot(data.snapshot);
  };

  const netBalance = focusedDriver
    ? focusedDriver.earningsCents - focusedDriver.commissionOwedCents
    : 0;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Left 7 Cols: Captain Navigation Map with Demand Heatmap */}
      <div className="min-w-0 space-y-3 lg:sticky lg:top-6 lg:col-span-7">
        {currentNavStep && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-white shadow-sm">
            <div className="flex items-center gap-3">
              <Navigation className="h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <div className="text-xs font-medium text-slate-300">Turn-by-Turn Navigation</div>
                <div className="text-sm font-semibold">{currentNavStep.instruction}</div>
              </div>
            </div>
            <div className="shrink-0 font-mono text-sm font-bold text-emerald-400 tabular-nums">
              {currentNavStep.distanceMeters >= 1000
                ? `${(currentNavStep.distanceMeters / 1000).toFixed(1)} km`
                : `${currentNavStep.distanceMeters} m`}
            </div>
          </div>
        )}

        <DispatchMap
          mapsApiKey={mapsApiKey}
          drivers={drivers}
          pickup={activeRide ? activeRide.pickup : PRESET_LOCATIONS[0]}
          stops={activeRide ? activeRide.stops : []}
          dropoff={activeRide ? activeRide.dropoff : PRESET_LOCATIONS[1]}
          routePath={activeRide ? activeRide.routePath : []}
          approachPath={
            activeRide && activeRide.state === 'accepted' ? activeRide.approachPath : []
          }
          activeRide={activeRide}
          selectedVehicle={focusedDriver?.vehicleType ?? 'cab'}
          surgeMultiplier={surgeMultiplier}
          demandZones={demandZones}
          defaultShowDemandZones={true}
          pinMode={null}
          onMapPickLocation={() => {}}
          heightClass="h-[300px] sm:h-[420px] lg:h-[calc(100vh-156px)] lg:min-h-[500px] lg:max-h-[780px]"
        />
      </div>

      {/* Right 5 Cols: Captain Dispatch Console & Earnings */}
      <div className="min-w-0 space-y-4 lg:col-span-5">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold text-slate-900">Captain Partner Portal</h1>
              <p className="text-xs text-slate-500">
                Manage duty status, headed-home filter, and zero-commission payouts
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleOnline}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                focusedDriver?.status === 'offline'
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              <span>{focusedDriver?.status === 'offline' ? 'Go Online' : 'Online'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <select
              aria-label="Captain profile"
              value={focusedDriver?.id ?? ''}
              onChange={(e) => setSelectedDriverId(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
            >
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.vehicleType.toUpperCase()} ({d.plateNumber})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5">
              {(['bike', 'auto', 'cab'] as const).map((vt) => (
                <button
                  key={vt}
                  type="button"
                  onClick={() => handleChangeVehicle(vt)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                    focusedDriver?.vehicleType === vt
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {vt}
                </button>
              ))}
            </div>
          </div>

          {/* Headed Home Destination Filter */}
          {focusedDriver && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-slate-700">
                <Compass className="h-3.5 w-3.5 text-blue-600" />
                <span>Headed Home Filter</span>
              </div>
              <select
                aria-label="Headed home destination"
                value={focusedDriver.destinationFilter?.label ?? ''}
                onChange={(e) => handleDestinationFilter(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
              >
                <option value="">Any direction</option>
                {PRESET_LOCATIONS.map((loc) => (
                  <option key={loc.label} value={loc.label}>
                    Towards {loc.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </div>
          )}

          {/* Active Dispatch Offer */}
          {activeRide &&
          activeRide.state === 'offered' &&
          activeRide.offerDriverId === focusedDriver?.id ? (
            <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-amber-950">
                  New {activeRide.vehicleType.toUpperCase()} Request
                  {activeRide.bookingMode !== 'standard'
                    ? ` · ${activeRide.bookingMode.replace('_', ' ').toUpperCase()}`
                    : ''}
                </span>
                <span className="font-mono text-sm font-bold text-amber-800 tabular-nums">
                  {offerSecondsRemaining}s
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-200">
                <div
                  className="h-full bg-amber-600 transition-all duration-200"
                  style={{ width: `${Math.min(100, (offerSecondsRemaining / 12) * 100)}%` }}
                />
              </div>

              <div className="space-y-1 text-xs text-slate-800">
                <div>
                  <span className="font-medium text-slate-500">Pickup:</span>{' '}
                  {activeRide.pickup.label}
                </div>
                {activeRide.stops.length > 0 && (
                  <div>
                    <span className="font-medium text-slate-500">Stops:</span>{' '}
                    {activeRide.stops.map((s) => s.label).join(', ')}
                  </div>
                )}
                <div>
                  <span className="font-medium text-slate-500">Drop-off:</span>{' '}
                  {activeRide.dropoff.label}
                </div>
                <div className="pt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                  Est. Payout {formatMoney(activeRide.fareBreakdown.driverNetCents)}
                  {activeRide.priorityBoostCents > 0 &&
                    ` (incl. +${formatMoney(activeRide.priorityBoostCents)} Boost)`}{' '}
                  · {(activeRide.distanceMeters / 1000).toFixed(1)} km
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRideAction('decline')}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Decline
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRideAction('accept')}
                  className="min-h-[44px] rounded-lg bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Accept Ride
                </button>
              </div>
            </div>
          ) : activeRide && activeRide.driverId === focusedDriver?.id ? (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  {activeRide.guestInfo
                    ? `Guest: ${activeRide.guestInfo.name}`
                    : activeRide.parcelDetails
                    ? `Parcel to: ${activeRide.parcelDetails.recipientName}`
                    : `Rider: ${activeRide.riderName}`}
                </span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  Net {formatMoney(activeRide.fareBreakdown.driverNetCents)}
                </span>
              </div>

              {activeRide.state === 'accepted' && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRideAction('arrived')}
                    className="min-h-[44px] flex-1 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Arrived at Pickup
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRideAction('driver-cancel')}
                    className="min-h-[44px] rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    Re-Match
                  </button>
                </div>
              )}

              {activeRide.state === 'arrived' && (
                <div className="space-y-2">
                  <div className="text-xs text-slate-600">
                    Ask {activeRide.bookingMode === 'parcel' ? 'sender' : 'rider'} for 4-digit PIN (
                    {activeRide.otp})
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={4}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="Enter PIN"
                      className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tracking-widest text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRideAction('start')}
                      className="min-h-[44px] flex-1 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      Verify &amp; Start
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRideAction('driver-cancel')}
                      className="min-h-[44px] rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {activeRide.state === 'in_progress' && (
                <div className="space-y-2.5">
                  {activeRide.bookingMode === 'parcel' && activeRide.parcelDetails && (
                    <div className="space-y-1.5">
                      <div className="text-xs text-slate-600">
                        Recipient Delivery OTP (Recipient PIN:{' '}
                        <span className="font-mono font-bold text-slate-900">
                          {activeRide.parcelDetails.deliveryOtp}
                        </span>
                        )
                      </div>
                      <input
                        type="text"
                        maxLength={4}
                        value={deliveryOtpInput}
                        onChange={(e) => setDeliveryOtpInput(e.target.value)}
                        placeholder="4-digit Delivery OTP"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tracking-widest text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRideAction('complete')}
                    className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {activeRide.paymentMethod === 'cash'
                        ? `Collect ${formatMoney(activeRide.fareBreakdown.totalCents)} Cash & Complete`
                        : activeRide.bookingMode === 'parcel'
                        ? 'Verify Delivery OTP & Complete'
                        : 'Complete Trip'}
                    </span>
                  </button>
                </div>
              )}

              {activeRide.state === 'completed' && !activeRide.driverGivenRating && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <div className="text-xs font-semibold text-slate-800">
                    Rate Rider ({activeRide.riderName})
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setRiderRating(s)}
                          className="p-0.5"
                        >
                          <Star
                            className={`h-5 w-5 ${
                              s <= riderRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleRateRider}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Submit Rating
                    </button>
                  </div>
                </div>
              )}

              {/* Captain In-Trip Chat */}
              {['accepted', 'arrived', 'in_progress'].includes(activeRide.state) && (
                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Rider Messages</span>
                  </div>
                  {activeRide.chatMessages.length > 0 && (
                    <div className="max-h-24 space-y-1 overflow-y-auto">
                      {activeRide.chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`rounded px-2.5 py-1 text-xs ${
                            msg.senderRole === 'driver'
                              ? 'ml-6 bg-slate-900 text-white'
                              : 'mr-6 bg-white text-slate-800'
                          }`}
                        >
                          {msg.text}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSendChat()}
                      placeholder="Message rider..."
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSendChat}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
              {focusedDriver?.status === 'offline'
                ? 'You are currently offline. Go online to receive ride requests.'
                : 'You are online and visible to nearby riders. New ride requests will appear here.'}
            </div>
          )}

          {/* Back-to-Back Queued Ride Offer */}
          {queuedRideOffer && queuedRideOffer.offerDriverId === focusedDriver?.id && (
            <div className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs">
              <div className="flex items-center justify-between font-bold text-blue-950">
                <span>Queued Back-to-Back Pickup Ready</span>
                <span className="font-mono tabular-nums">
                  +{formatMoney(queuedRideOffer.fareBreakdown.driverNetCents)}
                </span>
              </div>
              <div className="text-slate-700">
                {queuedRideOffer.pickup.label} → {queuedRideOffer.dropoff.label} (4.2 km)
              </div>
              {queuedRideOffer.state === 'accepted' ? (
                <div className="font-semibold text-emerald-700">
                  Queued as your next pickup automatically after drop-off.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleQueuedAction('decline')}
                    className="rounded-lg border border-slate-300 bg-white py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQueuedAction('accept')}
                    className="rounded-lg bg-blue-600 py-2 font-semibold text-white hover:bg-blue-700"
                  >
                    Accept Next Pickup
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Captain Earnings, Zero-Commission Pass & Instant Payout Card */}
        {focusedDriver && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Wallet className="h-4 w-4 text-blue-600" />
                <span>Captain Earnings</span>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                ★ {focusedDriver.rating.toFixed(2)} · {focusedDriver.acceptanceRate}% accept
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 border-y border-slate-200 py-3 text-xs">
              <div>
                <div className="text-slate-500">Gross Net</div>
                <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                  {formatMoney(focusedDriver.earningsCents)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Comm. / Fees</div>
                <div className="mt-0.5 font-mono text-base font-bold text-amber-700 tabular-nums">
                  -{formatMoney(focusedDriver.commissionOwedCents)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Trips</div>
                <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">
                  {focusedDriver.tripsCompleted}
                </div>
              </div>
            </div>

            {/* Zero-Commission Day/Week Pass */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>0% Commission Pass</span>
                </span>
                {hasZeroCommPass && focusedDriver.commissionPassExpiresAt && (
                  <span className="font-semibold text-emerald-700">
                    Active until{' '}
                    {new Date(focusedDriver.commissionPassExpiresAt).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleBuyDriverPass('day')}
                  className="rounded-lg border border-slate-200 bg-white py-2 font-semibold text-slate-800 hover:bg-slate-100"
                >
                  24-Hr Pass · $2.99
                </button>
                <button
                  type="button"
                  onClick={() => handleBuyDriverPass('week')}
                  className="rounded-lg border border-slate-200 bg-white py-2 font-semibold text-slate-800 hover:bg-slate-100"
                >
                  7-Day Pass · $12.99
                </button>
              </div>
            </div>

            {payoutNotice && (
              <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                {payoutNotice}
              </div>
            )}

            <button
              type="button"
              disabled={netBalance <= 0}
              onClick={handleInstantPayout}
              className="min-h-[42px] w-full rounded-lg border border-slate-900 bg-white px-4 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-900 hover:text-white disabled:opacity-40"
            >
              Cash Out {formatMoney(Math.max(0, netBalance))} Now
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
