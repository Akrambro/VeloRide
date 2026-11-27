import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMAND_ZONES } from '../data/places';
import type {
  AppSnapshot,
  CommutePass,
  DemandZone,
  DriverEntity,
  EmergencyContact,
  LedgerEntry,
  RideEntity,
  SavedCard,
  SavedPlace,
  UserProfile,
  WsIncomingMessage,
} from '../types/mobility';

export function useRideSocket() {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [drivers, setDrivers] = useState<DriverEntity[]>([]);
  const [activeRide, setActiveRide] = useState<RideEntity | null>(null);
  const [queuedRideOffer, setQueuedRideOffer] = useState<RideEntity | null>(null);
  const [tripHistory, setTripHistory] = useState<RideEntity[]>([]);
  const [riderWalletCents, setRiderWalletCents] = useState<number>(0);
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>([]);
  const [commutePasses, setCommutePasses] = useState<CommutePass[]>([]);
  const [favoriteDriverIds, setFavoriteDriverIds] = useState<string[]>([]);
  const [demandZones, setDemandZones] = useState<DemandZone[]>(DEMAND_ZONES);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [surgeMultiplier, setSurgeMultiplier] = useState<number>(1.0);
  const [isConnected, setIsConnected] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authTokenRef = useRef<string | null>(null);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  const applySnapshot = useCallback((snap: Partial<AppSnapshot>) => {
    if (snap.user !== undefined) setUser(snap.user);
    if (snap.drivers) setDrivers(snap.drivers);
    if (snap.activeRide !== undefined) setActiveRide(snap.activeRide);
    if (snap.queuedRideOffer !== undefined) setQueuedRideOffer(snap.queuedRideOffer);
    if (snap.tripHistory) setTripHistory(snap.tripHistory);
    if (typeof snap.riderWalletCents === 'number') setRiderWalletCents(snap.riderWalletCents);
    if (snap.savedCards) setSavedCards(snap.savedCards);
    if (snap.savedPlaces) setSavedPlaces(snap.savedPlaces);
    if (snap.emergencyContacts) setEmergencyContacts(snap.emergencyContacts);
    if (snap.commutePasses) setCommutePasses(snap.commutePasses);
    if (snap.favoriteDriverIds) setFavoriteDriverIds(snap.favoriteDriverIds);
    if (snap.demandZones) setDemandZones(snap.demandZones);
    if (snap.ledger) setLedger(snap.ledger);
    if (typeof snap.surgeMultiplier === 'number') setSurgeMultiplier(snap.surgeMultiplier);
  }, []);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, options: RequestInit = {}): Promise<T> => {
      const headers = new Headers(options.headers);
      if (!headers.has('Content-Type') && options.body) {
        headers.set('Content-Type', 'application/json');
      }
      if (authTokenRef.current) {
        headers.set('Authorization', `Bearer ${authTokenRef.current}`);
      }
      const requestOptions: RequestInit = {
        ...options,
        headers,
        credentials: 'same-origin',
      };
      let res = await fetch(url, requestOptions);
      if (res.status === 401 && !authTokenRef.current) {
        const refresh = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
        });
        if (refresh.ok) res = await fetch(url, requestOptions);
      }
      const body = await res.text();
      let data: unknown = {};
      if (body) {
        try {
          data = JSON.parse(body);
        } catch {
          throw new Error('Server returned an invalid response.');
        }
      }
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || 'Request failed');
      }
      return data as T;
    },
    []
  );

  const connectWs = useCallback(
    (isDisposed: () => boolean) => {
      if (isDisposed()) return;
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!isDisposed()) setIsConnected(true);
      };

      ws.onmessage = (event) => {
        if (isDisposed()) return;
        try {
          const msg = JSON.parse(String(event.data)) as WsIncomingMessage;
          switch (msg.type) {
            case 'state:init':
              applySnapshot({
                ...msg.payload,
                user: authTokenRef.current ? undefined : msg.payload.user,
              });
              break;
            case 'driver:locations': {
              const updates = msg.payload.drivers;
              setDrivers((prev) =>
                prev.map((drv) => {
                  const hit = updates.find((u) => u.id === drv.id);
                  return hit
                    ? {
                        ...drv,
                        lat: hit.lat,
                        lng: hit.lng,
                        heading: hit.heading,
                        status: hit.status,
                      }
                    : drv;
                })
              );
              break;
            }
            case 'ride:updated':
              setActiveRide(msg.payload.ride);
              setQueuedRideOffer(msg.payload.queuedRideOffer ?? null);
              setTripHistory(msg.payload.tripHistory);
              setDrivers(msg.payload.drivers);
              setRiderWalletCents(msg.payload.riderWalletCents);
              if (msg.payload.commutePasses) setCommutePasses(msg.payload.commutePasses);
              if (msg.payload.favoriteDriverIds) setFavoriteDriverIds(msg.payload.favoriteDriverIds);
              setSurgeMultiplier(msg.payload.surgeMultiplier);
              break;
            case 'wallet:updated':
              setRiderWalletCents(msg.payload.riderWalletCents);
              setSavedCards(msg.payload.savedCards);
              if (msg.payload.commutePasses) setCommutePasses(msg.payload.commutePasses);
              setLedger(msg.payload.ledger);
              break;
          }
        } catch {
          // Ignore malformed server payload
        }
      };

      ws.onclose = (event) => {
        if (isDisposed()) return;
        setIsConnected(false);
        if (event.code === 1013) return;
        reconnectTimerRef.current = setTimeout(() => {
          connectWs(isDisposed);
        }, 2000);
      };

      ws.onerror = () => {
        ws.close();
      };
    },
    [applySnapshot]
  );

  useEffect(() => {
    let disposed = false;
    const isDisposed = () => disposed;
    connectWs(isDisposed);
    fetch('/api/auth/session', { credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { snapshot: AppSnapshot };
        if (!disposed) applySnapshot(data.snapshot);
      })
      .catch((error: unknown) => {
        console.error('Unable to restore the authenticated session:', error);
      });
    return () => {
      disposed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [applySnapshot, connectWs]);

  const setAuthenticatedSession = useCallback(
    (token: string | null, snapshot?: AppSnapshot) => {
      authTokenRef.current = token;
      setAuthToken(token);
      if (snapshot) applySnapshot(snapshot);
    },
    [applySnapshot]
  );

  return {
    authToken,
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
    isConnected,
    apiFetch,
    applySnapshot,
    setAuthenticatedSession,
  };
}
