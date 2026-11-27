import type { DemandZone, RentalPackageId, VehicleType } from '../types/mobility';

export const PRESET_LOCATIONS = [
  { label: 'Connaught Place, Delhi', lat: 28.6315, lng: 77.2167 },
  { label: 'Noida Sector 18 Metro', lat: 28.5708, lng: 77.3261 },
  { label: 'Cyber City, Gurugram', lat: 28.495, lng: 77.089 },
  { label: 'Sector 15, Faridabad', lat: 28.3961, lng: 77.3093 },
  { label: 'India Gate, Delhi', lat: 28.6129, lng: 77.2295 },
  { label: 'DLF Phase 3, Gurugram', lat: 28.4942, lng: 77.1001 },
  { label: 'Akshardham, Delhi', lat: 28.6127, lng: 77.2773 },
  { label: 'Sector 16 Metro, Faridabad', lat: 28.414, lng: 77.313 },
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
    description: '10% off commute rides across Delhi NCR',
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
    id: 'dz-delhi',
    label: 'Connaught Place, Delhi',
    lat: 28.6315,
    lng: 77.2167,
    radiusMeters: 950,
    intensity: 0.86,
    surgeMultiplier: 1.3,
  },
  {
    id: 'dz-noida',
    label: 'Noida Sector 18',
    lat: 28.5708,
    lng: 77.3261,
    radiusMeters: 900,
    intensity: 0.78,
    surgeMultiplier: 1.25,
  },
  {
    id: 'dz-gurugram',
    label: 'Cyber City, Gurugram',
    lat: 28.495,
    lng: 77.089,
    radiusMeters: 850,
    intensity: 0.72,
    surgeMultiplier: 1.2,
  },
  {
    id: 'dz-faridabad',
    label: 'Sector 15, Faridabad',
    lat: 28.3961,
    lng: 77.3093,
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
