import { useEffect, useState } from 'react';
import {
  Circle,
  CircleMarker,
  MapContainer,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L, { type LatLngTuple } from 'leaflet';
import { Bike, Car, Flame, Navigation } from 'lucide-react';
import type {
  DemandZone,
  DriverEntity,
  LatLngLiteral,
  PlacePoint,
  RideEntity,
  VehicleType,
} from '../types/mobility';
import 'leaflet/dist/leaflet.css';

interface DispatchMapProps {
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

function toLeafletPosition({ lat, lng }: LatLngLiteral): LatLngTuple {
  return [lat, lng];
}

function MapClickHandler({
  pinMode,
  onMapPickLocation,
}: Pick<DispatchMapProps, 'pinMode' | 'onMapPickLocation'>) {
  useMapEvents({
    click(event) {
      if (pinMode) {
        onMapPickLocation({ lat: event.latlng.lat, lng: event.latlng.lng });
      }
    },
  });
  return null;
}

function FitRideBounds({
  pickup,
  stops = [],
  dropoff,
  routePath,
  approachPath,
}: Pick<DispatchMapProps, 'pickup' | 'stops' | 'dropoff' | 'routePath' | 'approachPath'>) {
  const map = useMap();
  const points = [
    pickup,
    ...stops,
    dropoff,
    ...routePath,
    ...approachPath,
  ];
  const boundsKey = points.map(({ lat, lng }) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join('|');

  useEffect(() => {
    if (points.length < 2) return;
    const bounds = L.latLngBounds(points.map(toLeafletPosition));
    map.fitBounds(bounds, { padding: [56, 56], maxZoom: 14 });
  }, [boundsKey, map]);

  return null;
}

function VehicleMarker({
  driver,
  isMatched,
}: {
  driver: DriverEntity;
  isMatched: boolean;
}) {
  const color =
    driver.status === 'offered'
      ? '#d97706'
      : isMatched || driver.status === 'en_route_pickup' || driver.status === 'on_trip'
        ? '#2563eb'
        : '#334155';
  const Icon =
    driver.vehicleType === 'bike' ? Bike : driver.vehicleType === 'auto' ? Navigation : Car;

  return (
    <CircleMarker
      center={[driver.lat, driver.lng]}
      radius={isMatched ? 11 : 8}
      pathOptions={{ color, fillColor: 'white', fillOpacity: 1, weight: 3 }}
    >
      <Tooltip>
        <span className="inline-flex items-center gap-1">
          <Icon className="h-3.5 w-3.5" />
          {driver.name} · {driver.vehicleModel}
        </span>
      </Tooltip>
    </CircleMarker>
  );
}

export function DispatchMap({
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
  const onlineDrivers = drivers.filter((driver) => driver.status !== 'offline');

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${heightClass}`}
    >
      <MapContainer
        center={[28.55, 77.2]}
        zoom={9}
        scrollWheelZoom
        className={`h-full w-full ${pinMode ? 'cursor-crosshair' : ''}`}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        <MapClickHandler pinMode={pinMode} onMapPickLocation={onMapPickLocation} />
        <FitRideBounds
          pickup={pickup}
          stops={stops}
          dropoff={dropoff}
          routePath={routePath}
          approachPath={approachPath}
        />

        {showDemandZones &&
          demandZones.map((zone) => (
            <Circle
              key={zone.id}
              center={[zone.lat, zone.lng]}
              radius={zone.radiusMeters}
              pathOptions={{
                color: zone.intensity >= 0.85 ? '#dc2626' : '#d97706',
                fillColor: zone.intensity >= 0.85 ? '#ef4444' : '#f59e0b',
                fillOpacity: 0.18,
                weight: 1,
              }}
            />
          ))}
        {approachPath.length >= 2 && (
          <Polyline
            positions={approachPath.map(toLeafletPosition)}
            pathOptions={{ color: '#d97706', dashArray: '7 6', weight: 4 }}
          />
        )}
        {routePath.length >= 2 && (
          <Polyline
            positions={routePath.map(toLeafletPosition)}
            pathOptions={{ color: '#2563eb', opacity: 0.92, weight: 5 }}
          />
        )}

        <CircleMarker
          center={[pickup.lat, pickup.lng]}
          radius={9}
          pathOptions={{ color: '#047857', fillColor: '#10b981', fillOpacity: 1, weight: 3 }}
        >
          <Tooltip permanent direction="top">{`Pickup · ${pickup.label}`}</Tooltip>
        </CircleMarker>
        {stops.map((stop, index) => (
          <CircleMarker
            key={`${stop.lat}-${stop.lng}-${index}`}
            center={[stop.lat, stop.lng]}
            radius={7}
            pathOptions={{ color: '#b45309', fillColor: '#f59e0b', fillOpacity: 1, weight: 2 }}
          >
            <Tooltip>{`Stop ${index + 1} · ${stop.label}`}</Tooltip>
          </CircleMarker>
        ))}
        <CircleMarker
          center={[dropoff.lat, dropoff.lng]}
          radius={9}
          pathOptions={{ color: '#0f172a', fillColor: '#1e293b', fillOpacity: 1, weight: 3 }}
        >
          <Tooltip permanent direction="top">{`Drop-off · ${dropoff.label}`}</Tooltip>
        </CircleMarker>

        {onlineDrivers.map((driver) => (
          <VehicleMarker
            key={driver.id}
            driver={driver}
            isMatched={activeRide?.driverId === driver.id}
          />
        ))}
      </MapContainer>

      <div className="pointer-events-none absolute left-3 right-3 top-3 z-[1000] flex flex-wrap items-center justify-between gap-2">
        <div className="rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-xs text-slate-700 shadow-sm backdrop-blur-sm">
          <span className="font-semibold text-slate-900">Delhi NCR</span>
          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-600">
            {onlineDrivers.filter((driver) => driver.status === 'available').length} captains nearby
          </span>
          {surgeMultiplier > 1 && (
            <>
              <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
              <span className="font-semibold text-amber-700">{surgeMultiplier.toFixed(2)}x Busy Area</span>
            </>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {demandZones.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDemandZones((visible) => !visible)}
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
              Tap the map to set {pinMode}
            </div>
          )}
        </div>
      </div>

      {(selectedVehicle === 'bike' || activeRide?.vehicleType === 'bike') && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[1000] max-w-md rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] text-slate-600 shadow-sm backdrop-blur-sm">
          Two-wheel routes are estimates. Confirm the route with local navigation before travel.
        </div>
      )}
    </div>
  );
}
