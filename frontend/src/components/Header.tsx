import {
  Clock,
  List,
  Map as MapIcon,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type { ScrapeRunInfo, SyncStatus } from '../types';
import { formatDateTime } from '../utils/format';

export type MobileView = 'list' | 'map';

interface HeaderProps {
  total: number;
  geocodedCount: number;
  lastScrapeRun: ScrapeRunInfo | null;
  mobileView: MobileView;
  onMobileViewChange: (view: MobileView) => void;
  isLoading: boolean;
  syncStatus: SyncStatus | null;
  syncTriggering: boolean;
  hasCustomSettings: boolean;
  onOpenSettings: () => void;
}

export function Header({
  total,
  geocodedCount,
  lastScrapeRun,
  mobileView,
  onMobileViewChange,
  isLoading,
  syncStatus,
  syncTriggering,
  hasCustomSettings,
  onOpenSettings,
}: HeaderProps) {
  const scrapeTimestamp =
    syncStatus?.last_run_finished_at ||
    lastScrapeRun?.finished_at ||
    lastScrapeRun?.started_at ||
    null;

  const isSyncActive =
    syncStatus?.state === 'running' ||
    syncStatus?.state === 'queued' ||
    syncTriggering;

  return (
    <header className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3 z-30">
      {/* Brand */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
          <MapIcon className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-sm sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              ZVG-Map NRW
            </h1>
            <span
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap"
              title="Alle Assets, Fonts und Kartenkacheln werden ausschließlich lokal ausgeliefert (0 externe Requests)."
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              100% Lokal · DSGVO
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
            Öffentliche Zwangsversteigerungen in Nordrhein-Westfalen
          </p>
        </div>
      </div>

      {/* Stats + Settings + Mobile View Toggle */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Counters */}
        <div className="hidden md:flex items-center gap-2 text-xs">
          <div className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium tabular-nums">
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {isLoading ? '…' : total}
            </span>{' '}
            Treffer
          </div>
          <div
            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-medium tabular-nums"
            title="Anzahl der gefilterten Objekte mit gültigen Geokoordinaten auf der Karte"
          >
            <span className="font-bold text-indigo-900 dark:text-indigo-200">
              {isLoading ? '…' : geocodedCount}
            </span>{' '}
            auf Karte
          </div>
        </div>

        {/* Last Scrape Timestamp */}
        {scrapeTimestamp && (
          <div
            className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 border-l border-slate-200 dark:border-slate-700 pl-3"
            title={`Letzter Datenabruf (${lastScrapeRun?.status ?? 'unbekannt'})`}
          >
            <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            <span>Stand: {formatDateTime(scrapeTimestamp)}</span>
          </div>
        )}

        {/* Unified Settings & Sync Drawer Button */}
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Einstellungen und Synchronisierung öffnen"
          title="Einstellungen & Sync"
          className="relative w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:border-slate-300 dark:hover:border-slate-600 flex items-center justify-center transition"
        >
          <Settings
            className={`w-4 h-4 ${isSyncActive ? 'animate-spin text-indigo-600 dark:text-indigo-400' : ''}`}
            aria-hidden="true"
          />
          {isSyncActive ? (
            <span
              className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-indigo-500 border-2 border-white dark:border-slate-900"
              aria-hidden="true"
            />
          ) : hasCustomSettings ? (
            <span
              className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-900"
              title="Eigene Voreinstellungen aktiv"
              aria-hidden="true"
            />
          ) : null}
        </button>

        {/* Mobile List / Map Toggle */}
        <div
          className="flex lg:hidden items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
          role="tablist"
          aria-label="Ansicht wechseln"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'list'}
            onClick={() => onMobileViewChange('list')}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              mobileView === 'list'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Liste</span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              {total}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'map'}
            onClick={() => onMobileViewChange('map')}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              mobileView === 'map'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Karte</span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              {geocodedCount}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
