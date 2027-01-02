import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Building,
  Calendar,
  Check,
  ChevronDown,
  Euro,
  Loader2,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { geocodeLocation } from '../api';
import type {
  FilterOption,
  FilterState,
  FiltersResponse,
  SortOption,
  StatusFilter,
} from '../types';
import { INITIAL_FILTER_STATE } from '../types';
import { CATEGORY_ORDER, getCategoryMeta } from '../utils/format';
import { CategoryIcon } from './CategoryIcon';

interface FilterBarProps {
  filters: FilterState;
  filterOptions: FiltersResponse | null;
  onChange: (next: FilterState) => void;
  onReset: () => void;
}

const SORT_OPTIONS: { value: SortOption; label: string; requiresLocation?: boolean }[] = [
  { value: 'termin_asc', label: 'Termin ↑' },
  { value: 'termin_desc', label: 'Termin ↓' },
  { value: 'distance_asc', label: 'Entfernung ↑', requiresLocation: true },
  { value: 'distance_desc', label: 'Entfernung ↓', requiresLocation: true },
  { value: 'value_asc', label: 'Wert ↑' },
  { value: 'value_desc', label: 'Wert ↓' },
  { value: 'updated_desc', label: 'Aktualisiert' },
];

const RADIUS_OPTIONS = [
  { value: '', label: 'Alle km' },
  { value: '10', label: '10 km' },
  { value: '25', label: '25 km' },
  { value: '50', label: '50 km' },
  { value: '100', label: '100 km' },
];

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'active', label: 'Aktiv' },
  { value: 'cancelled', label: 'Aufgehoben' },
  { value: 'all', label: 'Alle' },
];

export function FilterBar({
  filters,
  filterOptions,
  onChange,
  onReset,
}: FilterBarProps) {
  const [courtOpen, setCourtOpen] = useState(false);
  const [courtQuery, setCourtQuery] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [locationInput, setLocationInput] = useState('');
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);
  const courtDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!filters.refLocation) {
      setGeocodeError(null);
    }
  }, [filters.refLocation]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        courtDropdownRef.current &&
        !courtDropdownRef.current.contains(event.target as Node)
      ) {
        setCourtOpen(false);
      }
    }
    if (courtOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      return () =>
        document.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [courtOpen]);

  const amtsgerichte: FilterOption[] = useMemo(() => {
    const list = filterOptions?.amtsgerichte ?? [];
    const needle = courtQuery.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((ag) => ag.name.toLowerCase().includes(needle));
  }, [filterOptions?.amtsgerichte, courtQuery]);

  const categories = useMemo(() => {
    const byKey = new Map(
      (filterOptions?.kategorien ?? []).map((c) => [c.key, c]),
    );
    return CATEGORY_ORDER.map((key) => {
      const apiCat = byKey.get(key);
      const meta = getCategoryMeta(key);
      return {
        key,
        label: apiCat?.label || meta.label,
        count: apiCat?.count ?? null,
        meta,
      };
    });
  }, [filterOptions?.kategorien]);

  const hasActiveFilters =
    filters.q !== INITIAL_FILTER_STATE.q ||
    filters.amtsgerichte.length > 0 ||
    filters.kategorien.length > 0 ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.minValue !== '' ||
    filters.maxValue !== '' ||
    filters.status !== INITIAL_FILTER_STATE.status ||
    filters.refLocation !== null ||
    filters.maxKm !== '' ||
    filters.newToday;

  const advancedCount =
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0) +
    (filters.minValue ? 1 : 0) +
    (filters.maxValue ? 1 : 0);

  async function handleLocationSubmit(event: React.FormEvent) {
    event.preventDefault();
    const query = locationInput.trim();
    if (query.length < 2) {
      setGeocodeError('Bitte mindestens 2 Zeichen eingeben.');
      return;
    }
    setGeocoding(true);
    setGeocodeError(null);
    try {
      const loc = await geocodeLocation(query);
      const trimmedQ = filters.q.trim();
      const shouldClearQ =
        trimmedQ.length > 0 &&
        (/^\d{5}$/.test(trimmedQ) ||
          trimmedQ.toLowerCase() === query.toLowerCase());
      onChange({
        ...filters,
        q: shouldClearQ ? '' : filters.q,
        refLocation: {
          query: loc.query,
          label: loc.label,
          lat: loc.lat,
          lon: loc.lon,
        },
        sort: 'distance_asc',
      });
    } catch (err: unknown) {
      setGeocodeError(
        err instanceof Error ? err.message : 'Standort nicht gefunden.',
      );
    } finally {
      setGeocoding(false);
    }
  }

  function handleClearLocation() {
    setLocationInput('');
    setGeocodeError(null);
    const nextSort =
      filters.sort === 'distance_asc' || filters.sort === 'distance_desc'
        ? 'termin_asc'
        : filters.sort;
    onChange({
      ...filters,
      refLocation: null,
      maxKm: '',
      sort: nextSort,
    });
  }

  function toggleCourt(name: string) {
    const exists = filters.amtsgerichte.includes(name);
    const next = exists
      ? filters.amtsgerichte.filter((c) => c !== name)
      : [...filters.amtsgerichte, name];
    onChange({ ...filters, amtsgerichte: next });
  }

  function toggleCategory(key: string) {
    const exists = filters.kategorien.includes(key);
    const next = exists
      ? filters.kategorien.filter((c) => c !== key)
      : [...filters.kategorien, key];
    onChange({ ...filters, kategorien: next });
  }

  return (
    <section
      className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 z-20"
      aria-label="Filterleiste"
    >
      {/* Row 1: Primary controls */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Search input */}
        <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Freitext: Aktenzeichen, Objekt, Ort…"
            aria-label="Freitextsuche"
            className="w-full h-9 pl-9 pr-8 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition"
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, q: '' })}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
              aria-label="Suche leeren"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Amtsgericht searchable multi-select */}
        <div className="relative" ref={courtDropdownRef}>
          <button
            type="button"
            onClick={() => setCourtOpen((prev) => !prev)}
            aria-expanded={courtOpen}
            aria-haspopup="listbox"
            className={`h-9 px-3 rounded-lg border text-sm font-medium inline-flex items-center gap-1.5 transition ${
              filters.amtsgerichte.length > 0
                ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Building className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {filters.amtsgerichte.length === 0
                ? 'Amtsgericht'
                : filters.amtsgerichte.length === 1
                  ? filters.amtsgerichte[0]
                  : `${filters.amtsgerichte.length} Gerichte`}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                courtOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {courtOpen && (
            <div className="absolute left-0 mt-1.5 w-72 bg-white rounded-xl border border-slate-200 shadow-xl z-50 overflow-hidden">
              <div className="p-2 border-b border-slate-100 bg-slate-50/70">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={courtQuery}
                    onChange={(e) => setCourtQuery(e.target.value)}
                    placeholder="Amtsgericht suchen…"
                    autoFocus
                    className="w-full h-8 pl-8 pr-3 rounded-md border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                {filters.amtsgerichte.length > 0 && (
                  <div className="mt-1.5 flex items-center justify-between text-[11px] px-1">
                    <span className="text-indigo-700 font-medium">
                      {filters.amtsgerichte.length} ausgewählt
                    </span>
                    <button
                      type="button"
                      onClick={() => onChange({ ...filters, amtsgerichte: [] })}
                      className="text-slate-500 hover:text-slate-900 underline"
                    >
                      Alle löschen
                    </button>
                  </div>
                )}
              </div>

              <div
                className="max-h-60 overflow-y-auto zvg-scroll p-1"
                role="listbox"
                aria-multiselectable="true"
              >
                {amtsgerichte.length === 0 ? (
                  <p className="px-3 py-4 text-xs text-slate-500 text-center">
                    Kein Amtsgericht gefunden
                  </p>
                ) : (
                  amtsgerichte.map((ag) => {
                    const selected = filters.amtsgerichte.includes(ag.name);
                    return (
                      <button
                        key={ag.name}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => toggleCourt(ag.name)}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition ${
                          selected
                            ? 'bg-indigo-50 text-indigo-900 font-medium'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              selected
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {selected && <Check className="w-3 h-3" />}
                          </span>
                          <span className="truncate">{ag.name}</span>
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {ag.count}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Status segmented toggle */}
        <div
          className="inline-flex items-center h-9 bg-slate-100 p-0.5 rounded-lg border border-slate-200"
          role="group"
          aria-label="Status filtern"
        >
          {STATUS_OPTIONS.map((opt) => {
            const active = filters.status === opt.value;
            const count = filterOptions?.status_counts?.[opt.value];
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChange({ ...filters, status: opt.value })}
                className={`h-full px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{opt.label}</span>
                {typeof count === 'number' && (
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Advanced filters toggle (Date & Value) */}
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          aria-expanded={showAdvanced}
          className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition ${
            showAdvanced || advancedCount > 0
              ? 'bg-slate-900 border-slate-900 text-white'
              : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Termin &amp; Wert</span>
          {advancedCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-bold leading-none tabular-nums">
              {advancedCount}
            </span>
          )}
        </button>

        {/* Sort selector */}
        <div className="relative flex items-center ml-auto">
          <ArrowUpDown
            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none"
            aria-hidden="true"
          />
          <select
            value={filters.sort}
            onChange={(e) =>
              onChange({ ...filters, sort: e.target.value as SortOption })
            }
            aria-label="Sortierung"
            className="h-9 pl-8 pr-7 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-slate-300 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 cursor-pointer appearance-none"
          >
            {SORT_OPTIONS.map((opt) => (
              <option
                key={opt.value}
                value={opt.value}
                disabled={Boolean(opt.requiresLocation && !filters.refLocation)}
              >
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {/* Reset button */}
        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setLocationInput('');
              setGeocodeError(null);
              onReset();
            }}
            className="h-9 px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 inline-flex items-center gap-1 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Zurücksetzen</span>
          </button>
        )}
      </div>

      {/* Location / Proximity bar */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <form
          onSubmit={(e) => void handleLocationSubmit(e)}
          className="flex items-center gap-1.5 flex-1 min-w-[240px] max-w-md"
        >
          <div className="relative flex-1">
            <MapPin
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              placeholder="Standort / PLZ (nach Entfernung sortieren)…"
              aria-label="Standort oder PLZ für Entfernungssortierung"
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition"
            />
          </div>
          <button
            type="submit"
            disabled={geocoding}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-60 inline-flex items-center gap-1 transition shrink-0"
          >
            {geocoding ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Sortieren</span>
          </button>
        </form>

        {filters.refLocation && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1 rounded-lg bg-indigo-50 border border-indigo-200 text-xs font-medium text-indigo-800 max-w-[260px]">
              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{filters.refLocation.label}</span>
              <button
                type="button"
                onClick={handleClearLocation}
                className="p-1 rounded hover:bg-indigo-100 text-indigo-600 hover:text-indigo-900"
                aria-label="Standort entfernen"
                title="Standort entfernen"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </span>

            <select
              value={filters.maxKm}
              onChange={(e) => onChange({ ...filters, maxKm: e.target.value })}
              aria-label="Umkreis filtern"
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-indigo-500 cursor-pointer"
            >
              {RADIUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {geocodeError && (
          <span className="text-xs text-red-600 font-medium" role="alert">
            {geocodeError}
          </span>
        )}
      </div>

      {/* Collapsible Date & Verkehrswert filters */}
      {showAdvanced && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <div>
              <label
                htmlFor="filter-date-from"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5"
              >
                Termin ab
              </label>
              <input
                id="filter-date-from"
                type="date"
                value={filters.dateFrom}
                onChange={(e) =>
                  onChange({ ...filters, dateFrom: e.target.value })
                }
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
              />
            </div>
            <span className="text-slate-400 text-xs pt-4">–</span>
            <div>
              <label
                htmlFor="filter-date-to"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5"
              >
                Termin bis
              </label>
              <input
                id="filter-date-to"
                type="date"
                value={filters.dateTo}
                onChange={(e) =>
                  onChange({ ...filters, dateTo: e.target.value })
                }
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:border-l sm:border-slate-200 sm:pl-3">
            <Euro className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <div>
              <label
                htmlFor="filter-min-val"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5"
              >
                Verkehrswert min. (€)
              </label>
              <input
                id="filter-min-val"
                type="number"
                min={0}
                step={10000}
                placeholder="z. B. 50000"
                value={filters.minValue}
                onChange={(e) =>
                  onChange({ ...filters, minValue: e.target.value })
                }
                className="h-8 w-32 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500 tabular-nums"
              />
            </div>
            <span className="text-slate-400 text-xs pt-4">–</span>
            <div>
              <label
                htmlFor="filter-max-val"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5"
              >
                Verkehrswert max. (€)
              </label>
              <input
                id="filter-max-val"
                type="number"
                min={0}
                step={10000}
                placeholder="z. B. 500000"
                value={filters.maxValue}
                onChange={(e) =>
                  onChange({ ...filters, maxValue: e.target.value })
                }
                className="h-8 w-32 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500 tabular-nums"
              />
            </div>
          </div>
        </div>
      )}

      {/* Row 2: Category chips */}
      <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {categories.map(({ key, label, count, meta }) => {
          const active = filters.kategorien.includes(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => toggleCategory(key)}
              aria-pressed={active}
              className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                active
                  ? `${meta.chipActiveClass} shadow-sm`
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <CategoryIcon category={key} className="w-3.5 h-3.5" />
              <span>{label}</span>
              {typeof count === 'number' && (
                <span
                  className={`text-[10px] tabular-nums ${
                    active ? 'text-white/80' : 'text-slate-400'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
