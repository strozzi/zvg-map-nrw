import {
  Camera,
  FileText,
  Info,
  MapPin,
  Sparkles,
  TrendingDown,
  Zap,
} from 'lucide-react';
import type { OpportunityItem, PriceMode } from '../types';
import { formatEur, formatTermin, getCategoryMeta } from '../utils/format';

export const BUDGET_PRESETS: { label: string; value: number | null }[] = [
  { label: 'Alle', value: null },
  { label: '≤ 150 T€', value: 150_000 },
  { label: '≤ 250 T€', value: 250_000 },
  { label: '≤ 400 T€', value: 400_000 },
];

interface ChancenRadarProps {
  opportunities: OpportunityItem[];
  priceMode: PriceMode;
  maxBudgetEur: number | null;
  onMaxBudgetChange: (budget: number | null) => void;
  onOpenDetail: (id: string) => void;
  onShowOnMap: (id: string) => void;
}

function getScoreBadgeClass(score: number): string {
  if (score >= 75) {
    return 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-500/25';
  }
  if (score >= 55) {
    return 'bg-gradient-to-br from-indigo-500 to-fuchsia-600 text-white shadow-indigo-500/25';
  }
  return 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100';
}

export function ChancenRadar({
  opportunities,
  priceMode,
  maxBudgetEur,
  onMaxBudgetChange,
  onOpenDetail,
  onShowOnMap,
}: ChancenRadarProps) {
  return (
    <section
      aria-label="Chancen-Radar"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm"
    >
      {/* Top gradient accent */}
      <div
        className="h-1 w-full bg-gradient-to-r from-indigo-500 via-fuchsia-500 to-amber-500"
        aria-hidden="true"
      />

      <div className="p-4 sm:p-5 space-y-4">
        {/* Header + Budget Quick-Filter Pills */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 via-fuchsia-500 to-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-tight">
                Chancen-Radar
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Objekte mit starkem Preis-Leistungs-Signal im gewählten Budget
                (Preisbasis: {priceMode} %)
              </p>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Budget-Schnellfilter Chancen-Radar"
          >
            {BUDGET_PRESETS.map((preset) => {
              const active = maxBudgetEur === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onMaxBudgetChange(preset.value)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white border-transparent shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-violet-400 dark:hover:border-violet-500'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Opportunity Cards Grid */}
        {opportunities.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 py-8 px-4 text-center">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              Keine Treffer in diesem Budget-Fenster
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Erhöhe das Budget oder passe Zeitraum, Region bzw. Objektart an.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {opportunities.map((item) => {
              const cat = getCategoryMeta(item.objektart_kategorie);
              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-3 hover:border-violet-300 dark:hover:border-violet-600 transition"
                >
                  <div className="space-y-2.5">
                    {/* Top row: Score badge + Category + Discount */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 shadow-sm ${getScoreBadgeClass(item.score)}`}
                          title="Transparenter Chancen-Score (0–100)"
                        >
                          <span className="text-sm font-extrabold leading-none tabular-nums">
                            {item.score}
                          </span>
                          <span className="text-[9px] uppercase font-bold tracking-wider opacity-90">
                            Score
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${cat.badgeClass}`}
                            >
                              {cat.shortLabel}
                            </span>
                            {typeof item.discount_pct === 'number' &&
                              item.discount_pct > 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 tabular-nums">
                                  <TrendingDown
                                    className="w-3 h-3"
                                    aria-hidden="true"
                                  />
                                  –{Math.round(item.discount_pct)} %
                                </span>
                              )}
                          </div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate mt-1">
                            AG {item.amtsgericht}
                            {item.ort ? ` · ${item.ort}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {formatTermin(item.termin_iso, item.termin_raw)}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Price row */}
                    <div className="grid grid-cols-3 gap-1.5 text-center rounded-lg bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700/60 p-2">
                      <div>
                        <p className="text-[10px] font-medium text-slate-400">
                          Verkehrswert
                        </p>
                        <p className="text-xs font-extrabold text-slate-900 dark:text-white tabular-nums">
                          {formatEur(item.verkehrswert_eur)}
                        </p>
                      </div>
                      <div className="border-x border-slate-200/80 dark:border-slate-700/60">
                        <p className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                          70 %-Grenze
                        </p>
                        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {formatEur(item.grenze_70_eur)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                          50 %-Grenze
                        </p>
                        <p className="text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                          {formatEur(item.grenze_50_eur)}
                        </p>
                      </div>
                    </div>

                    {/* Reason pills */}
                    <div className="flex flex-wrap items-center gap-1">
                      {item.wertgrenzen_weggefallen && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          <Zap className="w-3 h-3" aria-hidden="true" />
                          Wertgrenzen weggefallen
                        </span>
                      )}
                      {item.has_gutachten && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          <FileText className="w-3 h-3" aria-hidden="true" />
                          Gutachten
                        </span>
                      )}
                      {item.has_photos && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                          <Camera className="w-3 h-3" aria-hidden="true" />
                          Fotos
                        </span>
                      )}
                      {item.reasons
                        .filter(
                          (r) =>
                            !r.includes('Wertgrenzen') &&
                            !r.includes('Gutachten') &&
                            !r.includes('Foto'),
                        )
                        .slice(0, 2)
                        .map((reason) => (
                          <span
                            key={reason}
                            className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                          >
                            {reason}
                          </span>
                        ))}
                    </div>
                  </div>

                  {/* 1-click Actions */}
                  <div className="flex items-center gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(item.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-fuchsia-600 hover:from-indigo-500 hover:to-fuchsia-500 text-white text-xs font-semibold shadow-sm transition"
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      Details
                    </button>
                    <button
                      type="button"
                      onClick={() => onShowOnMap(item.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-violet-400 hover:text-violet-700 dark:hover:text-violet-300 text-xs font-semibold transition"
                    >
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      Karte
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Legal disclaimer */}
        <p className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
          <Info
            className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>
            Orientierungshilfe auf Basis amtlicher Verkehrswerte — keine Rechts-
            oder Anlageberatung.
          </span>
        </p>
      </div>
    </section>
  );
}
