import { Clock, Download, List, Map as MapIcon, ShieldCheck } from 'lucide-react';
import type { ListingSummary, ScrapeRunInfo } from '../types';
import { exportListingsCsv } from '../utils/exportCsv';
import { formatDateTime } from '../utils/format';

export type MobileView = 'list' | 'map';

interface HeaderProps {
  total: number;
  geocodedCount: number;
  listings: ListingSummary[];
  lastScrapeRun: ScrapeRunInfo | null;
  mobileView: MobileView;
  onMobileViewChange: (view: MobileView) => void;
  isLoading: boolean;
}

export function Header({
  total,
  geocodedCount,
  listings,
  lastScrapeRun,
  mobileView,
  onMobileViewChange,
  isLoading,
}: HeaderProps) {
  const scrapeTimestamp =
    lastScrapeRun?.finished_at || lastScrapeRun?.started_at || null;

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

      {/* Stats + Mobile View Toggle */}
      <div className="flex items-center gap-2 sm:gap-4 shrink-0">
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
            className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 border-l border-slate-200 pl-4"
            title={`Letzter Datenabruf (${lastScrapeRun?.status ?? 'unbekannt'})`}
          >
            <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Stand: {formatDateTime(scrapeTimestamp)}</span>
          </div>
        )}

        {/* CSV Export */}
        <button
          type="button"
          onClick={() => exportListingsCsv(listings)}
          disabled={isLoading || listings.length === 0}
          title={
            listings.length === 0
              ? 'Keine Objekte zum Exportieren vorhanden'
              : `${listings.length} gefilterte Objekte als CSV exportieren`
          }
          aria-label="Trefferliste als CSV exportieren"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>CSV</span>
        </button>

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
