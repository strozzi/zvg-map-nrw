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
  Sparkles,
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
import type { ResetBehavior } from '../utils/settings';
import { CategoryIcon } from './CategoryIcon';

interface FilterBarProps {
  filters: FilterState;
  filterOptions: FiltersResponse | null;
  newTodayCount: number;
  activeTotal: number;
  hasCustomDefaults: boolean;
  resetBehavior: ResetBehavior;
  onChange: (next: FilterState) => void;
  onReset: () => void;
  onShowAll: () => void;
}

const SORT_OPTIONS: { value: SortOption; label: string; requiresLocation?: boolean }[] = [
  { value: 'termin_asc', label: 'Nächster Termin' },
  { value: 'termin_desc', label: 'Spätester Termin' },
  { value: 'distance_asc', label: 'Nächste Entfernung', requiresLocation: true },
  { value: 'distance_desc', label: 'Weiteste Entfernung', requiresLocation: true },
  { value: 'value_asc', label: 'Günstigste zuerst' },
  { value: 'value_desc', label: 'Teuerste zuerst' },
  { value: 'updated_desc', label: 'Neueste zuerst' },
];

const BUDGET_SELECT_OPTIONS = [
  { value: '', label: 'Budget: Egal' },
  { value: '150000', label: 'Bis 150.000 €' },
  { value: '250000', label: 'Bis 250.000 €' },
  { value: '400000', label: 'Bis 400.000 €' },
  { value: '600000', label: 'Bis 600.000 €' },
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
  newTodayCount,
  activeTotal,
  hasCustomDefaults,
  resetBehavior,
  onChange,
  onReset,
  onShowAll,
}: FilterBarProps) {
  const [courtOpen, setCourtOpen] = useState(false);
  const [courtQuery, setCourtQuery] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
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
    filters.amtsgerichte.length +
    (filters.status !== INITIAL_FILTER_STATE.status ? 1 : 0) +
    (filters.refLocation ? 1 : 0) +
    (filters.maxKm ? 1 : 0) +
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0) +
    (filters.minValue ? 1 : 0);

  const mobileFilterCount =
    filters.amtsgerichte.length +
    (filters.status !== INITIAL_FILTER_STATE.status ? 1 : 0) +
    (filters.refLocation ? 1 : 0) +
    (filters.maxKm ? 1 : 0) +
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
      className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 py-2 sm:py-2.5 z-20"
      aria-label="Filterleiste"
    >
      {/* Row 1: Primary controls (single compact row on mobile, full toolbar on md+) */}
      <div className="flex flex-nowrap md:flex-wrap items-center gap-1.5 sm:gap-2">
        {/* Search input */}
        <div className="relative flex-1 min-w-0 md:min-w-[200px] md:max-w-xs">
          <Search
            className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Ort oder PLZ suchen…"
            aria-label="Freitextsuche"
            className="w-full h-9 pl-8 sm:pl-9 pr-7 sm:pr-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition"
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, q: '' })}
              className="absolute right-1.5 sm:right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1"
              aria-label="Suche leeren"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Mobile-only collapsible secondary filters button */}
        <button
          type="button"
          onClick={() => setMobileFiltersOpen((prev) => !prev)}
          aria-expanded={mobileFiltersOpen}
          aria-label="Weitere Filter öffnen oder schließen"
          className={`md:hidden h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition ${
            mobileFiltersOpen || mobileFilterCount > 0
              ? 'bg-slate-900 dark:bg-indigo-600 border-slate-900 dark:border-indigo-600 text-white'
              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Filter</span>
          {mobileFilterCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-bold leading-none tabular-nums">
              {mobileFilterCount}
            </span>
          )}
        </button>

        {/* Desktop: Quick Budget bis selector */}
        <div className="relative hidden md:flex items-center shrink-0">
          <Euro
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 pointer-events-none"
            aria-hidden="true"
          />
          <select
            value={
              BUDGET_SELECT_OPTIONS.some((o) => o.value === filters.maxValue)
                ? filters.maxValue
                : filters.maxValue
            }
            onChange={(e) => onChange({ ...filters, maxValue: e.target.value })}
            aria-label="Maximales Budget"
            className={`h-9 pl-7 pr-7 rounded-lg border text-xs font-medium focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 cursor-pointer appearance-none transition ${
              filters.maxValue
                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
            }`}
          >
            {BUDGET_SELECT_OPTIONS.map((opt) => (
              <option key={opt.value || 'any'} value={opt.value}>
                {opt.label}
              </option>
            ))}
            {filters.maxValue &&
              !BUDGET_SELECT_OPTIONS.some((o) => o.value === filters.maxValue) && (
                <option value={filters.maxValue}>
                  Bis {Number(filters.maxValue).toLocaleString('de-DE')} €
                </option>
              )}
          </select>
          <ChevronDown
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute right-2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {/* Desktop: Mehr Filter toggle (moves Amtsgericht, Status, Standort, Termin & Min-Wert out of Row 1) */}
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          aria-expanded={showAdvanced}
          className={`hidden md:inline-flex h-9 px-3 rounded-lg border text-xs font-medium items-center gap-1.5 transition ${
            showAdvanced || advancedCount > 0
              ? 'bg-slate-900 dark:bg-indigo-600 border-slate-900 dark:border-indigo-600 text-white'
              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Mehr Filter</span>
          {advancedCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-bold leading-none tabular-nums">
              {advancedCount}
            </span>
          )}
        </button>

        {/* Sort selector */}
        <div className="relative flex items-center shrink-0 md:ml-auto">
          <ArrowUpDown
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2 sm:left-2.5 pointer-events-none"
            aria-hidden="true"
          />
          <select
            value={filters.sort}
            onChange={(e) =>
              onChange({ ...filters, sort: e.target.value as SortOption })
            }
            aria-label="Sortierung"
            className="h-9 max-w-[116px] sm:max-w-none pl-7 sm:pl-8 pr-6 sm:pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 cursor-pointer appearance-none truncate"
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
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute right-1.5 sm:right-2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {/* Desktop 1-click "Alle zeigen" bypass when user defaults are active */}
        {hasCustomDefaults && resetBehavior === 'defaults' && hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setLocationInput('');
              setGeocodeError(null);
              onShowAll();
            }}
            title="Temporär alle Auktionen ohne Filter anzeigen"
            className="hidden sm:inline-flex h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 items-center gap-1 shrink-0 transition"
          >
            <span>Alle zeigen</span>
          </button>
        )}

        {/* Reset button (icon-only on mobile, text on sm+) */}
        {(hasActiveFilters || (hasCustomDefaults && resetBehavior === 'defaults')) && (
          <button
            type="button"
            onClick={() => {
              setLocationInput('');
              setGeocodeError(null);
              onReset();
            }}
            aria-label={
              hasCustomDefaults && resetBehavior === 'defaults'
                ? 'Auf meine Standard-Filter zurücksetzen'
                : 'Alle Filter zurücksetzen'
            }
            title={
              hasCustomDefaults && resetBehavior === 'defaults'
                ? 'Meine Defaults wiederherstellen'
                : 'Alle Filter zurücksetzen'
            }
            className="h-9 w-9 sm:w-auto sm:px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center gap-1 shrink-0 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {hasCustomDefaults && resetBehavior === 'defaults'
                ? 'Meine Defaults'
                : 'Zurücksetzen'}
            </span>
          </button>
        )}
      </div>

      {/* Mobile active-filter context pills when secondary panel is collapsed */}
      {!mobileFiltersOpen && mobileFilterCount > 0 && (
        <div className="md:hidden mt-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {filters.refLocation && (
            <button
              type="button"
              onClick={handleClearLocation}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[11px] font-medium text-indigo-800 dark:text-indigo-200"
            >
              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[140px] truncate">
                {filters.refLocation.label}
                {filters.maxKm ? ` · ${filters.maxKm} km` : ''}
              </span>
              <X className="w-3 h-3 shrink-0" aria-hidden="true" />
            </button>
          )}
          {filters.status !== INITIAL_FILTER_STATE.status && (
            <button
              type="button"
              onClick={() =>
                onChange({ ...filters, status: INITIAL_FILTER_STATE.status })
              }
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              <span>
                Status:{' '}
                {STATUS_OPTIONS.find((s) => s.value === filters.status)?.label}
              </span>
              <X className="w-3 h-3 shrink-0" aria-hidden="true" />
            </button>
          )}
          {filters.amtsgerichte.length > 0 && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, amtsgerichte: [] })}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[11px] font-medium text-indigo-800 dark:text-indigo-200"
            >
              <Building className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>
                {filters.amtsgerichte.length === 1
                  ? filters.amtsgerichte[0]
                  : `${filters.amtsgerichte.length} Gerichte`}
              </span>
              <X className="w-3 h-3 shrink-0" aria-hidden="true" />
            </button>
          )}
          {advancedCount > 0 && (
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Termin/Wert ({advancedCount})</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile collapsible secondary filter panel */}
      {mobileFiltersOpen && (
        <div className="md:hidden mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-3 max-h-[65vh] overflow-y-auto zvg-scroll">
          {/* Standort / PLZ */}
          <div className="space-y-1.5">
            <label
              htmlFor="mobile-location-input"
              className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              Standort &amp; Umkreis
            </label>
            <form
              onSubmit={(e) => void handleLocationSubmit(e)}
              className="flex items-center gap-1.5"
            >
              <div className="relative flex-1 min-w-0">
                <MapPin
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="mobile-location-input"
                  type="text"
                  value={locationInput}
                  onChange={(e) => setLocationInput(e.target.value)}
                  placeholder="z. B. 40213 oder Dortmund…"
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={geocoding}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-60 inline-flex items-center gap-1 shrink-0"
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
                <span className="inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs font-medium text-indigo-800 dark:text-indigo-200 max-w-full">
                  <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{filters.refLocation.label}</span>
                  <button
                    type="button"
                    onClick={handleClearLocation}
                    className="p-1 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900 text-indigo-600 dark:text-indigo-300"
                    aria-label="Standort entfernen"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </span>
                <select
                  value={filters.maxKm}
                  onChange={(e) => onChange({ ...filters, maxKm: e.target.value })}
                  aria-label="Umkreis filtern"
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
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
              <p className="text-xs text-red-600 dark:text-red-400 font-medium" role="alert">
                {geocodeError}
              </p>
            )}
          </div>

          {/* Status full-width segmented control */}
          <div className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Status
            </span>
            <div
              className="grid grid-cols-3 h-9 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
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
                    className={`h-full px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1 transition whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {typeof count === 'number' && (
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Searchable Amtsgericht checklist */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Amtsgericht
                {filters.amtsgerichte.length > 0
                  ? ` (${filters.amtsgerichte.length})`
                  : ''}
              </span>
              {filters.amtsgerichte.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange({ ...filters, amtsgerichte: [] })}
                  className="text-[11px] text-indigo-700 dark:text-indigo-400 font-medium underline"
                >
                  Auswahl löschen
                </button>
              )}
            </div>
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
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
              />
            </div>
            <div
              className="max-h-44 overflow-y-auto zvg-scroll rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 p-1"
              role="listbox"
              aria-multiselectable="true"
            >
              {amtsgerichte.length === 0 ? (
                <p className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400 text-center">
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
                      className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition ${
                        selected
                          ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 font-medium'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            selected
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                        <span className="truncate">{ag.name}</span>
                      </span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                        {ag.count}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 2-col Termin ab / bis */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="mobile-filter-date-from"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Termin ab
              </label>
              <input
                id="mobile-filter-date-from"
                type="date"
                value={filters.dateFrom}
                onChange={(e) =>
                  onChange({ ...filters, dateFrom: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
              />
            </div>
            <div>
              <label
                htmlFor="mobile-filter-date-to"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Termin bis
              </label>
              <input
                id="mobile-filter-date-to"
                type="date"
                value={filters.dateTo}
                onChange={(e) =>
                  onChange({ ...filters, dateTo: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
              />
            </div>
          </div>

          {/* 2-col Budget min / max */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="mobile-filter-min-val"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Preis ab (€)
              </label>
              <input
                id="mobile-filter-min-val"
                type="number"
                min={0}
                step={10000}
                placeholder="z. B. 50000"
                value={filters.minValue}
                onChange={(e) =>
                  onChange({ ...filters, minValue: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 tabular-nums"
              />
            </div>
            <div>
              <label
                htmlFor="mobile-filter-max-val"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Max. Budget (€)
              </label>
              <input
                id="mobile-filter-max-val"
                type="number"
                min={0}
                step={10000}
                placeholder="z. B. 500000"
                value={filters.maxValue}
                onChange={(e) =>
                  onChange({ ...filters, maxValue: e.target.value })
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 tabular-nums"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              {(hasActiveFilters ||
                (hasCustomDefaults && resetBehavior === 'defaults')) && (
                <button
                  type="button"
                  onClick={() => {
                    setLocationInput('');
                    setGeocodeError(null);
                    onReset();
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {hasCustomDefaults && resetBehavior === 'defaults'
                      ? 'Defaults'
                      : 'Zurücksetzen'}
                  </span>
                </button>
              )}
              {hasCustomDefaults &&
                resetBehavior === 'defaults' &&
                hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setLocationInput('');
                      setGeocodeError(null);
                      onShowAll();
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300"
                  >
                    Alle zeigen
                  </button>
                )}
            </div>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="h-9 px-4 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-indigo-700 transition"
            >
              Fertig ({activeTotal})
            </button>
          </div>
        </div>
      )}

      {/* Desktop: Active location pill when panel is collapsed */}
      {!showAdvanced && filters.refLocation && (
        <div className="hidden md:flex mt-2 items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs font-medium text-indigo-800 dark:text-indigo-200">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[240px]">
              {filters.refLocation.label}
              {filters.maxKm ? ` · ${filters.maxKm} km` : ''}
            </span>
            <button
              type="button"
              onClick={handleClearLocation}
              className="p-0.5 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900"
              aria-label="Standort entfernen"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </span>
        </div>
      )}

      {/* Desktop: Collapsible "Mehr Filter" panel (Standort, Amtsgericht, Status, Termin & Wert) */}
      {showAdvanced && (
        <div className="hidden md:flex mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Standort / Umkreis */}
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
                  placeholder="Standort / PLZ (Entfernung)…"
                  aria-label="Standort oder PLZ für Entfernungssortierung"
                  className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 transition"
                />
              </div>
              <button
                type="submit"
                disabled={geocoding}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-60 inline-flex items-center gap-1 transition shrink-0"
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
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs font-medium text-indigo-800 dark:text-indigo-200 max-w-[220px]">
                  <span className="truncate">{filters.refLocation.label}</span>
                  <button
                    type="button"
                    onClick={handleClearLocation}
                    className="p-1 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900"
                    aria-label="Standort entfernen"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </span>
                <select
                  value={filters.maxKm}
                  onChange={(e) => onChange({ ...filters, maxKm: e.target.value })}
                  aria-label="Umkreis filtern"
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {RADIUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Amtsgericht multi-select */}
            <div className="relative" ref={courtDropdownRef}>
              <button
                type="button"
                onClick={() => setCourtOpen((prev) => !prev)}
                aria-expanded={courtOpen}
                aria-haspopup="listbox"
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition ${
                  filters.amtsgerichte.length > 0
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                }`}
              >
                <Building className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
                <div className="absolute left-0 mt-1.5 w-72 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl z-50 overflow-hidden">
                  <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70">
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
                        className="w-full h-8 pl-8 pr-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="max-h-56 overflow-y-auto zvg-scroll p-1" role="listbox" aria-multiselectable="true">
                    {amtsgerichte.length === 0 ? (
                      <p className="px-3 py-3 text-xs text-slate-500 text-center">Kein Amtsgericht gefunden</p>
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
                                ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-900 dark:text-indigo-200 font-medium'
                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'bg-indigo-600 border-indigo-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                                }`}
                              >
                                {selected && <Check className="w-3 h-3" />}
                              </span>
                              <span className="truncate">{ag.name}</span>
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{ag.count}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Status toggle */}
            <div
              className="inline-flex items-center h-8 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
              role="group"
              aria-label="Status filtern"
            >
              {STATUS_OPTIONS.map((opt) => {
                const active = filters.status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChange({ ...filters, status: opt.value })}
                    className={`h-full px-2.5 rounded-md text-xs font-medium transition whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {geocodeError && (
              <span className="text-xs text-red-600 dark:text-red-400 font-medium" role="alert">
                {geocodeError}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <div>
              <label
                htmlFor="filter-date-from"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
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
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
              />
            </div>
            <span className="text-slate-400 text-xs pt-4">–</span>
            <div>
              <label
                htmlFor="filter-date-to"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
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
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:border-l sm:border-slate-200 sm:dark:border-slate-700 sm:pl-3">
            <Euro className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <div>
              <label
                htmlFor="filter-min-val"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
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
                className="h-8 w-32 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 tabular-nums"
              />
            </div>
            <span className="text-slate-400 text-xs pt-4">–</span>
            <div>
              <label
                htmlFor="filter-max-val"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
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
                className="h-8 w-32 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 tabular-nums"
              />
            </div>
          </div>
          </div>
        </div>
      )}

      {/* Always-visible Quick-Filter Strip: single sticky "Neu heute" Pill + Category chips */}
      <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {(newTodayCount > 0 || filters.newToday) && (
          <>
            <button
              type="button"
              onClick={() =>
                onChange({ ...filters, newToday: !filters.newToday })
              }
              aria-pressed={filters.newToday}
              title={
                filters.newToday
                  ? 'Filter für heutige neue Auktionen aufheben'
                  : 'Nur heute neu eingelesene Auktionen anzeigen (mit anderen Filtern kombinierbar)'
              }
              className={`shrink-0 inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold border transition whitespace-nowrap ${
                filters.newToday
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white border-transparent shadow-sm hover:brightness-110'
                  : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 hover:border-emerald-300'
              }`}
            >
              {!filters.newToday && (
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
              )}
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {filters.newToday ? (
                <>
                  <span className="tabular-nums">
                    Heute neu ({activeTotal})
                  </span>
                  <X className="w-3.5 h-3.5 shrink-0 ml-0.5" aria-hidden="true" />
                </>
              ) : (
                <>
                  <span>Neu heute</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold leading-none tabular-nums">
                    {newTodayCount}
                  </span>
                </>
              )}
            </button>
            <span
              className="w-px h-4 bg-slate-200 dark:bg-slate-700 shrink-0 mx-0.5"
              aria-hidden="true"
            />
          </>
        )}

        {categories.map(({ key, label, count, meta }) => {
          const active = filters.kategorien.includes(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => toggleCategory(key)}
              aria-pressed={active}
              className={`shrink-0 inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                active
                  ? `${meta.chipActiveClass} shadow-sm`
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <CategoryIcon category={key} className="w-3.5 h-3.5" />
              <span>{label}</span>
              {typeof count === 'number' && (
                <span
                  className={`text-[10px] tabular-nums ${
                    active ? 'text-white/80' : 'text-slate-400 dark:text-slate-500'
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
