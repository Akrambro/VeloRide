import type { DemandZone, RentalPackageId, VehicleType } from '../types/mobility';

export const PRESET_LOCATIONS = [
  { label: 'Koramangala 4th Block', lat: 12.9352, lng: 77.6245 },
  { label: 'Indiranagar 100ft Rd', lat: 12.9784, lng: 77.6408 },
  { label: 'MG Road Metro Station', lat: 12.9756, lng: 77.6066 },
  { label: 'HSR Layout Sector 2', lat: 12.9121, lng: 77.6446 },
  { label: 'Cubbon Park Central', lat: 12.9763, lng: 77.5929 },
  { label: 'Bellandur EcoSpace', lat: 12.9279, lng: 77.6762 },
  { label: 'Jayanagar 4th Block', lat: 12.925, lng: 77.5938 },
  { label: 'Ulsoor Lake Promenade', lat: 12.9817, lng: 77.6285 },
];

export const PROMO_CATALOG = [
  {
    code: 'VELO20',
    description: '20% off any Bike, Auto, or Cab ride (up to $3.00)',
    discountRate: 0.2,
    maxDiscountCents: 300,
    vehicleFilter: null as null | VehicleType,
  },
  {
    code: 'BIKE50',
    description: '50% off VeloBike rides (up to $2.50)',
    discountRate: 0.5,
    maxDiscountCents: 250,
    vehicleFilter: 'bike' as const,
  },
  {
    code: 'CITY10',
    description: '10% off commute rides across Bengaluru',
    discountRate: 0.1,
    maxDiscountCents: 200,
    vehicleFilter: null as null | VehicleType,
  },
];

export const PASS_PLANS: Array<{
  planId: string;
  title: string;
  subtitle: string;
  vehicleFilter: VehicleType | 'all';
  rides: number;
  priceCents: number;
  maxDiscountCents: number;
  durationDays: number;
}> = [
  {
    planId: 'pass_bike_metro',
    title: 'Bike Metro Pass',
    subtitle: '20 rides · Zero surge + up to $2.00 off per VeloBike ride',
    vehicleFilter: 'bike',
    rides: 20,
    priceCents: 999,
    maxDiscountCents: 200,
    durationDays: 30,
  },
  {
    planId: 'pass_all_commute',
    title: 'All-Fleet Commute Pass',
    subtitle: '15 rides · Zero surge + up to $2.50 off Bike, Auto, or Cab',
    vehicleFilter: 'all',
    rides: 15,
    priceCents: 1499,
    maxDiscountCents: 250,
    durationDays: 30,
  },
];

export const RENTAL_PACKAGES: Record<
  RentalPackageId,
  { id: RentalPackageId; label: string; hours: number; kmCap: number; multiplier: number }
> = {
  '2hr_20km': { id: '2hr_20km', label: '2 hrs · 20 km', hours: 2, kmCap: 20, multiplier: 2.4 },
  '4hr_40km': { id: '4hr_40km', label: '4 hrs · 40 km', hours: 4, kmCap: 40, multiplier: 4.3 },
  '8hr_80km': { id: '8hr_80km', label: '8 hrs · 80 km', hours: 8, kmCap: 80, multiplier: 7.6 },
};

export const DEMAND_ZONES: DemandZone[] = [
  {
    id: 'dz-indira',
    label: 'Indiranagar 100ft Hub',
    lat: 12.9784,
    lng: 77.6408,
    radiusMeters: 950,
    intensity: 0.86,
    surgeMultiplier: 1.3,
  },
  {
    id: 'dz-koram',
    label: 'Koramangala Sony Signal',
    lat: 12.9365,
    lng: 77.6248,
    radiusMeters: 900,
    intensity: 0.78,
    surgeMultiplier: 1.25,
  },
  {
    id: 'dz-mgroad',
    label: 'MG Road Metro Interchange',
    lat: 12.9756,
    lng: 77.6066,
    radiusMeters: 850,
    intensity: 0.72,
    surgeMultiplier: 1.2,
  },
  {
    id: 'dz-bellandur',
    label: 'Bellandur Tech Corridor',
    lat: 12.9279,
    lng: 77.6762,
    radiusMeters: 1100,
    intensity: 0.91,
    surgeMultiplier: 1.4,
  },
];

export const RIDER_COMPLIMENTS = [
  'Smooth driving',
  'Spotless vehicle',
  'On-time pickup',
  'Great navigation',
  'Friendly captain',
];
