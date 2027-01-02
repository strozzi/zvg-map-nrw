import { BarChart3, List, Map as MapIcon } from 'lucide-react';
import type { AppPage } from '../types';
import type { MobileView } from './Header';

interface MobileBottomNavProps {
  activePage: AppPage;
  mobileView: MobileView;
  total: number;
  geocodedCount: number;
  onSelectDiscoverView: (view: MobileView) => void;
  onSelectStats: () => void;
}

export function MobileBottomNav({
  activePage,
  mobileView,
  total,
  geocodedCount,
  onSelectDiscoverView,
  onSelectStats,
}: MobileBottomNavProps) {
  const isListActive = activePage === 'discover' && mobileView === 'list';
  const isMapActive = activePage === 'discover' && mobileView === 'map';
  const isStatsActive = activePage === 'stats';

  return (
    <nav
      aria-label="Mobile Hauptnavigation"
      className="lg:hidden shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] z-30"
    >
      <div className="grid grid-cols-3 gap-1.5 max-w-md mx-auto min-h-[54px]">
        <button
          type="button"
          aria-current={isListActive ? 'page' : undefined}
          onClick={() => onSelectDiscoverView('list')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all ${
            isListActive
              ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <span className="inline-flex items-center gap-1">
            <List className="w-4 h-4" aria-hidden="true" />
            <span className="tabular-nums text-[10px] opacity-90">{total}</span>
          </span>
          <span>Liste</span>
        </button>

        <button
          type="button"
          aria-current={isMapActive ? 'page' : undefined}
          onClick={() => onSelectDiscoverView('map')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all ${
            isMapActive
              ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <span className="inline-flex items-center gap-1">
            <MapIcon className="w-4 h-4" aria-hidden="true" />
            <span className="tabular-nums text-[10px] opacity-90">
              {geocodedCount}
            </span>
          </span>
          <span>Karte</span>
        </button>

        <button
          type="button"
          aria-current={isStatsActive ? 'page' : undefined}
          onClick={onSelectStats}
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all ${
            isStatsActive
              ? 'bg-gradient-to-r from-indigo-600 via-fuchsia-600 to-amber-500 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <BarChart3 className="w-4 h-4" aria-hidden="true" />
          <span>Statistik</span>
        </button>
      </div>
    </nav>
  );
}
