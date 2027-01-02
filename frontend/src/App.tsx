import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  MapPin,
  RefreshCw,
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
import { MobileMenuDrawer } from './components/MobileMenuDrawer';
import { SettingsDrawer } from './components/SettingsDrawer';
import { StatsView, type StatsDrilldown } from './components/StatsView';
import {
  INITIAL_FILTER_STATE,
  type AppPage,
  type FilterState,
  type FiltersResponse,
  type ListingDetail,
  type ListingSummary,
  type SyncStatus,
} from './types';
import {
  DEFAULT_USER_SETTINGS,
  applyTheme,
  buildFilterStateFromSettings,
  clearUserSettings,
  hasAnyCustomSettings,
  hasCustomDefaultFilters,
  loadUserSettings,
  saveUserSettings,
  type UserSettings,
} from './utils/settings';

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
  const [userSettings, setUserSettings] = useState<UserSettings>(() =>
    loadUserSettings(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [filters, setFilters] = useState<FilterState>(() =>
    buildFilterStateFromSettings(loadUserSettings()),
  );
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
  const [mapListings, setMapListings] = useState<ListingSummary[]>([]);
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
  const [selectionSource, setSelectionSource] = useState<
    'list' | 'map' | 'radar' | null
  >(null);
  const [detail, setDetail] = useState<ListingDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia('(min-width: 1024px)').matches,
  );
  const [mobileView, setMobileView] = useState<MobileView>(
    () => loadUserSettings().mobileStartView,
  );
  const [activePage, setActivePage] = useState<AppPage>(() =>
    typeof window !== 'undefined' &&
    window.location.pathname.startsWith('/statistiken')
      ? 'stats'
      : 'discover',
  );

  useEffect(() => {
    const media = window.matchMedia?.('(min-width: 1024px)');
    if (!media) return;
    const onChange = () => setIsDesktop(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActivePage(
        window.location.pathname.startsWith('/statistiken')
          ? 'stats'
          : 'discover',
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handlePageChange = useCallback((page: AppPage) => {
    setActivePage(page);
    const targetPath = page === 'stats' ? '/statistiken' : '/';
    if (
      typeof window !== 'undefined' &&
      window.location.pathname !== targetPath
    ) {
      window.history.pushState(null, '', targetPath);
    }
  }, []);

  const handleSelectDiscoverView = useCallback(
    (view: MobileView) => {
      setMobileView(view);
      handlePageChange('discover');
    },
    [handlePageChange],
  );

  const handleStatsDrilldown = useCallback(
    (patch: StatsDrilldown) => {
      setFilters((prev) => ({
        ...prev,
        ...(patch.kategorie !== undefined
          ? { kategorien: patch.kategorie ? [patch.kategorie] : [] }
          : {}),
        ...(patch.amtsgericht !== undefined
          ? { amtsgerichte: patch.amtsgericht ? [patch.amtsgericht] : [] }
          : {}),
        ...(patch.minValue !== undefined ? { minValue: patch.minValue } : {}),
        ...(patch.maxValue !== undefined ? { maxValue: patch.maxValue } : {}),
      }));
      handlePageChange('discover');
    },
    [handlePageChange],
  );

  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const listScrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const isInitialLoadRef = useRef(true);
  const requestGenRef = useRef(0);

  // Persist user settings and apply theme (reacting to OS scheme when theme === 'system')
  useEffect(() => {
    saveUserSettings(userSettings);
    applyTheme(userSettings.theme);

    if (userSettings.theme !== 'system') return;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const listener = () => applyTheme('system');
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [userSettings]);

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
        const [listRes, mapRes] = await Promise.all([
          fetchListings(activeFilters, signal, {
            limit: PAGE_SIZE,
            offset: 0,
          }),
          fetchListings(activeFilters, signal, {
            geocodedOnly: true,
          }),
        ]);
        if (gen !== requestGenRef.current) return;
        setListings(listRes.items);
        setMapListings(mapRes.items);
        setTotal(listRes.total);
        setGeocodedCount(listRes.geocoded_count);
        setHasMore(Boolean(listRes.has_more));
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
      } else {
        listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
    setSelectionSource(null);
  }, []);

  const hasCustomDefaults = useMemo(
    () => hasCustomDefaultFilters(userSettings),
    [userSettings],
  );
  const hasCustomSettings = useMemo(
    () => hasAnyCustomSettings(userSettings),
    [userSettings],
  );

  const handleResetFilters = useCallback(() => {
    if (userSettings.resetBehavior === 'defaults' && hasCustomDefaults) {
      setFilters(buildFilterStateFromSettings(userSettings));
    } else {
      setFilters(INITIAL_FILTER_STATE);
    }
  }, [userSettings, hasCustomDefaults]);

  const handleShowAll = useCallback(() => {
    setFilters(INITIAL_FILTER_STATE);
  }, []);

  const handleApplyDefaults = useCallback(() => {
    setFilters(buildFilterStateFromSettings(userSettings));
    setSettingsOpen(false);
  }, [userSettings]);

  const handleResetFactory = useCallback(() => {
    clearUserSettings();
    const fresh = { ...DEFAULT_USER_SETTINGS };
    setUserSettings(fresh);
    setFilters(INITIAL_FILTER_STATE);
    setMobileView(fresh.mobileStartView);
  }, []);

  const newTodayCount = filterOptions?.new_today_count ?? 0;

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
          : 'Aktualisierung konnte nicht gestartet werden.',
      );
      fetchSyncStatus()
        .then((data) => setSyncStatus(data))
        .catch(() => {});
    } finally {
      setSyncTriggering(false);
    }
  }, []);

  const selectedSummary = useMemo(
    () =>
      listings.find((item) => item.id === selectedId) ??
      mapListings.find((item) => item.id === selectedId) ??
      null,
    [listings, mapListings, selectedId],
  );

  const pinnedMapListing = useMemo(() => {
    if (!selectedId) return null;
    if (listings.some((item) => item.id === selectedId)) return null;
    return selectedSummary ?? detail ?? null;
  }, [selectedId, listings, selectedSummary, detail]);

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
    <div className="h-screen h-[100dvh] flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      <Header
        activePage={activePage}
        onPageChange={handlePageChange}
        total={total}
        geocodedCount={geocodedCount}
        lastScrapeRun={filterOptions?.last_scrape_run ?? null}
        isLoading={isLoading}
        syncStatus={syncStatus}
        syncTriggering={syncTriggering}
        hasCustomSettings={hasCustomSettings}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
      />

      {activePage === 'discover' ? (
        <>
          <FilterBar
            filters={filters}
            filterOptions={filterOptions}
            newTodayCount={newTodayCount}
            activeTotal={total}
            hasCustomDefaults={hasCustomDefaults}
            resetBehavior={userSettings.resetBehavior}
            onChange={setFilters}
            onReset={handleResetFilters}
            onShowAll={handleShowAll}
          />

          {/* Split-View Main Workspace */}
          <main className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Left List Pane */}
        <section
          aria-label="Liste der Zwangsversteigerungen"
          className={`w-full lg:w-[440px] xl:w-[480px] shrink-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col min-h-0 ${
            mobileView === 'list' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div
            ref={listScrollRef}
            className="flex-1 overflow-y-auto zvg-scroll p-3 space-y-2.5"
          >
            {isLoading && listings.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
                <p className="text-sm font-medium">Lade Objekte…</p>
              </div>
            ) : error ? (
              <div className="rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-5 text-center space-y-3 mt-4">
                <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Daten konnten nicht geladen werden
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadListings(effectiveFilters)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-indigo-700 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Erneut versuchen
                </button>
              </div>
            ) : listings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-3 mt-4">
                <svg
                  width="120"
                  height="76"
                  viewBox="0 0 120 76"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                  className="mx-auto"
                >
                  <defs>
                    <linearGradient id="ih-empty-grad" x1="12" y1="8" x2="108" y2="68" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#4f46e5" />
                      <stop offset="55%" stopColor="#c026d3" />
                      <stop offset="100%" stopColor="#f59e0b" />
                    </linearGradient>
                  </defs>
                  <rect x="8" y="10" width="104" height="56" rx="14" stroke="url(#ih-empty-grad)" strokeWidth="2.5" strokeDasharray="6 4" opacity="0.55" />
                  <path d="M24 50L44 33L62 46L82 26L98 40" stroke="url(#ih-empty-grad)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.45" />
                  <circle cx="44" cy="33" r="6" fill="#4f46e5" />
                  <circle cx="82" cy="26" r="7" fill="#c026d3" />
                  <circle cx="62" cy="46" r="5" fill="#f59e0b" />
                  <circle cx="82" cy="26" r="2.5" fill="#ffffff" />
                </svg>
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Keine passenden Objekte gefunden
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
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
                    onClick={handleShowAll}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                  >
                    Filter zurücksetzen
                  </button>
                </div>
                {emptyActionError && (
                  <p className="text-xs text-red-600 dark:text-red-400 font-medium" role="alert">
                    {emptyActionError}
                  </p>
                )}
              </div>
            ) : (
              <>
                {isLoading && (
                  <div className="flex items-center justify-center gap-1.5 py-1 text-xs text-indigo-600 dark:text-indigo-400 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Aktualisiere…
                  </div>
                )}
                {pinnedMapListing && (
                  <div className="space-y-1.5 pb-1 border-b border-indigo-200/70 dark:border-indigo-900/60">
                    <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                      <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Ausgewählt auf der Karte</span>
                    </div>
                    <ListingCard
                      listing={pinnedMapListing}
                      selected={pinnedMapListing.id === selectedId}
                      onSelect={(id) => handleSelect(id, 'list')}
                    />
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
                  className="pt-2 pb-3 flex flex-col items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
                >
                  <span className="tabular-nums">
                    {listings.length} von {total} geladen
                  </span>
                  {hasMore && (
                    <button
                      type="button"
                      disabled={isLoadingMore}
                      onClick={() => void loadMoreListings()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 disabled:opacity-60 transition"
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
          className={`flex-1 min-w-0 min-h-0 relative bg-slate-200 dark:bg-slate-900 ${
            mobileView === 'map' ? 'block' : 'hidden lg:block'
          }`}
        >
          <MapView
            listings={mapListings}
            selectedId={selectedId}
            onSelect={handleSelect}
            fitBoundsToken={fitBoundsToken}
            selectionSource={selectionSource}
            isVisible={activePage === 'discover' && (isDesktop || mobileView === 'map')}
            refLocation={filters.refLocation}
            maxKm={filters.maxKm}
            mobileLegendCollapsed={userSettings.mobileLegendCollapsed}
          />
        </section>
      </main>
        </>
      ) : (
        <StatsView
          filterOptions={filterOptions}
          onDrilldown={handleStatsDrilldown}
          onOpenDetail={(id) => {
            setSelectedId(id);
            setSelectionSource('list');
          }}
          onShowOnMap={(id) => {
            setSelectedId(id);
            setSelectionSource('radar');
            setMobileView('map');
            handlePageChange('discover');
          }}
        />
      )}

      <MobileMenuDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        activePage={activePage}
        mobileView={mobileView}
        total={total}
        geocodedCount={geocodedCount}
        isSyncActive={
          syncStatus?.state === 'running' ||
          syncStatus?.state === 'queued' ||
          syncTriggering
        }
        hasCustomSettings={hasCustomSettings}
        onSelectDiscoverView={handleSelectDiscoverView}
        onSelectStats={() => handlePageChange('stats')}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <DetailDrawer
        listingId={selectedId}
        summary={selectedSummary}
        detail={detail}
        isLoading={detailLoading}
        error={detailError}
        onClose={handleCloseDetail}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={userSettings}
        onChangeSettings={setUserSettings}
        onApplyDefaults={handleApplyDefaults}
        onResetFactory={handleResetFactory}
        filterOptions={filterOptions}
        lastScrapeRun={filterOptions?.last_scrape_run ?? null}
        syncStatus={syncStatus}
        syncTriggering={syncTriggering}
        syncError={syncError}
        onTriggerSync={() => void handleTriggerSync()}
      />
    </div>
  );
}

export default App;
