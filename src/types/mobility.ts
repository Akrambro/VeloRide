export type VehicleType = 'bike' | 'auto' | 'cab';

export type BookingMode = 'standard' | 'fastest' | 'rental' | 'round_trip' | 'parcel';

export type RentalPackageId = '2hr_20km' | '4hr_40km' | '8hr_80km';

export type RouteAnomalyType = 'off_route' | 'prolonged_stop';

export type DriverStatus =
  | 'offline'
  | 'available'
  | 'offered'
  | 'en_route_pickup'
  | 'arrived_pickup'
  | 'on_trip';

export type RideState =
  | 'scheduled'
  | 'searching'
  | 'offered'
  | 'accepted'
  | 'arrived'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_drivers';

export type PaymentMethod = 'stripe_card' | 'wallet' | 'cash';

export type PaymentStatus =
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'settled_cash'
  | 'failed'
  | 'refunded';

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface PlacePoint extends LatLngLiteral {
  label: string;
}

export interface NavStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  maneuver?: string;
}

export interface DriverSafetyProfile {
  safetyScore: number;
  comfortScore: number;
  punctualityScore: number;
  communityRatingsCount: number;
  recentCompliments: Array<{ label: string; count: number }>;
  zeroIncidentStreak: number;
  verifiedStandards: string[];
}

export interface DriverEntity {
  id: string;
  name: string;
  phone: string;
  verificationStatus?: 'pending_review' | 'approved' | 'rejected';
  vehicleType: VehicleType;
  vehicleModel: string;
  plateNumber: string;
  rating: number;
  lat: number;
  lng: number;
  heading: number;
  status: DriverStatus;
  earningsCents: number;
  commissionOwedCents: number;
  tripsCompleted: number;
  acceptanceRate: number;
  dualHelmetVerified?: boolean;
  womenFriendly?: boolean;
  dashcamEquipped?: boolean;
  commissionPassExpiresAt?: number | null;
  destinationFilter?: PlacePoint | null;
  safetyProfile?: DriverSafetyProfile;
}

export interface DemandZone {
  id: string;
  label: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  intensity: number;
  surgeMultiplier: number;
}

export interface CommutePass {
  id: string;
  planId: string;
  title: string;
  vehicleFilter: VehicleType | 'all';
  totalRides: number;
  remainingRides: number;
  maxDiscountCents: number;
  purchasedAt: number;
  expiresAt: number;
}

export interface RouteQuoteTier {
  vehicleType: VehicleType;
  label: string;
  subtitle: string;
  capacity: number;
  etaMinutes: number;
  pickupEtaMinutes: number;
  distanceMeters: number;
  durationSeconds: number;
  baseFareCents: number;
  distanceFareCents: number;
  timeFareCents: number;
  surgeCents: number;
  discountCents: number;
  waitAndSaveDiscountCents: number;
  passDiscountCents: number;
  rentalPackageLabel?: string;
  totalCents: number;
  commissionRate: number;
  encodedPolyline: string;
  path: LatLngLiteral[];
  steps: NavStep[];
  travelModeUsed: 'TWO_WHEELER' | 'DRIVE';
}

export interface RouteQuoteResponse {
  origin: PlacePoint;
  stops: PlacePoint[];
  destination: PlacePoint;
  surgeMultiplier: number;
  promoCode: string | null;
  promoValid: boolean;
  bookingMode: BookingMode;
  waitAndSave: boolean;
  activePassTitle: string | null;
  source: 'google_routes_api' | 'fallback_route_engine';
  quotaExceeded?: boolean;
  tiers: RouteQuoteTier[];
}

export interface ChatMessage {
  id: string;
  rideId: string;
  senderRole: 'rider' | 'driver';
  senderName: string;
  text: string;
  createdAt: number;
}

export interface RideEntity {
  id: string;
  riderId: string;
  riderName: string;
  driverId: string | null;
  driverName: string | null;
  driverVehicle: string | null;
  driverPlate: string | null;
  driverRatingSnapshot: number | null;
  driverBadges?: string[];
  vehicleType: VehicleType;
  bookingMode: BookingMode;
  fastestTiers?: VehicleType[];
  rentalPackageId?: RentalPackageId | null;
  waitAndSave: boolean;
  priorityBoostCents: number;
  commutePassId?: string | null;
  guestInfo?: { name: string; phone: string } | null;
  splitFare?: {
    coRiderEmail: string;
    coRiderShareCents: number;
    status: 'pending' | 'settled';
  } | null;
  parcelDetails?: {
    recipientName: string;
    recipientPhone: string;
    packageSize: 'small' | 'medium';
    fragile: boolean;
    deliveryOtp: string;
  } | null;
  routeAnomaly?: {
    type: RouteAnomalyType;
    detectedAt: number;
    message: string;
    acknowledged: boolean;
  } | null;
  shareToken?: string | null;
  shareRevoked?: boolean;
  reMatchGuaranteeCredited?: boolean;
  pickup: PlacePoint;
  stops: PlacePoint[];
  dropoff: PlacePoint;
  routePath: LatLngLiteral[];
  approachPath: LatLngLiteral[];
  navSteps: NavStep[];
  distanceMeters: number;
  durationSeconds: number;
  surgeMultiplier: number;
  promoCode: string | null;
  fareBreakdown: {
    baseCents: number;
    distanceCents: number;
    timeCents: number;
    surgeCents: number;
    discountCents: number;
    boostCents: number;
    tipCents: number;
    totalCents: number;
    commissionCents: number;
    driverNetCents: number;
  };
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentCardLast4: string | null;
  stripePaymentIntentId: string | null;
  otp: string;
  state: RideState;
  scheduledFor: number | null;
  offerDriverId: string | null;
  offerExpiresAt: number | null;
  offeredDriverIds: string[];
  progressPct: number;
  riderGivenRating: number | null;
  driverGivenRating: number | null;
  compliments: string[];
  safetyAlertTriggered: boolean;
  chatMessages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  idempotencyKey: string;
  statusMessage: string;
}

export type LedgerEntryType =
  | 'card_hold'
  | 'card_capture'
  | 'card_release'
  | 'card_tip'
  | 'wallet_reserve'
  | 'wallet_debit'
  | 'wallet_refund'
  | 'wallet_topup'
  | 'pass_purchase'
  | 'guarantee_credit'
  | 'split_credit'
  | 'cash_collection'
  | 'driver_commission_debit'
  | 'driver_pass_fee'
  | 'driver_payout'
  | 'driver_withdrawal';

export interface LedgerEntry {
  id: string;
  rideId: string | null;
  type: LedgerEntryType;
  amountCents: number;
  currency: string;
  description: string;
  idempotencyKey: string;
  stripeObjectId?: string;
  status: 'pending' | 'succeeded' | 'voided' | 'failed';
  createdAt: number;
}

export interface SavedCard {
  id: string;
  brand: 'Visa' | 'Mastercard' | 'Amex' | 'RuPay';
  last4: string;
  expMonth: number;
  expYear: number;
  holderName: string;
  isDefault: boolean;
  stripePaymentMethodId: string;
}

export interface SavedPlace {
  id: string;
  tag: 'Home' | 'Work' | 'Favorite';
  label: string;
  lat: number;
  lng: number;
}

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  relationship: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'rider' | 'driver' | 'ops';
  activeDriverId: string | null;
  rating: number;
}

export interface AppSnapshot {
  user: UserProfile | null;
  drivers: DriverEntity[];
  activeRide: RideEntity | null;
  queuedRideOffer: RideEntity | null;
  tripHistory: RideEntity[];
  riderWalletCents: number;
  savedCards: SavedCard[];
  savedPlaces: SavedPlace[];
  emergencyContacts: EmergencyContact[];
  commutePasses: CommutePass[];
  favoriteDriverIds: string[];
  demandZones: DemandZone[];
  ledger: LedgerEntry[];
  surgeMultiplier: number;
  serverTime: number;
}

export type WsIncomingMessage =
  | { type: 'state:init'; payload: AppSnapshot }
  | {
      type: 'driver:locations';
      payload: {
        drivers: Array<{
          id: string;
          lat: number;
          lng: number;
          heading: number;
          status: DriverStatus;
        }>;
        serverTime: number;
      };
    }
  | {
      type: 'ride:updated';
      payload: {
        ride: RideEntity | null;
        queuedRideOffer: RideEntity | null;
        tripHistory: RideEntity[];
        drivers: DriverEntity[];
        riderWalletCents: number;
        commutePasses: CommutePass[];
        favoriteDriverIds: string[];
        surgeMultiplier: number;
      };
    }
  | {
      type: 'wallet:updated';
      payload: {
        riderWalletCents: number;
        savedCards: SavedCard[];
        commutePasses: CommutePass[];
        ledger: LedgerEntry[];
      };
    }
  | {
      type: 'pong';
      payload: { clientSentAt: number; serverTime: number };
    };
