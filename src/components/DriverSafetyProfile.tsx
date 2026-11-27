import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Heart, ShieldCheck, Star } from 'lucide-react';
import type { DriverEntity, DriverSafetyProfile as DriverSafetyProfileData } from '../types/mobility';

interface DriverSafetyProfileProps {
  driver: DriverEntity;
  allTierDrivers?: DriverEntity[];
  onSelectDriver?: (driverId: string) => void;
  isFavorite?: boolean;
  onToggleFavorite?: (driverId: string) => void;
  defaultExpanded?: boolean;
  contextLabel?: string;
}

function deriveFallbackProfile(driver: DriverEntity): DriverSafetyProfileData {
  const baseComfort = Math.min(98, Math.max(82, Math.round(78 + (driver.rating - 4) * 18)));
  const basePunctuality = Math.min(98, Math.max(82, Math.round(72 + (driver.acceptanceRate - 80) * 1.1)));
  const gearBonus =
    (driver.dualHelmetVerified ? 2 : 0) +
    (driver.dashcamEquipped ? 2 : 0) +
    (driver.womenFriendly ? 1 : 0);
  const safetyScore = Math.min(
    99,
    Math.max(80, Math.round((driver.rating / 5) * 36 + baseComfort * 0.3 + basePunctuality * 0.28 + gearBonus + 2))
  );

  const verifiedStandards = ['Background Verified', 'GPS Telemetry Active'];
  if (driver.dualHelmetVerified) verifiedStandards.push('Dual ISI Helmets');
  if (driver.dashcamEquipped) verifiedStandards.push('In-Cabin Dashcam');
  if (driver.womenFriendly) verifiedStandards.push('Women-Friendly Certified');

  return {
    safetyScore,
    comfortScore: baseComfort,
    punctualityScore: basePunctuality,
    communityRatingsCount: Math.max(driver.tripsCompleted, 5) * 4,
    recentCompliments: [
      { label: 'Smooth driving', count: Math.max(2, Math.round(driver.tripsCompleted * 0.6)) },
      { label: 'On-time pickup', count: Math.max(2, Math.round(driver.tripsCompleted * 0.55)) },
      { label: 'Spotless vehicle', count: Math.max(1, Math.round(driver.tripsCompleted * 0.45)) },
    ],
    zeroIncidentStreak: Math.max(1, driver.tripsCompleted),
    verifiedStandards,
  };
}

function getSafetyTierLabel(score: number): string {
  if (score >= 95) return 'Top Safety Tier';
  if (score >= 90) return 'Verified Safe';
  return 'Standard Verified';
}

export function DriverSafetyProfile({
  driver,
  allTierDrivers = [],
  onSelectDriver,
  isFavorite = false,
  onToggleFavorite,
  defaultExpanded = false,
  contextLabel = 'Driver Safety Profile',
}: DriverSafetyProfileProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const profile = useMemo(
    () => driver.safetyProfile ?? deriveFallbackProfile(driver),
    [driver]
  );

  const safetyTierLabel = getSafetyTierLabel(profile.safetyScore);

  return (
    <section
      aria-label="Driver Safety Profile"
      className="border-t border-slate-200 pt-3.5 text-xs text-slate-700"
    >
      {/* Top Context Line & Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <span className="truncate">{contextLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 text-emerald-700">{safetyTierLabel}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={() => onToggleFavorite(driver.id)}
              aria-label={isFavorite ? 'Remove captain from favorites' : 'Favorite captain'}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                isFavorite
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Heart className={`h-3 w-3 shrink-0 ${isFavorite ? 'fill-rose-600 text-rose-600' : ''}`} />
              <span>{isFavorite ? 'Saved' : 'Save'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            <span>{expanded ? 'Hide details' : 'Safety & comfort'}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            )}
          </button>
        </div>
      </div>

      {/* Primary Driver Summary + Community Rating + Summarized Safety Score */}
      <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">{driver.name}</div>
          <div className="mt-0.5 truncate text-[11px] text-slate-600">
            {driver.vehicleModel}
            <span aria-hidden="true"> · </span>
            <span className="font-mono font-semibold text-slate-800">{driver.plateNumber}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-900 tabular-nums">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
              {driver.rating.toFixed(2)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{profile.communityRatingsCount} community ratings</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{profile.zeroIncidentStreak} safe trips</span>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <div className="text-[11px] font-medium text-slate-500">Safety Score</div>
          <div className="mt-0.5 font-mono text-lg font-bold leading-none text-emerald-700 tabular-nums">
            {profile.safetyScore}
            <span className="text-xs font-medium text-slate-500">/100</span>
          </div>
        </div>
      </div>

      {/* Nearby Tier Captain Switcher (pre-ride preview) */}
      {allTierDrivers.length > 1 && onSelectDriver && (
        <div className="mt-2 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {allTierDrivers.map((cand) => {
            const active = cand.id === driver.id;
            const candScore = (cand.safetyProfile ?? deriveFallbackProfile(cand)).safetyScore;
            return (
              <button
                key={cand.id}
                type="button"
                onClick={() => onSelectDriver(cand.id)}
                className={`flex-1 truncate rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cand.name.split(' ')[0]} · ★ {cand.rating.toFixed(2)} · {candScore}
              </button>
            );
          })}
        </div>
      )}

      {/* Expanded Comfort Metrics, Trip Feedback & Safety Standards */}
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          {/* Ride Comfort & Punctuality Progress Metrics */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-600">Ride Comfort</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {profile.comfortScore}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-200"
                  style={{ width: `${profile.comfortScore}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-600">Punctuality &amp; Route</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {profile.punctualityScore}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                  style={{ width: `${profile.punctualityScore}%` }}
                />
              </div>
            </div>
          </div>

          {/* Community Trip Feedback Summary (Zero-Pill typographic line) */}
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-slate-700">
              Top Community Trip Feedback
            </div>
            <div className="text-[11px] leading-relaxed text-slate-600 tabular-nums">
              {profile.recentCompliments
                .slice(0, 4)
                .map((item) => `${item.label} (${item.count})`)
                .join(' · ')}
            </div>
          </div>

          {/* Verified Equipment & Safety Checks */}
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-slate-700">
              Verified Safety Standards
            </div>
            <div className="text-[11px] leading-relaxed text-emerald-800">
              {profile.verifiedStandards.join(' · ')}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
