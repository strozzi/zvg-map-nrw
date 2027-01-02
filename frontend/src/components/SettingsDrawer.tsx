import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building,
  Check,
  CheckCircle2,
  Clock,
  Euro,
  Globe,
  Info,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { geocodeLocation } from '../api';
import type {
  FilterOption,
  FiltersResponse,
  ScrapeRunInfo,
  SortOption,
  StatusFilter,
  SyncStatus,
} from '../types';
import { CATEGORY_ORDER, formatDateTime, getCategoryMeta } from '../utils/format';
import type { ResetBehavior, ThemeMode, UserSettings } from '../utils/settings';
import { CategoryIcon } from './CategoryIcon';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: UserSettings;
  onChangeSettings: (next: UserSettings) => void;
  onApplyDefaults: () => void;
  onResetFactory: () => void;
  filterOptions: FiltersResponse | null;
  lastScrapeRun: ScrapeRunInfo | null;
  syncStatus: SyncStatus | null;
  syncTriggering: boolean;
  syncError: string | null;
  onTriggerSync: () => void;
}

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

const SORT_OPTIONS: { value: SortOption; label: string; requiresLocation?: boolean }[] = [
  { value: 'termin_asc', label: 'Termin ↑' },
  { value: 'termin_desc', label: 'Termin ↓' },
  { value: 'distance_asc', label: 'Entfernung ↑', requiresLocation: true },
  { value: 'distance_desc', label: 'Entfernung ↓', requiresLocation: true },
  { value: 'value_asc', label: 'Wert ↑' },
  { value: 'value_desc', label: 'Wert ↓' },
  { value: 'updated_desc', label: 'Aktualisiert' },
];

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Hell', icon: Sun },
  { value: 'dark', label: 'Dunkel', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

const RESET_OPTIONS: { value: ResetBehavior; label: string }[] = [
  { value: 'defaults', label: 'Meine Defaults' },
  { value: 'all', label: 'Alle Auktionen' },
];

export function SettingsDrawer({
  open,
  onClose,
  settings,
  onChangeSettings,
  onApplyDefaults,
  onResetFactory,
  filterOptions,
  lastScrapeRun,
  syncStatus,
  syncTriggering,
  syncError,
  onTriggerSync,
}: SettingsDrawerProps) {
  const [courtQuery, setCourtQuery] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeError, setGeocodeError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const amtsgerichte: FilterOption[] = useMemo(() => {
    const list = filterOptions?.amtsgerichte ?? [];
    const needle = courtQuery.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((ag) => ag.name.toLowerCase().includes(needle));
  }, [filterOptions?.amtsgerichte, courtQuery]);

  if (!open) return null;

  const scrapeTimestamp =
    syncStatus?.last_run_finished_at ||
    lastScrapeRun?.finished_at ||
    lastScrapeRun?.started_at ||
    null;

  const isSyncActive =
    syncStatus?.state === 'running' ||
    syncStatus?.state === 'queued' ||
    syncTriggering;
  const isAllSynced = Boolean(syncStatus?.all_synced);
  const canTrigger = Boolean(
    (syncStatus ? syncStatus.can_trigger : true) && !isSyncActive && !isAllSynced,
  );
  const locationOverridesCourts = settings.defaultLocation !== null;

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
      onChangeSettings({
        ...settings,
        defaultLocation: {
          query: loc.query,
          label: loc.label,
          lat: loc.lat,
          lon: loc.lon,
        },
        defaultSort:
          settings.defaultSort === 'termin_asc'
            ? 'distance_asc'
            : settings.defaultSort,
      });
      setLocationInput('');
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
      settings.defaultSort === 'distance_asc' ||
      settings.defaultSort === 'distance_desc'
        ? 'termin_asc'
        : settings.defaultSort;
    onChangeSettings({
      ...settings,
      defaultLocation: null,
      defaultMaxKm: '',
      defaultSort: nextSort,
    });
  }

  function toggleCourt(name: string) {
    const exists = settings.defaultAmtsgerichte.includes(name);
    const next = exists
      ? settings.defaultAmtsgerichte.filter((c) => c !== name)
      : [...settings.defaultAmtsgerichte, name];
    onChangeSettings({ ...settings, defaultAmtsgerichte: next });
  }

  function toggleCategory(key: string) {
    const exists = settings.defaultKategorien.includes(key);
    const next = exists
      ? settings.defaultKategorien.filter((c) => c !== key)
      : [...settings.defaultKategorien, key];
    onChangeSettings({ ...settings, defaultKategorien: next });
  }

  return (
    <div
      className="fixed inset-0 z-[1000] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Einstellungen"
    >
      {/* Backdrop */}
      <button
        type="button"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40 dark:bg-black/60 backdrop-blur-[1px] cursor-default"
        aria-label="Einstellungen schließen"
      />

      {/* Drawer Panel */}
      <aside className="relative w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col border-l border-slate-200 dark:border-slate-700 overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Einstellungen
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Lokal gespeichert · kein Einfluss auf den Scraper
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition shrink-0"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto zvg-scroll p-4 sm:p-5 space-y-6">
          {/* Section 1: Daten & Sync (Punkt 8) */}
          <section aria-label="Daten und Synchronisierung" className="space-y-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Daten &amp; Sync
            </h3>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3 space-y-2.5">
              <div className="flex items-start gap-2.5 text-xs">
                {isSyncActive ? (
                  <>
                    <Loader2
                      className="w-4 h-4 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {syncStatus?.state === 'queued'
                          ? 'Synchronisierung gestartet…'
                          : 'Synchronisierung läuft…'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Nächste 50 Auktionen werden sanft abgerufen.
                      </p>
                    </div>
                  </>
                ) : isAllSynced ? (
                  <>
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-emerald-900 dark:text-emerald-300">
                        Alle Auktionen synchronisiert
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Morgen ist automatisch ein neuer Abruf möglich.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <RefreshCw
                      className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {typeof syncStatus?.remaining_pending === 'number' &&
                        syncStatus.remaining_pending > 0
                          ? `Noch ${syncStatus.remaining_pending} Auktionen ausstehend`
                          : 'Bereit für manuellen Sync'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Lädt maximal 50 neue oder geänderte Termine.
                      </p>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                disabled={!canTrigger}
                onClick={onTriggerSync}
                className={`w-full h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition ${
                  canTrigger
                    ? 'bg-indigo-600 border-indigo-600 text-white hover:bg-indigo-700 cursor-pointer'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                }`}
              >
                {isSyncActive ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : isAllSynced ? (
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {isSyncActive
                    ? 'Synchronisierung läuft…'
                    : isAllSynced
                      ? 'Alle synchronisiert'
                      : 'Nächste 50 synchronisieren'}
                </span>
              </button>

              {syncError && (
                <p className="text-[11px] text-red-600 dark:text-red-400 font-medium" role="alert">
                  {syncError}
                </p>
              )}

              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                {scrapeTimestamp ? (
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Stand: {formatDateTime(scrapeTimestamp)}</span>
                  </span>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">Noch kein Sync-Zeitstempel</span>
                )}
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold">
                  <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>100% Lokal · DSGVO</span>
                </span>
              </div>
            </div>
          </section>

          {/* Section 2: Darstellung & Mobil (Punkte 6 & 10) */}
          <section aria-label="Darstellung und Mobil" className="space-y-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Darstellung &amp; Mobil
            </h3>

            {/* Theme 3-way segmented control (Punkt 10) */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Design (Hell / Dunkel)
              </span>
              <div
                className="grid grid-cols-3 h-9 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
                role="group"
                aria-label="Design wählen"
              >
                {THEME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = settings.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChangeSettings({ ...settings, theme: opt.value })}
                      className={`h-full px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mobile start view (Punkt 6) */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Mobile Start-Ansicht
              </span>
              <div
                className="grid grid-cols-2 h-9 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
                role="group"
                aria-label="Mobile Start-Ansicht"
              >
                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({ ...settings, mobileStartView: 'list' })
                  }
                  className={`h-full px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition ${
                    settings.mobileStartView === 'list'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <List className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Liste</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({ ...settings, mobileStartView: 'map' })
                  }
                  className={`h-full px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition ${
                    settings.mobileStartView === 'map'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Karte</span>
                </button>
              </div>
            </div>

            {/* Mobile legend collapsed toggle (Punkt 6) */}
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 px-3 py-2.5 cursor-pointer">
              <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Karten-Legende mobil eingeklappt
              </span>
              <input
                type="checkbox"
                checked={settings.mobileLegendCollapsed}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    mobileLegendCollapsed: e.target.checked,
                  })
                }
                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            </label>
          </section>

          {/* Section 3: Standard-Filter beim Start (Punkte 1–5 & 7) */}
          <section aria-label="Standard-Filter beim Start" className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Standard-Filter beim Start
              </h3>
              <p className="rounded-lg border border-indigo-200/80 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-2 text-[11px] text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
                <Info className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Nur für deine Ansicht — der Scraper lädt weiterhin alle verfügbaren Auktionen.
                </span>
              </p>
            </div>

            {/* Bundesland (aktuell auf NRW fixiert und ausgegraut) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="settings-bundesland"
                  className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5"
                >
                  <Globe className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                  <span>Bundesland</span>
                </label>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Vorschau
                </span>
              </div>
              <select
                id="settings-bundesland"
                value="nw"
                disabled
                aria-disabled="true"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-xs font-medium text-slate-400 dark:text-slate-500 cursor-not-allowed"
              >
                <option value="nw">Nordrhein-Westfalen (NRW)</option>
              </select>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Aktuell auf Nordrhein-Westfalen festgelegt — weitere Bundesländer folgen.
              </p>
            </div>

            {/* Punkt 2: Standard-Standort & Umkreis (Priority over Amtsgerichte!) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="settings-location-input"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                  <span>Standard-Standort &amp; Umkreis</span>
                </label>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 whitespace-nowrap">
                  Überschreibt Amtsgerichte
                </span>
              </div>

              <form
                onSubmit={(e) => void handleLocationSubmit(e)}
                className="flex items-center gap-1.5"
              >
                <input
                  id="settings-location-input"
                  type="text"
                  value={locationInput}
                  onChange={(e) => setLocationInput(e.target.value)}
                  placeholder="PLZ oder Ort (z. B. 40213, Köln)…"
                  className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={geocoding}
                  className="h-9 px-3 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-indigo-700 disabled:opacity-60 inline-flex items-center gap-1 shrink-0 transition"
                >
                  {geocoding && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Setzen</span>
                </button>
              </form>

              {settings.defaultLocation && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs font-medium text-indigo-800 dark:text-indigo-200 max-w-full">
                    <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{settings.defaultLocation.label}</span>
                    <button
                      type="button"
                      onClick={handleClearLocation}
                      className="p-1 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900 text-indigo-600 dark:text-indigo-300"
                      aria-label="Standard-Standort entfernen"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                  <select
                    value={settings.defaultMaxKm}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, defaultMaxKm: e.target.value })
                    }
                    aria-label="Standard-Umkreis"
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
                <p className="text-[11px] text-red-600 dark:text-red-400 font-medium" role="alert">
                  {geocodeError}
                </p>
              )}
            </div>

            {/* Punkt 1: Standard-Amtsgerichte */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  <span>
                    Standard-Amtsgerichte
                    {settings.defaultAmtsgerichte.length > 0
                      ? ` (${settings.defaultAmtsgerichte.length})`
                      : ''}
                  </span>
                </span>
                {settings.defaultAmtsgerichte.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSettings({ ...settings, defaultAmtsgerichte: [] })
                    }
                    className="text-[11px] text-indigo-700 dark:text-indigo-400 font-medium underline"
                  >
                    Auswahl löschen
                  </button>
                )}
              </div>

              {locationOverridesCourts && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Durch Standard-Standort überschrieben — Standort entfernen, um
                    nach Amtsgerichten zu filtern.
                  </span>
                </div>
              )}

              <div className={locationOverridesCourts ? 'opacity-50' : ''}>
                <div className="relative mb-1.5">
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
                      const selected = settings.defaultAmtsgerichte.includes(ag.name);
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
            </div>

            {/* Punkt 3: Standard-Objektarten */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Standard-Objektarten
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_ORDER.map((key) => {
                  const meta = getCategoryMeta(key);
                  const active = settings.defaultKategorien.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleCategory(key)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                        active
                          ? `${meta.chipActiveClass} shadow-sm`
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      <CategoryIcon category={key} className="w-3.5 h-3.5" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Punkt 4: Standard-Budget */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Euro className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Standard-Budget (Verkehrswert)</span>
              </span>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="settings-min-val"
                    className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
                  >
                    Min. (€)
                  </label>
                  <input
                    id="settings-min-val"
                    type="number"
                    min={0}
                    step={10000}
                    placeholder="z. B. 50000"
                    value={settings.defaultMinValue}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        defaultMinValue: e.target.value,
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="settings-max-val"
                    className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
                  >
                    Max. (€)
                  </label>
                  <input
                    id="settings-max-val"
                    type="number"
                    min={0}
                    step={10000}
                    placeholder="z. B. 400000"
                    value={settings.defaultMaxValue}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        defaultMaxValue: e.target.value,
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Punkt 5: Standard-Status & Standard-Sortierung */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Standard-Status
                </span>
                <div
                  className="grid grid-cols-3 h-9 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
                  role="group"
                  aria-label="Standard-Status"
                >
                  {STATUS_OPTIONS.map((opt) => {
                    const active = settings.defaultStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onChangeSettings({ ...settings, defaultStatus: opt.value })
                        }
                        className={`h-full px-1 rounded-md text-[11px] font-medium transition ${
                          active
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="settings-default-sort"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Standard-Sortierung
                </label>
                <select
                  id="settings-default-sort"
                  value={settings.defaultSort}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      defaultSort: e.target.value as SortOption,
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      disabled={Boolean(
                        opt.requiresLocation && !settings.defaultLocation,
                      )}
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Punkt 7: Reset-Verhalten */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Verhalten bei „Zurücksetzen“
              </span>
              <div
                className="grid grid-cols-2 h-9 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
                role="group"
                aria-label="Reset-Verhalten"
              >
                {RESET_OPTIONS.map((opt) => {
                  const active = settings.resetBehavior === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onChangeSettings({ ...settings, resetBehavior: opt.value })
                      }
                      className={`h-full px-2 rounded-md text-xs font-medium transition ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Sticky Footer (Punkt 9: Werkseinstellungen + Anwenden & Schließen) */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/95 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onResetFactory}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1.5 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Werkseinstellungen</span>
          </button>

          <button
            type="button"
            onClick={onApplyDefaults}
            className="h-9 px-4 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition"
          >
            Anwenden &amp; Schließen
          </button>
        </div>
      </aside>
    </div>
  );
}
