import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Bookmark, MapPin, Search } from 'lucide-react';
import { PRESET_LOCATIONS } from '../data/places';
import type { PlacePoint, SavedPlace } from '../types/mobility';

interface PlaceSearchInputProps {
  label: string;
  value: PlacePoint;
  savedPlaces?: SavedPlace[];
  onSelect: (point: PlacePoint) => void;
  dotColorClass: string;
  isActivePinMode?: boolean;
  onActivatePinMode?: () => void;
}

export function PlaceSearchInput({
  label,
  value,
  savedPlaces = [],
  onSelect,
  dotColorClass,
  isActivePinMode = false,
  onActivatePinMode,
}: PlaceSearchInputProps) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState(value.label);
  const [isOpen, setIsOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value.label);
  }, [value.label]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!placesLib || !isOpen) return;
    const trimmed = query.trim();
    if (!trimmed || trimmed === value.label) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        setIsLoading(true);
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          locationBias: {
            center: { lat: 12.955, lng: 77.625 },
            radius: 25000,
          },
        });
        setSuggestions(res.suggestions ?? []);
      } catch {
        setSuggestions([]);
      } finally {
        setIsLoading(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [placesLib, query, isOpen, value.label]);

  const handleSelectPrediction = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      if (place.location) {
        const nextLabel =
          place.displayName ||
          suggestion.placePrediction.text.text ||
          place.formattedAddress ||
          'Selected location';
        onSelect({
          lat: place.location.lat(),
          lng: place.location.lng(),
          label: nextLabel,
        });
      }
    } catch {
      // Ignore failed place fetch gracefully
    } finally {
      sessionTokenRef.current = null;
      setSuggestions([]);
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 focus-within:border-blue-600 focus-within:ring-1 focus-within:ring-blue-600">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotColorClass}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium text-slate-500">{label}</div>
          <input
            type="text"
            value={query}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsOpen(true);
            }}
            placeholder={`Enter ${label.toLowerCase()}...`}
            className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
        </div>
        {onActivatePinMode && (
          <button
            type="button"
            onClick={onActivatePinMode}
            title={`Pin ${label} on map`}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              isActivePinMode
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>{isActivePinMode ? 'Tap Map' : 'Pin'}</span>
          </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {suggestions.length > 0 && (
            <div className="border-b border-slate-100 py-1">
              <div className="px-3 py-1 text-[11px] font-semibold text-slate-500">
                Search Results
              </div>
              {suggestions.map((s, idx) => (
                <button
                  key={`${s.placePrediction?.placeId ?? idx}`}
                  type="button"
                  onClick={() => handleSelectPrediction(s)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-800 hover:bg-slate-50"
                >
                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">{s.placePrediction?.text.text}</span>
                </button>
              ))}
            </div>
          )}

          {savedPlaces.length > 0 && (
            <div className="border-b border-slate-100 py-1">
              <div className="px-3 py-1 text-[11px] font-semibold text-slate-500">
                Saved Places
              </div>
              {savedPlaces.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => {
                    onSelect({ lat: sp.lat, lng: sp.lng, label: sp.label });
                    setQuery(sp.label);
                    setIsOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2 font-medium text-slate-900">
                    <Bookmark className="h-3.5 w-3.5 text-blue-600" />
                    <span>{sp.tag}</span>
                    <span className="text-slate-400">·</span>
                    <span className="truncate font-normal text-slate-700">{sp.label}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="py-1">
            <div className="px-3 py-1 text-[11px] font-semibold text-slate-500">
              {isLoading ? 'Searching...' : 'Popular Destinations'}
            </div>
            {PRESET_LOCATIONS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  onSelect(preset);
                  setQuery(preset.label);
                  setIsOpen(false);
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
              >
                <span className="font-medium text-slate-900">{preset.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
