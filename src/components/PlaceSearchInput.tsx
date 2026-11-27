import { useEffect, useMemo, useRef, useState } from 'react';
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
  const [query, setQuery] = useState(value.label);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const suggestions = useMemo(() => {
    const places: PlacePoint[] = [
      ...savedPlaces.map(({ label: placeLabel, lat, lng }) => ({
        label: placeLabel,
        lat,
        lng,
      })),
      ...PRESET_LOCATIONS,
    ];
    const uniquePlaces = places.filter(
      (place, index) => places.findIndex((candidate) => candidate.label === place.label) === index
    );
    const trimmedQuery = query.trim().toLocaleLowerCase();
    return uniquePlaces
      .filter((place) => !trimmedQuery || place.label.toLocaleLowerCase().includes(trimmedQuery))
      .slice(0, 8);
  }, [query, savedPlaces]);

  useEffect(() => {
    setQuery(value.label);
  }, [value.label]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const selectPlace = (place: PlacePoint) => {
    onSelect(place);
    setQuery(place.label);
    setIsOpen(false);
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
            onChange={(event) => {
              setQuery(event.target.value);
              setIsOpen(true);
            }}
            placeholder={`Search ${label.toLowerCase()} or pin on map`}
            aria-label={label}
            aria-expanded={isOpen}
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
          <div className="py-1">
            <div className="px-3 py-1 text-[11px] font-semibold text-slate-500">
              {query.trim() ? 'Matching places' : 'Saved and popular places'}
            </div>
            {suggestions.map((place, index) => {
              const saved = savedPlaces.some((savedPlace) => savedPlace.label === place.label);
              return (
                <button
                  key={`${place.label}-${index}`}
                  type="button"
                  onClick={() => selectPlace(place)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-800 hover:bg-slate-50"
                >
                  {saved ? (
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  ) : (
                    <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate">{place.label}</span>
                </button>
              );
            })}
            {suggestions.length === 0 && (
              <p className="px-3 py-2 text-xs text-slate-500">
                No saved or popular places match. Use “Pin” to choose a location on the map.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
