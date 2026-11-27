import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Banknote,
  Bike,
  Calendar,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Heart,
  MessageSquare,
  Navigation,
  Package,
  Plus,
  Repeat,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Tag,
  Trash2,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  PASS_PLANS,
  PRESET_LOCATIONS,
  PROMO_CATALOG,
  RENTAL_PACKAGES,
  RIDER_COMPLIMENTS,
} from '../data/places';
import type {
  AppSnapshot,
  BookingMode,
  CommutePass,
  DemandZone,
  DriverEntity,
  LatLngLiteral,
  PaymentMethod,
  PlacePoint,
  RentalPackageId,
  RideEntity,
  RouteQuoteResponse,
  SavedCard,
  SavedPlace,
  VehicleType,
} from '../types/mobility';
import { DispatchMap } from './DispatchMap';
import { DriverSafetyProfile } from './DriverSafetyProfile';
import { PlaceSearchInput } from './PlaceSearchInput';

interface RideViewProps {
  paymentMode: 'demo' | 'disabled';
  drivers: DriverEntity[];
  activeRide: RideEntity | null;
  riderWalletCents: number;
  savedCards: SavedCard[];
  savedPlaces: SavedPlace[];
  commutePasses: CommutePass[];
  favoriteDriverIds: string[];
  demandZones: DemandZone[];
  surgeMultiplier: number;
  initialRoute?: { pickup: PlacePoint; dropoff: PlacePoint } | null;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  applySnapshot: (snap: Partial<AppSnapshot>) => void;
  onOpenWallet: () => void;
  onOpenTrips: () => void;
}

const formatMoney = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const BOOKING_MODES: Array<{ id: BookingMode; label: string }> = [
  { id: 'standard', label: 'Ride' },
  { id: 'fastest', label: 'Fastest' },
  { id: 'rental', label: 'Rental' },
  { id: 'round_trip', label: 'Return' },
  { id: 'parcel', label: 'Parcel' },
];

export function RideView({
  paymentMode,
  drivers,
  activeRide,
  riderWalletCents,
  savedCards,
  savedPlaces,
  commutePasses,
  favoriteDriverIds,
  demandZones,
  surgeMultiplier,
  initialRoute,
  apiFetch,
  applySnapshot,
  onOpenWallet,
  onOpenTrips,
}: RideViewProps) {
  const [pickup, setPickup] = useState<PlacePoint>(initialRoute?.pickup ?? PRESET_LOCATIONS[0]);
  const [stops, setStops] = useState<PlacePoint[]>([]);
  const [dropoff, setDropoff] = useState<PlacePoint>(initialRoute?.dropoff ?? PRESET_LOCATIONS[1]);
  const [pinMode, setPinMode] = useState<string | null>(null);

  const [bookingMode, setBookingMode] = useState<BookingMode>('standard');
  const [fastestTiers, setFastestTiers] = useState<VehicleType[]>(['bike', 'auto']);
  const [rentalPackageId, setRentalPackageId] = useState<RentalPackageId>('2hr_20km');
  const [waitAndSave, setWaitAndSave] = useState(false);
  const [priorityBoostCents, setPriorityBoostCents] = useState(0);

  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [guestEnabled, setGuestEnabled] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');

  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitEmail, setSplitEmail] = useState('');

  const [parcelRecipientName, setParcelRecipientName] = useState('');
  const [parcelRecipientPhone, setParcelRecipientPhone] = useState('');
  const [parcelSize, setParcelSize] = useState<'small' | 'medium'>('small');
  const [parcelFragile, setParcelFragile] = useState(false);

  const [avoidTolls, setAvoidTolls] = useState(false);
  const [avoidHighways, setAvoidHighways] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<string | null>(null);

  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduleTime, setScheduleTime] = useState<string>(() => {
    const dt = new Date(Date.now() + 30 * 60_000);
    return dt.toTimeString().slice(0, 5);
  });

  const [quote, setQuote] = useState<RouteQuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleType>('bike');
  const [previewDriverId, setPreviewDriverId] = useState<string | null>(null);
  const [showFareDetails, setShowFareDetails] = useState(false);

  const defaultCard = savedCards.find((c) => c.isDefault) ?? savedCards[0] ?? null;
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('stripe_card');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [scheduledToast, setScheduledToast] = useState<string | null>(null);

  // Active Ride Interaction State
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sosToast, setSosToast] = useState<string | null>(null);

  // Post-Trip Rating & Tip State
  const [ratingValue, setRatingValue] = useState<number>(5);
  const [selectedCompliments, setSelectedCompliments] = useState<string[]>([]);
  const [tipCents, setTipCents] = useState<number>(0);
  const [ratingBusy, setRatingBusy] = useState(false);

  useEffect(() => {
    if (initialRoute) {
      setPickup(initialRoute.pickup);
      setDropoff(initialRoute.dropoff);
    }
  }, [initialRoute]);

  const lastFetchedQuoteKeyRef = useRef<string>('');

  const passRemainingTotal = commutePasses.reduce((sum, p) => sum + p.remainingRides, 0);

  const routeRequestKey = useMemo(
    () =>
      [
        pickup.lat.toFixed(5),
        pickup.lng.toFixed(5),
        stops.map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`).join(';'),
        dropoff.lat.toFixed(5),
        dropoff.lng.toFixed(5),
        avoidTolls ? '1' : '0',
        avoidHighways ? '1' : '0',
        appliedPromo ?? '',
        bookingMode,
        rentalPackageId,
        waitAndSave ? '1' : '0',
        String(priorityBoostCents),
        String(passRemainingTotal),
        surgeMultiplier.toFixed(2),
      ].join('|'),
    [
      pickup.lat,
      pickup.lng,
      stops,
      dropoff.lat,
      dropoff.lng,
      avoidTolls,
      avoidHighways,
      appliedPromo,
      bookingMode,
      rentalPackageId,
      waitAndSave,
      priorityBoostCents,
      passRemainingTotal,
      surgeMultiplier,
    ]
  );

  const fetchQuote = useCallback(async () => {
    setQuoteLoading(true);
    try {
      const res = await fetch('/api/routes/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: pickup,
          stops,
          destination: dropoff,
          avoidTolls,
          avoidHighways,
          promoCode: appliedPromo,
          bookingMode,
          rentalPackageId,
          waitAndSave,
          priorityBoostCents,
        }),
      });
      const data = (await res.json()) as RouteQuoteResponse;
      if (res.ok) {
        setQuote(data);
      }
    } catch {
      // Retain last valid quote if offline
    } finally {
      setQuoteLoading(false);
    }
  }, [
    pickup,
    stops,
    dropoff,
    avoidTolls,
    avoidHighways,
    appliedPromo,
    bookingMode,
    rentalPackageId,
    waitAndSave,
    priorityBoostCents,
  ]);

  useEffect(() => {
    if (activeRide) return;
    if (lastFetchedQuoteKeyRef.current === routeRequestKey) return;
    lastFetchedQuoteKeyRef.current = routeRequestKey;
    fetchQuote();
  }, [activeRide, routeRequestKey, fetchQuote]);

  const selectedTier = useMemo(
    () => quote?.tiers.find((t) => t.vehicleType === selectedVehicle) ?? quote?.tiers[0] ?? null,
    [quote, selectedVehicle]
  );

  const tierPreviewDrivers = useMemo(() => {
    const targetTypes =
      bookingMode === 'fastest' && fastestTiers.length > 0 ? fastestTiers : [selectedVehicle];
    const matching = drivers.filter((d) => targetTypes.includes(d.vehicleType));
    const onlineFirst = matching.filter((d) => d.status !== 'offline');
    return onlineFirst.length > 0 ? onlineFirst : matching;
  }, [drivers, bookingMode, fastestTiers, selectedVehicle]);

  const inspectedDriver = useMemo(() => {
    if (tierPreviewDrivers.length === 0) return null;
    if (previewDriverId) {
      const explicit = tierPreviewDrivers.find((d) => d.id === previewDriverId);
      if (explicit) return explicit;
    }
    return [...tierPreviewDrivers].sort(
      (a, b) => (b.safetyProfile?.safetyScore ?? 0) - (a.safetyProfile?.safetyScore ?? 0)
    )[0];
  }, [tierPreviewDrivers, previewDriverId]);

  const assignedDriver = useMemo(() => {
    if (!activeRide?.driverId) return null;
    return drivers.find((d) => d.id === activeRide.driverId) ?? null;
  }, [drivers, activeRide?.driverId]);

  const activeRoutePath = useMemo(() => {
    if (activeRide && activeRide.routePath.length >= 2) return activeRide.routePath;
    return selectedTier?.path ?? [];
  }, [activeRide, selectedTier]);

  const activeApproachPath = useMemo(() => {
    if (activeRide && activeRide.state === 'accepted') return activeRide.approachPath;
    return [];
  }, [activeRide]);

  const handleMapPick = (coords: LatLngLiteral) => {
    if (pinMode === 'pickup') {
      setPickup({
        ...coords,
        label: `Pinned Pickup (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
      });
    } else if (pinMode === 'dropoff') {
      setDropoff({
        ...coords,
        label: `Pinned Drop-off (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
      });
    } else if (pinMode?.startsWith('stop-')) {
      const idx = Number(pinMode.split('-')[1]);
      setStops((prev) =>
        prev.map((s, i) =>
          i === idx
            ? { ...coords, label: `Stop ${idx + 1} (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})` }
            : s
        )
      );
    }
    setPinMode(null);
  };

  const handleSwapEndpoints = () => {
    const oldPickup = pickup;
    setPickup(dropoff);
    setDropoff(oldPickup);
  };

  const handleAddStop = () => {
    if (stops.length >= 2) return;
    setStops((prev) => [...prev, PRESET_LOCATIONS[2]]);
  };

  const handleApplyPromo = (codeOverride?: string) => {
    const clean = (codeOverride ?? promoInput).trim().toUpperCase();
    if (!clean) {
      setAppliedPromo(null);
      return;
    }
    setPromoInput(clean);
    setAppliedPromo(clean);
  };

  const handleToggleFastestTier = (vt: VehicleType) => {
    setFastestTiers((prev) => {
      if (prev.includes(vt)) {
        return prev.length > 1 ? prev.filter((t) => t !== vt) : prev;
      }
      return [...prev, vt];
    });
  };

  const handleBookRide = async () => {
    setBookingBusy(true);
    setBookingError(null);
    setScheduledToast(null);
    try {
      if (bookingMode === 'parcel' && (!parcelRecipientName.trim() || !parcelRecipientPhone.trim())) {
        throw new Error('Enter parcel recipient name and phone number.');
      }

      let scheduledFor: number | null = null;
      if (scheduleMode === 'later') {
        const [hh, mm] = scheduleTime.split(':').map(Number);
        const dt = new Date();
        dt.setHours(hh || 0, mm || 0, 0, 0);
        if (dt.getTime() <= Date.now() + 60_000) {
          dt.setDate(dt.getDate() + 1);
        }
        scheduledFor = dt.getTime();
      }

      const effectiveVehicle =
        bookingMode === 'parcel' && selectedVehicle === 'cab'
          ? 'bike'
          : bookingMode === 'fastest'
          ? fastestTiers[0] ?? 'bike'
          : selectedVehicle;

      const data = await apiFetch<{ ride: RideEntity; snapshot: AppSnapshot }>(
        '/api/rides/request',
        {
          method: 'POST',
          body: JSON.stringify({
            pickup,
            stops,
            dropoff,
            vehicleType: effectiveVehicle,
            bookingMode,
            fastestTiers: bookingMode === 'fastest' ? fastestTiers : undefined,
            rentalPackageId: bookingMode === 'rental' ? rentalPackageId : null,
            waitAndSave,
            priorityBoostCents,
            guestInfo:
              guestEnabled && guestName.trim() && guestPhone.trim()
                ? { name: guestName.trim(), phone: guestPhone.trim() }
                : null,
            splitWithEmail: splitEnabled && splitEmail.trim() ? splitEmail.trim() : null,
            parcelDetails:
              bookingMode === 'parcel'
                ? {
                    recipientName: parcelRecipientName.trim(),
                    recipientPhone: parcelRecipientPhone.trim(),
                    packageSize: parcelSize,
                    fragile: parcelFragile,
                  }
                : null,
            paymentMethod,
            cardId: defaultCard?.id,
            promoCode: appliedPromo,
            avoidTolls,
            avoidHighways,
            scheduledFor,
            idempotencyKey: `ride_${Date.now()}_${effectiveVehicle}_${bookingMode}`,
          }),
        }
      );

      applySnapshot(data.snapshot);
      if (scheduledFor) {
        setScheduledToast(
          `Ride scheduled for ${new Date(scheduledFor).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}. View or dispatch anytime in Trips.`
        );
        setScheduleMode('now');
      }
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Unable to book ride.');
    } finally {
      setBookingBusy(false);
    }
  };

  const handleRetryMatch = async () => {
    if (!activeRide) return;
    const data = await apiFetch<{ snapshot: AppSnapshot }>(
      `/api/rides/${activeRide.id}/retry-match`,
      { method: 'POST' }
    );
    applySnapshot(data.snapshot);
  };

  const handleCancelRide = async () => {
    if (!activeRide) return;
    const data = await apiFetch<{ snapshot: AppSnapshot }>(
      `/api/rides/${activeRide.id}/cancel`,
      { method: 'POST' }
    );
    applySnapshot(data.snapshot);
  };

  const handleSendChat = async (preset?: string) => {
    if (!activeRide) return;
    const text = (preset ?? chatText).trim();
    if (!text) return;
    const data = await apiFetch<{ snapshot: AppSnapshot }>(
      `/api/rides/${activeRide.id}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text, senderRole: 'rider' }),
      }
    );
    applySnapshot(data.snapshot);
    if (!preset) setChatText('');
  };

  const handleGenerateShareLink = async () => {
    if (!activeRide) return;
    try {
      const data = await apiFetch<{ shareToken: string; snapshot: AppSnapshot }>(
        `/api/rides/${activeRide.id}/share-token`,
        { method: 'POST' }
      );
      applySnapshot(data.snapshot);
      const url = `${window.location.origin}/?track=${data.shareToken}`;
      setShareUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        setShareToast('Auto-expiring live share link copied to clipboard.');
      } catch {
        setShareToast('Auto-expiring live share link ready below.');
      }
    } catch (err) {
      setShareToast(err instanceof Error ? err.message : 'Unable to create share link.');
    }
    setTimeout(() => setShareToast(null), 6000);
  };

  const handleCopyOfflineSms = async () => {
    if (!activeRide) return;
    const smsPayload = `VELORIDE TRIP ${activeRide.id} | ${activeRide.pickup.label} -> ${activeRide.dropoff.label} | CAPTAIN: ${activeRide.driverName ?? 'MATCHING'} (${activeRide.driverPlate ?? 'PENDING'}) | PIN: ${activeRide.otp} | STATUS: ${activeRide.state.toUpperCase()}`;
    try {
      await navigator.clipboard.writeText(smsPayload);
      setShareToast('Compact Offline SMS alert summary copied.');
    } catch {
      setShareToast(smsPayload);
    }
    setTimeout(() => setShareToast(null), 5000);
  };

  const handleSafetyCheckAction = async (
    action: 'acknowledge' | 'trigger_off_route' | 'trigger_stop'
  ) => {
    if (!activeRide) return;
    const data = await apiFetch<{ snapshot: AppSnapshot }>(
      `/api/rides/${activeRide.id}/safety-check`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      }
    );
    applySnapshot(data.snapshot);
  };

  const handleToggleFavoriteDriver = async (driverId: string | null) => {
    if (!driverId) return;
    const data = await apiFetch<{ snapshot: AppSnapshot }>('/api/account/favorites/toggle', {
      method: 'POST',
      body: JSON.stringify({ driverId }),
    });
    applySnapshot(data.snapshot);
  };

  const handleTriggerSos = async () => {
    if (!activeRide) return;
    const data = await apiFetch<{ notificationsSent: boolean; snapshot: AppSnapshot }>(
      `/api/rides/${activeRide.id}/sos`,
      { method: 'POST' }
    );
    applySnapshot(data.snapshot);
    setSosToast(
      data.notificationsSent
        ? 'Emergency contacts have been notified.'
        : 'Demo alert recorded only. No emergency contacts or services were notified.'
    );
  };

  const handleSubmitRatingAndFinish = async () => {
    if (!activeRide) return;
    setRatingBusy(true);
    try {
      await apiFetch(`/api/rides/${activeRide.id}/rate`, {
        method: 'POST',
        body: JSON.stringify({
          rating: ratingValue,
          compliments: selectedCompliments,
          tipCents,
          byRole: 'rider',
        }),
      });
      const cleared = await apiFetch<{ snapshot: AppSnapshot }>('/api/rides/clear-active', {
        method: 'POST',
      });
      applySnapshot(cleared.snapshot);
      setRatingValue(5);
      setSelectedCompliments([]);
      setTipCents(0);
    } finally {
      setRatingBusy(false);
    }
  };

  const handleSkipRating = async () => {
    const cleared = await apiFetch<{ snapshot: AppSnapshot }>('/api/rides/clear-active', {
      method: 'POST',
    });
    applySnapshot(cleared.snapshot);
  };

  const isDriverFavorited = Boolean(
    activeRide?.driverId && favoriteDriverIds.includes(activeRide.driverId)
  );

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Left 7 Cols: Live Interactive Map */}
      <div className="min-w-0 lg:sticky lg:top-6 lg:col-span-7">
        <DispatchMap
          drivers={drivers}
          pickup={activeRide ? activeRide.pickup : pickup}
          stops={activeRide ? activeRide.stops : stops}
          dropoff={activeRide ? activeRide.dropoff : dropoff}
          routePath={activeRoutePath}
          approachPath={activeApproachPath}
          activeRide={activeRide}
          selectedVehicle={selectedVehicle}
          surgeMultiplier={surgeMultiplier}
          demandZones={demandZones}
          pinMode={pinMode}
          onMapPickLocation={handleMapPick}
        />
      </div>

      {/* Right 5 Cols: Production Booking & Live Trip Panel */}
      <div className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-5">
        {!activeRide ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-bold text-slate-900">Get a ride</h1>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setScheduleMode('now')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    scheduleMode === 'now'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ride Now
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleMode('later')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    scheduleMode === 'later'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Calendar className="h-3 w-3" />
                  <span>Schedule</span>
                </button>
              </div>
            </div>

            {/* Compact Multi-Service Booking Mode Selector */}
            <div className="grid grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1">
              {BOOKING_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setBookingMode(m.id);
                    if (m.id === 'parcel' && selectedVehicle === 'cab') {
                      setSelectedVehicle('bike');
                    }
                  }}
                  className={`rounded-md py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    bookingMode === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {quote?.activePassTitle && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                <span className="font-medium">
                  {quote.activePassTitle} active · Zero surge + commute discount
                </span>
                <button
                  type="button"
                  onClick={onOpenWallet}
                  className="shrink-0 font-semibold underline"
                >
                  {passRemainingTotal} left
                </button>
              </div>
            )}

            {scheduledToast && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <span>{scheduledToast}</span>
                <button
                  type="button"
                  onClick={onOpenTrips}
                  className="shrink-0 font-semibold underline"
                >
                  View Trips
                </button>
              </div>
            )}

            {/* Route Waypoints */}
            <div className="space-y-2">
              <PlaceSearchInput
                label="Pickup"
                value={pickup}
                savedPlaces={savedPlaces}
                onSelect={setPickup}
                dotColorClass="bg-emerald-600"
                isActivePinMode={pinMode === 'pickup'}
                onActivatePinMode={() => setPinMode((m) => (m === 'pickup' ? null : 'pickup'))}
              />

              {stops.map((st, idx) => (
                <div key={`stop-${idx}`} className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <PlaceSearchInput
                      label={`Stop ${idx + 1}`}
                      value={st}
                      savedPlaces={savedPlaces}
                      onSelect={(pt) =>
                        setStops((prev) => prev.map((item, i) => (i === idx ? pt : item)))
                      }
                      dotColorClass="bg-amber-600"
                      isActivePinMode={pinMode === `stop-${idx}`}
                      onActivatePinMode={() =>
                        setPinMode((m) => (m === `stop-${idx}` ? null : `stop-${idx}`))
                      }
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Remove stop"
                    onClick={() => setStops((prev) => prev.filter((_, i) => i !== idx))}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}

              <PlaceSearchInput
                label={bookingMode === 'parcel' ? 'Delivery Drop-off' : 'Drop-off'}
                value={dropoff}
                savedPlaces={savedPlaces}
                onSelect={setDropoff}
                dotColorClass="bg-slate-900"
                isActivePinMode={pinMode === 'dropoff'}
                onActivatePinMode={() => setPinMode((m) => (m === 'dropoff' ? null : 'dropoff'))}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <div className="flex items-center gap-3">
                  {stops.length < 2 && bookingMode !== 'parcel' && (
                    <button
                      type="button"
                      onClick={handleAddStop}
                      className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add stop</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSwapEndpoints}
                    className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                    <span>Swap</span>
                  </button>
                </div>

                <div className="flex items-center gap-3 text-slate-600">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={avoidTolls}
                      onChange={(e) => setAvoidTolls(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Avoid tolls</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={avoidHighways}
                      onChange={(e) => setAvoidHighways(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Avoid highways</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Mode-Specific Panel */}
            {bookingMode === 'rental' && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <Clock className="h-3.5 w-3.5 text-blue-600" />
                  <span>Select Hourly Rental Package</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(RENTAL_PACKAGES) as RentalPackageId[]).map((pkgId) => {
                    const pkg = RENTAL_PACKAGES[pkgId];
                    const active = rentalPackageId === pkgId;
                    return (
                      <button
                        key={pkgId}
                        type="button"
                        onClick={() => setRentalPackageId(pkgId)}
                        className={`rounded-lg border py-2 px-2 text-center font-semibold transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {pkg.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {bookingMode === 'fastest' && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-blue-950">
                  <Zap className="h-3.5 w-3.5 text-blue-600" />
                  <span>Fastest-Match Multi-Tier Dispatch</span>
                </div>
                <p className="text-[11px] text-blue-800">
                  Pings all selected tiers simultaneously — first available captain locks the ride.
                </p>
                <div className="flex flex-wrap gap-2">
                  {(['bike', 'auto', 'cab'] as const).map((vt) => {
                    const checked = fastestTiers.includes(vt);
                    return (
                      <button
                        key={vt}
                        type="button"
                        onClick={() => handleToggleFastestTier(vt)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-semibold capitalize ${
                          checked
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                        <span>{vt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {bookingMode === 'round_trip' && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <Repeat className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span>Round-Trip Return booked together · 15% savings on return leg.</span>
              </div>
            )}

            {bookingMode === 'parcel' && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <Package className="h-3.5 w-3.5 text-blue-600" />
                  <span>VeloExpress Parcel Delivery</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={parcelRecipientName}
                    onChange={(e) => setParcelRecipientName(e.target.value)}
                    placeholder="Recipient Name"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={parcelRecipientPhone}
                    onChange={(e) => setParcelRecipientPhone(e.target.value)}
                    placeholder="Recipient Phone"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {(['small', 'medium'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setParcelSize(sz)}
                        className={`rounded-md border px-2.5 py-1 capitalize font-semibold ${
                          parcelSize === sz
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        {sz} box
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={parcelFragile}
                      onChange={(e) => setParcelFragile(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Fragile handling</span>
                  </label>
                </div>
              </div>
            )}

            {scheduleMode === 'later' && (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-medium text-slate-700">Scheduled Pickup Time</span>
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900"
                />
              </div>
            )}

            {/* Vehicle Selection List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-medium text-slate-700">
                  {bookingMode === 'parcel' ? 'Choose courier vehicle' : 'Choose a ride'}
                </span>
                <span className="font-mono tabular-nums">
                  {quoteLoading
                    ? 'Calculating route...'
                    : selectedTier
                    ? `${(selectedTier.distanceMeters / 1000).toFixed(1)} km · ${selectedTier.etaMinutes} min`
                    : ''}
                </span>
              </div>

              <div className="space-y-2">
                {(quote?.tiers ?? [])
                  .filter((t) => (bookingMode === 'parcel' ? t.vehicleType !== 'cab' : true))
                  .map((tier) => {
                    const selected =
                      bookingMode === 'fastest'
                        ? fastestTiers.includes(tier.vehicleType)
                        : selectedVehicle === tier.vehicleType;
                    const totalSavings =
                      tier.discountCents +
                      tier.waitAndSaveDiscountCents +
                      tier.passDiscountCents;
                    const preDiscount = tier.totalCents + totalSavings;
                    return (
                      <button
                        key={tier.vehicleType}
                        type="button"
                        onClick={() => {
                          if (bookingMode === 'fastest') {
                            handleToggleFastestTier(tier.vehicleType);
                          } else {
                            setSelectedVehicle(tier.vehicleType);
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                          selected
                            ? 'border-blue-600 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                              selected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {tier.vehicleType === 'bike' && <Bike className="h-5 w-5" />}
                            {tier.vehicleType === 'auto' && <Navigation className="h-5 w-5" />}
                            {tier.vehicleType === 'cab' && <Car className="h-5 w-5" />}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-slate-900">
                                {tier.label}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-xs text-slate-500">
                                <Users className="h-3 w-3" />
                                {tier.capacity}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500">
                              {tier.pickupEtaMinutes} min away ·{' '}
                              {tier.rentalPackageLabel ?? tier.subtitle}
                            </div>
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {formatMoney(tier.totalCents)}
                          </div>
                          {totalSavings > 0 && (
                            <div className="font-mono text-[11px] text-slate-400 line-through tabular-nums">
                              {formatMoney(preDiscount)}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>

              {selectedTier && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowFareDetails((v) => !v)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    {showFareDetails ? 'Hide fare breakdown' : 'View fare breakdown'}
                  </button>
                  {showFareDetails && (
                    <div className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                      <div className="flex justify-between">
                        <span>Base fare</span>
                        <span className="font-mono tabular-nums">
                          {formatMoney(selectedTier.baseFareCents)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Distance ({(selectedTier.distanceMeters / 1000).toFixed(1)} km)</span>
                        <span className="font-mono tabular-nums">
                          {formatMoney(selectedTier.distanceFareCents)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Time ({selectedTier.etaMinutes} min)</span>
                        <span className="font-mono tabular-nums">
                          {formatMoney(selectedTier.timeFareCents)}
                        </span>
                      </div>
                      {selectedTier.surgeCents > 0 && (
                        <div className="flex justify-between text-amber-700">
                          <span>Busy area surge ({surgeMultiplier.toFixed(2)}x)</span>
                          <span className="font-mono tabular-nums">
                            +{formatMoney(selectedTier.surgeCents)}
                          </span>
                        </div>
                      )}
                      {priorityBoostCents > 0 && (
                        <div className="flex justify-between text-blue-700">
                          <span>Priority Captain Boost</span>
                          <span className="font-mono tabular-nums">
                            +{formatMoney(priorityBoostCents)}
                          </span>
                        </div>
                      )}
                      {selectedTier.waitAndSaveDiscountCents > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>Wait & Save (15% off)</span>
                          <span className="font-mono tabular-nums">
                            -{formatMoney(selectedTier.waitAndSaveDiscountCents)}
                          </span>
                        </div>
                      )}
                      {selectedTier.passDiscountCents > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>VeloPass Commute Credit</span>
                          <span className="font-mono tabular-nums">
                            -{formatMoney(selectedTier.passDiscountCents)}
                          </span>
                        </div>
                      )}
                      {selectedTier.discountCents > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>Promo ({appliedPromo})</span>
                          <span className="font-mono tabular-nums">
                            -{formatMoney(selectedTier.discountCents)}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {inspectedDriver && (
              <DriverSafetyProfile
                driver={inspectedDriver}
                allTierDrivers={tierPreviewDrivers}
                onSelectDriver={setPreviewDriverId}
                isFavorite={favoriteDriverIds.includes(inspectedDriver.id)}
                onToggleFavorite={(drvId) => handleToggleFavoriteDriver(drvId)}
                contextLabel={`Matched ${inspectedDriver.vehicleType.toUpperCase()} Captain`}
              />
            )}

            {/* Flexible Ride Options Accordion (Wait & Save, Boost, Split, Guest) */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setShowAdvancedOptions((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <span>
                  Ride options ·{' '}
                  <span className="font-normal text-slate-500">
                    {waitAndSave ? 'Wait & Save (-15%)' : 'Standard'}
                    {priorityBoostCents > 0 ? ` · +${formatMoney(priorityBoostCents)} Boost` : ''}
                    {splitEnabled ? ' · Split 50%' : ''}
                    {guestEnabled ? ' · Guest' : ''}
                  </span>
                </span>
                {showAdvancedOptions ? (
                  <ChevronUp className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                )}
              </button>

              {showAdvancedOptions && (
                <div className="space-y-3 border-t border-slate-200 p-3 text-xs">
                  <label className="flex cursor-pointer items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900">Wait & Save (-15%)</div>
                      <div className="text-[11px] text-slate-500">
                        +6 min flexible pickup window · removes peak surge
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={waitAndSave}
                      onChange={(e) => setWaitAndSave(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <div className="flex justify-between font-semibold text-slate-900">
                      <span>Priority Boost (100% to Captain)</span>
                      <span className="font-mono text-blue-600 tabular-nums">
                        {priorityBoostCents === 0 ? 'None' : `+${formatMoney(priorityBoostCents)}`}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[0, 50, 100, 200].map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setPriorityBoostCents(b)}
                          className={`rounded-md border py-1.5 font-mono font-semibold tabular-nums ${
                            priorityBoostCents === b
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {b === 0 ? '$0' : `+${formatMoney(b)}`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-slate-200 pt-2">
                    <label className="flex cursor-pointer items-center justify-between font-semibold text-slate-900">
                      <span>Split Fare (50/50 with Co-Rider)</span>
                      <input
                        type="checkbox"
                        checked={splitEnabled}
                        onChange={(e) => setSplitEnabled(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                    </label>
                    {splitEnabled && (
                      <input
                        type="email"
                        value={splitEmail}
                        onChange={(e) => setSplitEmail(e.target.value)}
                        placeholder="co-rider@example.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                      />
                    )}
                  </div>

                  <div className="space-y-1.5 border-t border-slate-200 pt-2">
                    <label className="flex cursor-pointer items-center justify-between font-semibold text-slate-900">
                      <span>Book for Someone Else (Guest)</span>
                      <input
                        type="checkbox"
                        checked={guestEnabled}
                        onChange={(e) => setGuestEnabled(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                    </label>
                    {guestEnabled && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="Guest Name"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={guestPhone}
                          onChange={(e) => setGuestPhone(e.target.value)}
                          placeholder="Guest Phone"
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Promo Code Strip */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Tag className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  placeholder={`Promo code (${PROMO_CATALOG.map((p) => p.code).join(', ')})`}
                  className="w-full rounded-lg border border-slate-200 py-2 pl-8 pr-3 text-xs font-medium uppercase text-slate-900 placeholder:normal-case placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => handleApplyPromo()}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                {appliedPromo ? 'Update' : 'Apply'}
              </button>
            </div>
            {appliedPromo && quote && (
              <div className={`text-xs ${quote.promoValid ? 'text-emerald-700' : 'text-red-600'}`}>
                {quote.promoValid
                  ? `Promo ${appliedPromo} applied.`
                  : `Code "${appliedPromo}" is not valid. Try VELO20 or BIKE50.`}
              </div>
            )}

            {/* Payment Selector */}
            {paymentMode === 'disabled' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Booking and payment methods are disabled until production services are configured.
              </div>
            )}
            {paymentMode === 'demo' && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                Demo mode: bookings and payment activity are simulated and no real payment is collected.
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={paymentMode === 'disabled'}
                onClick={() => setPaymentMethod('stripe_card')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  paymentMethod === 'stripe_card'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <CreditCard className="h-3.5 w-3.5 shrink-0" />
                <span>{defaultCard ? `••${defaultCard.last4}` : 'Card'}</span>
              </button>
              <button
                type="button"
                disabled={paymentMode === 'disabled'}
                onClick={() => setPaymentMethod('wallet')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  paymentMethod === 'wallet'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Wallet className="h-3.5 w-3.5 shrink-0" />
                <span className="font-mono tabular-nums">{formatMoney(riderWalletCents)}</span>
              </button>
              <button
                type="button"
                disabled={paymentMode === 'disabled'}
                onClick={() => setPaymentMethod('cash')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  paymentMethod === 'cash'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Banknote className="h-3.5 w-3.5 shrink-0" />
                <span>Cash</span>
              </button>
            </div>

            {bookingError && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <span>{bookingError}</span>
                <button
                  type="button"
                  onClick={onOpenWallet}
                  className="shrink-0 font-semibold underline"
                >
                  Open Wallet
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={paymentMode === 'disabled' || bookingBusy || !selectedTier}
              onClick={handleBookRide}
              className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              {bookingBusy
                ? 'Confirming...'
                : scheduleMode === 'later'
                ? `Schedule ${selectedTier?.label ?? 'Ride'}`
                : bookingMode === 'parcel'
                ? `Send Parcel · ${selectedTier ? formatMoney(selectedTier.totalCents) : ''}`
                : bookingMode === 'fastest'
                ? `Dispatch Fastest Match · from ${
                    selectedTier ? formatMoney(selectedTier.totalCents) : ''
                  }`
                : `Request ${selectedTier?.label ?? 'Ride'} · ${
                    selectedTier ? formatMoney(selectedTier.totalCents) : ''
                  }`}
            </button>

            {passRemainingTotal === 0 && (
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                <span>Commute daily? Save up to 25% & skip surge with {PASS_PLANS[0].title}.</span>
                <button
                  type="button"
                  onClick={onOpenWallet}
                  className="shrink-0 font-semibold text-blue-600 hover:underline"
                >
                  View Passes
                </button>
              </div>
            )}
          </>
        ) : (
          /* ACTIVE RIDE EXPERIENCE */
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-medium text-blue-600">
                  {activeRide.vehicleType.toUpperCase()}
                  {activeRide.bookingMode !== 'standard'
                    ? ` · ${activeRide.bookingMode.replace('_', ' ').toUpperCase()}`
                    : ''}{' '}
                  · {activeRide.id}
                </div>
                <h2 className="mt-0.5 text-base font-bold text-slate-900">
                  {activeRide.statusMessage}
                </h2>
              </div>
              <div className="text-right">
                <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatMoney(activeRide.fareBreakdown.totalCents)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {activeRide.paymentMethod === 'stripe_card'
                    ? `Card ••${activeRide.paymentCardLast4 ?? '4242'}`
                    : activeRide.paymentMethod === 'wallet'
                    ? 'VeloWallet'
                    : 'Cash'}
                </div>
              </div>
            </div>

            {activeRide.reMatchGuaranteeCredited && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>
                  No-Cancel Guarantee triggered · $1.50 credited to VeloWallet & priority re-match active.
                </span>
              </div>
            )}

            {/* Route Anomaly Safety Check-In Banner */}
            {activeRide.routeAnomaly && !activeRide.routeAnomaly.acknowledged && (
              <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs">
                <div className="flex items-start gap-2 font-bold text-amber-950">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>Safety Check-In: {activeRide.routeAnomaly.message}</span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSafetyCheckAction('acknowledge')}
                    className="flex-1 rounded-lg bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800"
                  >
                    I&apos;m Safe
                  </button>
                  <button
                    type="button"
                    onClick={handleTriggerSos}
                    className="flex-1 rounded-lg bg-red-600 py-2 font-semibold text-white hover:bg-red-700"
                  >
                    Escalate to SOS
                  </button>
                </div>
              </div>
            )}

            {/* Guest / Split / Parcel Summary Line */}
            {(activeRide.guestInfo || activeRide.splitFare || activeRide.parcelDetails) && (
              <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                {activeRide.guestInfo && (
                  <div>
                    Guest Rider: <span className="font-semibold">{activeRide.guestInfo.name}</span> ·{' '}
                    {activeRide.guestInfo.phone}
                  </div>
                )}
                {activeRide.splitFare && (
                  <div>
                    Split 50/50 with <span className="font-semibold">{activeRide.splitFare.coRiderEmail}</span> ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatMoney(activeRide.splitFare.coRiderShareCents)}
                    </span>{' '}
                    ({activeRide.splitFare.status})
                  </div>
                )}
                {activeRide.parcelDetails && (
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      Parcel for <span className="font-semibold">{activeRide.parcelDetails.recipientName}</span> (
                      {activeRide.parcelDetails.packageSize}
                      {activeRide.parcelDetails.fragile ? ' · Fragile' : ''})
                    </span>
                    <span className="font-mono font-bold text-blue-700">
                      Delivery OTP: {activeRide.parcelDetails.deliveryOtp}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Assigned Captain & OTP Card */}
            {activeRide.driverName && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                      {activeRide.driverName
                        .split(' ')
                        .map((n) => n[0])
                        .join('')}
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        {activeRide.driverName} · ★ {activeRide.driverRatingSnapshot?.toFixed(2)}
                      </div>
                      <div className="text-xs text-slate-600">
                        {activeRide.driverVehicle} ·{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {activeRide.driverPlate}
                        </span>
                      </div>
                      {activeRide.driverBadges && activeRide.driverBadges.length > 0 && (
                        <div className="mt-0.5 text-[11px] font-medium text-emerald-700">
                          {activeRide.driverBadges.join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {(activeRide.state === 'accepted' || activeRide.state === 'arrived') && (
                  <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-white px-3 py-2">
                    <span className="text-xs font-medium text-slate-700">
                      {activeRide.bookingMode === 'parcel' ? 'Pickup Handover PIN' : 'Ride Start PIN'}
                    </span>
                    <span className="font-mono text-lg font-bold tracking-widest text-blue-600 tabular-nums">
                      {activeRide.otp}
                    </span>
                  </div>
                )}

                {activeRide.state === 'in_progress' && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Heading to {activeRide.dropoff.label}</span>
                      <span className="font-mono tabular-nums">
                        {Math.round(activeRide.progressPct * 100)}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full bg-blue-600 transition-all duration-300"
                        style={{ width: `${Math.round(activeRide.progressPct * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {assignedDriver && (
              <DriverSafetyProfile
                driver={assignedDriver}
                isFavorite={isDriverFavorited}
                onToggleFavorite={(drvId) => handleToggleFavoriteDriver(drvId)}
                defaultExpanded={true}
                contextLabel="Assigned Captain Safety Profile"
              />
            )}

            {/* Live Safety, Share & Chat Actions */}
            {['accepted', 'arrived', 'in_progress'].includes(activeRide.state) && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setChatOpen((v) => !v)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      Chat{activeRide.chatMessages.length > 0 ? ` (${activeRide.chatMessages.length})` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateShareLink}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Share2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Live Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyOfflineSms}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <Smartphone className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">SMS</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleTriggerSos}
                    className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                      activeRide.safetyAlertTriggered
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                    }`}
                  >
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {activeRide.safetyAlertTriggered ? 'SOS Active' : 'SOS'}
                    </span>
                  </button>
                </div>

                {activeRide.state === 'in_progress' && !activeRide.routeAnomaly && (
                  <button
                    type="button"
                    onClick={() => handleSafetyCheckAction('trigger_stop')}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 underline"
                  >
                    Run Route &amp; Prolonged-Stop Safety Check
                  </button>
                )}

                {shareToast && (
                  <div className="space-y-1 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white">
                    <div>{shareToast}</div>
                    {shareUrl && (
                      <a
                        href={shareUrl}
                        className="block truncate font-mono text-[11px] text-blue-300 underline"
                      >
                        {shareUrl}
                      </a>
                    )}
                  </div>
                )}
                {sosToast && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                    {sosToast}
                  </div>
                )}

                {chatOpen && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <div className="max-h-36 space-y-1.5 overflow-y-auto">
                      {activeRide.chatMessages.length === 0 ? (
                        <div className="text-xs text-slate-500">
                          Message your captain directly.
                        </div>
                      ) : (
                        activeRide.chatMessages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`rounded-lg px-2.5 py-1.5 text-xs ${
                              msg.senderRole === 'rider'
                                ? 'ml-6 bg-blue-600 text-white'
                                : 'mr-6 border border-slate-200 bg-white text-slate-800'
                            }`}
                          >
                            <div className="font-medium">{msg.text}</div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {["I'm at the main gate", 'Please call on arrival'].map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => handleSendChat(q)}
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={chatText}
                        onChange={(e) => setChatText(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSendChat()}
                        placeholder="Send a message..."
                        className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSendChat()}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Cancel or Retry Controls */}
            {['searching', 'offered', 'accepted', 'arrived'].includes(activeRide.state) && (
              <button
                type="button"
                onClick={handleCancelRide}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel Ride
              </button>
            )}

            {activeRide.state === 'no_drivers' && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleRetryMatch}
                  className="min-h-[42px] flex-1 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Retry Matching
                </button>
                <button
                  type="button"
                  onClick={handleSkipRating}
                  className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Change Vehicle
                </button>
              </div>
            )}

            {/* Post-Trip Rating, Favorite Captain & Tip Flow */}
            {activeRide.state === 'completed' && (
              <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      Rate your trip with {activeRide.driverName}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRatingValue(star)}
                          aria-label={`Rate ${star} stars`}
                          className="p-1"
                        >
                          <Star
                            className={`h-6 w-6 ${
                              star <= ratingValue
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  {activeRide.driverId && (
                    <button
                      type="button"
                      onClick={() => handleToggleFavoriteDriver(activeRide.driverId)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        isDriverFavorited
                          ? 'border-rose-300 bg-rose-50 text-rose-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          isDriverFavorited ? 'fill-rose-600 text-rose-600' : ''
                        }`}
                      />
                      <span>{isDriverFavorited ? 'Favorited' : 'Favorite'}</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {RIDER_COMPLIMENTS.map((comp) => {
                    const active = selectedCompliments.includes(comp);
                    return (
                      <button
                        key={comp}
                        type="button"
                        onClick={() =>
                          setSelectedCompliments((prev) =>
                            active ? prev.filter((c) => c !== comp) : [...prev, comp]
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        <span>{comp}</span>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-700">
                    Add a tip for {activeRide.driverName}
                  </div>
                  <div className="mt-1.5 grid grid-cols-4 gap-2">
                    {[0, 100, 200, 500].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTipCents(amt)}
                        className={`min-h-[36px] rounded-lg border text-xs font-semibold tabular-nums ${
                          tipCents === amt
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {amt === 0 ? 'No tip' : formatMoney(amt)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={ratingBusy}
                    onClick={handleSubmitRatingAndFinish}
                    className="min-h-[44px] flex-1 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {ratingBusy ? 'Submitting...' : 'Submit & Done'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSkipRating}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Skip
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
