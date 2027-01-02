import { useEffect } from 'react';
import {
  BarChart3,
  List,
  Map as MapIcon,
  Settings,
  X,
} from 'lucide-react';
import type { AppPage } from '../types';
import type { MobileView } from './Header';
import { BrandLogo, BrandWordmark } from './BrandLogo';

interface MobileMenuDrawerProps {
  open: boolean;
  onClose: () => void;
  activePage: AppPage;
  mobileView: MobileView;
  total: number;
  geocodedCount: number;
  isSyncActive: boolean;
  hasCustomSettings: boolean;
  onSelectDiscoverView: (view: MobileView) => void;
  onSelectStats: () => void;
  onOpenSettings: () => void;
}

export function MobileMenuDrawer({
  open,
  onClose,
  activePage,
  mobileView,
  total,
  geocodedCount,
  isSyncActive,
  hasCustomSettings,
  onSelectDiscoverView,
  onSelectStats,
  onOpenSettings,
}: MobileMenuDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isListActive = activePage === 'discover' && mobileView === 'list';
  const isMapActive = activePage === 'discover' && mobileView === 'map';
  const isStatsActive = activePage === 'stats';

  return (
    <div
      className="fixed inset-0 z-50 lg:hidden flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Menü"
    >
      {/* Backdrop */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Menü schließen"
        className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1px] transition-opacity"
      />

      {/* Slide-over Panel */}
      <aside className="relative w-full max-w-[300px] h-full bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Top Gradient Accent */}
        <div
          className="h-[3px] w-full bg-gradient-to-r from-indigo-600 via-fuchsia-500 to-amber-500 shrink-0"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="shrink-0 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size="sm" />
            <span className="text-base leading-none truncate">
              <BrandWordmark />
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Menü schließen"
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation Content */}
        <div className="flex-1 overflow-y-auto zvg-scroll p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5">
          {/* Ansichten */}
          <div className="space-y-2">
            <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Ansichten
            </p>
            <div className="space-y-1.5">
              <button
                type="button"
                aria-current={isListActive ? 'page' : undefined}
                onClick={() => {
                  onSelectDiscoverView('list');
                  onClose();
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-sm font-semibold transition ${
                  isListActive
                    ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <List className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>Liste</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                    isListActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {total}
                </span>
              </button>

              <button
                type="button"
                aria-current={isMapActive ? 'page' : undefined}
                onClick={() => {
                  onSelectDiscoverView('map');
                  onClose();
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-sm font-semibold transition ${
                  isMapActive
                    ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <MapIcon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>Karte</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                    isMapActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {geocodedCount}
                </span>
              </button>

              <button
                type="button"
                aria-current={isStatsActive ? 'page' : undefined}
                onClick={() => {
                  onSelectStats();
                  onClose();
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-sm font-semibold transition ${
                  isStatsActive
                    ? 'bg-gradient-to-r from-indigo-600 via-fuchsia-600 to-amber-500 text-white shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <BarChart3 className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>Statistiken</span>
                </span>
              </button>
            </div>
          </div>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Einstellungen */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
            className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-800 dark:text-slate-100 hover:border-violet-300 dark:hover:border-violet-600 flex items-center justify-between gap-3 text-sm font-semibold transition"
          >
            <span className="inline-flex items-center gap-3">
              <Settings
                className={`w-5 h-5 shrink-0 ${
                  isSyncActive
                    ? 'animate-spin text-fuchsia-600 dark:text-fuchsia-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span>Einstellungen</span>
            </span>
            {isSyncActive ? (
              <span className="h-2.5 w-2.5 rounded-full bg-fuchsia-500" aria-hidden="true" />
            ) : hasCustomSettings ? (
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
            ) : null}
          </button>
        </div>
      </aside>
    </div>
  );
}
