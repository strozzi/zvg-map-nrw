import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  List,
  Loader2,
  Map as MapIcon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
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
  newTodayCount: number;
  newTodayActive: boolean;
  onToggleNewToday: () => void;
  syncStatus: SyncStatus | null;
  syncTriggering: boolean;
  syncError: string | null;
  onTriggerSync: () => void;
}

export function Header({
  total,
  geocodedCount,
  lastScrapeRun,
  mobileView,
  onMobileViewChange,
  isLoading,
  newTodayCount,
  newTodayActive,
  onToggleNewToday,
  syncStatus,
  syncTriggering,
  syncError,
  onTriggerSync,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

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

  return (
    <header className="shrink-0 bg-white border-b border-slate-200 px-3 sm:px-5 h-16 flex items-center justify-between gap-3 z-30">
      {/* Brand */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
          <MapIcon className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
              ZVG-Map NRW
            </h1>
            <span
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap"
              title="Alle Assets, Fonts und Kartenkacheln werden ausschließlich lokal ausgeliefert (0 externe Requests)."
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              100% Lokal · DSGVO
            </span>
          </div>
          <p className="text-xs text-slate-500 truncate hidden sm:block">
            Öffentliche Zwangsversteigerungen in Nordrhein-Westfalen
          </p>
        </div>
      </div>

      {/* Stats + Settings + Mobile View Toggle */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* New Today Interactive Pill (Desktop & Mobile) */}
        {newTodayCount > 0 && (
          <button
            type="button"
            onClick={onToggleNewToday}
            aria-pressed={newTodayActive}
            title={
              newTodayActive
                ? 'Filter für heutige neue Auktionen aufheben'
                : 'Nur heute neu eingelesene Auktionen anzeigen'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold border transition-all whitespace-nowrap ${
              newTodayActive
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300'
            }`}
          >
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              {!newTodayActive && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  newTodayActive ? 'bg-white' : 'bg-emerald-500'
                }`}
              />
            </span>
            <Sparkles className="w-3.5 h-3.5 hidden sm:inline" aria-hidden="true" />
            <span className="tabular-nums">
              {newTodayCount} <span className="hidden sm:inline">neu heute</span>
              <span className="sm:hidden">neu</span>
            </span>
          </button>
        )}

        {/* Counters */}
        <div className="hidden md:flex items-center gap-2 text-xs">
          <div className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-medium tabular-nums">
            <span className="font-bold text-slate-900">
              {isLoading ? '…' : total}
            </span>{' '}
            {total === 1 ? 'Treffer' : 'Treffer'}
          </div>
          <div
            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-medium tabular-nums"
            title="Anzahl der gefilterten Objekte mit gültigen Geokoordinaten auf der Karte"
          >
            <span className="font-bold text-indigo-900">
              {isLoading ? '…' : geocodedCount}
            </span>{' '}
            auf Karte
          </div>
        </div>

        {/* Last Scrape Timestamp */}
        {scrapeTimestamp && (
          <div
            className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 border-l border-slate-200 pl-3"
            title={`Letzter Datenabruf (${lastScrapeRun?.status ?? 'unbekannt'})`}
          >
            <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Stand: {formatDateTime(scrapeTimestamp)}</span>
          </div>
        )}

        {/* Settings / Manual Sync Menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="Einstellungen und Synchronisierung"
            title="Einstellungen & Sync"
            className={`relative w-9 h-9 rounded-lg border flex items-center justify-center transition ${
              menuOpen
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
            }`}
          >
            <Settings
              className={`w-4 h-4 ${isSyncActive ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {isSyncActive && (
              <span
                className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-indigo-500 border-2 border-white"
                aria-hidden="true"
              />
            )}
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Einstellungen & Sync"
              className="absolute right-0 mt-2 w-72 sm:w-80 rounded-xl bg-white border border-slate-200 shadow-xl z-50 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Einstellungen &amp; Sync
                </p>
                {scrapeTimestamp && (
                  <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Letzter Stand: {formatDateTime(scrapeTimestamp)}</span>
                  </p>
                )}
              </div>

              <div className="p-3.5 space-y-3">
                {/* Sync Status Row */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs flex items-start gap-2">
                  {isSyncActive ? (
                    <>
                      <Loader2
                        className="w-4 h-4 text-indigo-600 animate-spin shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-semibold text-slate-900">
                          {syncStatus?.state === 'queued'
                            ? 'Synchronisierung gestartet…'
                            : 'Synchronisierung läuft…'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Nächste 50 Auktionen werden sanft abgerufen.
                        </p>
                      </div>
                    </>
                  ) : isAllSynced ? (
                    <>
                      <CheckCircle2
                        className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-semibold text-emerald-900">
                          Alle Auktionen synchronisiert
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Morgen ist automatisch ein neuer Abruf möglich.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <RefreshCw
                        className="w-4 h-4 text-slate-500 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-semibold text-slate-900">
                          {typeof syncStatus?.remaining_pending === 'number' &&
                          syncStatus.remaining_pending > 0
                            ? `Noch ${syncStatus.remaining_pending} Auktionen ausstehend`
                            : 'Bereit für manuellen Sync'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Lädt maximal 50 neue oder geänderte Termine.
                        </p>
                      </div>
                    </>
                  )}
                </div>

                {/* Action Button (greyed out when all_synced or active) */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canTrigger}
                  onClick={onTriggerSync}
                  className={`w-full h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition ${
                    canTrigger
                      ? 'bg-indigo-600 border-indigo-600 text-white hover:bg-indigo-700 cursor-pointer'
                      : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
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
                  <p className="text-[11px] text-red-600 font-medium" role="alert">
                    {syncError}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Compact mobile badge */}
        <span
          className="inline-flex sm:hidden items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200"
          title="100% Lokal · DSGVO"
        >
          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
          DSGVO
        </span>

        {/* Mobile List / Map Toggle */}
        <div
          className="flex lg:hidden items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200"
          role="tablist"
          aria-label="Ansicht wechseln"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'list'}
            onClick={() => onMobileViewChange('list')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              mobileView === 'list'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Liste</span>
            <span className="text-[10px] text-slate-500 tabular-nums">
              {total}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileView === 'map'}
            onClick={() => onMobileViewChange('map')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              mobileView === 'map'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Karte</span>
            <span className="text-[10px] text-slate-500 tabular-nums">
              {geocodedCount}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
