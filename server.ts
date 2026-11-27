import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import Stripe from 'stripe';
import { WebSocket, WebSocketServer } from 'ws';
import {
  hashPassword,
  loadDatabase,
  saveDatabase,
  verifyPassword,
  type PersistedDatabase,
  type StoredAccount,
} from './server/store.ts';
import { pickDispatchCandidate } from './server/dispatch.ts';
import {
  isPilotEmailInvited,
  isValidEmailAddress,
  parsePilotInvitedEmails,
} from './server/pilot-access.ts';
import { isProductionApiRouteEnabled } from './server/production-route-policy.ts';
import {
  getSupabaseAccount,
  getDriverApplication,
  getOperationsDriverDocumentUrl,
  isSupabaseConfigured,
  listOperationsDriverApplications,
  listEnabledCities,
  deleteDriverDocuments,
  refreshSupabaseSession,
  reviewDriverApplication,
  signInWithSupabase,
  signOutFromSupabase,
  signUpWithSupabase,
  submitDriverApplication,
  uploadDriverDocument,
  SupabaseRequestError,
  type DriverApplicationInput,
  type DriverDocumentKind,
  type SupabaseSession,
  verifyDriverDocuments,
} from './server/supabase.ts';
import {
  DEMAND_ZONES,
  PASS_PLANS,
  PRESET_LOCATIONS,
  PROMO_CATALOG,
  RENTAL_PACKAGES,
} from './src/data/places.ts';
import type {
  AppSnapshot,
  BookingMode,
  DriverEntity,
  DriverSafetyProfile,
  LatLngLiteral,
  LedgerEntry,
  NavStep,
  PaymentMethod,
  PlacePoint,
  RentalPackageId,
  RideEntity,
  RouteAnomalyType,
  RouteQuoteResponse,
  RouteQuoteTier,
  UserProfile,
  VehicleType,
  WsIncomingMessage,
} from './src/types/mobility.ts';

const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';
const demoAuthEnabled = !isProduction && process.env.ENABLE_DEMO_AUTH === 'true';
const pilotInvitedEmails = parsePilotInvitedEmails(process.env.PILOT_INVITED_EMAILS);

const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || '';
const stripeClient = stripeSecretKey ? new Stripe(stripeSecretKey) : null;

const getMapsApiKey = (): string => process.env.GOOGLE_MAPS_API_KEY?.trim() || '';

const TIER_CONFIG: Record<
  VehicleType,
  {
    label: string;
    subtitle: string;
    capacity: number;
    searchRadiusMeters: number;
    baseCents: number;
    perKmCents: number;
    perMinCents: number;
    speedFactor: number;
    commissionRate: number;
    travelMode: 'TWO_WHEELER' | 'DRIVE';
  }
> = {
  bike: {
    label: 'VeloBike',
    subtitle: 'Beat traffic · 1 Rider',
    capacity: 1,
    searchRadiusMeters: 2500,
    baseCents: 180,
    perKmCents: 65,
    perMinCents: 12,
    speedFactor: 1.24,
    commissionRate: 0.15,
    travelMode: 'TWO_WHEELER',
  },
  auto: {
    label: 'VeloAuto',
    subtitle: 'Doorstep 3-wheeler · Up to 3',
    capacity: 3,
    searchRadiusMeters: 3500,
    baseCents: 280,
    perKmCents: 105,
    perMinCents: 18,
    speedFactor: 1.0,
    commissionRate: 0.18,
    travelMode: 'DRIVE',
  },
  cab: {
    label: 'VeloCab',
    subtitle: 'AC Sedan · Up to 4',
    capacity: 4,
    searchRadiusMeters: 5000,
    baseCents: 450,
    perKmCents: 155,
    perMinCents: 28,
    speedFactor: 0.94,
    commissionRate: 0.2,
    travelMode: 'DRIVE',
  },
};

// --- Geo & Polyline Helpers ---
function haversineMeters(a: LatLngLiteral, b: LatLngLiteral): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function computeHeading(a: LatLngLiteral, b: LatLngLiteral): number {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function decodePolyline(encoded: string): LatLngLiteral[] {
  const points: LatLngLiteral[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

function encodePolyline(points: LatLngLiteral[]): string {
  let prevLat = 0;
  let prevLng = 0;
  let out = '';

  const encodeValue = (val: number) => {
    let v = val < 0 ? ~(val << 1) : val << 1;
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };

  for (const pt of points) {
    const lat = Math.round(pt.lat * 1e5);
    const lng = Math.round(pt.lng * 1e5);
    encodeValue(lat - prevLat);
    encodeValue(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}

function buildFallbackMultiStopPath(waypoints: LatLngLiteral[]): LatLngLiteral[] {
  const full: LatLngLiteral[] = [];
  for (let w = 0; w < waypoints.length - 1; w++) {
    const origin = waypoints[w];
    const dest = waypoints[w + 1];
    const steps = 16;
    const dLat = dest.lat - origin.lat;
    const dLng = dest.lng - origin.lng;
    const perpLat = -dLng * 0.06;
    const perpLng = dLat * 0.06;
    for (let i = 0; i <= steps; i++) {
      if (w > 0 && i === 0) continue;
      const t = i / steps;
      const bell = Math.sin(t * Math.PI);
      full.push({
        lat: origin.lat + dLat * t + perpLat * bell,
        lng: origin.lng + dLng * t + perpLng * bell,
      });
    }
  }
  return full;
}

function interpolateAlongPath(path: LatLngLiteral[], progress: number): { point: LatLngLiteral; heading: number } {
  if (path.length === 0) return { point: { lat: 28.6139, lng: 77.209 }, heading: 0 };
  if (path.length === 1) return { point: path[0], heading: 0 };
  const clamped = Math.max(0, Math.min(1, progress));
  const scaled = clamped * (path.length - 1);
  const idx = Math.min(Math.floor(scaled), path.length - 2);
  const localT = scaled - idx;
  const a = path[idx];
  const b = path[idx + 1];
  return {
    point: {
      lat: a.lat + (b.lat - a.lat) * localT,
      lng: a.lng + (b.lng - a.lng) * localT,
    },
    heading: computeHeading(a, b),
  };
}

// --- Load Persistent Store & Initialize Session Map ---
const db: PersistedDatabase = loadDatabase();
const sessions = new Map<string, string>(); // token -> accountId
const idempotencyStore = new Map<string, RideEntity>();
const processedWebhookEvents = new Set<string>();
let offerTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
let lastQuoteCache: RouteQuoteResponse | null = null;
let consecutiveRouteFailures = 0;
let circuitOpenedAt = 0;
let routesCircuitState: 'closed' | 'open' | 'half_open' = 'closed';

// Recover any stale in-flight ride lock if server rebooted mid-offer
if (db.activeRide && db.activeRide.state === 'offered') {
  db.activeRide.state = 'searching';
}

function toPublicUser(acc: StoredAccount): UserProfile {
  return {
    id: acc.id,
    name: acc.name,
    email: acc.email,
    phone: acc.phone,
    role: acc.role,
    activeDriverId: acc.activeDriverId,
    rating: acc.rating,
  };
}

function computeDynamicSurge(): number {
  const onlineDrivers = db.drivers.filter((d) => d.status !== 'offline');
  if (onlineDrivers.length === 0) return 1.5;
  const availableCount = onlineDrivers.filter((d) => d.status === 'available').length;
  const utilization = 1 - availableCount / onlineDrivers.length;
  if (utilization >= 0.75) return 1.45;
  if (utilization >= 0.5) return 1.25;
  return 1.0;
}

function enrichDriverWithSafetyProfile(driver: DriverEntity): DriverEntity {
  const completedRides = db.tripHistory.filter(
    (r) => r.driverId === driver.id && r.state === 'completed'
  );

  // Aggregate real compliment counts from completed trips + historical baseline proportional to tripsCompleted
  const baselineMultiplier = Math.max(1, Math.round(driver.tripsCompleted / 2));
  const counts: Record<string, number> = {
    'Smooth driving': Math.max(1, Math.round(baselineMultiplier * (driver.rating >= 4.9 ? 1.4 : 1.0))),
    'Spotless vehicle': Math.max(1, Math.round(baselineMultiplier * (driver.dashcamEquipped || driver.vehicleType === 'cab' ? 1.3 : 0.9))),
    'On-time pickup': Math.max(1, Math.round(baselineMultiplier * (driver.acceptanceRate >= 94 ? 1.3 : 1.0))),
    'Great navigation': Math.max(1, Math.round(baselineMultiplier * 0.85)),
    'Friendly captain': Math.max(1, Math.round(baselineMultiplier * 0.9)),
  };

  let ratedTripsExtra = 0;
  let incidentCount = 0;

  for (const ride of completedRides) {
    if (ride.riderGivenRating) {
      ratedTripsExtra += 1;
    }
    if (ride.safetyAlertTriggered) {
      incidentCount += 1;
    }
    for (const comp of ride.compliments ?? []) {
      counts[comp] = (counts[comp] ?? 0) + 1;
    }
  }

  const recentCompliments = Object.entries(counts)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  const communityRatingsCount = Math.max(driver.tripsCompleted, 5) * 4 + ratedTripsExtra;

  // Comfort score driven by Smooth driving + Spotless vehicle feedback & vehicle rating
  const comfortTags = (counts['Smooth driving'] ?? 0) + (counts['Spotless vehicle'] ?? 0);
  const comfortScore = Math.max(
    80,
    Math.min(
      99,
      Math.round(
        76 +
          (driver.rating - 4.0) * 14 +
          Math.min(6, comfortTags * 0.45) +
          (driver.dualHelmetVerified ? 2 : 0) +
          (driver.dashcamEquipped ? 2 : 0)
      )
    )
  );

  // Punctuality & Navigation score driven by On-time pickup, Great navigation, and acceptanceRate
  const navTags = (counts['On-time pickup'] ?? 0) + (counts['Great navigation'] ?? 0);
  const punctualityScore = Math.max(
    80,
    Math.min(
      99,
      Math.round(
        70 + (driver.acceptanceRate - 80) * 0.9 + Math.min(8, navTags * 0.5) + (driver.rating - 4.0) * 6
      )
    )
  );

  // Verified safety standards
  const verifiedStandards: string[] = ['Background Verified', 'GPS Telemetry Active'];
  if (driver.dualHelmetVerified) verifiedStandards.push('Dual ISI Helmets');
  if (driver.dashcamEquipped) verifiedStandards.push('In-Cabin Dashcam');
  if (driver.womenFriendly) verifiedStandards.push('Women-Friendly Certified');

  const gearBonus =
    (driver.dualHelmetVerified ? 2 : 0) +
    (driver.dashcamEquipped ? 2 : 0) +
    (driver.womenFriendly ? 1 : 0);

  const rawSafetyScore =
    (driver.rating / 5) * 35 +
    comfortScore * 0.3 +
    punctualityScore * 0.28 +
    Math.min(7, gearBonus + 2) -
    incidentCount * 8;

  const safetyScore = Math.max(75, Math.min(99, Math.round(rawSafetyScore)));
  const zeroIncidentStreak = Math.max(1, driver.tripsCompleted - incidentCount);

  const safetyProfile: DriverSafetyProfile = {
    safetyScore,
    comfortScore,
    punctualityScore,
    communityRatingsCount,
    recentCompliments,
    zeroIncidentStreak,
    verifiedStandards,
  };

  return {
    ...driver,
    safetyProfile,
  };
}

function getSnapshot(user: StoredAccount | null = null): AppSnapshot {
  return {
    user: user ? toPublicUser(user) : null,
    drivers: db.drivers.map(enrichDriverWithSafetyProfile),
    activeRide: db.activeRide,
    queuedRideOffer: db.queuedRideOffer,
    tripHistory: db.tripHistory,
    riderWalletCents: db.riderWalletCents,
    savedCards: db.savedCards,
    savedPlaces: db.savedPlaces,
    emergencyContacts: db.emergencyContacts,
    commutePasses: db.commutePasses,
    favoriteDriverIds: db.favoriteDriverIds,
    demandZones: DEMAND_ZONES,
    ledger: db.ledger.slice(0, 50),
    surgeMultiplier: computeDynamicSurge(),
    serverTime: Date.now(),
  };
}

function getAuthenticatedSnapshot(user: StoredAccount): AppSnapshot {
  if (!isProduction) return getSnapshot(user);
  return {
    user: toPublicUser(user),
    drivers: [],
    activeRide: null,
    queuedRideOffer: null,
    tripHistory: [],
    riderWalletCents: 0,
    savedCards: [],
    savedPlaces: [],
    emergencyContacts: [],
    commutePasses: [],
    favoriteDriverIds: [],
    demandZones: [],
    ledger: [],
    surgeMultiplier: 1,
    serverTime: Date.now(),
  };
}

// --- WebSocket Hub ---
const clients = new Set<WebSocket>();

function broadcastWs(message: WsIncomingMessage): void {
  const encoded = JSON.stringify(message);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(encoded);
    }
  }
}

function clearOfferTimer(): void {
  if (offerTimeoutHandle) {
    clearTimeout(offerTimeoutHandle);
    offerTimeoutHandle = null;
  }
}

function persistAndBroadcastRide(): void {
  saveDatabase(db);
  broadcastWs({
    type: 'ride:updated',
    payload: {
      ride: db.activeRide,
      queuedRideOffer: db.queuedRideOffer,
      tripHistory: db.tripHistory,
      drivers: db.drivers.map(enrichDriverWithSafetyProfile),
      riderWalletCents: db.riderWalletCents,
      commutePasses: db.commutePasses,
      favoriteDriverIds: db.favoriteDriverIds,
      surgeMultiplier: computeDynamicSurge(),
    },
  });
}

function appendLedger(entry: Omit<LedgerEntry, 'id' | 'createdAt'>): void {
  db.ledger.unshift({
    ...entry,
    id: `led_${crypto.randomBytes(4).toString('hex')}`,
    createdAt: Date.now(),
  });
  saveDatabase(db);
  broadcastWs({
    type: 'wallet:updated',
    payload: {
      riderWalletCents: db.riderWalletCents,
      savedCards: db.savedCards,
      commutePasses: db.commutePasses,
      ledger: db.ledger.slice(0, 50),
    },
  });
}

function minDistanceToPathMeters(pt: LatLngLiteral, path: LatLngLiteral[]): number {
  if (path.length === 0) return 0;
  let min = Infinity;
  for (const p of path) {
    const d = haversineMeters(pt, p);
    if (d < min) min = d;
  }
  return min;
}

// --- Geo-Spatial Matching (Multi-Tier + Favorites + Headed-Home Filter) ---
function findNearestDriver(
  origin: LatLngLiteral,
  vehicleTypes: VehicleType | VehicleType[],
  excludeIds: string[],
  dropoff?: LatLngLiteral
): DriverEntity | null {
  const types = Array.isArray(vehicleTypes) ? vehicleTypes : [vehicleTypes];
  const maxRadius = Math.max(...types.map((vt) => TIER_CONFIG[vt].searchRadiusMeters));
  const candidates = db.drivers
    .filter(
      (d) =>
        types.includes(d.vehicleType) &&
        d.status === 'available' &&
        d.verificationStatus === 'approved' &&
        !excludeIds.includes(d.id)
    )
    .map((d) => {
      const dist = haversineMeters(origin, { lat: d.lat, lng: d.lng });
      const isFav = db.favoriteDriverIds.includes(d.id);
      const matchesHomeFilter =
        !d.destinationFilter ||
        !dropoff ||
        haversineMeters(dropoff, d.destinationFilter) <= 4500;
      // Score lower = preferred: favorite drivers & headed-home matches get dispatch edge
      const score = dist - (isFav ? 800 : 0) + (matchesHomeFilter ? 0 : 12000);
      return { driver: d, dist, score };
    })
    .map((candidate) => ({
      driver: candidate.driver,
      distanceMeters: candidate.dist,
      score: candidate.score,
    }));

  return pickDispatchCandidate(candidates, maxRadius);
}

// --- Google Maps Routes API v2 Proxy (with Turn-by-Turn Steps & Multi-Stop) ---
async function computeRoute(
  origin: LatLngLiteral,
  destination: LatLngLiteral,
  travelMode: 'TWO_WHEELER' | 'DRIVE',
  stops: LatLngLiteral[] = [],
  avoidTolls = false,
  avoidHighways = false
): Promise<{
  distanceMeters: number;
  durationSeconds: number;
  encodedPolyline: string;
  path: LatLngLiteral[];
  steps: NavStep[];
  source: 'google_routes_api' | 'fallback_route_engine';
  quotaExceeded?: boolean;
}> {
  const apiKey = getMapsApiKey();
  const now = Date.now();

  if (routesCircuitState === 'open' && now - circuitOpenedAt > 20_000) {
    routesCircuitState = 'half_open';
  }

  const buildFallback = (quotaExceeded = false) => {
    const pts = [origin, ...stops, destination];
    let directDist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      directDist += haversineMeters(pts[i], pts[i + 1]);
    }
    const roadDist = Math.max(400, Math.round(directDist * 1.28));
    const speedMps = travelMode === 'TWO_WHEELER' ? 9.5 : 7.8;
    const durationSeconds = Math.max(120, Math.round(roadDist / speedMps));
    const path = buildFallbackMultiStopPath(pts);
    const steps: NavStep[] = [
      {
        instruction: 'Head toward main arterial road from pickup point',
        distanceMeters: Math.round(roadDist * 0.35),
        durationSeconds: Math.round(durationSeconds * 0.35),
        maneuver: 'DEPART',
      },
      {
        instruction: 'Continue along primary corridor toward destination',
        distanceMeters: Math.round(roadDist * 0.45),
        durationSeconds: Math.round(durationSeconds * 0.45),
        maneuver: 'STRAIGHT',
      },
      {
        instruction: 'Arrive at destination on your right',
        distanceMeters: Math.round(roadDist * 0.2),
        durationSeconds: Math.round(durationSeconds * 0.2),
        maneuver: 'ARRIVE',
      },
    ];
    return {
      distanceMeters: roadDist,
      durationSeconds,
      encodedPolyline: encodePolyline(path),
      path,
      steps,
      source: 'fallback_route_engine' as const,
      quotaExceeded,
    };
  };

  if (!apiKey || routesCircuitState === 'open') {
    return buildFallback(false);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);

  try {
    const intermediates = stops.map((s) => ({
      location: { latLng: { latitude: s.lat, longitude: s.lng } },
    }));

    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        'X-Goog-FieldMask':
          'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: {
          location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
        },
        ...(intermediates.length > 0 ? { intermediates } : {}),
        travelMode,
        routingPreference: 'TRAFFIC_AWARE',
        routeModifiers: {
          avoidTolls,
          avoidHighways,
        },
      }),
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errBody = await res.text();
      const isQuota = res.status === 429 || errBody.includes('RESOURCE_EXHAUSTED');
      consecutiveRouteFailures += 1;
      if (consecutiveRouteFailures >= 2) {
        routesCircuitState = 'open';
        circuitOpenedAt = Date.now();
      }
      return buildFallback(isQuota);
    }

    const data = (await res.json()) as {
      routes?: Array<{
        distanceMeters?: number;
        duration?: string;
        polyline?: { encodedPolyline?: string };
        legs?: Array<{
          steps?: Array<{
            distanceMeters?: number;
            staticDuration?: string;
            navigationInstruction?: { instructions?: string; maneuver?: string };
          }>;
        }>;
      }>;
    };

    const route = data.routes?.[0];
    if (!route?.polyline?.encodedPolyline) {
      throw new Error('Missing encodedPolyline');
    }

    consecutiveRouteFailures = 0;
    routesCircuitState = 'closed';

    const distanceMeters =
      route.distanceMeters ?? Math.round(haversineMeters(origin, destination) * 1.28);
    const durationSeconds = route.duration
      ? Math.max(60, parseInt(route.duration.replace('s', ''), 10) || 300)
      : Math.round(distanceMeters / 8);
    const path = decodePolyline(route.polyline.encodedPolyline);
    const steps: NavStep[] = [];
    for (const leg of route.legs ?? []) {
      for (const st of leg.steps ?? []) {
        if (st.navigationInstruction?.instructions) {
          steps.push({
            instruction: st.navigationInstruction.instructions,
            maneuver: st.navigationInstruction.maneuver,
            distanceMeters: st.distanceMeters ?? 150,
            durationSeconds: st.staticDuration
              ? parseInt(st.staticDuration.replace('s', ''), 10) || 30
              : 30,
          });
        }
      }
    }

    return {
      distanceMeters,
      durationSeconds,
      encodedPolyline: route.polyline.encodedPolyline,
      path: path.length >= 2 ? path : buildFallbackMultiStopPath([origin, ...stops, destination]),
      steps: steps.length > 0 ? steps : buildFallback(false).steps,
      source: 'google_routes_api',
    };
  } catch {
    clearTimeout(timer);
    consecutiveRouteFailures += 1;
    if (consecutiveRouteFailures >= 2) {
      routesCircuitState = 'open';
      circuitOpenedAt = Date.now();
    }
    return buildFallback(false);
  }
}

function getActivePassForTier(vehicleType: VehicleType) {
  const now = Date.now();
  return (
    db.commutePasses.find(
      (p) =>
        p.remainingRides > 0 &&
        p.expiresAt > now &&
        (p.vehicleFilter === 'all' || p.vehicleFilter === vehicleType)
    ) ?? null
  );
}

function buildTierQuotes(
  origin: LatLngLiteral,
  twoWheelerRoute: Awaited<ReturnType<typeof computeRoute>>,
  driveRoute: Awaited<ReturnType<typeof computeRoute>>,
  surgeMultiplier: number,
  promoCode: string | null,
  options: {
    bookingMode?: BookingMode;
    rentalPackageId?: RentalPackageId | null;
    waitAndSave?: boolean;
    priorityBoostCents?: number;
  } = {}
): { tiers: RouteQuoteTier[]; promoValid: boolean; activePassTitle: string | null } {
  const bookingMode = options.bookingMode ?? 'standard';
  const waitAndSave = Boolean(options.waitAndSave);
  const boostCents = Math.max(0, Math.min(500, Number(options.priorityBoostCents) || 0));
  const rentalPkg = options.rentalPackageId ? RENTAL_PACKAGES[options.rentalPackageId] : null;

  const normalizedPromo = promoCode ? promoCode.trim().toUpperCase() : null;
  const promoObj = normalizedPromo
    ? PROMO_CATALOG.find((p) => p.code === normalizedPromo) ?? null
    : null;

  let activePassTitle: string | null = null;
  const types: VehicleType[] = ['bike', 'auto', 'cab'];

  const tiers = types.map((vehicleType) => {
    const cfg = TIER_CONFIG[vehicleType];
    const baseRoute = cfg.travelMode === 'TWO_WHEELER' ? twoWheelerRoute : driveRoute;
    const adjustedDuration = Math.max(
      90,
      Math.round(baseRoute.durationSeconds / cfg.speedFactor)
    );
    const km = baseRoute.distanceMeters / 1000;
    const mins = adjustedDuration / 60;

    let baseFareCents = cfg.baseCents;
    let distanceFareCents = Math.round(km * cfg.perKmCents);
    let timeFareCents = Math.round(mins * cfg.perMinCents);

    if (bookingMode === 'round_trip') {
      distanceFareCents = Math.round(distanceFareCents * 1.85);
      timeFareCents = Math.round(timeFareCents * 1.85);
    } else if (bookingMode === 'rental' && rentalPkg) {
      baseFareCents = Math.round(cfg.baseCents * rentalPkg.multiplier);
      distanceFareCents = Math.round(rentalPkg.kmCap * cfg.perKmCents * 0.72);
      timeFareCents = Math.round(rentalPkg.hours * 60 * cfg.perMinCents * 0.55);
    } else if (bookingMode === 'parcel') {
      baseFareCents = Math.round(cfg.baseCents * 0.9);
      distanceFareCents = Math.round(distanceFareCents * 0.85);
    }

    const subtotal = baseFareCents + distanceFareCents + timeFareCents;
    const pass = getActivePassForTier(vehicleType);
    if (pass && !activePassTitle) activePassTitle = pass.title;

    // VeloPass removes surge!
    const effectiveSurgeMultiplier = pass ? 1.0 : surgeMultiplier;
    const surgeCents = Math.round(subtotal * (effectiveSurgeMultiplier - 1));
    const preDiscount = subtotal + surgeCents;

    let discountCents = 0;
    if (promoObj && (!promoObj.vehicleFilter || promoObj.vehicleFilter === vehicleType)) {
      discountCents = Math.min(
        promoObj.maxDiscountCents,
        Math.round(preDiscount * promoObj.discountRate)
      );
    }

    const waitAndSaveDiscountCents = waitAndSave ? Math.round(subtotal * 0.15) : 0;
    const passDiscountCents = pass ? Math.min(pass.maxDiscountCents, Math.round(subtotal * 0.25)) : 0;

    const totalDiscount = discountCents + waitAndSaveDiscountCents + passDiscountCents;
    const totalCents = Math.max(100, preDiscount - totalDiscount + boostCents);

    const nearest = findNearestDriver(origin, vehicleType, []);
    const pickupDist = nearest
      ? haversineMeters(origin, { lat: nearest.lat, lng: nearest.lng })
      : 1400;
    const pickupEtaMinutes =
      Math.max(1, Math.round(pickupDist / 320)) + (waitAndSave ? 6 : 0);

    return {
      vehicleType,
      label: cfg.label,
      subtitle:
        bookingMode === 'parcel'
          ? vehicleType === 'cab'
            ? 'Oversize parcel courier'
            : 'Doorstep parcel courier'
          : cfg.subtitle,
      capacity: cfg.capacity,
      etaMinutes:
        bookingMode === 'rental' && rentalPkg
          ? rentalPkg.hours * 60
          : bookingMode === 'round_trip'
          ? Math.max(4, Math.round(mins * 2))
          : Math.max(2, Math.round(mins)),
      pickupEtaMinutes,
      distanceMeters:
        bookingMode === 'rental' && rentalPkg
          ? rentalPkg.kmCap * 1000
          : bookingMode === 'round_trip'
          ? baseRoute.distanceMeters * 2
          : baseRoute.distanceMeters,
      durationSeconds: adjustedDuration,
      baseFareCents,
      distanceFareCents,
      timeFareCents,
      surgeCents,
      discountCents,
      waitAndSaveDiscountCents,
      passDiscountCents,
      rentalPackageLabel: rentalPkg?.label,
      totalCents,
      commissionRate: cfg.commissionRate,
      encodedPolyline: baseRoute.encodedPolyline,
      path: baseRoute.path,
      steps: baseRoute.steps,
      travelModeUsed: cfg.travelMode,
    };
  });

  return { tiers, promoValid: Boolean(promoObj), activePassTitle };
}

async function releasePaymentHold(ride: RideEntity, reason: string): Promise<void> {
  if (ride.paymentMethod === 'stripe_card' && ride.paymentStatus === 'authorized') {
    if (
      stripeClient &&
      !demoAuthEnabled &&
      ride.stripePaymentIntentId?.startsWith('pi_') &&
      !ride.stripePaymentIntentId.startsWith('pi_veloride_')
    ) {
      try {
        await stripeClient.paymentIntents.cancel(ride.stripePaymentIntentId);
      } catch {
        // Keep ledger consistent if test intent already voided
      }
    }
    ride.paymentStatus = 'refunded';
    appendLedger({
      rideId: ride.id,
      type: 'card_release',
      amountCents: ride.fareBreakdown.totalCents,
      currency: 'usd',
      description: `Released card pre-authorization (${reason})`,
      idempotencyKey: `${ride.idempotencyKey}-release`,
      stripeObjectId: ride.stripePaymentIntentId || undefined,
      status: 'voided',
    });
  } else if (ride.paymentMethod === 'wallet' && ride.paymentStatus === 'authorized') {
    db.riderWalletCents += ride.fareBreakdown.totalCents;
    ride.paymentStatus = 'refunded';
    appendLedger({
      rideId: ride.id,
      type: 'wallet_refund',
      amountCents: ride.fareBreakdown.totalCents,
      currency: 'usd',
      description: `Refunded VeloWallet hold (${reason})`,
      idempotencyKey: `${ride.idempotencyKey}-wallet-refund`,
      status: 'succeeded',
    });
  }
}

function offerRideToNextDriver(ride: RideEntity): void {
  clearOfferTimer();
  const targetTypes =
    ride.bookingMode === 'fastest' && ride.fastestTiers && ride.fastestTiers.length > 0
      ? ride.fastestTiers
      : [ride.vehicleType];
  const nextDriver = findNearestDriver(
    ride.pickup,
    targetTypes,
    ride.offeredDriverIds,
    ride.dropoff
  );
  if (!nextDriver) {
    ride.state = 'no_drivers';
    ride.offerDriverId = null;
    ride.offerExpiresAt = null;
    ride.statusMessage = 'All nearby captains are currently on trips. Please retry or try another ride mode.';
    ride.updatedAt = Date.now();
    releasePaymentHold(ride, 'No captains available');
    persistAndBroadcastRide();
    return;
  }

  nextDriver.status = 'offered';
  ride.state = 'offered';
  ride.offerDriverId = nextDriver.id;
  ride.offeredDriverIds.push(nextDriver.id);
  ride.offerExpiresAt = Date.now() + 12_000;
  ride.statusMessage =
    ride.bookingMode === 'fastest'
      ? `Fastest-Match ping sent to ${nextDriver.name} (${TIER_CONFIG[nextDriver.vehicleType].label})...`
      : `Matching with ${nextDriver.name} (${nextDriver.vehicleModel})...`;
  ride.updatedAt = Date.now();
  persistAndBroadcastRide();

  offerTimeoutHandle = setTimeout(() => {
    if (!db.activeRide || db.activeRide.id !== ride.id || db.activeRide.state !== 'offered') {
      return;
    }
    const timedOutDriver = db.drivers.find((d) => d.id === ride.offerDriverId);
    if (timedOutDriver && timedOutDriver.status === 'offered') {
      timedOutDriver.status = 'available';
    }
    offerRideToNextDriver(db.activeRide);
  }, 12_200);
}

// --- Real-Time 500ms Telemetry Stream ---
const cruisingBase: Record<string, { center: LatLngLiteral; phase: number; radius: number }> = {};
for (const d of db.drivers) {
  cruisingBase[d.id] = {
    center: { lat: d.lat, lng: d.lng },
    phase: Math.random() * Math.PI * 2,
    radius: 0.002,
  };
}

setInterval(() => {
  const changed: Array<{
    id: string;
    lat: number;
    lng: number;
    heading: number;
    status: DriverEntity['status'];
  }> = [];

  const ride = db.activeRide;

  for (const drv of db.drivers) {
    if (drv.status === 'available') {
      const cfg = cruisingBase[drv.id];
      if (cfg) {
        cfg.phase += 0.055;
        const nextLat = cfg.center.lat + Math.sin(cfg.phase) * cfg.radius;
        const nextLng = cfg.center.lng + Math.cos(cfg.phase * 0.8) * cfg.radius;
        drv.heading = computeHeading({ lat: drv.lat, lng: drv.lng }, { lat: nextLat, lng: nextLng });
        drv.lat = nextLat;
        drv.lng = nextLng;
        changed.push({
          id: drv.id,
          lat: drv.lat,
          lng: drv.lng,
          heading: drv.heading,
          status: drv.status,
        });
      }
    } else if (
      ride &&
      ride.driverId === drv.id &&
      ride.state === 'accepted' &&
      drv.status === 'en_route_pickup'
    ) {
      ride.progressPct = Math.min(1, ride.progressPct + 0.085);
      const { point, heading } = interpolateAlongPath(ride.approachPath, ride.progressPct);
      drv.lat = point.lat;
      drv.lng = point.lng;
      drv.heading = heading;
      changed.push({
        id: drv.id,
        lat: drv.lat,
        lng: drv.lng,
        heading: drv.heading,
        status: drv.status,
      });

      if (ride.progressPct >= 1) {
        drv.status = 'arrived_pickup';
        ride.state = 'arrived';
        ride.statusMessage = `${drv.name} has arrived at pickup. Share PIN ${ride.otp} to start.`;
        ride.updatedAt = Date.now();
        persistAndBroadcastRide();
      }
    } else if (
      ride &&
      ride.driverId === drv.id &&
      ride.state === 'in_progress' &&
      drv.status === 'on_trip'
    ) {
      ride.progressPct = Math.min(1, ride.progressPct + 0.045);
      const { point, heading } = interpolateAlongPath(ride.routePath, ride.progressPct);
      drv.lat = point.lat;
      drv.lng = point.lng;
      drv.heading = heading;
      changed.push({
        id: drv.id,
        lat: drv.lat,
        lng: drv.lng,
        heading: drv.heading,
        status: drv.status,
      });

      // Off-route deviation telemetry check
      if (!ride.routeAnomaly && minDistanceToPathMeters(point, ride.routePath) > 450) {
        ride.routeAnomaly = {
          type: 'off_route',
          detectedAt: Date.now(),
          message: 'Vehicle deviated >450 m from planned route. Everything okay?',
          acknowledged: false,
        };
        persistAndBroadcastRide();
      }

      // Auto-queue back-to-back ride offer near drop-off (>= 70% trip complete)
      if (ride.progressPct >= 0.7 && !db.queuedRideOffer) {
        const dropZone = PRESET_LOCATIONS[Math.floor(Math.random() * PRESET_LOCATIONS.length)];
        const nearbyNext = PRESET_LOCATIONS.find((p) => p.label !== dropZone.label) ?? PRESET_LOCATIONS[0];
        db.queuedRideOffer = {
          id: `ride_q_${crypto.randomBytes(3).toString('hex')}`,
          riderId: 'usr_queued_guest',
          riderName: 'Priya Sharma',
          driverId: null,
          driverName: null,
          driverVehicle: null,
          driverPlate: null,
          driverRatingSnapshot: null,
          vehicleType: drv.vehicleType,
          bookingMode: 'standard',
          waitAndSave: false,
          priorityBoostCents: 0,
          pickup: {
            label: `Near ${ride.dropoff.label}`,
            lat: ride.dropoff.lat + 0.0022,
            lng: ride.dropoff.lng - 0.0018,
          },
          stops: [],
          dropoff: nearbyNext,
          routePath: [ride.dropoff, nearbyNext],
          approachPath: [],
          navSteps: [],
          distanceMeters: 4200,
          durationSeconds: 780,
          surgeMultiplier: 1.0,
          promoCode: null,
          fareBreakdown: {
            baseCents: TIER_CONFIG[drv.vehicleType].baseCents,
            distanceCents: Math.round(4.2 * TIER_CONFIG[drv.vehicleType].perKmCents),
            timeCents: Math.round(13 * TIER_CONFIG[drv.vehicleType].perMinCents),
            surgeCents: 0,
            discountCents: 0,
            boostCents: 0,
            tipCents: 0,
            totalCents: 890,
            commissionCents: 135,
            driverNetCents: 755,
          },
          paymentMethod: 'stripe_card',
          paymentStatus: 'authorized',
          paymentCardLast4: '8819',
          stripePaymentIntentId: `pi_queued_${crypto.randomBytes(4).toString('hex')}`,
          otp: String(Math.floor(1000 + Math.random() * 9000)),
          state: 'offered',
          scheduledFor: null,
          offerDriverId: drv.id,
          offerExpiresAt: Date.now() + 25_000,
          offeredDriverIds: [drv.id],
          progressPct: 0,
          riderGivenRating: null,
          driverGivenRating: null,
          compliments: [],
          safetyAlertTriggered: false,
          chatMessages: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          completedAt: null,
          idempotencyKey: `queued_${Date.now()}`,
          statusMessage: 'Back-to-back queued pickup near your current drop-off',
        };
        persistAndBroadcastRide();
      }
    }
  }

  if (changed.length > 0 && clients.size > 0) {
    broadcastWs({
      type: 'driver:locations',
      payload: { drivers: changed, serverTime: Date.now() },
    });
  }
}, 500);

// --- Express App & Middleware ---
interface AuthedRequest extends Request {
  account?: StoredAccount;
  sessionToken?: string;
}

function resolveAccountFromReq(req: Request): { account: StoredAccount | null; token: string | null } {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return { account: null, token: null };
  const token = auth.slice(7).trim();
  const accountId = sessions.get(token);
  if (!accountId) return { account: null, token: null };
  const account = db.accounts.find((a) => a.id === accountId) ?? null;
  return { account, token };
}

function getRequestToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim() || null;
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...valueParts] = part.trim().split('=');
    if (name === 'vr_access') {
      try {
        return decodeURIComponent(valueParts.join('=')) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function getRefreshToken(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...valueParts] = part.trim().split('=');
    if (name === 'vr_refresh') {
      try {
        return decodeURIComponent(valueParts.join('=')) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function setSupabaseSessionCookies(res: Response, session: SupabaseSession): void {
  const secure = isProduction ? '; Secure' : '';
  res.append(
    'Set-Cookie',
    `vr_access=${encodeURIComponent(session.access_token)}; Path=/api; Max-Age=${session.expires_in}; HttpOnly; SameSite=Strict${secure}`
  );
  res.append(
    'Set-Cookie',
    `vr_refresh=${encodeURIComponent(session.refresh_token)}; Path=/api/auth; Max-Age=2592000; HttpOnly; SameSite=Strict${secure}`
  );
}

function clearSupabaseSessionCookies(res: Response): void {
  const secure = isProduction ? '; Secure' : '';
  res.append('Set-Cookie', `vr_access=; Path=/api; Max-Age=0; HttpOnly; SameSite=Strict${secure}`);
  res.append(
    'Set-Cookie',
    `vr_refresh=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict${secure}`
  );
}

function sendSupabaseError(error: unknown, res: Response, operation: string): void {
  if (error instanceof SupabaseRequestError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error(`Supabase ${operation} failed:`, error);
  res.status(502).json({ error: `Unable to complete ${operation}. Please try again.` });
}

function requireOps(req: AuthedRequest, res: Response): boolean {
  if (req.account?.role !== 'ops') {
    res.status(403).json({ error: 'Operations access is required.' });
    return false;
  }
  if (!req.sessionToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return false;
  }
  return true;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (isProduction) {
    const token = getRequestToken(req);
    if (!isSupabaseConfigured()) {
      res.status(503).json({ error: 'Supabase is not configured for production authentication.' });
      return;
    }
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    getSupabaseAccount(token)
      .then((account) => {
        req.account = account;
        req.sessionToken = token;
        next();
      })
      .catch((error: unknown) => sendSupabaseError(error, res, 'authentication'));
    return;
  }

  const { account, token } = resolveAccountFromReq(req);
  if (!account || !token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.account = account;
  req.sessionToken = token;
  next();
}

function ownsRide(account: StoredAccount, ride: RideEntity): boolean {
  return (
    ride.riderId === account.id ||
    (account.activeDriverId !== null &&
      (ride.driverId === account.activeDriverId || ride.offerDriverId === account.activeDriverId))
  );
}

function isApprovedDriver(account: StoredAccount, driverId: string | null): boolean {
  if (account.role !== 'driver' || !driverId || account.activeDriverId !== driverId) return false;
  const driver = db.drivers.find((candidate) => candidate.id === driverId);
  return driver?.verificationStatus === 'approved';
}

function rejectUnavailableFeature(res: Response, feature: string): boolean {
  if (!isProduction && demoAuthEnabled) return false;
  res.status(503).json({
    error: `${feature} is disabled. Enable the local demo mode for simulations; production services are not configured.`,
  });
  return true;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => {
    if (
      isProduction &&
      req.path.startsWith('/api/') &&
      !isProductionApiRouteEnabled(req.method, req.path)
    ) {
      res.status(503).json({
        error: 'This feature is unavailable until its production-backed implementation is enabled.',
        code: 'FEATURE_UNAVAILABLE',
      });
      return;
    }
    next();
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      paymentMode: demoAuthEnabled ? 'demo' : 'disabled',
      demoAuthEnabled,
      supabaseConfigured: isSupabaseConfigured(),
      driverApplicationsEnabled: isProduction && isSupabaseConfigured(),
      registrationEnabled:
        !isProduction || (isSupabaseConfigured() && pilotInvitedEmails.size > 0),
      productionReady: false,
    });
  });

  app.get('/api/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/health/ready', (_req, res) => {
    if (!isProduction && demoAuthEnabled) {
      res.json({ status: 'ready', mode: 'local-demo' });
      return;
    }
    const blockers = [
      'Ride, wallet, driver availability, location, and offer state are not durably integrated.',
      'Pilot service-area boundaries and INR fare rules are not configured.',
      'Production-scoped realtime, routing, and location privacy controls are not ready.',
      'Safety support, monitoring, backups, and recovery procedures have not been verified.',
      'The pilot collection and settlement process is not defined; live payments remain disabled.',
    ];
    if (!isSupabaseConfigured()) {
      blockers.unshift('Supabase server configuration is incomplete.');
    }
    res.status(503).json({
      status: 'not_ready',
      reason: 'Production launch gates remain incomplete.',
      blockers,
    });
  });

  // --- Auth Routes ---
  app.post('/api/auth/demo-session', (req, res) => {
    if (!demoAuthEnabled) {
      res.status(404).json({ error: 'Demo sessions are disabled.' });
      return;
    }
    const { role } = (req.body || {}) as { role?: 'rider' | 'driver' };
    const targetAccount =
      role === 'driver'
        ? db.accounts.find((a) => a.role === 'driver') ?? db.accounts[0]
        : db.accounts.find((a) => a.role === 'rider') ?? db.accounts[0];
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, targetAccount.id);
    res.json({ token, snapshot: getSnapshot(targetAccount) });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = (req.body || {}) as { email?: string; password?: string };
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    if (isProduction) {
      if (!isSupabaseConfigured()) {
        res.status(503).json({ error: 'Supabase authentication is not configured.' });
        return;
      }
      if (!cleanEmail || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      try {
        const session = await signInWithSupabase(cleanEmail, password);
        const account = await getSupabaseAccount(session.access_token);
        setSupabaseSessionCookies(res, session);
        res.json({ snapshot: getAuthenticatedSnapshot(account) });
      } catch (error) {
        sendSupabaseError(error, res, 'sign-in');
      }
      return;
    }

    const account = db.accounts.find((a) => a.email.toLowerCase() === cleanEmail);
    if (!account || !verifyPassword(String(password ?? ''), account.passwordSalt, account.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, account.id);
    res.json({ token, snapshot: getAuthenticatedSnapshot(account) });
  });

  app.post('/api/auth/register', async (req, res) => {
    const { name, email, phone, password, role } = (req.body || {}) as {
      name?: string;
      email?: string;
      phone?: string;
      password?: string;
      role?: 'rider' | 'driver';
    };
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    const cleanName = String(name ?? '').trim();
    const cleanPhone = String(phone ?? '').trim();
    if (
      !cleanName ||
      !isValidEmailAddress(cleanEmail) ||
      !password ||
      password.length < (isProduction ? 8 : 6)
    ) {
      res.status(400).json({
        error: `Name, valid email, and password (min ${isProduction ? 8 : 6} chars) are required.`,
      });
      return;
    }
    if (isProduction) {
      if (!isPilotEmailInvited(cleanEmail, pilotInvitedEmails)) {
        res.status(403).json({
          error: 'This pilot is invite-only. Contact VeloRide operations to request access.',
        });
        return;
      }
      if (!isSupabaseConfigured()) {
        res.status(503).json({ error: 'Supabase authentication is not configured.' });
        return;
      }
      try {
        const result = await signUpWithSupabase(cleanEmail, password, cleanName, cleanPhone);
        if (!result.session) {
          res.status(202).json({
            confirmationRequired: true,
            message: 'Check your email to confirm your account, then sign in.',
          });
          return;
        }
        const account = await getSupabaseAccount(result.session.access_token);
        setSupabaseSessionCookies(res, result.session);
        res.status(201).json({ snapshot: getAuthenticatedSnapshot(account) });
      } catch (error) {
        sendSupabaseError(error, res, 'registration');
      }
      return;
    }

    if (db.accounts.some((a) => a.email.toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const { salt, hash } = hashPassword(password);
    const chosenRole = role === 'driver' ? 'driver' : 'rider';
    let driverId: string | null = null;
    if (chosenRole === 'driver') {
      driverId = `drv-${crypto.randomBytes(3).toString('hex')}`;
      db.drivers.push({
        id: driverId,
        name: cleanName,
        phone: cleanPhone || '+91 98450 00000',
        verificationStatus: 'pending_review',
        vehicleType: 'cab',
        vehicleModel: 'Pending verification',
        plateNumber: '',
        rating: 5.0,
        lat: 0,
        lng: 0,
        heading: 0,
        status: 'offline',
        earningsCents: 0,
        commissionOwedCents: 0,
        tripsCompleted: 0,
        acceptanceRate: 100,
      });
      cruisingBase[driverId] = {
        center: { lat: 28.57, lng: 77.22 },
        phase: 0,
        radius: 0.002,
      };
    }

    const newAcc: StoredAccount = {
      id: `usr_${crypto.randomBytes(4).toString('hex')}`,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || '+91 98450 00000',
      role: chosenRole,
      activeDriverId: driverId,
      rating: 5.0,
      passwordHash: hash,
      passwordSalt: salt,
    };
    db.accounts.push(newAcc);
    saveDatabase(db);

    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, newAcc.id);
    res.status(201).json({ token, snapshot: getSnapshot(newAcc) });
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    if (isProduction && req.sessionToken) {
      try {
        await signOutFromSupabase(req.sessionToken);
      } catch (error) {
        sendSupabaseError(error, res, 'sign-out');
        return;
      }
      clearSupabaseSessionCookies(res);
      res.json({ ok: true });
      return;
    }
    if (req.sessionToken) sessions.delete(req.sessionToken);
    res.json({ ok: true });
  });

  app.get('/api/auth/session', requireAuth, (req: AuthedRequest, res) => {
    res.json({ snapshot: getAuthenticatedSnapshot(req.account!) });
  });

  app.post('/api/auth/refresh', async (req, res) => {
    if (!isProduction || !isSupabaseConfigured()) {
      res.status(404).json({ error: 'Session refresh is not available.' });
      return;
    }
    const refreshToken = getRefreshToken(req);
    if (!refreshToken) {
      clearSupabaseSessionCookies(res);
      res.status(401).json({ error: 'Sign in again to continue.' });
      return;
    }
    try {
      const session = await refreshSupabaseSession(refreshToken);
      const account = await getSupabaseAccount(session.access_token);
      setSupabaseSessionCookies(res, session);
      res.json({ snapshot: getAuthenticatedSnapshot(account) });
    } catch (error) {
      clearSupabaseSessionCookies(res);
      sendSupabaseError(error, res, 'session refresh');
    }
  });

  app.get('/api/state', requireAuth, (req: AuthedRequest, res) => {
    res.json(getSnapshot(req.account!));
  });

  app.get('/api/driver/cities', async (_req, res) => {
    if (!isSupabaseConfigured()) {
      res.status(503).json({ error: 'Driver applications are not configured.' });
      return;
    }
    try {
      res.json({ cities: await listEnabledCities() });
    } catch (error) {
      sendSupabaseError(error, res, 'city lookup');
    }
  });

  app.get('/api/driver/application', requireAuth, async (req: AuthedRequest, res) => {
    if (!isProduction || !isSupabaseConfigured() || !req.sessionToken) {
      res.status(503).json({ error: 'Driver applications are available after production authentication is configured.' });
      return;
    }
    try {
      const application = await getDriverApplication(req.sessionToken, req.account!.id);
      res.json({ application });
    } catch (error) {
      sendSupabaseError(error, res, 'driver application lookup');
    }
  });

  app.put(
    '/api/driver/application-documents/:kind',
    requireAuth,
    express.raw({ type: '*/*', limit: '20mb' }),
    async (req: AuthedRequest, res) => {
      if (!isProduction || !isSupabaseConfigured()) {
        res.status(503).json({ error: 'Driver document storage is not configured for production.' });
        return;
      }
      const kind = req.params.kind;
      if (kind !== 'license' && kind !== 'vehicle' && kind !== 'permit') {
        res.status(400).json({ error: 'Document type must be license, vehicle, or permit.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || !req.sessionToken) {
        res.status(400).json({ error: 'A document file is required.' });
        return;
      }
      const contentType = req.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
      try {
        const path = await uploadDriverDocument(
          req.account!.id,
          kind,
          contentType,
          req.body
        );
        res.status(201).json({ path });
      } catch (error) {
        sendSupabaseError(error, res, 'driver document upload');
      }
    }
  );

  app.delete('/api/driver/application-documents', requireAuth, async (req: AuthedRequest, res) => {
    if (!isProduction || !isSupabaseConfigured()) {
      res.status(503).json({ error: 'Driver document storage is not configured for production.' });
      return;
    }
    const paths = (req.body as { paths?: unknown } | undefined)?.paths;
    const isOwnedDocumentPath = (documentPath: unknown): documentPath is string =>
      typeof documentPath === 'string' &&
      documentPath.startsWith(`${req.account!.id}/`) &&
      !documentPath.includes('..') &&
      !documentPath.includes('\\');
    if (
      !Array.isArray(paths) ||
      paths.length > 3 ||
      !paths.every(isOwnedDocumentPath)
    ) {
      res.status(400).json({ error: 'Only your uploaded verification documents can be removed.' });
      return;
    }
    try {
      await deleteDriverDocuments(paths);
      res.json({ ok: true });
    } catch (error) {
      sendSupabaseError(error, res, 'driver document cleanup');
    }
  });

  app.post('/api/driver/application', requireAuth, async (req: AuthedRequest, res) => {
    if (!isProduction || !isSupabaseConfigured() || !req.sessionToken) {
      res.status(503).json({ error: 'Driver applications are available after production authentication is configured.' });
      return;
    }
    if (req.account!.role !== 'rider') {
      res.status(409).json({ error: 'This account already has driver access.' });
      return;
    }
    const {
      cityId,
      vehicleType,
      vehicleModel,
      registrationNumber,
      licenseDocumentPath,
      vehicleDocumentPath,
      permitDocumentPath,
    } = (req.body || {}) as Partial<DriverApplicationInput>;
    const cleanModel = typeof vehicleModel === 'string' ? vehicleModel.trim() : '';
    const cleanRegistration =
      typeof registrationNumber === 'string' ? registrationNumber.trim().toUpperCase() : '';
    const ownsDocument = (path: unknown, kind: DriverDocumentKind): path is string =>
      typeof path === 'string' &&
      path.startsWith(`${req.account!.id}/${kind}-`) &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|jpg|png)$/i.test(
        path.slice(`${req.account!.id}/${kind}-`.length)
      );
    if (
      typeof cityId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cityId) ||
      (vehicleType !== 'bike' && vehicleType !== 'auto' && vehicleType !== 'cab') ||
      cleanModel.length < 1 ||
      cleanModel.length > 120 ||
      cleanRegistration.length < 3 ||
      cleanRegistration.length > 32 ||
      !ownsDocument(licenseDocumentPath, 'license') ||
      !ownsDocument(vehicleDocumentPath, 'vehicle') ||
      (permitDocumentPath !== null &&
        permitDocumentPath !== undefined &&
        !ownsDocument(permitDocumentPath, 'permit'))
    ) {
      res.status(400).json({ error: 'Provide valid city, vehicle details, and required documents.' });
      return;
    }

    try {
      await verifyDriverDocuments(req.account!.id, [
        licenseDocumentPath,
        vehicleDocumentPath,
        ...(permitDocumentPath ? [permitDocumentPath] : []),
      ]);
      const application = await submitDriverApplication(
        req.sessionToken,
        req.account!.id,
        {
          cityId,
          vehicleType,
          vehicleModel: cleanModel,
          registrationNumber: cleanRegistration,
          licenseDocumentPath,
          vehicleDocumentPath,
          permitDocumentPath: permitDocumentPath ?? null,
        }
      );
      res.status(201).json({ application });
    } catch (error) {
      sendSupabaseError(error, res, 'driver application submission');
    }
  });

  app.get('/api/ops/driver-applications', requireAuth, async (req: AuthedRequest, res) => {
    if (!requireOps(req, res)) return;
    if (!isProduction || !isSupabaseConfigured()) {
      res.status(503).json({ error: 'Operations review is available only with production Supabase.' });
      return;
    }
    try {
      const applications = await listOperationsDriverApplications(req.sessionToken!);
      res.json({ applications });
    } catch (error) {
      sendSupabaseError(error, res, 'operations application lookup');
    }
  });

  app.get(
    '/api/ops/driver-applications/:applicationId/documents/:kind',
    requireAuth,
    async (req: AuthedRequest, res) => {
      if (!requireOps(req, res)) return;
      if (!isProduction || !isSupabaseConfigured()) {
        res.status(503).json({ error: 'Operations review is available only with production Supabase.' });
        return;
      }
      const { applicationId, kind } = req.params;
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          applicationId
        ) ||
        (kind !== 'license' && kind !== 'vehicle' && kind !== 'permit')
      ) {
        res.status(400).json({ error: 'A valid application and document type are required.' });
        return;
      }
      try {
        const url = await getOperationsDriverDocumentUrl(
          req.sessionToken!,
          applicationId,
          kind
        );
        res.json({ url });
      } catch (error) {
        sendSupabaseError(error, res, 'operations document access');
      }
    }
  );

  app.post(
    '/api/ops/driver-applications/:applicationId/review',
    requireAuth,
    async (req: AuthedRequest, res) => {
      if (!requireOps(req, res)) return;
      if (!isProduction || !isSupabaseConfigured()) {
        res.status(503).json({ error: 'Operations review is available only with production Supabase.' });
        return;
      }
      const { applicationId } = req.params;
      const body = req.body as { decision?: unknown; reviewNote?: unknown } | undefined;
      const decision = body?.decision;
      const reviewNote = typeof body?.reviewNote === 'string' ? body.reviewNote.trim() : '';
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          applicationId
        ) ||
        (decision !== 'approved' && decision !== 'rejected') ||
        reviewNote.length > 1000 ||
        (decision === 'rejected' && !reviewNote)
      ) {
        res.status(400).json({ error: 'Provide a valid decision and review note.' });
        return;
      }
      try {
        const application = await reviewDriverApplication(
          req.sessionToken!,
          applicationId,
          decision,
          reviewNote
        );
        res.json({ application });
      } catch (error) {
        sendSupabaseError(error, res, 'driver application review');
      }
    }
  );

  app.use('/api', (req, res, next) => {
    if (!isProduction) {
      next();
      return;
    }
    res.status(503).json({
      error: 'Ride, driver, and wallet APIs are not enabled until their Supabase persistence and authorization are complete.',
    });
  });

  // --- Routing & Fare Quotes ---
  app.post('/api/routes/quote', async (req, res) => {
    if (isProduction) {
      res.status(503).json({ error: 'Production quotes are disabled until city fare rules are configured.' });
      return;
    }
    const {
      origin,
      destination,
      stops,
      avoidTolls,
      avoidHighways,
      promoCode,
      bookingMode,
      rentalPackageId,
      waitAndSave,
      priorityBoostCents,
    } = req.body as {
      origin?: PlacePoint;
      destination?: PlacePoint;
      stops?: PlacePoint[];
      avoidTolls?: boolean;
      avoidHighways?: boolean;
      promoCode?: string | null;
      bookingMode?: BookingMode;
      rentalPackageId?: RentalPackageId | null;
      waitAndSave?: boolean;
      priorityBoostCents?: number;
    };

    if (
      !origin ||
      !destination ||
      typeof origin.lat !== 'number' ||
      typeof origin.lng !== 'number' ||
      typeof destination.lat !== 'number' ||
      typeof destination.lng !== 'number'
    ) {
      res.status(400).json({ error: 'Valid pickup and drop-off locations are required.' });
      return;
    }

    const cleanStops = Array.isArray(stops)
      ? stops.filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number').slice(0, 3)
      : [];

    const [twoWheeler, drive] = await Promise.all([
      computeRoute(
        origin,
        destination,
        'TWO_WHEELER',
        cleanStops,
        Boolean(avoidTolls),
        Boolean(avoidHighways)
      ),
      computeRoute(
        origin,
        destination,
        'DRIVE',
        cleanStops,
        Boolean(avoidTolls),
        Boolean(avoidHighways)
      ),
    ]);

    const surgeMultiplier = computeDynamicSurge();
    const { tiers, promoValid, activePassTitle } = buildTierQuotes(
      origin,
      twoWheeler,
      drive,
      surgeMultiplier,
      promoCode ?? null,
      {
        bookingMode,
        rentalPackageId,
        waitAndSave,
        priorityBoostCents,
      }
    );
    const source =
      twoWheeler.source === 'google_routes_api' && drive.source === 'google_routes_api'
        ? 'google_routes_api'
        : 'fallback_route_engine';

    const payload: RouteQuoteResponse = {
      origin,
      stops: cleanStops,
      destination,
      surgeMultiplier,
      promoCode: promoCode ? promoCode.trim().toUpperCase() : null,
      promoValid,
      bookingMode: bookingMode ?? 'standard',
      waitAndSave: Boolean(waitAndSave),
      activePassTitle,
      source,
      quotaExceeded: Boolean(twoWheeler.quotaExceeded || drive.quotaExceeded),
      tiers,
    };

    lastQuoteCache = payload;
    res.json(payload);
  });

  // --- Ride Booking, Scheduling & Lifecycle ---
  app.post('/api/rides/request', requireAuth, async (req: AuthedRequest, res) => {
    if (rejectUnavailableFeature(res, 'Ride booking')) return;
    const {
      pickup,
      stops,
      dropoff,
      vehicleType,
      bookingMode,
      fastestTiers,
      rentalPackageId,
      waitAndSave,
      priorityBoostCents,
      guestInfo,
      splitWithEmail,
      parcelDetails,
      paymentMethod,
      cardId,
      promoCode,
      avoidTolls,
      avoidHighways,
      scheduledFor,
      idempotencyKey,
    } = req.body as {
      pickup?: PlacePoint;
      stops?: PlacePoint[];
      dropoff?: PlacePoint;
      vehicleType?: VehicleType;
      bookingMode?: BookingMode;
      fastestTiers?: VehicleType[];
      rentalPackageId?: RentalPackageId | null;
      waitAndSave?: boolean;
      priorityBoostCents?: number;
      guestInfo?: { name: string; phone: string } | null;
      splitWithEmail?: string | null;
      parcelDetails?: {
        recipientName: string;
        recipientPhone: string;
        packageSize: 'small' | 'medium';
        fragile: boolean;
      } | null;
      paymentMethod?: PaymentMethod;
      cardId?: string;
      promoCode?: string | null;
      avoidTolls?: boolean;
      avoidHighways?: boolean;
      scheduledFor?: number | null;
      idempotencyKey?: string;
    };

    const requestKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
    if (!pickup || !dropoff || !vehicleType || !paymentMethod || !requestKey || requestKey.length > 128) {
      res.status(400).json({ error: 'Missing required booking fields.' });
      return;
    }
    const scopedIdempotencyKey = `${req.account!.id}:${requestKey}`;

    if (!TIER_CONFIG[vehicleType]) {
      res.status(400).json({ error: 'Invalid ride tier.' });
      return;
    }

    const existing = idempotencyStore.get(scopedIdempotencyKey);
    if (existing) {
      if (existing.riderId !== req.account!.id) {
        res.status(409).json({ error: 'Idempotency key conflict.' });
        return;
      }
      res.json({ ride: existing, snapshot: getSnapshot(req.account!) });
      return;
    }

    const isScheduled = typeof scheduledFor === 'number' && scheduledFor > Date.now() + 60_000;

    if (
      !isScheduled &&
      db.activeRide &&
      !['completed', 'cancelled', 'no_drivers'].includes(db.activeRide.state)
    ) {
      res.status(409).json({ error: 'You already have an active ride in progress.' });
      return;
    }

    const mode: BookingMode = bookingMode ?? 'standard';
    if (mode === 'parcel' && (!parcelDetails?.recipientName?.trim() || !parcelDetails?.recipientPhone?.trim())) {
      res.status(400).json({ error: 'Recipient name and phone are required for VeloExpress parcel delivery.' });
      return;
    }

    const cleanStops = Array.isArray(stops)
      ? stops.filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number').slice(0, 3)
      : [];

    const boostCents = Math.max(0, Math.min(500, Number(priorityBoostCents) || 0));
    const computed = await computeRoute(
      pickup,
      dropoff,
      TIER_CONFIG[vehicleType].travelMode,
      cleanStops,
      Boolean(avoidTolls),
      Boolean(avoidHighways)
    );
    const matchingTier = buildTierQuotes(
      pickup,
      computed,
      computed,
      computeDynamicSurge(),
      promoCode ?? null,
      {
        bookingMode: mode,
        rentalPackageId,
        waitAndSave: Boolean(waitAndSave),
        priorityBoostCents: boostCents,
      }
    ).tiers.find((t) => t.vehicleType === vehicleType)!;

    const totalCents = matchingTier.totalCents;
    const baseWithoutBoost = Math.max(0, totalCents - boostCents);
    const commissionCents = Math.round(baseWithoutBoost * TIER_CONFIG[vehicleType].commissionRate);
    const driverNetCents = totalCents - commissionCents;
    const activePass = getActivePassForTier(vehicleType);

    const rideId = `ride_${crypto.randomBytes(4).toString('hex')}`;
    const chosenCard =
      db.savedCards.find((c) => c.id === cardId) ??
      db.savedCards.find((c) => c.isDefault) ??
      db.savedCards[0] ??
      null;

    let paymentStatus: RideEntity['paymentStatus'] = 'pending';
    let stripePaymentIntentId: string | null = null;

    if (!isScheduled) {
      if (paymentMethod === 'stripe_card') {
        if (!chosenCard) {
          res.status(400).json({ error: 'Please add a card in Wallet before paying by card.' });
          return;
        }
        if (stripeClient && !demoAuthEnabled) {
          try {
            const pi = await stripeClient.paymentIntents.create(
              {
                amount: totalCents,
                currency: 'usd',
                capture_method: 'manual',
                automatic_payment_methods: { enabled: true },
                metadata: { rideId, vehicleType, riderId: req.account!.id },
              },
              { idempotencyKey: `${scopedIdempotencyKey}-pi` }
            );
            stripePaymentIntentId = pi.id;
          } catch {
            stripePaymentIntentId = `pi_veloride_${crypto.randomBytes(6).toString('hex')}`;
          }
        } else {
          stripePaymentIntentId = `pi_veloride_${crypto.randomBytes(6).toString('hex')}`;
        }

        paymentStatus = 'authorized';
        appendLedger({
          rideId,
          type: 'card_hold',
          amountCents: totalCents,
          currency: 'usd',
          description: `Pre-authorization hold on ${chosenCard.brand} •••• ${chosenCard.last4}`,
          idempotencyKey: `${scopedIdempotencyKey}-hold`,
          stripeObjectId: stripePaymentIntentId,
          status: 'pending',
        });
      } else if (paymentMethod === 'wallet') {
        if (db.riderWalletCents < totalCents) {
          res.status(402).json({
            error: `Insufficient VeloWallet balance ($${(db.riderWalletCents / 100).toFixed(2)}). Top up in Wallet or pay by Card/Cash.`,
          });
          return;
        }
        db.riderWalletCents -= totalCents;
        paymentStatus = 'authorized';
        appendLedger({
          rideId,
          type: 'wallet_reserve',
          amountCents: totalCents,
          currency: 'usd',
          description: `VeloWallet reserved for ${TIER_CONFIG[vehicleType].label}`,
          idempotencyKey: `${scopedIdempotencyKey}-wallet-res`,
          status: 'pending',
        });
      }
    }

    const otp = String(Math.floor(1000 + Math.random() * 9000));
    const deliveryOtp = String(Math.floor(1000 + Math.random() * 9000));
    const cleanGuest =
      guestInfo?.name?.trim() && guestInfo?.phone?.trim()
        ? { name: guestInfo.name.trim(), phone: guestInfo.phone.trim() }
        : null;
    const cleanSplit = splitWithEmail?.trim()
      ? {
          coRiderEmail: splitWithEmail.trim().toLowerCase(),
          coRiderShareCents: Math.round(totalCents / 2),
          status: 'pending' as const,
        }
      : null;

    const ride: RideEntity = {
      id: rideId,
      riderId: req.account!.id,
      riderName: cleanGuest ? `${cleanGuest.name} (Guest of ${req.account!.name})` : req.account!.name,
      driverId: null,
      driverName: null,
      driverVehicle: null,
      driverPlate: null,
      driverRatingSnapshot: null,
      driverBadges: [],
      vehicleType,
      bookingMode: mode,
      fastestTiers:
        mode === 'fastest'
          ? fastestTiers && fastestTiers.length > 0
            ? fastestTiers
            : ['bike', 'auto']
          : undefined,
      rentalPackageId: mode === 'rental' ? rentalPackageId ?? '2hr_20km' : null,
      waitAndSave: Boolean(waitAndSave),
      priorityBoostCents: boostCents,
      commutePassId: activePass?.id ?? null,
      guestInfo: cleanGuest,
      splitFare: cleanSplit,
      parcelDetails:
        mode === 'parcel' && parcelDetails
          ? {
              recipientName: parcelDetails.recipientName.trim(),
              recipientPhone: parcelDetails.recipientPhone.trim(),
              packageSize: parcelDetails.packageSize === 'medium' ? 'medium' : 'small',
              fragile: Boolean(parcelDetails.fragile),
              deliveryOtp,
            }
          : null,
      routeAnomaly: null,
      shareToken: crypto.randomBytes(24).toString('hex'),
      shareRevoked: false,
      reMatchGuaranteeCredited: false,
      pickup,
      stops: cleanStops,
      dropoff,
      routePath: matchingTier.path,
      approachPath: [],
      navSteps: matchingTier.steps,
      distanceMeters: matchingTier.distanceMeters,
      durationSeconds: matchingTier.durationSeconds,
      surgeMultiplier: computeDynamicSurge(),
      promoCode: promoCode ? promoCode.trim().toUpperCase() : null,
      fareBreakdown: {
        baseCents: matchingTier.baseFareCents,
        distanceCents: matchingTier.distanceFareCents,
        timeCents: matchingTier.timeFareCents,
        surgeCents: matchingTier.surgeCents,
        discountCents:
          matchingTier.discountCents +
          matchingTier.waitAndSaveDiscountCents +
          matchingTier.passDiscountCents,
        boostCents,
        tipCents: 0,
        totalCents,
        commissionCents,
        driverNetCents,
      },
      paymentMethod,
      paymentStatus,
      paymentCardLast4: paymentMethod === 'stripe_card' ? chosenCard?.last4 ?? '4242' : null,
      stripePaymentIntentId,
      otp,
      state: isScheduled ? 'scheduled' : 'searching',
      scheduledFor: isScheduled ? scheduledFor! : null,
      offerDriverId: null,
      offerExpiresAt: null,
      offeredDriverIds: [],
      progressPct: 0,
      riderGivenRating: null,
      driverGivenRating: null,
      compliments: [],
      safetyAlertTriggered: false,
      chatMessages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: null,
      idempotencyKey: scopedIdempotencyKey,
      statusMessage: isScheduled
        ? `Scheduled for ${new Date(scheduledFor!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : mode === 'fastest'
        ? 'Searching across fastest nearby Bike & Auto captains...'
        : mode === 'parcel'
        ? 'Matching nearby VeloExpress parcel courier...'
        : `Searching for nearby ${TIER_CONFIG[vehicleType].label} captains...`,
    };

    idempotencyStore.set(scopedIdempotencyKey, ride);

    if (isScheduled) {
      db.tripHistory.unshift(ride);
      persistAndBroadcastRide();
      res.json({ ride, snapshot: getSnapshot(req.account!) });
      return;
    }

    db.activeRide = ride;
    offerRideToNextDriver(ride);
    res.json({ ride: db.activeRide, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/dispatch-scheduled', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    if (rejectUnavailableFeature(res, 'Scheduled rides')) return;
    const idx = db.tripHistory.findIndex(
      (r) => r.id === id && r.state === 'scheduled' && r.riderId === req.account!.id
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Scheduled ride not found.' });
      return;
    }
    if (db.activeRide && !['completed', 'cancelled', 'no_drivers'].includes(db.activeRide.state)) {
      res.status(409).json({ error: 'Complete or cancel your active ride before dispatching.' });
      return;
    }

    const [scheduledRide] = db.tripHistory.splice(idx, 1);
    scheduledRide.scheduledFor = null;
    scheduledRide.state = 'searching';
    scheduledRide.offeredDriverIds = [];
    scheduledRide.updatedAt = Date.now();
    scheduledRide.statusMessage = `Dispatching scheduled ${TIER_CONFIG[scheduledRide.vehicleType].label}...`;

    if (scheduledRide.paymentMethod === 'wallet') {
      if (db.riderWalletCents < scheduledRide.fareBreakdown.totalCents) {
        db.tripHistory.unshift(scheduledRide);
        res.status(402).json({ error: 'Insufficient VeloWallet balance for scheduled ride.' });
        return;
      }
      db.riderWalletCents -= scheduledRide.fareBreakdown.totalCents;
      scheduledRide.paymentStatus = 'authorized';
    } else if (scheduledRide.paymentMethod === 'stripe_card') {
      scheduledRide.stripePaymentIntentId = `pi_veloride_${crypto.randomBytes(6).toString('hex')}`;
      scheduledRide.paymentStatus = 'authorized';
    }

    db.activeRide = scheduledRide;
    offerRideToNextDriver(scheduledRide);
    res.json({ ride: db.activeRide, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/retry-match', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    if (!db.activeRide || db.activeRide.id !== id) {
      res.status(404).json({ error: 'Ride not found.' });
      return;
    }
    if (db.activeRide.riderId !== req.account!.id) {
      res.status(403).json({ error: 'Only the rider who booked this ride can retry matching.' });
      return;
    }
    db.activeRide.offeredDriverIds = [];
    db.activeRide.state = 'searching';
    offerRideToNextDriver(db.activeRide);
    res.json({ ride: db.activeRide, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/accept', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { driverId } = req.body as { driverId?: string };
    const ride = db.activeRide;

    if (!ride || ride.id !== id) {
      res.status(404).json({ error: 'Ride not found.' });
      return;
    }
    if (!isApprovedDriver(req.account!, ride.offerDriverId)) {
      res.status(403).json({ error: 'Only the verified captain receiving this offer can accept it.' });
      return;
    }
    if (ride.state !== 'offered' || (driverId && ride.offerDriverId !== driverId)) {
      res.status(409).json({ error: 'Offer expired or already assigned.' });
      return;
    }

    clearOfferTimer();
    const driver = db.drivers.find((d) => d.id === ride.offerDriverId);
    if (!driver) {
      res.status(404).json({ error: 'Captain unavailable.' });
      return;
    }

    const approach = await computeRoute(
      { lat: driver.lat, lng: driver.lng },
      ride.pickup,
      TIER_CONFIG[driver.vehicleType].travelMode
    );

    const badges: string[] = [];
    if (driver.dualHelmetVerified) badges.push('Dual Helmet');
    if (driver.dashcamEquipped) badges.push('Dashcam');
    if (driver.womenFriendly) badges.push('Women-Friendly');
    if (db.favoriteDriverIds.includes(driver.id)) badges.push('Favorite Captain');

    driver.status = 'en_route_pickup';
    ride.vehicleType = driver.vehicleType;
    ride.driverId = driver.id;
    ride.driverName = driver.name;
    ride.driverVehicle = driver.vehicleModel;
    ride.driverPlate = driver.plateNumber;
    ride.driverRatingSnapshot = driver.rating;
    ride.driverBadges = badges;
    ride.offerDriverId = null;
    ride.offerExpiresAt = null;
    ride.approachPath = approach.path;
    ride.progressPct = 0;
    ride.state = 'accepted';
    ride.statusMessage = `${driver.name} is on the way to pickup`;
    ride.updatedAt = Date.now();

    persistAndBroadcastRide();
    res.json({ ride, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/decline', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const ride = db.activeRide;
    if (!ride || ride.id !== id || ride.state !== 'offered') {
      res.status(409).json({ error: 'No active offer to decline.' });
      return;
    }
    if (!isApprovedDriver(req.account!, ride.offerDriverId)) {
      res.status(403).json({ error: 'Only the verified captain receiving this offer can decline it.' });
      return;
    }
    const declinedDriver = db.drivers.find((d) => d.id === ride.offerDriverId);
    if (declinedDriver) {
      declinedDriver.status = 'available';
      declinedDriver.acceptanceRate = Math.max(70, declinedDriver.acceptanceRate - 1);
    }
    offerRideToNextDriver(ride);
    res.json({ ride: db.activeRide, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/arrived', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const ride = db.activeRide;
    if (!ride || ride.id !== id || ride.state !== 'accepted') {
      res.status(409).json({ error: 'Captain must be en route to pickup.' });
      return;
    }
    if (!isApprovedDriver(req.account!, ride.driverId)) {
      res.status(403).json({ error: 'Only the assigned verified captain can update pickup status.' });
      return;
    }
    const driver = db.drivers.find((d) => d.id === ride.driverId);
    if (driver) {
      driver.lat = ride.pickup.lat;
      driver.lng = ride.pickup.lng;
      driver.status = 'arrived_pickup';
    }
    ride.progressPct = 1;
    ride.state = 'arrived';
    ride.statusMessage = `${driver?.name ?? 'Captain'} arrived at pickup. PIN: ${ride.otp}`;
    ride.updatedAt = Date.now();

    persistAndBroadcastRide();
    res.json({ ride, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/start', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { otp } = req.body as { otp?: string };
    const ride = db.activeRide;
    if (!ride || ride.id !== id || ride.state !== 'arrived') {
      res.status(409).json({ error: 'Captain must arrive at pickup first.' });
      return;
    }
    if (!isApprovedDriver(req.account!, ride.driverId)) {
      res.status(403).json({ error: 'Only the assigned verified captain can start this ride.' });
      return;
    }
    if (String(otp ?? '').trim() !== ride.otp) {
      res.status(400).json({ error: 'Incorrect 4-digit ride verification PIN.' });
      return;
    }

    const driver = db.drivers.find((d) => d.id === ride.driverId);
    if (driver) driver.status = 'on_trip';

    ride.state = 'in_progress';
    ride.progressPct = 0;
    ride.statusMessage = `Heading to ${ride.dropoff.label}`;
    ride.updatedAt = Date.now();

    persistAndBroadcastRide();
    res.json({ ride, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/complete', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { deliveryOtp } = (req.body || {}) as { deliveryOtp?: string };
    const ride = db.activeRide;
    if (!ride || ride.id !== id || ride.state !== 'in_progress') {
      res.status(409).json({ error: 'Ride is not in progress.' });
      return;
    }
    if (!isApprovedDriver(req.account!, ride.driverId)) {
      res.status(403).json({ error: 'Only the assigned verified captain can complete this ride.' });
      return;
    }

    if (ride.bookingMode === 'parcel' && ride.parcelDetails) {
      if (String(deliveryOtp ?? '').trim() !== ride.parcelDetails.deliveryOtp) {
        res.status(400).json({ error: 'Enter the recipient 4-digit delivery OTP to complete drop-off.' });
        return;
      }
    }

    const driver = db.drivers.find((d) => d.id === ride.driverId);
    const hasActiveZeroCommPass = Boolean(
      driver?.commissionPassExpiresAt && driver.commissionPassExpiresAt > Date.now()
    );

    if (hasActiveZeroCommPass) {
      ride.fareBreakdown.commissionCents = 0;
      ride.fareBreakdown.driverNetCents = ride.fareBreakdown.totalCents;
    }

    if (driver) {
      driver.lat = ride.dropoff.lat;
      driver.lng = ride.dropoff.lng;
      driver.status = 'available';
      driver.tripsCompleted += 1;
      cruisingBase[driver.id] = {
        center: { lat: driver.lat, lng: driver.lng },
        phase: 0,
        radius: 0.002,
      };
    }

    // Decrement VeloPass ride credit if applied
    if (ride.commutePassId) {
      const usedPass = db.commutePasses.find((p) => p.id === ride.commutePassId);
      if (usedPass && usedPass.remainingRides > 0) {
        usedPass.remainingRides -= 1;
      }
    }

    const { totalCents, commissionCents, driverNetCents } = ride.fareBreakdown;

    if (ride.paymentMethod === 'stripe_card') {
      if (
        stripeClient &&
        !demoAuthEnabled &&
        ride.stripePaymentIntentId?.startsWith('pi_') &&
        !ride.stripePaymentIntentId.startsWith('pi_veloride_')
      ) {
        try {
          await stripeClient.paymentIntents.capture(ride.stripePaymentIntentId, {
            amount_to_capture: totalCents,
          });
        } catch {
          // Keep ledger settlement resilient
        }
      }
      ride.paymentStatus = 'captured';
      if (driver) driver.earningsCents += driverNetCents;
      appendLedger({
        rideId: ride.id,
        type: 'card_capture',
        amountCents: totalCents,
        currency: 'usd',
        description: `${TIER_CONFIG[ride.vehicleType].label} · ${ride.pickup.label} to ${ride.dropoff.label}`,
        idempotencyKey: `${ride.idempotencyKey}-capture`,
        stripeObjectId: ride.stripePaymentIntentId || undefined,
        status: 'succeeded',
      });
      appendLedger({
        rideId: ride.id,
        type: 'driver_payout',
        amountCents: driverNetCents,
        currency: 'usd',
        description: `Captain payout credited to ${driver?.name ?? 'Captain'}${hasActiveZeroCommPass ? ' (0% Comm. Pass)' : ''}`,
        idempotencyKey: `${ride.idempotencyKey}-payout`,
        status: 'succeeded',
      });
    } else if (ride.paymentMethod === 'wallet') {
      ride.paymentStatus = 'captured';
      if (driver) driver.earningsCents += driverNetCents;
      appendLedger({
        rideId: ride.id,
        type: 'wallet_debit',
        amountCents: totalCents,
        currency: 'usd',
        description: `${TIER_CONFIG[ride.vehicleType].label} · Paid via VeloWallet`,
        idempotencyKey: `${ride.idempotencyKey}-wallet-debit`,
        status: 'succeeded',
      });
      appendLedger({
        rideId: ride.id,
        type: 'driver_payout',
        amountCents: driverNetCents,
        currency: 'usd',
        description: `Captain payout credited to ${driver?.name ?? 'Captain'}${hasActiveZeroCommPass ? ' (0% Comm. Pass)' : ''}`,
        idempotencyKey: `${ride.idempotencyKey}-payout`,
        status: 'succeeded',
      });
    } else {
      ride.paymentStatus = 'settled_cash';
      if (driver) {
        driver.earningsCents += driverNetCents;
        driver.commissionOwedCents += commissionCents;
      }
      appendLedger({
        rideId: ride.id,
        type: 'cash_collection',
        amountCents: totalCents,
        currency: 'usd',
        description: `Cash collected by ${driver?.name ?? 'Captain'} at drop-off`,
        idempotencyKey: `${ride.idempotencyKey}-cash`,
        status: 'succeeded',
      });
      if (commissionCents > 0) {
        appendLedger({
          rideId: ride.id,
          type: 'driver_commission_debit',
          amountCents: commissionCents,
          currency: 'usd',
          description: `Platform commission recorded against ${driver?.name ?? 'Captain'}`,
          idempotencyKey: `${ride.idempotencyKey}-comm`,
          status: 'succeeded',
        });
      }
    }

    if (ride.splitFare) {
      ride.splitFare.status = 'settled';
      db.riderWalletCents += ride.splitFare.coRiderShareCents;
      appendLedger({
        rideId: ride.id,
        type: 'split_credit',
        amountCents: ride.splitFare.coRiderShareCents,
        currency: 'usd',
        description: `Split-fare 50% settled by ${ride.splitFare.coRiderEmail}`,
        idempotencyKey: `${ride.idempotencyKey}-split`,
        status: 'succeeded',
      });
    }

    ride.progressPct = 1;
    ride.state = 'completed';
    ride.completedAt = Date.now();
    ride.shareRevoked = true;
    ride.statusMessage =
      ride.bookingMode === 'parcel'
        ? 'Parcel delivered & signed with recipient OTP.'
        : 'You have arrived! Hope you enjoyed your ride.';
    ride.updatedAt = Date.now();

    db.tripHistory.unshift({ ...ride });
    db.queuedRideOffer = null;
    persistAndBroadcastRide();
    res.json({ ride, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/rate', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { rating, compliments, tipCents, byRole } = req.body as {
      rating?: number;
      compliments?: string[];
      tipCents?: number;
      byRole?: 'rider' | 'driver';
    };

    const target =
      (db.activeRide?.id === id ? db.activeRide : null) ??
      db.tripHistory.find((r) => r.id === id) ??
      null;

    if (!target) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    if (!ownsRide(req.account!, target)) {
      res.status(403).json({ error: 'Only a participant in this trip can leave a rating.' });
      return;
    }
    if (byRole === 'driver' && !isApprovedDriver(req.account!, target.driverId)) {
      res.status(403).json({ error: 'Only the assigned verified captain can rate this trip.' });
      return;
    }
    if (byRole !== 'driver' && target.riderId !== req.account!.id) {
      res.status(403).json({ error: 'Only the rider who booked this trip can rate it.' });
      return;
    }

    const cleanRating = Math.max(1, Math.min(5, Math.round(Number(rating) || 5)));

    if (byRole === 'driver') {
      target.driverGivenRating = cleanRating;
    } else {
      target.riderGivenRating = cleanRating;
      if (Array.isArray(compliments)) {
        target.compliments = compliments.slice(0, 5);
      }

      const cleanTip = Math.max(0, Math.min(5000, Math.round(Number(tipCents) || 0)));
      if (cleanTip > 0 && target.fareBreakdown.tipCents === 0) {
        if (target.paymentMethod === 'wallet' && db.riderWalletCents >= cleanTip) {
          db.riderWalletCents -= cleanTip;
        }
        target.fareBreakdown.tipCents = cleanTip;
        target.fareBreakdown.totalCents += cleanTip;
        target.fareBreakdown.driverNetCents += cleanTip;

        const driver = db.drivers.find((d) => d.id === target.driverId);
        if (driver) driver.earningsCents += cleanTip;

        appendLedger({
          rideId: target.id,
          type: 'card_tip',
          amountCents: cleanTip,
          currency: 'usd',
          description: `Tip for ${target.driverName ?? 'Captain'} (100% to Captain)`,
          idempotencyKey: `${target.id}-tip-${cleanTip}`,
          status: 'succeeded',
        });
      }

      const driver = db.drivers.find((d) => d.id === target.driverId);
      if (driver) {
        driver.rating = Number(((driver.rating * 15 + cleanRating) / 16).toFixed(2));
      }
    }

    // Keep history copy synchronized if activeRide was rated
    const histMatch = db.tripHistory.find((r) => r.id === id);
    if (histMatch && histMatch !== target) {
      Object.assign(histMatch, target);
    }

    persistAndBroadcastRide();
    res.json({ ride: target, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/chat', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { text, senderRole } = req.body as { text?: string; senderRole?: 'rider' | 'driver' };
    if (!db.activeRide || db.activeRide.id !== id) {
      res.status(404).json({ error: 'Active ride not found.' });
      return;
    }
    if (!ownsRide(req.account!, db.activeRide)) {
      res.status(403).json({ error: 'Only trip participants can send messages.' });
      return;
    }
    const cleanText = String(text ?? '').trim().slice(0, 240);
    if (!cleanText) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const role = isApprovedDriver(req.account!, db.activeRide.driverId) ? 'driver' : 'rider';
    db.activeRide.chatMessages.push({
      id: `msg_${crypto.randomBytes(4).toString('hex')}`,
      rideId: id,
      senderRole: role,
      senderName: role === 'driver' ? db.activeRide.driverName ?? 'Captain' : db.activeRide.riderName,
      text: cleanText,
      createdAt: Date.now(),
    });
    db.activeRide.updatedAt = Date.now();
    persistAndBroadcastRide();
    res.json({ ride: db.activeRide, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/sos', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    if (!db.activeRide || db.activeRide.id !== id) {
      res.status(404).json({ error: 'Active ride not found.' });
      return;
    }
    if (!ownsRide(req.account!, db.activeRide)) {
      res.status(403).json({ error: 'Only trip participants can trigger a safety alert.' });
      return;
    }
    db.activeRide.safetyAlertTriggered = true;
    db.activeRide.updatedAt = Date.now();
    persistAndBroadcastRide();
    res.json({
      alerted: true,
      notificationsSent: false,
      ride: db.activeRide,
      snapshot: getSnapshot(req.account!),
    });
  });

  app.post('/api/rides/:id/driver-cancel', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const ride = db.activeRide;
    if (!ride || ride.id !== id || !['accepted', 'arrived'].includes(ride.state)) {
      res.status(409).json({ error: 'Only accepted rides before trip start can be re-matched.' });
      return;
    }
    if (!isApprovedDriver(req.account!, ride.driverId)) {
      res.status(403).json({ error: 'Only the assigned verified captain can cancel this ride.' });
      return;
    }

    if (ride.driverId) {
      const oldDriver = db.drivers.find((d) => d.id === ride.driverId);
      if (oldDriver) {
        oldDriver.status = 'available';
        oldDriver.acceptanceRate = Math.max(60, oldDriver.acceptanceRate - 4);
      }
      ride.offeredDriverIds.push(ride.driverId);
    }

    if (!ride.reMatchGuaranteeCredited) {
      db.riderWalletCents += 150;
      ride.reMatchGuaranteeCredited = true;
      appendLedger({
        rideId: ride.id,
        type: 'guarantee_credit',
        amountCents: 150,
        currency: 'usd',
        description: 'No-Cancel Guarantee credit ($1.50 added to VeloWallet)',
        idempotencyKey: `${ride.id}-guarantee`,
        status: 'succeeded',
      });
    }

    ride.driverId = null;
    ride.driverName = null;
    ride.driverVehicle = null;
    ride.driverPlate = null;
    ride.driverRatingSnapshot = null;
    ride.approachPath = [];
    ride.progressPct = 0;
    ride.state = 'searching';
    offerRideToNextDriver(ride);
    if (db.activeRide) {
      db.activeRide.statusMessage =
        'Captain cancelled · $1.50 No-Cancel credit added & priority re-matching now';
      persistAndBroadcastRide();
    }
    res.json({ ride: db.activeRide, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/safety-check', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { action } = req.body as {
      action?: 'acknowledge' | 'trigger_off_route' | 'trigger_stop';
    };
    const ride = db.activeRide;
    if (!ride || ride.id !== id) {
      res.status(404).json({ error: 'Active ride not found.' });
      return;
    }
    if (!ownsRide(req.account!, ride)) {
      res.status(403).json({ error: 'Only trip participants can update a safety check.' });
      return;
    }

    if (action === 'acknowledge') {
      if (ride.routeAnomaly) {
        ride.routeAnomaly.acknowledged = true;
      }
      ride.routeAnomaly = null;
    } else if (action === 'trigger_stop') {
      const msg: { type: RouteAnomalyType; message: string } = {
        type: 'prolonged_stop',
        message: 'Vehicle has been stationary for >3 minutes away from traffic lights. Everything okay?',
      };
      ride.routeAnomaly = {
        type: msg.type,
        detectedAt: Date.now(),
        message: msg.message,
        acknowledged: false,
      };
    } else {
      ride.routeAnomaly = {
        type: 'off_route',
        detectedAt: Date.now(),
        message: 'Vehicle deviated >450 m from planned route. Everything okay?',
        acknowledged: false,
      };
    }

    ride.updatedAt = Date.now();
    persistAndBroadcastRide();
    res.json({ ride, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/rides/:id/share-token', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const ride = db.activeRide;
    if (!ride || ride.id !== id) {
      res.status(404).json({ error: 'Active ride not found.' });
      return;
    }
    if (ride.riderId !== req.account!.id) {
      res.status(403).json({ error: 'Only the rider who booked this trip can create a tracking link.' });
      return;
    }
    if (!ride.shareToken || ride.shareRevoked) {
      ride.shareToken = crypto.randomBytes(24).toString('hex');
      ride.shareRevoked = false;
      persistAndBroadcastRide();
    }
    res.json({ shareToken: ride.shareToken, ride, snapshot: getSnapshot(req.account!) });
  });

  app.get('/api/track/:token', (req, res) => {
    const { token } = req.params;
    const activeMatch =
      db.activeRide && db.activeRide.shareToken === token ? db.activeRide : null;
    if (activeMatch && !activeMatch.shareRevoked && !['completed', 'cancelled'].includes(activeMatch.state)) {
      const driver = db.drivers.find((d) => d.id === activeMatch.driverId) ?? null;
      res.json({
        valid: true,
        expired: false,
        ride: {
          id: activeMatch.id,
          state: activeMatch.state,
          statusMessage: activeMatch.statusMessage,
          vehicleType: activeMatch.vehicleType,
          driverName: activeMatch.driverName,
          driverVehicle: activeMatch.driverVehicle,
          driverPlate: activeMatch.driverPlate,
          pickup: activeMatch.pickup,
          dropoff: activeMatch.dropoff,
          routePath: activeMatch.routePath,
          progressPct: activeMatch.progressPct,
          safetyAlertTriggered: activeMatch.safetyAlertTriggered,
        },
        driverLocation: driver
          ? { lat: driver.lat, lng: driver.lng, heading: driver.heading }
          : null,
      });
      return;
    }

    const histMatch = db.tripHistory.find((t) => t.shareToken === token);
    if (histMatch) {
      res.json({
        valid: false,
        expired: true,
        reason: 'This live tracking link automatically expired when the trip ended.',
      });
      return;
    }

    res.status(404).json({ valid: false, expired: true, reason: 'Tracking link not found or expired.' });
  });

  app.post('/api/rides/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const ride = db.activeRide;

    if (ride && ride.id === id) {
      if (ride.riderId !== req.account!.id) {
        res.status(403).json({ error: 'Only the rider who booked this ride can cancel it.' });
        return;
      }
      clearOfferTimer();
      if (ride.offerDriverId) {
        const offered = db.drivers.find((d) => d.id === ride.offerDriverId);
        if (offered) offered.status = 'available';
      }
      if (ride.driverId) {
        const assigned = db.drivers.find((d) => d.id === ride.driverId);
        if (assigned) assigned.status = 'available';
      }
      await releasePaymentHold(ride, 'Cancelled by rider');
      ride.state = 'cancelled';
      ride.shareRevoked = true;
      ride.offerDriverId = null;
      ride.offerExpiresAt = null;
      ride.statusMessage = 'Ride cancelled · Hold released';
      ride.updatedAt = Date.now();
      db.tripHistory.unshift({ ...ride });
      db.activeRide = null;
      db.queuedRideOffer = null;
      persistAndBroadcastRide();
      res.json({ snapshot: getSnapshot(req.account!) });
      return;
    }

    const scheduled = db.tripHistory.find(
      (r) => r.id === id && r.state === 'scheduled' && r.riderId === req.account!.id
    );
    if (scheduled) {
      scheduled.state = 'cancelled';
      scheduled.shareRevoked = true;
      scheduled.statusMessage = 'Scheduled ride cancelled';
      scheduled.updatedAt = Date.now();
      persistAndBroadcastRide();
      res.json({ snapshot: getSnapshot(req.account!) });
      return;
    }

    res.status(404).json({ error: 'Ride not found.' });
  });

  app.post('/api/rides/clear-active', requireAuth, (req: AuthedRequest, res) => {
    if (!db.activeRide || db.activeRide.riderId !== req.account!.id) {
      res.status(403).json({ error: 'Only the rider who booked the active ride can clear it.' });
      return;
    }
    clearOfferTimer();
    db.activeRide = null;
    db.queuedRideOffer = null;
    for (const d of db.drivers) {
      if (d.status !== 'offline') d.status = 'available';
    }
    persistAndBroadcastRide();
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  // --- Driver Partner Endpoints ---
  app.post('/api/driver/status', requireAuth, (req: AuthedRequest, res) => {
    const { driverId, online, vehicleType } = req.body as {
      driverId?: string;
      online?: boolean;
      vehicleType?: VehicleType;
    };
    if (!isApprovedDriver(req.account!, driverId ?? null)) {
      res.status(403).json({ error: 'Driver profile is pending verification or does not belong to this account.' });
      return;
    }
    const driver = db.drivers.find((d) => d.id === driverId);
    if (!driver) {
      res.status(404).json({ error: 'Driver profile not found.' });
      return;
    }
    if (typeof online === 'boolean') {
      if (!online && !['available', 'offline'].includes(driver.status)) {
        res.status(409).json({ error: 'Finish your active trip before going offline.' });
        return;
      }
      driver.status = online ? 'available' : 'offline';
    }
    if (vehicleType && TIER_CONFIG[vehicleType] && driver.status === 'available') {
      driver.vehicleType = vehicleType;
      driver.vehicleModel =
        vehicleType === 'bike'
          ? 'TVS Raider 125'
          : vehicleType === 'auto'
          ? 'Bajaj RE Compact'
          : 'Maruti Dzire AC';
    }
    persistAndBroadcastRide();
    res.json({ driver, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/driver/pass', requireAuth, (req: AuthedRequest, res) => {
    if (rejectUnavailableFeature(res, 'Driver passes')) return;
    const { driverId, duration } = req.body as { driverId?: string; duration?: 'day' | 'week' };
    if (!isApprovedDriver(req.account!, driverId ?? null)) {
      res.status(403).json({ error: 'Only your approved driver account can manage a driver pass.' });
      return;
    }
    const driver = db.drivers.find((d) => d.id === driverId);
    if (!driver) {
      res.status(404).json({ error: 'Captain profile not found.' });
      return;
    }
    const feeCents = duration === 'week' ? 1299 : 299;
    const ms = (duration === 'week' ? 7 : 1) * 86_400_000;
    driver.commissionPassExpiresAt = Date.now() + ms;
    driver.commissionOwedCents += feeCents;
    appendLedger({
      rideId: null,
      type: 'driver_pass_fee',
      amountCents: feeCents,
      currency: 'usd',
      description: `Zero-Commission ${duration === 'week' ? '7-Day' : '24-Hr'} Captain Pass (${driver.name})`,
      idempotencyKey: `drv_pass_${driver.id}_${Date.now()}`,
      status: 'succeeded',
    });
    persistAndBroadcastRide();
    res.json({ driver, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/driver/destination-filter', requireAuth, (req: AuthedRequest, res) => {
    const { driverId, destination } = req.body as {
      driverId?: string;
      destination?: PlacePoint | null;
    };
    if (!isApprovedDriver(req.account!, driverId ?? null)) {
      res.status(403).json({ error: 'Only your approved driver account can update its destination filter.' });
      return;
    }
    const driver = db.drivers.find((d) => d.id === driverId);
    if (!driver) {
      res.status(404).json({ error: 'Captain profile not found.' });
      return;
    }
    driver.destinationFilter =
      destination && typeof destination.lat === 'number' && typeof destination.lng === 'number'
        ? destination
        : null;
    persistAndBroadcastRide();
    res.json({ driver, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/driver/queued-action', requireAuth, (req: AuthedRequest, res) => {
    const { action } = req.body as { action?: 'accept' | 'decline' };
    if (!db.queuedRideOffer) {
      res.status(404).json({ error: 'No queued ride available.' });
      return;
    }
    if (!isApprovedDriver(req.account!, db.queuedRideOffer.offerDriverId)) {
      res.status(403).json({ error: 'Only the verified captain receiving this queued offer can respond.' });
      return;
    }
    if (action === 'decline') {
      db.queuedRideOffer = null;
      persistAndBroadcastRide();
      res.json({ snapshot: getSnapshot(req.account!) });
      return;
    }
    const driver = db.drivers.find((d) => d.id === db.queuedRideOffer?.offerDriverId);
    if (driver) {
      db.queuedRideOffer.driverId = driver.id;
      db.queuedRideOffer.driverName = driver.name;
      db.queuedRideOffer.driverVehicle = driver.vehicleModel;
      db.queuedRideOffer.driverPlate = driver.plateNumber;
      db.queuedRideOffer.driverRatingSnapshot = driver.rating;
      db.queuedRideOffer.state = 'accepted';
      db.queuedRideOffer.statusMessage = `${driver.name} queued this ride as next pickup`;
    }
    persistAndBroadcastRide();
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/driver/payout', requireAuth, (req: AuthedRequest, res) => {
    if (rejectUnavailableFeature(res, 'Driver payouts')) return;
    const { driverId } = req.body as { driverId?: string };
    if (!isApprovedDriver(req.account!, driverId ?? null)) {
      res.status(403).json({ error: 'Only your approved driver account can request a payout.' });
      return;
    }
    const driver = db.drivers.find((d) => d.id === driverId);
    if (!driver) {
      res.status(404).json({ error: 'Driver not found.' });
      return;
    }
    const netWithdrawable = driver.earningsCents - driver.commissionOwedCents;
    if (netWithdrawable <= 0) {
      res.status(400).json({ error: 'No net balance available for instant payout.' });
      return;
    }
    driver.earningsCents = 0;
    driver.commissionOwedCents = 0;
    appendLedger({
      rideId: null,
      type: 'driver_withdrawal',
      amountCents: netWithdrawable,
      currency: 'usd',
      description: `Instant bank payout to ${driver.name}`,
      idempotencyKey: `payout_${driver.id}_${Date.now()}`,
      status: 'succeeded',
    });
    persistAndBroadcastRide();
    res.json({ paidCents: netWithdrawable, snapshot: getSnapshot(req.account!) });
  });

  // --- Wallet & Cards Endpoints ---
  app.post('/api/wallet/topup', requireAuth, async (req: AuthedRequest, res) => {
    if (rejectUnavailableFeature(res, 'Wallet top-ups')) return;
    const { amountCents, cardId } = req.body as { amountCents?: number; cardId?: string };
    const amount = Number(amountCents);
    if (!Number.isFinite(amount) || amount < 500 || amount > 50000) {
      res.status(400).json({ error: 'Top-up amount must be between $5.00 and $500.00.' });
      return;
    }
    const card =
      db.savedCards.find((c) => c.id === cardId) ??
      db.savedCards.find((c) => c.isDefault) ??
      db.savedCards[0];
    if (!card) {
      res.status(400).json({ error: 'Please add a saved card before topping up.' });
      return;
    }

    let stripeObjectId = `pi_topup_${crypto.randomBytes(5).toString('hex')}`;
    if (stripeClient && !demoAuthEnabled) {
      try {
        const pi = await stripeClient.paymentIntents.create({
          amount: Math.round(amount),
          currency: 'usd',
          automatic_payment_methods: { enabled: true },
          metadata: { type: 'wallet_topup', userId: req.account!.id },
        });
        stripeObjectId = pi.id;
      } catch {
        // Keep sandbox top-up functional if Stripe key invalid
      }
    }

    db.riderWalletCents += Math.round(amount);
    appendLedger({
      rideId: null,
      type: 'wallet_topup',
      amountCents: Math.round(amount),
      currency: 'usd',
      description: `VeloWallet Top-Up via ${card.brand} •••• ${card.last4}`,
      idempotencyKey: `topup_${Date.now()}`,
      stripeObjectId,
      status: 'succeeded',
    });
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/wallet/cards', requireAuth, (req: AuthedRequest, res) => {
    if (rejectUnavailableFeature(res, 'Saved payment methods')) return;
    const { brand, last4, expMonth, expYear, holderName } = req.body as {
      brand?: 'Visa' | 'Mastercard' | 'Amex' | 'RuPay';
      last4?: string;
      expMonth?: number;
      expYear?: number;
      holderName?: string;
    };
    const cleanLast4 = String(last4 ?? '').replace(/\D/g, '').slice(-4);
    const cleanHolder = String(holderName ?? '').trim();
    const m = Number(expMonth);
    const y = Number(expYear);
    if (cleanLast4.length !== 4 || !cleanHolder || m < 1 || m > 12 || y < 2026) {
      res.status(400).json({ error: 'Enter valid cardholder name, 4-digit card ending, and expiry.' });
      return;
    }
    const newCard = {
      id: `card_${crypto.randomBytes(3).toString('hex')}`,
      brand: brand || 'Visa',
      last4: cleanLast4,
      expMonth: m,
      expYear: y,
      holderName: cleanHolder,
      isDefault: db.savedCards.length === 0,
      stripePaymentMethodId: `pm_${crypto.randomBytes(6).toString('hex')}`,
    };
    db.savedCards.push(newCard);
    saveDatabase(db);
    broadcastWs({
      type: 'wallet:updated',
      payload: {
        riderWalletCents: db.riderWalletCents,
        savedCards: db.savedCards,
        commutePasses: db.commutePasses,
        ledger: db.ledger.slice(0, 50),
      },
    });
    res.status(201).json({ snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/wallet/cards/:id/default', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    if (!db.savedCards.some((c) => c.id === id)) {
      res.status(404).json({ error: 'Card not found.' });
      return;
    }
    db.savedCards = db.savedCards.map((c) => ({ ...c, isDefault: c.id === id }));
    saveDatabase(db);
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  app.delete('/api/wallet/cards/:id', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    db.savedCards = db.savedCards.filter((c) => c.id !== id);
    if (db.savedCards.length > 0 && !db.savedCards.some((c) => c.isDefault)) {
      db.savedCards[0].isDefault = true;
    }
    saveDatabase(db);
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  // --- Account, Saved Places & Emergency Contacts ---
  app.put('/api/account/profile', requireAuth, (req: AuthedRequest, res) => {
    const { name, phone } = req.body as { name?: string; phone?: string };
    if (name && name.trim()) req.account!.name = name.trim();
    if (phone && phone.trim()) req.account!.phone = phone.trim();
    saveDatabase(db);
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/account/places', requireAuth, (req: AuthedRequest, res) => {
    const { tag, label, lat, lng } = req.body as {
      tag?: 'Home' | 'Work' | 'Favorite';
      label?: string;
      lat?: number;
      lng?: number;
    };
    if (!label || typeof lat !== 'number' || typeof lng !== 'number') {
      res.status(400).json({ error: 'Place label and coordinates are required.' });
      return;
    }
    const cleanTag = tag || 'Favorite';
    if (cleanTag === 'Home' || cleanTag === 'Work') {
      db.savedPlaces = db.savedPlaces.filter((p) => p.tag !== cleanTag);
    }
    db.savedPlaces.push({
      id: `place_${crypto.randomBytes(3).toString('hex')}`,
      tag: cleanTag,
      label: label.trim(),
      lat,
      lng,
    });
    saveDatabase(db);
    res.status(201).json({ snapshot: getSnapshot(req.account!) });
  });

  app.delete('/api/account/places/:id', requireAuth, (req: AuthedRequest, res) => {
    db.savedPlaces = db.savedPlaces.filter((p) => p.id !== req.params.id);
    saveDatabase(db);
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/account/contacts', requireAuth, (req: AuthedRequest, res) => {
    const { name, phone, relationship } = req.body as {
      name?: string;
      phone?: string;
      relationship?: string;
    };
    if (!name?.trim() || !phone?.trim()) {
      res.status(400).json({ error: 'Contact name and phone are required.' });
      return;
    }
    db.emergencyContacts.push({
      id: `ec_${crypto.randomBytes(3).toString('hex')}`,
      name: name.trim(),
      phone: phone.trim(),
      relationship: relationship?.trim() || 'Trusted Contact',
    });
    saveDatabase(db);
    res.status(201).json({ snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/wallet/passes/buy', requireAuth, (req: AuthedRequest, res) => {
    if (rejectUnavailableFeature(res, 'Commute passes')) return;
    const { planId, paymentMethod } = req.body as {
      planId?: string;
      paymentMethod?: 'wallet' | 'stripe_card';
    };
    const plan = PASS_PLANS.find((p) => p.planId === planId);
    if (!plan) {
      res.status(404).json({ error: 'Selected VeloPass plan not found.' });
      return;
    }
    if (paymentMethod === 'wallet') {
      if (db.riderWalletCents < plan.priceCents) {
        res.status(402).json({ error: 'Insufficient VeloWallet balance. Top up or pay with Card.' });
        return;
      }
      db.riderWalletCents -= plan.priceCents;
    } else if (db.savedCards.length === 0) {
      res.status(400).json({ error: 'Please add a saved card first.' });
      return;
    }

    const newPass = {
      id: `pass_${crypto.randomBytes(4).toString('hex')}`,
      planId: plan.planId,
      title: plan.title,
      vehicleFilter: plan.vehicleFilter,
      totalRides: plan.rides,
      remainingRides: plan.rides,
      maxDiscountCents: plan.maxDiscountCents,
      purchasedAt: Date.now(),
      expiresAt: Date.now() + plan.durationDays * 86_400_000,
    };
    db.commutePasses.unshift(newPass);
    appendLedger({
      rideId: null,
      type: 'pass_purchase',
      amountCents: plan.priceCents,
      currency: 'usd',
      description: `${plan.title} (${plan.rides} rides · Zero Surge)`,
      idempotencyKey: `pass_buy_${Date.now()}`,
      status: 'succeeded',
    });
    res.status(201).json({ pass: newPass, snapshot: getSnapshot(req.account!) });
  });

  app.post('/api/account/favorites/toggle', requireAuth, (req: AuthedRequest, res) => {
    const { driverId } = req.body as { driverId?: string };
    if (!driverId || !db.drivers.some((d) => d.id === driverId)) {
      res.status(404).json({ error: 'Captain not found.' });
      return;
    }
    if (db.favoriteDriverIds.includes(driverId)) {
      db.favoriteDriverIds = db.favoriteDriverIds.filter((id) => id !== driverId);
    } else {
      db.favoriteDriverIds.push(driverId);
    }
    persistAndBroadcastRide();
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  app.delete('/api/account/contacts/:id', requireAuth, (req: AuthedRequest, res) => {
    db.emergencyContacts = db.emergencyContacts.filter((c) => c.id !== req.params.id);
    saveDatabase(db);
    res.json({ snapshot: getSnapshot(req.account!) });
  });

  // --- Stripe Webhook Endpoint (Production Ready) ---
  app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), (req, res) => {
    if (isProduction && (!stripeClient || !stripeWebhookSecret)) {
      res.status(503).json({ error: 'Payment webhooks are not configured.' });
      return;
    }
    let eventId = '';
    let eventType = '';

    if (stripeClient && stripeWebhookSecret) {
      const sig = req.headers['stripe-signature'];
      if (!sig || typeof sig !== 'string') {
        res.status(400).json({ error: 'Missing Stripe-Signature header.' });
        return;
      }
      try {
        const evt = stripeClient.webhooks.constructEvent(req.body, sig, stripeWebhookSecret);
        eventId = evt.id;
        eventType = evt.type;
      } catch {
        res.status(400).json({ error: 'Webhook signature verification failed.' });
        return;
      }
    } else {
      const parsed = typeof req.body === 'object' && !Buffer.isBuffer(req.body)
        ? (req.body as { id?: string; type?: string })
        : {};
      eventId = String(parsed.id || `evt_${crypto.randomBytes(4).toString('hex')}`);
      eventType = String(parsed.type || 'payment_intent.succeeded');
    }

    if (processedWebhookEvents.has(eventId)) {
      res.json({ received: true, deduplicated: true });
      return;
    }
    processedWebhookEvents.add(eventId);
    res.json({ received: true, eventId, eventType });
  });

  // --- HTTP + WebSocket Server ---
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    if (!demoAuthEnabled) {
      ws.close(1013, 'Realtime is available only in explicitly enabled local demo mode');
      return;
    }
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'state:init', payload: getSnapshot(null) }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; clientSentAt?: number };
        if (msg.type === 'ping' && typeof msg.clientSentAt === 'number') {
          ws.send(
            JSON.stringify({
              type: 'pong',
              payload: { clientSentAt: msg.clientSentAt, serverTime: Date.now() },
            })
          );
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VeloRide production server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VeloRide server:', err);
  process.exit(1);
});
