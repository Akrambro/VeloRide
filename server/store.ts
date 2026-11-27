import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CommutePass,
  DriverEntity,
  EmergencyContact,
  LedgerEntry,
  RideEntity,
  SavedCard,
  SavedPlace,
  UserProfile,
} from '../src/types/mobility.ts';

export interface StoredAccount extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
}

export interface PersistedDatabase {
  accounts: StoredAccount[];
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
  ledger: LedgerEntry[];
}

function createEmptyDatabase(): PersistedDatabase {
  return {
    accounts: [],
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
    ledger: [],
  };
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'veloride-db.json');

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function createSeedDatabase(): PersistedDatabase {
  const riderCreds = hashPassword('VeloRider2026!');
  const driverCreds = hashPassword('VeloDriver2026!');

  const now = Date.now();

  const initialDrivers: DriverEntity[] = [
    {
      id: 'drv-bike-1',
      name: 'Arjun Kumar',
      phone: '+91 98450 11204',
      vehicleType: 'bike',
      vehicleModel: 'TVS Raider 125',
      plateNumber: 'KA-01-HT-4821',
      rating: 4.92,
      lat: 28.6315,
      lng: 77.2167,
      heading: 42,
      status: 'available',
      earningsCents: 2480,
      commissionOwedCents: 0,
      tripsCompleted: 14,
      acceptanceRate: 96,
      dualHelmetVerified: true,
      womenFriendly: false,
      dashcamEquipped: false,
      commissionPassExpiresAt: null,
      destinationFilter: null,
    },
    {
      id: 'drv-bike-2',
      name: 'Vikram Shetty',
      phone: '+91 98451 22910',
      vehicleType: 'bike',
      vehicleModel: 'Honda Activa 6G',
      plateNumber: 'KA-03-EM-9104',
      rating: 4.86,
      lat: 28.5708,
      lng: 77.3261,
      heading: 210,
      status: 'available',
      earningsCents: 1890,
      commissionOwedCents: 0,
      tripsCompleted: 9,
      acceptanceRate: 93,
      dualHelmetVerified: true,
      womenFriendly: true,
      dashcamEquipped: false,
      commissionPassExpiresAt: null,
      destinationFilter: null,
    },
    {
      id: 'drv-auto-1',
      name: 'Ramesh Nair',
      phone: '+91 98802 34019',
      vehicleType: 'auto',
      vehicleModel: 'Bajaj RE Compact',
      plateNumber: 'KA-05-AB-3319',
      rating: 4.89,
      lat: 28.495,
      lng: 77.089,
      heading: 125,
      status: 'available',
      earningsCents: 3150,
      commissionOwedCents: 210,
      tripsCompleted: 11,
      acceptanceRate: 95,
      dualHelmetVerified: false,
      womenFriendly: true,
      dashcamEquipped: true,
      commissionPassExpiresAt: null,
      destinationFilter: null,
    },
    {
      id: 'drv-auto-2',
      name: 'Imran Pasha',
      phone: '+91 99001 44812',
      vehicleType: 'auto',
      vehicleModel: 'Piaggio Ape City',
      plateNumber: 'KA-01-AD-7742',
      rating: 4.78,
      lat: 28.3961,
      lng: 77.3093,
      heading: 300,
      status: 'available',
      earningsCents: 2400,
      commissionOwedCents: 0,
      tripsCompleted: 8,
      acceptanceRate: 90,
      dualHelmetVerified: false,
      womenFriendly: false,
      dashcamEquipped: false,
      commissionPassExpiresAt: null,
      destinationFilter: null,
    },
    {
      id: 'drv-cab-1',
      name: 'Deepak Menon',
      phone: '+91 98455 77102',
      vehicleType: 'cab',
      vehicleModel: 'Maruti Dzire AC',
      plateNumber: 'KA-04-MN-5508',
      rating: 4.95,
      lat: 28.6129,
      lng: 77.2295,
      heading: 75,
      status: 'available',
      earningsCents: 5120,
      commissionOwedCents: 0,
      tripsCompleted: 7,
      acceptanceRate: 98,
      dualHelmetVerified: false,
      womenFriendly: true,
      dashcamEquipped: true,
      commissionPassExpiresAt: null,
      destinationFilter: null,
    },
    {
      id: 'drv-cab-2',
      name: 'Karthik Rao',
      phone: '+91 98860 55411',
      vehicleType: 'cab',
      vehicleModel: 'Hyundai Aura Sedan',
      plateNumber: 'KA-51-Z-8820',
      rating: 4.84,
      lat: 28.4942,
      lng: 77.1001,
      heading: 185,
      status: 'available',
      earningsCents: 3980,
      commissionOwedCents: 0,
      tripsCompleted: 6,
      acceptanceRate: 91,
      dualHelmetVerified: false,
      womenFriendly: false,
      dashcamEquipped: true,
      commissionPassExpiresAt: null,
      destinationFilter: null,
    },
  ];

  const seedTrips: RideEntity[] = [
    {
      id: 'ride_hist_902',
      riderId: 'usr_rider_1',
      riderName: 'Aarav Rao',
      driverId: 'drv-cab-1',
      driverName: 'Deepak Menon',
      driverVehicle: 'Maruti Dzire AC',
      driverPlate: 'KA-04-MN-5508',
      driverRatingSnapshot: 4.95,
      vehicleType: 'cab',
      bookingMode: 'standard',
      waitAndSave: false,
      priorityBoostCents: 0,
      pickup: { label: 'Koramangala 4th Block', lat: 12.9352, lng: 77.6245 },
      stops: [],
      dropoff: { label: 'MG Road Metro Station', lat: 12.9756, lng: 77.6066 },
      routePath: [
        { lat: 12.9352, lng: 77.6245 },
        { lat: 12.9554, lng: 77.6155 },
        { lat: 12.9756, lng: 77.6066 },
      ],
      approachPath: [],
      navSteps: [],
      distanceMeters: 6420,
      durationSeconds: 1140,
      surgeMultiplier: 1.0,
      promoCode: null,
      fareBreakdown: {
        baseCents: 450,
        distanceCents: 995,
        timeCents: 532,
        surgeCents: 0,
        discountCents: 0,
        boostCents: 0,
        tipCents: 200,
        totalCents: 2177,
        commissionCents: 395,
        driverNetCents: 1782,
      },
      paymentMethod: 'stripe_card',
      paymentStatus: 'captured',
      paymentCardLast4: '4242',
      stripePaymentIntentId: 'pi_veloride_hist_902',
      otp: '4829',
      state: 'completed',
      scheduledFor: null,
      offerDriverId: null,
      offerExpiresAt: null,
      offeredDriverIds: ['drv-cab-1'],
      progressPct: 1,
      riderGivenRating: 5,
      driverGivenRating: 5,
      compliments: ['Smooth driving', 'On-time pickup'],
      safetyAlertTriggered: false,
      chatMessages: [],
      createdAt: now - 86_400_000,
      updatedAt: now - 85_200_000,
      completedAt: now - 85_200_000,
      idempotencyKey: 'hist-902',
      statusMessage: 'Trip completed',
    },
    {
      id: 'ride_hist_887',
      riderId: 'usr_rider_1',
      riderName: 'Aarav Rao',
      driverId: 'drv-bike-1',
      driverName: 'Arjun Kumar',
      driverVehicle: 'TVS Raider 125',
      driverPlate: 'KA-01-HT-4821',
      driverRatingSnapshot: 4.92,
      vehicleType: 'bike',
      bookingMode: 'standard',
      waitAndSave: false,
      priorityBoostCents: 0,
      pickup: { label: 'Indiranagar 100ft Rd', lat: 12.9784, lng: 77.6408 },
      stops: [],
      dropoff: { label: 'Ulsoor Lake Promenade', lat: 12.9817, lng: 77.6285 },
      routePath: [
        { lat: 12.9784, lng: 77.6408 },
        { lat: 12.9817, lng: 77.6285 },
      ],
      approachPath: [],
      navSteps: [],
      distanceMeters: 2100,
      durationSeconds: 420,
      surgeMultiplier: 1.0,
      promoCode: 'BIKE50',
      fareBreakdown: {
        baseCents: 180,
        distanceCents: 137,
        timeCents: 84,
        surgeCents: 0,
        discountCents: 200,
        boostCents: 0,
        tipCents: 0,
        totalCents: 201,
        commissionCents: 30,
        driverNetCents: 171,
      },
      paymentMethod: 'wallet',
      paymentStatus: 'captured',
      paymentCardLast4: null,
      stripePaymentIntentId: null,
      otp: '9103',
      state: 'completed',
      scheduledFor: null,
      offerDriverId: null,
      offerExpiresAt: null,
      offeredDriverIds: ['drv-bike-1'],
      progressPct: 1,
      riderGivenRating: 5,
      driverGivenRating: 5,
      compliments: ['Great navigation'],
      safetyAlertTriggered: false,
      chatMessages: [],
      createdAt: now - 172_800_000,
      updatedAt: now - 172_300_000,
      completedAt: now - 172_300_000,
      idempotencyKey: 'hist-887',
      statusMessage: 'Trip completed',
    },
  ];

  return {
    accounts: [
      {
        id: 'usr_rider_1',
        name: 'Aarav Rao',
        email: 'aarav.rao@veloride.app',
        phone: '+91 98450 90123',
        role: 'rider',
        activeDriverId: null,
        rating: 4.94,
        passwordHash: riderCreds.hash,
        passwordSalt: riderCreds.salt,
      },
      {
        id: 'usr_driver_1',
        name: 'Arjun Kumar',
        email: 'arjun.captain@veloride.app',
        phone: '+91 98450 11204',
        role: 'driver',
        activeDriverId: 'drv-bike-1',
        rating: 4.92,
        passwordHash: driverCreds.hash,
        passwordSalt: driverCreds.salt,
      },
    ],
    drivers: initialDrivers.map((driver) => ({ ...driver, verificationStatus: 'approved' })),
    activeRide: null,
    queuedRideOffer: null,
    tripHistory: seedTrips,
    riderWalletCents: 2850,
    commutePasses: [],
    favoriteDriverIds: ['drv-cab-1'],
    savedCards: [
      {
        id: 'card_1',
        brand: 'Visa',
        last4: '4242',
        expMonth: 9,
        expYear: 2028,
        holderName: 'Aarav Rao',
        isDefault: true,
        stripePaymentMethodId: 'pm_card_visa_4242',
      },
      {
        id: 'card_2',
        brand: 'Mastercard',
        last4: '8819',
        expMonth: 4,
        expYear: 2029,
        holderName: 'Aarav Rao',
        isDefault: false,
        stripePaymentMethodId: 'pm_card_mc_8819',
      },
    ],
    savedPlaces: [
      {
        id: 'place_home',
        tag: 'Home',
        label: 'Connaught Place, Delhi',
        lat: 28.6315,
        lng: 77.2167,
      },
      {
        id: 'place_work',
        tag: 'Work',
        label: 'Noida Sector 18 Metro',
        lat: 28.5708,
        lng: 77.3261,
      },
      {
        id: 'place_fav_1',
        tag: 'Favorite',
        label: 'Cyber City, Gurugram',
        lat: 28.495,
        lng: 77.089,
      },
    ],
    emergencyContacts: [
      {
        id: 'ec_1',
        name: 'Meera Rao',
        phone: '+91 98450 55110',
        relationship: 'Family',
      },
    ],
    ledger: [
      {
        id: 'led_hist_902',
        rideId: 'ride_hist_902',
        type: 'card_capture',
        amountCents: 2177,
        currency: 'usd',
        description: 'VeloCab · Koramangala to MG Road Metro (Visa •••• 4242)',
        idempotencyKey: 'hist-902-capture',
        stripeObjectId: 'pi_veloride_hist_902',
        status: 'succeeded',
        createdAt: now - 85_200_000,
      },
      {
        id: 'led_hist_887',
        rideId: 'ride_hist_887',
        type: 'wallet_debit',
        amountCents: 201,
        currency: 'usd',
        description: 'VeloBike · Indiranagar to Ulsoor Lake (Promo BIKE50)',
        idempotencyKey: 'hist-887-wallet',
        status: 'succeeded',
        createdAt: now - 172_300_000,
      },
      {
        id: 'led_seed_topup',
        rideId: null,
        type: 'wallet_topup',
        amountCents: 3051,
        currency: 'usd',
        description: 'VeloWallet Top-Up via Visa •••• 4242',
        idempotencyKey: 'seed-topup-001',
        stripeObjectId: 'pi_seed_4242',
        status: 'succeeded',
        createdAt: now - 250_000_000,
      },
    ],
  };
}

export function loadDatabase(): PersistedDatabase {
  if (process.env.NODE_ENV === 'production') {
    return createEmptyDatabase();
  }

  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedDatabase>;
      if (parsed && Array.isArray(parsed.drivers) && Array.isArray(parsed.accounts)) {
        const seed = createSeedDatabase();
        return {
          ...seed,
          ...parsed,
          queuedRideOffer: parsed.queuedRideOffer ?? null,
          commutePasses: Array.isArray(parsed.commutePasses) ? parsed.commutePasses : [],
          favoriteDriverIds: Array.isArray(parsed.favoriteDriverIds)
            ? parsed.favoriteDriverIds
            : seed.favoriteDriverIds,
          drivers: parsed.drivers.map((d) => ({
            ...d,
            verificationStatus: d.verificationStatus ?? 'approved',
            dualHelmetVerified: d.dualHelmetVerified ?? d.vehicleType === 'bike',
            womenFriendly: d.womenFriendly ?? false,
            dashcamEquipped: d.dashcamEquipped ?? d.vehicleType === 'cab',
            commissionPassExpiresAt: d.commissionPassExpiresAt ?? null,
            destinationFilter: d.destinationFilter ?? null,
          })),
          tripHistory: (parsed.tripHistory ?? seed.tripHistory).map((t) => ({
            ...t,
            bookingMode: t.bookingMode ?? 'standard',
            waitAndSave: t.waitAndSave ?? false,
            priorityBoostCents: t.priorityBoostCents ?? 0,
            fareBreakdown: {
              ...t.fareBreakdown,
              boostCents: t.fareBreakdown?.boostCents ?? 0,
            },
          })),
        };
      }
    }
  } catch {
    // Fall back to fresh seeded database if file corrupted
  }
  const seeded = createSeedDatabase();
  saveDatabase(seeded);
  return seeded;
}

export function saveDatabase(db: PersistedDatabase): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmp, DB_PATH);
  } catch {
    // Avoid crashing request handlers on transient FS error
  }
}
