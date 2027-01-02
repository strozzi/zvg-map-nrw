import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Inbox,
  Loader2,
  MapPin,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  fetchFilters,
  fetchListingDetail,
  fetchListings,
  fetchSyncStatus,
  geocodeLocation,
  triggerManualSync,
} from './api';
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
  type SyncStatus,
} from './types';

const PAGE_SIZE = 25;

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
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emptyActionLoading, setEmptyActionLoading] = useState(false);
  const [emptyActionError, setEmptyActionError] = useState<string | null>(null);
  const [fitBoundsToken, setFitBoundsToken] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncTriggering, setSyncTriggering] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const prevSyncStateRef = useRef<string | null>(null);
  const syncRefreshRef = useRef<() => void>(() => {});

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionSource, setSelectionSource] = useState<'list' | 'map' | null>(
    null,
  );
  const [detail, setDetail] = useState<ListingDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [mobileView, setMobileView] = useState<MobileView>('list');

  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const listScrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const isInitialLoadRef = useRef(true);
  const requestGenRef = useRef(0);

  // Load dynamic filter metadata and poll every 60s while tab is visible
  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      fetchFilters(controller.signal)
        .then((data) => setFilterOptions(data))
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          // Filter bar degrades gracefully if metadata fails
        });
    };
    load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        load();
      }
    }, 60_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  // Poll sync status (every 3s while queued/running, every 60s when idle)
  useEffect(() => {
    const controller = new AbortController();
    const pollSync = () => {
      fetchSyncStatus(controller.signal)
        .then((data) => {
          const prev = prevSyncStateRef.current;
          prevSyncStateRef.current = data.state;
          setSyncStatus(data);
          if (
            (prev === 'running' || prev === 'queued') &&
            data.state === 'idle'
          ) {
            syncRefreshRef.current();
          }
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        });
    };
    pollSync();
    const intervalMs =
      syncStatus?.state === 'running' || syncStatus?.state === 'queued'
        ? 3_000
        : 60_000;
    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' ||
        syncStatus?.state === 'running' ||
        syncStatus?.state === 'queued'
      ) {
        pollSync();
      }
    }, intervalMs);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [syncStatus?.state]);

  // Load first page (25 items) whenever effectiveFilters change
  const loadListings = useCallback(
    async (activeFilters: FilterState, signal?: AbortSignal) => {
      const gen = ++requestGenRef.current;
      setIsLoading(true);
      setIsLoadingMore(false);
      setError(null);
      setEmptyActionError(null);
      try {
        const res = await fetchListings(activeFilters, signal, {
          limit: PAGE_SIZE,
          offset: 0,
        });
        if (gen !== requestGenRef.current) return;
        setListings(res.items);
        setTotal(res.total);
        setGeocodedCount(res.geocoded_count);
        setHasMore(Boolean(res.has_more));
        if (listScrollRef.current) {
          listScrollRef.current.scrollTop = 0;
        }
        if (isInitialLoadRef.current || activeFilters !== INITIAL_FILTER_STATE) {
          setFitBoundsToken((prev) => prev + 1);
          isInitialLoadRef.current = false;
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (gen !== requestGenRef.current) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Fehler beim Laden der Versteigerungsobjekte.',
        );
      } finally {
        if (gen === requestGenRef.current && !signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [],
  );

  // Load next page (25 items) when scrolling down — does NOT move map bounds
  const loadMoreListings = useCallback(async () => {
    if (isLoading || isLoadingMore || !hasMore) return;
    const gen = requestGenRef.current;
    const nextOffset = listings.length;
    setIsLoadingMore(true);
    try {
      const res = await fetchListings(effectiveFilters, undefined, {
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      if (gen !== requestGenRef.current) return;
      setListings((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.id)) {
            merged.push(item);
            seen.add(item.id);
          }
        }
        return merged;
      });
      setTotal(res.total);
      setGeocodedCount(res.geocoded_count);
      setHasMore(Boolean(res.has_more));
    } catch {
      // Keep already loaded items visible; user can retry via button
    } finally {
      if (gen === requestGenRef.current) {
        setIsLoadingMore(false);
      }
    }
  }, [effectiveFilters, hasMore, isLoading, isLoadingMore, listings.length]);

  useEffect(() => {
    const controller = new AbortController();
    void loadListings(effectiveFilters, controller.signal);
    return () => controller.abort();
  }, [effectiveFilters, loadListings]);

  // Infinite scroll observer on bottom sentinel
  useEffect(() => {
    const root = listScrollRef.current;
    const target = sentinelRef.current;
    if (!root || !target || !hasMore || isLoading || isLoadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMoreListings();
        }
      },
      { root, rootMargin: '120px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, isLoading, isLoadingMore, loadMoreListings]);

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

  const newTodayCount = filterOptions?.new_today_count ?? 0;

  const handleToggleNewToday = useCallback(() => {
    setFilters((prev) => {
      const activating = !prev.newToday;
      if (activating) {
        return { ...INITIAL_FILTER_STATE, newToday: true };
      }
      return { ...prev, newToday: false };
    });
    setMobileView('list');
  }, []);

  useEffect(() => {
    syncRefreshRef.current = () => {
      fetchFilters()
        .then((data) => setFilterOptions(data))
        .catch(() => {});
      void loadListings(effectiveFilters);
    };
  }, [effectiveFilters, loadListings]);

  const handleTriggerSync = useCallback(async () => {
    setSyncTriggering(true);
    setSyncError(null);
    try {
      const next = await triggerManualSync();
      prevSyncStateRef.current = next.state;
      setSyncStatus(next);
    } catch (err: unknown) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Synchronisierung konnte nicht gestartet werden.',
      );
      fetchSyncStatus()
        .then((data) => setSyncStatus(data))
        .catch(() => {});
    } finally {
      setSyncTriggering(false);
    }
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
        lastScrapeRun={filterOptions?.last_scrape_run ?? null}
        mobileView={mobileView}
        onMobileViewChange={setMobileView}
        isLoading={isLoading}
        newTodayCount={newTodayCount}
        newTodayActive={filters.newToday}
        onToggleNewToday={handleToggleNewToday}
        syncStatus={syncStatus}
        syncTriggering={syncTriggering}
        syncError={syncError}
        onTriggerSync={() => void handleTriggerSync()}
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

          <div
            ref={listScrollRef}
            className="flex-1 overflow-y-auto zvg-scroll p-3 space-y-2.5"
          >
            {/* Touch-friendly New Today Notification Banner */}
            {newTodayCount > 0 && !filters.newToday && (
              <button
                type="button"
                onClick={handleToggleNewToday}
                className="w-full text-left rounded-xl border border-emerald-200/90 bg-gradient-to-r from-emerald-50 via-teal-50/70 to-indigo-50/70 p-3 shadow-sm hover:shadow-md hover:border-emerald-300 transition-all group flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 relative shadow-sm">
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5" aria-hidden="true">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-300 border border-white" />
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {newTodayCount} neue{' '}
                      {newTodayCount === 1 ? 'Auktion' : 'Auktionen'} heute
                    </p>
                    <p className="text-[11px] text-slate-600 truncate">
                      Frisch von zvg-portal.de eingelesen
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-emerald-700 border border-emerald-200 text-xs font-semibold shrink-0 group-hover:bg-emerald-600 group-hover:text-white group-hover:border-emerald-600 transition-colors">
                  Anzeigen
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </button>
            )}

            {filters.newToday && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/90 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0 text-emerald-900">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold truncate">
                    Zeige neue Auktionen von heute ({total})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleToggleNewToday}
                  className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition shrink-0"
                >
                  Alle anzeigen
                </button>
              </div>
            )}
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
                    {filters.refLocation && filters.maxKm
                      ? `Im Umkreis von ${filters.maxKm} km um ${filters.refLocation.label} gibt es aktuell keine Treffer.`
                      : filters.q.trim() && !filters.refLocation
                        ? 'Du kannst statt des exakten Textfilters alle Auktionen nach Entfernung sortieren.'
                        : 'Passe die Suchbegriffe oder Filterkriterien an.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {filters.refLocation && filters.maxKm && (
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          maxKm: '',
                          sort: 'distance_asc',
                        }))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition"
                    >
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      Umkreis aufheben (alle nach Entfernung)
                    </button>
                  )}
                  {filters.q.trim() && !filters.refLocation && (
                    <button
                      type="button"
                      disabled={emptyActionLoading}
                      onClick={async () => {
                        const query = filters.q.trim();
                        setEmptyActionLoading(true);
                        setEmptyActionError(null);
                        try {
                          const loc = await geocodeLocation(query);
                          setFilters((prev) => ({
                            ...prev,
                            q: '',
                            refLocation: {
                              query: loc.query,
                              label: loc.label,
                              lat: loc.lat,
                              lon: loc.lon,
                            },
                            sort: 'distance_asc',
                          }));
                        } catch (err: unknown) {
                          setEmptyActionError(
                            err instanceof Error
                              ? err.message
                              : 'Standort nicht gefunden.',
                          );
                        } finally {
                          setEmptyActionLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-60 transition"
                    >
                      {emptyActionLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      Nach Entfernung ab „{filters.q.trim()}“ sortieren
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                  >
                    Filter zurücksetzen
                  </button>
                </div>
                {emptyActionError && (
                  <p className="text-xs text-red-600 font-medium" role="alert">
                    {emptyActionError}
                  </p>
                )}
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

                {/* Infinite scroll sentinel & pagination footer */}
                <div
                  ref={sentinelRef}
                  className="pt-2 pb-3 flex flex-col items-center gap-2 text-xs text-slate-500"
                >
                  <span className="tabular-nums">
                    {listings.length} von {total} geladen
                  </span>
                  {hasMore && (
                    <button
                      type="button"
                      disabled={isLoadingMore}
                      onClick={() => void loadMoreListings()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-60 transition"
                    >
                      {isLoadingMore && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      )}
                      {isLoadingMore
                        ? 'Lade weitere…'
                        : `Weitere ${Math.min(PAGE_SIZE, total - listings.length)} laden`}
                    </button>
                  )}
                </div>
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
