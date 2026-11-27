import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { DriverEntity, LatLngLiteral, PlacePoint, RideEntity, VehicleType } from '../types/mobility';
import { DispatchMap } from './DispatchMap';

interface LiveTrackViewProps {
  token: string;
  mapsApiKey: string;
}

interface TrackPayload {
  valid: boolean;
  expired: boolean;
  reason?: string;
  ride?: {
    id: string;
    state: RideEntity['state'];
    statusMessage: string;
    vehicleType: VehicleType;
    driverName: string | null;
    driverVehicle: string | null;
    driverPlate: string | null;
    pickup: PlacePoint;
    dropoff: PlacePoint;
    routePath: LatLngLiteral[];
    progressPct: number;
    safetyAlertTriggered: boolean;
  };
  driverLocation?: { lat: number; lng: number; heading: number } | null;
}

export function LiveTrackView({ token, mapsApiKey }: LiveTrackViewProps) {
  const [data, setData] = useState<TrackPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/track/${encodeURIComponent(token)}`);
        const json = (await res.json()) as TrackPayload;
        if (active) {
          setData(json);
          setLoading(false);
        }
      } catch {
        if (active) setLoading(false);
      }
    };
    poll();
    const id = setInterval(poll, 1500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [token]);

  const syntheticDrivers = useMemo<DriverEntity[]>(() => {
    if (!data?.ride || !data.driverLocation) return [];
    return [
      {
        id: 'tracked-captain',
        name: data.ride.driverName ?? 'Captain',
        phone: '',
        vehicleType: data.ride.vehicleType,
        vehicleModel: data.ride.driverVehicle ?? '',
        plateNumber: data.ride.driverPlate ?? '',
        rating: 4.9,
        lat: data.driverLocation.lat,
        lng: data.driverLocation.lng,
        heading: data.driverLocation.heading,
        status: data.ride.state === 'in_progress' ? 'on_trip' : 'en_route_pickup',
        earningsCents: 0,
        commissionOwedCents: 0,
        tripsCompleted: 0,
        acceptanceRate: 100,
      },
    ];
  }, [data]);

  const syntheticRide = useMemo<RideEntity | null>(() => {
    if (!data?.ride) return null;
    return {
      id: data.ride.id,
      riderId: 'public',
      riderName: 'VeloRide Rider',
      driverId: data.driverLocation ? 'tracked-captain' : null,
      driverName: data.ride.driverName,
      driverVehicle: data.ride.driverVehicle,
      driverPlate: data.ride.driverPlate,
      driverRatingSnapshot: 4.9,
      vehicleType: data.ride.vehicleType,
      bookingMode: 'standard',
      waitAndSave: false,
      priorityBoostCents: 0,
      pickup: data.ride.pickup,
      stops: [],
      dropoff: data.ride.dropoff,
      routePath: data.ride.routePath,
      approachPath: [],
      navSteps: [],
      distanceMeters: 0,
      durationSeconds: 0,
      surgeMultiplier: 1,
      promoCode: null,
      fareBreakdown: {
        baseCents: 0,
        distanceCents: 0,
        timeCents: 0,
        surgeCents: 0,
        discountCents: 0,
        boostCents: 0,
        tipCents: 0,
        totalCents: 0,
        commissionCents: 0,
        driverNetCents: 0,
      },
      paymentMethod: 'stripe_card',
      paymentStatus: 'authorized',
      paymentCardLast4: null,
      stripePaymentIntentId: null,
      otp: '0000',
      state: data.ride.state,
      scheduledFor: null,
      offerDriverId: null,
      offerExpiresAt: null,
      offeredDriverIds: [],
      progressPct: data.ride.progressPct,
      riderGivenRating: null,
      driverGivenRating: null,
      compliments: [],
      safetyAlertTriggered: data.ride.safetyAlertTriggered,
      chatMessages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: null,
      idempotencyKey: 'public-track',
      statusMessage: data.ride.statusMessage,
    };
  }, [data]);

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              VeloRide
            </span>
            <span className="text-xs font-medium text-slate-500">Live Share · Auto-Expiring</span>
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Open VeloRide</span>
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
        {loading ? (
          <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Loading live trip telemetry...
          </div>
        ) : !data?.valid || data.expired || !data.ride ? (
          <div className="mx-auto max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="text-base font-bold text-slate-900">Tracking Link Expired</h1>
            <p className="text-xs text-slate-600">
              {data?.reason || 'This live tracking link automatically expired when the trip ended.'}
            </p>
            <a
              href="/"
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Return to VeloRide
            </a>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <DispatchMap
                mapsApiKey={mapsApiKey}
                drivers={syntheticDrivers}
                pickup={data.ride.pickup}
                stops={[]}
                dropoff={data.ride.dropoff}
                routePath={data.ride.routePath}
                approachPath={[]}
                activeRide={syntheticRide}
                selectedVehicle={data.ride.vehicleType}
                surgeMultiplier={1}
                pinMode={null}
                onMapPickLocation={() => {}}
              />
            </div>

            <div className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
              <div className="border-b border-slate-200 pb-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                  {data.ride.vehicleType} · {data.ride.id}
                </div>
                <h1 className="mt-1 text-base font-bold text-slate-900">
                  {data.ride.statusMessage}
                </h1>
              </div>

              {data.ride.safetyAlertTriggered && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>Rider triggered Safety SOS. Live coordinates are being monitored.</span>
                </div>
              )}

              {data.ride.driverName && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
                  <div className="font-bold text-slate-900">Captain: {data.ride.driverName}</div>
                  <div className="text-slate-600">
                    {data.ride.driverVehicle} ·{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {data.ride.driverPlate}
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-2.5 text-xs">
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <div>
                    <div className="text-slate-500">Pickup</div>
                    <div className="font-semibold text-slate-900">{data.ride.pickup.label}</div>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-900" />
                  <div>
                    <div className="text-slate-500">Drop-off</div>
                    <div className="font-semibold text-slate-900">{data.ride.dropoff.label}</div>
                  </div>
                </div>
              </div>

              {data.ride.state === 'in_progress' && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Trip Progress</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(data.ride.progressPct * 100)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-blue-600 transition-all duration-300"
                      style={{ width: `${Math.round(data.ride.progressPct * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
