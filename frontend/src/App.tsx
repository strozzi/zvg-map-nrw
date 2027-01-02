import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { fetchFilters, fetchListingDetail, fetchListings } from './api';
import { DetailDrawer } from './components/DetailDrawer';
import { FilterBar } from './components/FilterBar';
import { Header, type MobileView } from './components/Header';
import { ListingCard } from './components/ListingCard';
import { MapView } from './components/MapView';
import {
  INITIAL_FILTER_STATE,
  type FilterState,
  type FiltersResponse,
  type ListingDetail,
  type ListingSummary,
} from './types';

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function App() {
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTER_STATE);
  const debouncedQuery = useDebouncedValue(filters.q, 250);
  const debouncedMin = useDebouncedValue(filters.minValue, 250);
  const debouncedMax = useDebouncedValue(filters.maxValue, 250);

  const effectiveFilters = useMemo<FilterState>(
    () => ({
      ...filters,
      q: debouncedQuery,
      minValue: debouncedMin,
      maxValue: debouncedMax,
    }),
    [filters, debouncedQuery, debouncedMin, debouncedMax],
  );

  const [filterOptions, setFilterOptions] = useState<FiltersResponse | null>(
    null,
  );
  const [listings, setListings] = useState<ListingSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [geocodedCount, setGeocodedCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fitBoundsToken, setFitBoundsToken] = useState(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionSource, setSelectionSource] = useState<'list' | 'map' | null>(
    null,
  );
  const [detail, setDetail] = useState<ListingDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [mobileView, setMobileView] = useState<MobileView>('list');

  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const isInitialLoadRef = useRef(true);

  // Load dynamic filter metadata once
  useEffect(() => {
    const controller = new AbortController();
    fetchFilters(controller.signal)
      .then((data) => setFilterOptions(data))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Filter bar degrades gracefully if metadata fails
      });
    return () => controller.abort();
  }, []);

  // Load filtered listings whenever effectiveFilters change
  const loadListings = useCallback(
    async (activeFilters: FilterState, signal?: AbortSignal) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetchListings(activeFilters, signal);
        setListings(res.items);
        setTotal(res.total);
        setGeocodedCount(res.geocoded_count);
        if (isInitialLoadRef.current || activeFilters !== INITIAL_FILTER_STATE) {
          setFitBoundsToken((prev) => prev + 1);
          isInitialLoadRef.current = false;
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Fehler beim Laden der Versteigerungsobjekte.',
        );
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadListings(effectiveFilters, controller.signal);
    return () => controller.abort();
  }, [effectiveFilters, loadListings]);

  // Load listing detail when selectedId changes
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }

    const controller = new AbortController();
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);

    fetchListingDetail(selectedId, controller.signal)
      .then((data) => {
        setDetail(data);
        setDetailLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setDetailError(
          err instanceof Error ? err.message : 'Unbekannter Fehler',
        );
        setDetailLoading(false);
      });

    return () => controller.abort();
  }, [selectedId]);

  const handleSelect = useCallback((id: string, source: 'list' | 'map') => {
    setSelectedId(id);
    setSelectionSource(source);

    if (source === 'map') {
      const card = cardRefs.current.get(id);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
    setSelectionSource(null);
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilters(INITIAL_FILTER_STATE);
  }, []);

  const selectedSummary = useMemo(
    () => listings.find((item) => item.id === selectedId) ?? null,
    [listings, selectedId],
  );

  const registerCardRef = useCallback(
    (id: string) => (el: HTMLButtonElement | null) => {
      if (el) {
        cardRefs.current.set(id, el);
      } else {
        cardRefs.current.delete(id);
      }
    },
    [],
  );

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-slate-50">
      <Header
        total={total}
        geocodedCount={geocodedCount}
        listings={listings}
        lastScrapeRun={filterOptions?.last_scrape_run ?? null}
        mobileView={mobileView}
        onMobileViewChange={setMobileView}
        isLoading={isLoading}
      />

      <FilterBar
        filters={filters}
        filterOptions={filterOptions}
        onChange={setFilters}
        onReset={handleResetFilters}
      />

      {/* Split-View Main Workspace */}
      <main className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Left List Pane */}
        <section
          aria-label="Liste der Zwangsversteigerungen"
          className={`w-full lg:w-[440px] xl:w-[480px] shrink-0 border-r border-slate-200 bg-slate-50 flex flex-col min-h-0 ${
            mobileView === 'list' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Compact mobile count bar */}
          <div className="md:hidden shrink-0 px-3 py-2 bg-white border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span className="tabular-nums">
              <strong className="text-slate-900">
                {isLoading ? '…' : total}
              </strong>{' '}
              Treffer
            </span>
            <span className="text-indigo-700 font-medium tabular-nums">
              {isLoading ? '…' : geocodedCount} auf Karte
            </span>
          </div>

          <div className="flex-1 overflow-y-auto zvg-scroll p-3 space-y-2.5">
            {isLoading && listings.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center text-slate-500 gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                <p className="text-sm font-medium">Lade Objekte…</p>
              </div>
            ) : error ? (
              <div className="rounded-xl border border-red-200 bg-white p-5 text-center space-y-3 mt-4">
                <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Daten konnten nicht geladen werden
                  </p>
                  <p className="text-xs text-slate-500 mt-1">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadListings(effectiveFilters)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Erneut versuchen
                </button>
              </div>
            ) : listings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3 mt-4">
                <Inbox className="w-9 h-9 text-slate-300 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Keine passenden Objekte gefunden
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Passe die Suchbegriffe oder Filterkriterien an.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  Filter zurücksetzen
                </button>
              </div>
            ) : (
              <>
                {isLoading && (
                  <div className="flex items-center justify-center gap-1.5 py-1 text-xs text-indigo-600 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Aktualisiere…
                  </div>
                )}
                {listings.map((item) => (
                  <ListingCard
                    key={item.id}
                    ref={registerCardRef(item.id)}
                    listing={item}
                    selected={item.id === selectedId}
                    onSelect={(id) => handleSelect(id, 'list')}
                  />
                ))}
              </>
            )}
          </div>
        </section>

        {/* Right Map Pane */}
        <section
          aria-label="Kartenansicht"
          className={`flex-1 min-w-0 min-h-0 relative bg-slate-200 ${
            mobileView === 'map' ? 'block' : 'hidden lg:block'
          }`}
        >
          <MapView
            listings={listings}
            selectedId={selectedId}
            onSelect={handleSelect}
            fitBoundsToken={fitBoundsToken}
            selectionSource={selectionSource}
            isVisible={mobileView === 'map'}
            refLocation={filters.refLocation}
            maxKm={filters.maxKm}
          />
        </section>
      </main>

      <DetailDrawer
        listingId={selectedId}
        summary={selectedSummary}
        detail={detail}
        isLoading={detailLoading}
        error={detailError}
        onClose={handleCloseDetail}
      />
    </div>
  );
}

export default App;
