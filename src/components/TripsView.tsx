import { memo, useEffect, useMemo, useState } from 'react';
import {
  Bike,
  Calendar,
  Car,
  Navigation,
  Play,
  Printer,
  RotateCcw,
  Search,
  Star,
  XCircle,
} from 'lucide-react';
import type { AppSnapshot, PlacePoint, RideEntity } from '../types/mobility';

interface TripsViewProps {
  tripHistory: RideEntity[];
  activeRide: RideEntity | null;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  applySnapshot: (snap: Partial<AppSnapshot>) => void;
  onRebookRoute: (route: { pickup: PlacePoint; dropoff: PlacePoint }) => void;
  onOpenRide: () => void;
}

type TripFilter = 'all' | 'completed' | 'scheduled' | 'cancelled';

const formatMoney = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const formatDateTime = (ts: number) =>
  new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export const TripsView = memo(function TripsView({
  tripHistory,
  activeRide,
  apiFetch,
  applySnapshot,
  onRebookRoute,
  onOpenRide,
}: TripsViewProps) {
  const [filter, setFilter] = useState<TripFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(tripHistory[0]?.id ?? null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredTrips = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tripHistory.filter((trip) => {
      if (filter !== 'all' && trip.state !== filter) return false;
      if (!q) return true;
      return (
        trip.pickup.label.toLowerCase().includes(q) ||
        trip.dropoff.label.toLowerCase().includes(q) ||
        (trip.driverName ?? '').toLowerCase().includes(q) ||
        trip.id.toLowerCase().includes(q)
      );
    });
  }, [tripHistory, filter, query]);

  useEffect(() => {
    if (filteredTrips.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredTrips.some((t) => t.id === selectedId)) {
      setSelectedId(filteredTrips[0].id);
    }
  }, [filteredTrips, selectedId]);

  const selectedTrip = useMemo(
    () => filteredTrips.find((t) => t.id === selectedId) ?? filteredTrips[0] ?? null,
    [filteredTrips, selectedId]
  );

  const handleDispatchScheduled = async (tripId: string) => {
    setBusyId(tripId);
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>(
        `/api/rides/${tripId}/dispatch-scheduled`,
        { method: 'POST' }
      );
      applySnapshot(data.snapshot);
      onOpenRide();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to dispatch scheduled ride.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelScheduled = async (tripId: string) => {
    setBusyId(tripId);
    setError(null);
    try {
      const data = await apiFetch<{ snapshot: AppSnapshot }>(`/api/rides/${tripId}/cancel`, {
        method: 'POST',
      });
      applySnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel scheduled ride.');
    } finally {
      setBusyId(null);
    }
  };

  const renderVehicleIcon = (type: RideEntity['vehicleType']) => {
    if (type === 'bike') return <Bike className="h-4 w-4" />;
    if (type === 'auto') return <Navigation className="h-4 w-4" />;
    return <Car className="h-4 w-4" />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Your Trips</h1>
          <p className="text-xs text-slate-500">
            Completed rides, upcoming scheduled pickups, and itemized tax receipts
          </p>
        </div>

        {activeRide && (
          <button
            type="button"
            onClick={onOpenRide}
            className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
          >
            View Ongoing Ride ({activeRide.vehicleType.toUpperCase()})
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search destination, captain, or trip ID..."
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['all', 'completed', 'scheduled', 'cancelled'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`flex-1 rounded-md py-1.5 text-xs font-medium capitalize transition-colors ${
                  filter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="max-h-[540px] space-y-2 overflow-y-auto pr-0.5">
            {filteredTrips.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                No trips match your current filter.
              </div>
            ) : (
              filteredTrips.map((trip) => {
                const selected = selectedTrip?.id === trip.id;
                const stateColor =
                  trip.state === 'completed'
                    ? 'text-emerald-700'
                    : trip.state === 'scheduled'
                    ? 'text-blue-700'
                    : 'text-slate-500';
                return (
                  <button
                    key={trip.id}
                    type="button"
                    onClick={() => setSelectedId(trip.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-50/40'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                            selected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {renderVehicleIcon(trip.vehicleType)}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900">
                            {trip.dropoff.label}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {trip.scheduledFor
                              ? `Scheduled · ${formatDateTime(trip.scheduledFor)}`
                              : formatDateTime(trip.createdAt)}{' '}
                            · <span className={`font-medium capitalize ${stateColor}`}>{trip.state}</span>
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                          {formatMoney(trip.fareBreakdown.totalCents)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {(trip.distanceMeters / 1000).toFixed(1)} km
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:col-span-7">
          {!selectedTrip ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Select a trip on the left to inspect its route, payment receipt, or dispatch controls.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <div className="font-mono text-xs text-slate-500">
                    Receipt #{selectedTrip.id} · {selectedTrip.vehicleType.toUpperCase()}
                    {selectedTrip.bookingMode && selectedTrip.bookingMode !== 'standard'
                      ? ` · ${selectedTrip.bookingMode.replace('_', ' ').toUpperCase()}`
                      : ''}
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-slate-900">
                    {selectedTrip.pickup.label} to {selectedTrip.dropoff.label}
                  </h2>
                  <div className="mt-1 text-xs text-slate-500">
                    {selectedTrip.scheduledFor ? (
                      <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                        <Calendar className="h-3.5 w-3.5" />
                        Scheduled for {formatDateTime(selectedTrip.scheduledFor)}
                      </span>
                    ) : (
                      <span>
                        {formatDateTime(selectedTrip.completedAt ?? selectedTrip.createdAt)} ·{' '}
                        {Math.max(1, Math.round(selectedTrip.durationSeconds / 60))} min ·{' '}
                        {(selectedTrip.distanceMeters / 1000).toFixed(1)} km
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  {selectedTrip.state === 'scheduled' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === selectedTrip.id}
                        onClick={() => handleDispatchScheduled(selectedTrip.id)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Dispatch Now</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === selectedTrip.id}
                        onClick={() => handleCancelScheduled(selectedTrip.id)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onRebookRoute({
                        pickup: selectedTrip.pickup,
                        dropoff: selectedTrip.dropoff,
                      });
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Rebook Route</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print Receipt</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="flex items-start gap-2.5">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600" />
                  <div>
                    <div className="font-medium text-slate-500">Pickup</div>
                    <div className="font-semibold text-slate-900">{selectedTrip.pickup.label}</div>
                  </div>
                </div>
                {selectedTrip.stops.map((stop, idx) => (
                  <div key={`${stop.label}-${idx}`} className="flex items-start gap-2.5">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-600" />
                    <div>
                      <div className="font-medium text-slate-500">Stop {idx + 1}</div>
                      <div className="font-semibold text-slate-900">{stop.label}</div>
                    </div>
                  </div>
                ))}
                <div className="flex items-start gap-2.5">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-slate-900" />
                  <div>
                    <div className="font-medium text-slate-500">Drop-off</div>
                    <div className="font-semibold text-slate-900">{selectedTrip.dropoff.label}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="space-y-2.5 text-xs">
                  <h3 className="text-sm font-bold text-slate-900">Itemized Fare</h3>
                  <div className="space-y-1.5 border-b border-slate-200 pb-2.5 text-slate-600">
                    <div className="flex justify-between">
                      <span>Base fare</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(selectedTrip.fareBreakdown.baseCents)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Distance charge</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(selectedTrip.fareBreakdown.distanceCents)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Time charge</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(selectedTrip.fareBreakdown.timeCents)}
                      </span>
                    </div>
                    {selectedTrip.fareBreakdown.surgeCents > 0 && (
                      <div className="flex justify-between text-amber-700">
                        <span>Demand multiplier ({selectedTrip.surgeMultiplier.toFixed(2)}x)</span>
                        <span className="font-mono tabular-nums">
                          +{formatMoney(selectedTrip.fareBreakdown.surgeCents)}
                        </span>
                      </div>
                    )}
                    {selectedTrip.fareBreakdown.boostCents > 0 && (
                      <div className="flex justify-between text-blue-700">
                        <span>Priority Captain Boost</span>
                        <span className="font-mono tabular-nums">
                          +{formatMoney(selectedTrip.fareBreakdown.boostCents)}
                        </span>
                      </div>
                    )}
                    {selectedTrip.fareBreakdown.discountCents > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Savings / Promo ({selectedTrip.promoCode ?? 'WAIT/PASS'})</span>
                        <span className="font-mono tabular-nums">
                          -{formatMoney(selectedTrip.fareBreakdown.discountCents)}
                        </span>
                      </div>
                    )}
                    {selectedTrip.fareBreakdown.tipCents > 0 && (
                      <div className="flex justify-between text-slate-800">
                        <span>Captain tip</span>
                        <span className="font-mono tabular-nums">
                          +{formatMoney(selectedTrip.fareBreakdown.tipCents)}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-between text-sm font-bold text-slate-900">
                    <span>Total Paid</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(selectedTrip.fareBreakdown.totalCents)}
                    </span>
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  <h3 className="text-sm font-bold text-slate-900">Captain & Payment Details</h3>
                  <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 text-slate-600">
                    <div className="flex justify-between">
                      <span>Captain</span>
                      <span className="font-semibold text-slate-900">
                        {selectedTrip.driverName ?? 'Pending dispatch'}
                      </span>
                    </div>
                    {selectedTrip.driverVehicle && (
                      <div className="flex justify-between">
                        <span>Vehicle</span>
                        <span className="font-mono text-slate-900">
                          {selectedTrip.driverVehicle} · {selectedTrip.driverPlate}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span>Payment Method</span>
                      <span className="font-semibold text-slate-900">
                        {selectedTrip.paymentMethod === 'stripe_card'
                          ? `Card ••${selectedTrip.paymentCardLast4 ?? '4242'}`
                          : selectedTrip.paymentMethod === 'wallet'
                          ? 'VeloWallet'
                          : 'Cash'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Settlement</span>
                      <span className="font-mono uppercase text-slate-800">
                        {selectedTrip.paymentStatus}
                      </span>
                    </div>
                    {selectedTrip.stripePaymentIntentId && (
                      <div className="flex justify-between gap-2">
                        <span>Stripe Ref</span>
                        <span className="truncate font-mono text-[11px] text-slate-500">
                          {selectedTrip.stripePaymentIntentId}
                        </span>
                      </div>
                    )}
                    {selectedTrip.splitFare && (
                      <div className="flex justify-between gap-2">
                        <span>Split Fare (50%)</span>
                        <span className="text-slate-900">
                          {selectedTrip.splitFare.coRiderEmail} ·{' '}
                          {formatMoney(selectedTrip.splitFare.coRiderShareCents)} (
                          {selectedTrip.splitFare.status})
                        </span>
                      </div>
                    )}
                    {selectedTrip.guestInfo && (
                      <div className="flex justify-between gap-2">
                        <span>Guest Rider</span>
                        <span className="text-slate-900">{selectedTrip.guestInfo.name}</span>
                      </div>
                    )}
                    {selectedTrip.parcelDetails && (
                      <div className="flex justify-between gap-2">
                        <span>Parcel Recipient</span>
                        <span className="text-slate-900">
                          {selectedTrip.parcelDetails.recipientName} ({selectedTrip.parcelDetails.packageSize})
                        </span>
                      </div>
                    )}
                    {selectedTrip.riderGivenRating && (
                      <div className="flex items-center justify-between pt-1">
                        <span>Your Rating</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {selectedTrip.riderGivenRating}.0
                          {selectedTrip.compliments.length > 0 &&
                            ` · ${selectedTrip.compliments.join(', ')}`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
