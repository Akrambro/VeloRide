import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { Bike, Car, Flame, Navigation } from 'lucide-react';
import type {
  DemandZone,
  DriverEntity,
  LatLngLiteral,
  PlacePoint,
  RideEntity,
  VehicleType,
} from '../types/mobility';

interface DispatchMapProps {
  mapsApiKey: string;
  drivers: DriverEntity[];
  pickup: PlacePoint;
  stops?: PlacePoint[];
  dropoff: PlacePoint;
  routePath: LatLngLiteral[];
  approachPath: LatLngLiteral[];
  activeRide: RideEntity | null;
  selectedVehicle: VehicleType;
  surgeMultiplier: number;
  demandZones?: DemandZone[];
  defaultShowDemandZones?: boolean;
  pinMode: string | null;
  onMapPickLocation: (coords: LatLngLiteral) => void;
  heightClass?: string;
}

function PolylineLayer({
  routePath,
  approachPath,
  pickup,
  stops = [],
  dropoff,
}: {
  routePath: LatLngLiteral[];
  approachPath: LatLngLiteral[];
  pickup: PlacePoint;
  stops?: PlacePoint[];
  dropoff: PlacePoint;
}) {
  const map = useMap();
  const tripLineRef = useRef<google.maps.Polyline | null>(null);
  const approachLineRef = useRef<google.maps.Polyline | null>(null);
  const lastRouteKeyRef = useRef<string>('');
  const lastApproachKeyRef = useRef<string>('');
  const lastFittedKeyRef = useRef<string>('');

  const routeKey =
    routePath.length >= 2
      ? `${routePath.length}:${routePath[0].lat.toFixed(5)},${routePath[0].lng.toFixed(5)}:${routePath[routePath.length - 1].lat.toFixed(5)},${routePath[routePath.length - 1].lng.toFixed(5)}`
      : '';

  const approachKey =
    approachPath.length >= 2
      ? `${approachPath.length}:${approachPath[0].lat.toFixed(5)},${approachPath[0].lng.toFixed(5)}:${approachPath[approachPath.length - 1].lat.toFixed(5)},${approachPath[approachPath.length - 1].lng.toFixed(5)}`
      : '';

  const boundsKey = `${pickup.lat.toFixed(5)},${pickup.lng.toFixed(5)}|${stops
    .map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`)
    .join(';')}|${dropoff.lat.toFixed(5)},${dropoff.lng.toFixed(5)}|${routeKey}`;

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;
    if (lastRouteKeyRef.current === routeKey && tripLineRef.current) return;
    lastRouteKeyRef.current = routeKey;

    if (tripLineRef.current) {
      tripLineRef.current.setMap(null);
      tripLineRef.current = null;
    }

    if (routePath.length >= 2) {
      tripLineRef.current = new google.maps.Polyline({
        path: routePath,
        geodesic: true,
        strokeColor: '#2563EB',
        strokeOpacity: 0.92,
        strokeWeight: 5,
        map,
      });
    }
  }, [map, routeKey, routePath]);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;
    if (lastApproachKeyRef.current === approachKey && approachLineRef.current) return;
    lastApproachKeyRef.current = approachKey;

    if (approachLineRef.current) {
      approachLineRef.current.setMap(null);
      approachLineRef.current = null;
    }

    if (approachPath.length >= 2) {
      approachLineRef.current = new google.maps.Polyline({
        path: approachPath,
        geodesic: true,
        strokeColor: '#D97706',
        strokeOpacity: 0.88,
        strokeWeight: 4,
        map,
      });
    }
  }, [map, approachKey, approachPath]);

  useEffect(() => {
    return () => {
      if (tripLineRef.current) {
        tripLineRef.current.setMap(null);
        tripLineRef.current = null;
      }
      if (approachLineRef.current) {
        approachLineRef.current.setMap(null);
        approachLineRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) return;
    if (lastFittedKeyRef.current === boundsKey) return;
    lastFittedKeyRef.current = boundsKey;

    const bounds = new google.maps.LatLngBounds();
    bounds.extend({ lat: pickup.lat, lng: pickup.lng });
    for (const s of stops) {
      bounds.extend({ lat: s.lat, lng: s.lng });
    }
    bounds.extend({ lat: dropoff.lat, lng: dropoff.lng });
    for (const pt of routePath) {
      bounds.extend(pt);
    }
    map.fitBounds(bounds, { top: 56, right: 56, bottom: 56, left: 56 });
  }, [map, boundsKey, pickup.lat, pickup.lng, dropoff.lat, dropoff.lng, stops, routePath]);

  return null;
}

function DemandZoneLayer({
  zones,
  visible,
}: {
  zones: DemandZone[];
  visible: boolean;
}) {
  const map = useMap();
  const circlesRef = useRef<google.maps.Circle[]>([]);

  useEffect(() => {
    for (const c of circlesRef.current) {
      c.setMap(null);
    }
    circlesRef.current = [];

    if (!visible || !map || typeof google === 'undefined' || !google.maps?.Circle) {
      return;
    }

    circlesRef.current = zones.map(
      (z) =>
        new google.maps.Circle({
          map,
          center: { lat: z.lat, lng: z.lng },
          radius: z.radiusMeters,
          strokeColor: z.intensity >= 0.85 ? '#DC2626' : '#D97706',
          strokeOpacity: 0.45,
          strokeWeight: 1,
          fillColor: z.intensity >= 0.85 ? '#EF4444' : '#F59E0B',
          fillOpacity: 0.18,
          clickable: false,
        })
    );

    return () => {
      for (const c of circlesRef.current) {
        c.setMap(null);
      }
      circlesRef.current = [];
    };
  }, [map, zones, visible]);

  return null;
}

function VehicleMarkerBadge({
  driver,
  isMatched,
}: {
  driver: DriverEntity;
  isMatched: boolean;
}) {
  const statusRing =
    driver.status === 'offered'
      ? 'border-amber-500 bg-amber-50 text-amber-700'
      : isMatched || driver.status === 'en_route_pickup' || driver.status === 'on_trip'
      ? 'border-blue-600 bg-blue-600 text-white shadow-md'
      : 'border-slate-300 bg-white text-slate-800 shadow-sm';

  return (
    <div
      style={{ transform: `rotate(${Math.round(driver.heading)}deg)` }}
      className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition-transform duration-300 ${statusRing}`}
      title={`${driver.name} · ${driver.vehicleModel} (${driver.plateNumber})`}
    >
      {driver.vehicleType === 'bike' && <Bike className="h-4 w-4" />}
      {driver.vehicleType === 'auto' && <Navigation className="h-4 w-4" />}
      {driver.vehicleType === 'cab' && <Car className="h-4 w-4" />}
    </div>
  );
}

function SpatialFallbackCanvas({
  drivers,
  pickup,
  stops = [],
  dropoff,
  routePath,
  approachPath,
  activeRide,
  demandZones = [],
  showDemandZones = false,
  pinMode,
  onMapPickLocation,
}: Omit<
  DispatchMapProps,
  'mapsApiKey' | 'selectedVehicle' | 'surgeMultiplier' | 'heightClass' | 'defaultShowDemandZones'
> & { showDemandZones?: boolean }) {
  const minLat = 12.905;
  const maxLat = 12.988;
  const minLng = 77.585;
  const maxLng = 77.685;

  const toPct = (pt: LatLngLiteral) => ({
    x: Math.max(4, Math.min(96, ((pt.lng - minLng) / (maxLng - minLng)) * 100)),
    y: Math.max(4, Math.min(96, (1 - (pt.lat - minLat) / (maxLat - minLat)) * 100)),
  });

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!pinMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width;
    const yPct = (e.clientY - rect.top) / rect.height;
    onMapPickLocation({
      lat: maxLat - yPct * (maxLat - minLat),
      lng: minLng + xPct * (maxLng - minLng),
    });
  };

  const pickupPt = toPct(pickup);
  const dropoffPt = toPct(dropoff);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-100">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        onClick={handleSvgClick}
        className={`h-full w-full ${pinMode ? 'cursor-crosshair' : 'cursor-default'}`}
      >
        <defs>
          <pattern id="grid" width="8" height="8" patternUnits="userSpaceOnUse">
            <path d="M 8 0 L 0 0 0 8" fill="none" stroke="#e2e8f0" strokeWidth="0.3" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill="url(#grid)" />
        {showDemandZones &&
          demandZones.map((dz) => {
            const center = toPct(dz);
            return (
              <circle
                key={dz.id}
                cx={center.x}
                cy={center.y}
                r={dz.intensity * 11}
                fill={dz.intensity >= 0.85 ? 'rgba(239, 68, 68, 0.18)' : 'rgba(245, 158, 11, 0.18)'}
                stroke={dz.intensity >= 0.85 ? 'rgba(220, 38, 38, 0.45)' : 'rgba(217, 119, 6, 0.45)'}
                strokeWidth="0.4"
              />
            );
          })}
        {approachPath.length >= 2 && (
          <polyline
            fill="none"
            stroke="#d97706"
            strokeWidth="0.8"
            strokeDasharray="1.5,1.2"
            points={approachPath.map((p) => `${toPct(p).x},${toPct(p).y}`).join(' ')}
          />
        )}
        {routePath.length >= 2 && (
          <polyline
            fill="none"
            stroke="#2563eb"
            strokeWidth="1.1"
            strokeLinecap="round"
            points={routePath.map((p) => `${toPct(p).x},${toPct(p).y}`).join(' ')}
          />
        )}
      </svg>

      <div
        style={{ left: `${pickupPt.x}%`, top: `${pickupPt.y}%` }}
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
      >
        <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-[10px] font-bold text-white shadow">
          P
        </div>
      </div>

      {stops.map((st, idx) => {
        const pt = toPct(st);
        return (
          <div
            key={`${st.lat}-${idx}`}
            style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          >
            <div className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-amber-600 text-[10px] font-bold text-white shadow">
              {idx + 1}
            </div>
          </div>
        );
      })}

      <div
        style={{ left: `${dropoffPt.x}%`, top: `${dropoffPt.y}%` }}
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
      >
        <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-slate-900 text-[10px] font-bold text-white shadow">
          D
        </div>
      </div>

      {drivers
        .filter((d) => d.status !== 'offline')
        .map((drv) => {
          const pt = toPct(drv);
          return (
            <div
              key={drv.id}
              style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-300"
            >
              <VehicleMarkerBadge driver={drv} isMatched={activeRide?.driverId === drv.id} />
            </div>
          );
        })}
    </div>
  );
}

export function DispatchMap({
  mapsApiKey,
  drivers,
  pickup,
  stops = [],
  dropoff,
  routePath,
  approachPath,
  activeRide,
  selectedVehicle,
  surgeMultiplier,
  demandZones = [],
  defaultShowDemandZones = false,
  pinMode,
  onMapPickLocation,
  heightClass = 'h-[300px] sm:h-[420px] lg:h-[calc(100vh-136px)] lg:min-h-[540px] lg:max-h-[820px]',
}: DispatchMapProps) {
  const [showDemandZones, setShowDemandZones] = useState(defaultShowDemandZones);
  const apiStatus = useApiLoadingStatus();
  const canRenderGoogleMap =
    Boolean(mapsApiKey) &&
    apiStatus !== APILoadingStatus.FAILED &&
    apiStatus !== APILoadingStatus.AUTH_FAILURE;

  const onlineDrivers = drivers.filter((d) => d.status !== 'offline');

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${heightClass}`}
    >
      {canRenderGoogleMap ? (
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={{ lat: 12.955, lng: 77.625 }}
          defaultZoom={13}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={(ev) => {
            if (!pinMode || !ev.detail.latLng) return;
            onMapPickLocation({
              lat: ev.detail.latLng.lat,
              lng: ev.detail.latLng.lng,
            });
          }}
          className="h-full w-full"
        >
          <PolylineLayer
            routePath={routePath}
            approachPath={approachPath}
            pickup={pickup}
            stops={stops}
            dropoff={dropoff}
          />
          <DemandZoneLayer zones={demandZones} visible={showDemandZones} />

          <AdvancedMarker position={{ lat: pickup.lat, lng: pickup.lng }} title={pickup.label}>
            <div className="rounded-lg border border-white bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white shadow-md">
              Pickup
            </div>
          </AdvancedMarker>

          {stops.map((st, idx) => (
            <AdvancedMarker
              key={`stop-${idx}-${st.lat}`}
              position={{ lat: st.lat, lng: st.lng }}
              title={st.label}
            >
              <div className="rounded-lg border border-white bg-amber-600 px-2 py-0.5 text-xs font-semibold text-white shadow-md">
                Stop {idx + 1}
              </div>
            </AdvancedMarker>
          ))}

          <AdvancedMarker position={{ lat: dropoff.lat, lng: dropoff.lng }} title={dropoff.label}>
            <div className="rounded-lg border border-white bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white shadow-md">
              Drop-off
            </div>
          </AdvancedMarker>

          {onlineDrivers.map((drv) => (
            <AdvancedMarker
              key={drv.id}
              position={{ lat: drv.lat, lng: drv.lng }}
              title={`${drv.name} · ${drv.vehicleModel}`}
            >
              <VehicleMarkerBadge
                driver={drv}
                isMatched={activeRide?.driverId === drv.id}
              />
            </AdvancedMarker>
          ))}
        </GoogleMap>
      ) : (
        <SpatialFallbackCanvas
          drivers={onlineDrivers}
          pickup={pickup}
          stops={stops}
          dropoff={dropoff}
          routePath={routePath}
          approachPath={approachPath}
          activeRide={activeRide}
          demandZones={demandZones}
          showDemandZones={showDemandZones}
          pinMode={pinMode}
          onMapPickLocation={onMapPickLocation}
        />
      )}

      {/* Clean Map Status Header */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-xs text-slate-700 shadow-sm backdrop-blur-sm">
          <span className="font-semibold text-slate-900">Bengaluru</span>
          <span className="mx-1.5 text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="font-mono tabular-nums text-slate-600">
            {onlineDrivers.filter((d) => d.status === 'available').length} captains nearby
          </span>
          {surgeMultiplier > 1 && (
            <>
              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="font-semibold text-amber-700">
                {surgeMultiplier.toFixed(2)}x Busy Area
              </span>
            </>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {demandZones.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDemandZones((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-sm backdrop-blur-sm transition-colors whitespace-nowrap ${
                showDemandZones
                  ? 'border-amber-500 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Flame className="h-3.5 w-3.5 text-amber-600" />
              <span>Demand Zones</span>
            </button>
          )}

          {pinMode && (
            <div className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm">
              Tap anywhere on map to set {pinMode}
            </div>
          )}
        </div>
      </div>

      {/* Mandatory TWO_WHEELER Beta Notice when Bike-Taxi route is displayed */}
      {(selectedVehicle === 'bike' || activeRide?.vehicleType === 'bike') && (
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-md rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] text-slate-600 shadow-sm backdrop-blur-sm">
          Two-wheel routes are in beta and might sometimes be missing clear navigation paths.
        </div>
      )}
    </div>
  );
}
