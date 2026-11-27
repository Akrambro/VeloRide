import { useCallback, useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Car, Clock, Compass, User, Wallet } from 'lucide-react';
import { AccountView } from './components/AccountView';
import { DriveView } from './components/DriveView';
import { LiveTrackView } from './components/LiveTrackView';
import { RideView } from './components/RideView';
import { TripsView } from './components/TripsView';
import { WalletView } from './components/WalletView';
import { useRideSocket } from './hooks/useRideSocket';
import type { PlacePoint } from './types/mobility';

type AppTab = 'ride' | 'drive' | 'trips' | 'wallet' | 'account';

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'ride', label: 'Ride' },
  { id: 'drive', label: 'Drive' },
  { id: 'trips', label: 'Trips' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'account', label: 'Account' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('ride');
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  );
  const [stripeConfigured, setStripeConfigured] = useState<boolean>(false);
  const [configLoaded, setConfigLoaded] = useState<boolean>(
    Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)
  );
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(false);
  const [rebookRoute, setRebookRoute] = useState<{
    pickup: PlacePoint;
    dropoff: PlacePoint;
  } | null>(null);

  const [trackToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('track');
  });

  const {
    user,
    drivers,
    activeRide,
    queuedRideOffer,
    tripHistory,
    riderWalletCents,
    savedCards,
    savedPlaces,
    emergencyContacts,
    commutePasses,
    favoriteDriverIds,
    demandZones,
    ledger,
    surgeMultiplier,
    apiFetch,
    applySnapshot,
    bootstrapSession,
    setAuthenticatedSession,
  } = useRideSocket();

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    let active = true;
    const safetyTimer = setTimeout(() => {
      if (active) setConfigLoaded(true);
    }, 1200);

    fetch('/api/config')
      .then((res) => res.json())
      .then((data: { mapsApiKey?: string; stripeConfigured?: boolean }) => {
        if (!active) return;
        if (data.mapsApiKey) setMapsApiKey(data.mapsApiKey);
        if (typeof data.stripeConfigured === 'boolean') {
          setStripeConfigured(data.stripeConfigured);
        }
      })
      .catch(() => {
        // Fallback to Vite env if server config unavailable
      })
      .finally(() => {
        clearTimeout(safetyTimer);
        if (active) setConfigLoaded(true);
      });

    return () => {
      active = false;
      clearTimeout(safetyTimer);
    };
  }, []);

  const handleQuotaExceeded = useCallback(() => {
    setQuotaExceeded(true);
  }, []);

  const handleOpenWallet = useCallback(() => {
    setActiveTab('wallet');
  }, []);

  const handleOpenTrips = useCallback(() => {
    setActiveTab('trips');
  }, []);

  const handleOpenRide = useCallback(() => {
    setActiveTab('ride');
  }, []);

  const handleRebookRoute = useCallback(
    (route: { pickup: PlacePoint; dropoff: PlacePoint }) => {
      setRebookRoute(route);
      setActiveTab('ride');
    },
    []
  );

  const renderMobileIcon = (tab: AppTab) => {
    const cls = 'h-4 w-4 shrink-0';
    if (tab === 'ride') return <Car className={cls} />;
    if (tab === 'drive') return <Compass className={cls} />;
    if (tab === 'trips') return <Clock className={cls} />;
    if (tab === 'wallet') return <Wallet className={cls} />;
    return <User className={cls} />;
  };

  const shell = (
    <div className="min-h-screen w-full overflow-x-clip bg-slate-50 text-slate-900">
      {quotaExceeded && (
        <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900 shadow-sm md:text-sm print:hidden">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Navigation Bar (Desktop/Tablet) + Clean Mobile Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-4 px-4 py-3 sm:px-6 md:gap-8 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('ride')}
            className="shrink-0 whitespace-nowrap font-display text-lg font-bold tracking-tight text-slate-900"
          >
            VeloRide
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 lg:gap-8 text-sm font-medium"
          >
            {NAV_ITEMS.map((nav) => {
              const active = activeTab === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setActiveTab(nav.id)}
                  className={`shrink-0 whitespace-nowrap border-b-2 py-1 transition-colors ${
                    active
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {nav.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            {activeTab === 'account' ? (
              <button
                type="button"
                onClick={() => setActiveTab('ride')}
                className="shrink-0 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:px-4"
              >
                Book a Ride
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('account')}
                className="shrink-0 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 sm:px-4"
              >
                {user
                  ? `${user.name.split(' ')[0]} · ${user.role === 'driver' ? 'Captain' : 'Rider'}`
                  : 'Sign In'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] px-4 py-4 pb-24 sm:px-6 sm:py-6 md:pb-8 lg:px-8">
        {activeTab === 'ride' && (
          <RideView
            mapsApiKey={mapsApiKey}
            drivers={drivers}
            activeRide={activeRide}
            riderWalletCents={riderWalletCents}
            savedCards={savedCards}
            savedPlaces={savedPlaces}
            commutePasses={commutePasses}
            favoriteDriverIds={favoriteDriverIds}
            demandZones={demandZones}
            surgeMultiplier={surgeMultiplier}
            initialRoute={rebookRoute}
            apiFetch={apiFetch}
            applySnapshot={applySnapshot}
            onQuotaExceeded={handleQuotaExceeded}
            onOpenWallet={handleOpenWallet}
            onOpenTrips={handleOpenTrips}
          />
        )}

        {activeTab === 'drive' && (
          <DriveView
            mapsApiKey={mapsApiKey}
            user={user}
            drivers={drivers}
            activeRide={activeRide}
            queuedRideOffer={queuedRideOffer}
            demandZones={demandZones}
            surgeMultiplier={surgeMultiplier}
            apiFetch={apiFetch}
            applySnapshot={applySnapshot}
          />
        )}

        {activeTab === 'trips' && (
          <TripsView
            tripHistory={tripHistory}
            activeRide={activeRide}
            apiFetch={apiFetch}
            applySnapshot={applySnapshot}
            onRebookRoute={handleRebookRoute}
            onOpenRide={handleOpenRide}
          />
        )}

        {activeTab === 'wallet' && (
          <WalletView
            riderWalletCents={riderWalletCents}
            savedCards={savedCards}
            commutePasses={commutePasses}
            ledger={ledger}
            stripeConfigured={stripeConfigured}
            apiFetch={apiFetch}
            applySnapshot={applySnapshot}
          />
        )}

        {activeTab === 'account' && (
          <AccountView
            user={user}
            drivers={drivers}
            favoriteDriverIds={favoriteDriverIds}
            savedPlaces={savedPlaces}
            emergencyContacts={emergencyContacts}
            apiFetch={apiFetch}
            applySnapshot={applySnapshot}
            bootstrapSession={bootstrapSession}
            setAuthenticatedSession={setAuthenticatedSession}
          />
        )}
      </main>

      {/* Mobile Thumb Navigation Bar (< 768px) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-sm md:hidden print:hidden"
      >
        {NAV_ITEMS.map((nav) => {
          const active = activeTab === nav.id;
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => setActiveTab(nav.id)}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                active ? 'text-blue-600' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {renderMobileIcon(nav.id)}
              <span>{nav.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );

  if (!configLoaded) {
    return (
      <div className="min-h-screen w-full bg-slate-50 text-slate-900">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              VeloRide
            </span>
          </div>
        </header>
      </div>
    );
  }

  const activeView = trackToken ? (
    <LiveTrackView token={trackToken} mapsApiKey={mapsApiKey} />
  ) : (
    shell
  );

  return mapsApiKey ? (
    <APIProvider
      apiKey={mapsApiKey}
      libraries={['places', 'routes', 'marker']}
      language="en"
      region="IN"
    >
      {activeView}
    </APIProvider>
  ) : (
    activeView
  );
}
