import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  BarChart3,
  Building2,
  Calendar,
  ChevronDown,
  Clock,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  TrendingDown,
  Wallet,
  X,
} from 'lucide-react';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type ChartConfiguration,
} from 'chart.js';
import { fetchStats } from '../api';
import { ChancenRadar } from './ChancenRadar';
import type {
  FiltersResponse,
  PriceMode,
  StatsQueryParams,
  StatsResponse,
  StatsStatus,
  StatsTimeframe,
} from '../types';
import {
  CATEGORY_ORDER,
  formatEur,
  formatEurCompact,
  getCategoryMeta,
} from '../utils/format';

// Tree-shaken Chart.js registration — 100% locally bundled, zero external calls
Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
);

const TIMEFRAME_OPTIONS: { value: StatsTimeframe; label: string }[] = [
  { value: 'upcoming', label: 'Kommende' },
  { value: '30d', label: '30 Tage' },
  { value: '3m', label: '3 Monate' },
  { value: '12m', label: '12 Monate' },
  { value: 'all', label: 'Alle' },
];

const PRICE_MODE_META: Record<
  PriceMode,
  {
    label: string;
    short: string;
    hex: string;
    hexSoft: string;
    hexDim: string;
    activeClass: string;
    badgeClass: string;
    borderAccent: string;
  }
> = {
  100: {
    label: 'Verkehrswert (100 %)',
    short: '100 %',
    hex: '#6366f1',
    hexSoft: 'rgba(99, 102, 241, 0.16)',
    hexDim: 'rgba(148, 163, 184, 0.35)',
    activeClass: 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm',
    badgeClass:
      'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    borderAccent: 'from-indigo-500 to-violet-500',
  },
  70: {
    label: '70 %-Grenze',
    short: '70 %',
    hex: '#059669',
    hexSoft: 'rgba(5, 150, 105, 0.18)',
    hexDim: 'rgba(148, 163, 184, 0.35)',
    activeClass: 'bg-emerald-600 text-white shadow-sm',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    borderAccent: 'from-emerald-500 to-teal-500',
  },
  50: {
    label: '50 %-Grenze',
    short: '50 %',
    hex: '#d97706',
    hexSoft: 'rgba(217, 119, 6, 0.18)',
    hexDim: 'rgba(148, 163, 184, 0.35)',
    activeClass: 'bg-amber-600 text-white shadow-sm',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    borderAccent: 'from-amber-500 to-orange-500',
  },
};

function useIsDarkMode(): boolean {
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : false,
  );
  useEffect(() => {
    const el = document.documentElement;
    const observer = new MutationObserver(() => {
      setDark(el.classList.contains('dark'));
    });
    observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

interface ChartCanvasProps {
  config: ChartConfiguration;
  ariaLabel: string;
  isEmpty?: boolean;
  emptyText?: string;
}

function ChartCanvas({
  config,
  ariaLabel,
  isEmpty = false,
  emptyText = 'Keine Daten im aktuellen Filter.',
}: ChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || isEmpty) return;

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    chartRef.current = new Chart(canvas, config);

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [config, isEmpty]);

  if (isEmpty) {
    return (
      <div className="h-[280px] flex flex-col items-center justify-center text-center text-slate-400 dark:text-slate-500 gap-2 px-4">
        <BarChart3 className="w-7 h-7 opacity-40" aria-hidden="true" />
        <p className="text-xs font-medium">{emptyText}</p>
      </div>
    );
  }

  return (
    <div className="relative h-[280px] w-full">
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel} />
    </div>
  );
}

interface ChartCardProps {
  title: string;
  subtitle: string;
  badge?: ReactNode;
  hint?: string;
  children: ReactNode;
}

function ChartCard({ title, subtitle, badge, hint, children }: ChartCardProps) {
  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
            {title}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {subtitle}
          </p>
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>
      {children}
      {hint && (
        <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-snug">
          {hint}
        </p>
      )}
    </section>
  );
}

export interface StatsDrilldown {
  kategorie?: string;
  minValue?: string;
  maxValue?: string;
  amtsgericht?: string;
}

interface StatsViewProps {
  filterOptions: FiltersResponse | null;
  onDrilldown: (patch: StatsDrilldown) => void;
  onOpenDetail: (id: string) => void;
  onShowOnMap: (id: string) => void;
}

const DEFAULT_STATS_PARAMS: StatsQueryParams = {
  timeframe: 'upcoming',
  amtsgerichte: [],
  kategorien: [],
  status: 'active',
  priceMode: 100,
};

export function StatsView({
  filterOptions,
  onDrilldown,
  onOpenDetail,
  onShowOnMap,
}: StatsViewProps) {
  const isDark = useIsDarkMode();
  const [params, setParams] = useState<StatsQueryParams>(DEFAULT_STATS_PARAMS);
  const [maxBudgetEur, setMaxBudgetEur] = useState<number | null>(null);
  const [data, setData] = useState<StatsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [courtMenuOpen, setCourtMenuOpen] = useState(false);
  const [courtQuery, setCourtQuery] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [showCharts, setShowCharts] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const courtPopoverRef = useRef<HTMLDivElement | null>(null);

  const effectiveParams = useMemo<StatsQueryParams>(
    () => ({ ...params, maxBudgetEur }),
    [params, maxBudgetEur],
  );

  // Fetch /api/stats whenever filters or budget change
  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    fetchStats(effectiveParams, controller.signal)
      .then((res) => {
        setData(res);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Statistiken konnten nicht geladen werden.',
        );
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [effectiveParams, reloadToken]);

  // Close court popover on outside click
  useEffect(() => {
    if (!courtMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        courtPopoverRef.current &&
        !courtPopoverRef.current.contains(e.target as Node)
      ) {
        setCourtMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [courtMenuOpen]);

  const courtOptions = useMemo(() => {
    const all = filterOptions?.amtsgerichte ?? [];
    const q = courtQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter((opt) => opt.name.toLowerCase().includes(q));
  }, [filterOptions?.amtsgerichte, courtQuery]);

  const modeMeta = PRICE_MODE_META[params.priceMode];
  const hasRegionFilter = params.amtsgerichte.length > 0;
  const isDefault =
    params.timeframe === DEFAULT_STATS_PARAMS.timeframe &&
    params.amtsgerichte.length === 0 &&
    params.kategorien.length === 0 &&
    params.status === DEFAULT_STATS_PARAMS.status &&
    params.priceMode === DEFAULT_STATS_PARAMS.priceMode;

  const textColor = isDark ? '#cbd5e1' : '#475569';
  const mutedTextColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark
    ? 'rgba(148, 163, 184, 0.14)'
    : 'rgba(148, 163, 184, 0.22)';
  const tooltipBg = isDark ? '#0f172a' : '#1e293b';

  const densityConfig = useMemo<ChartConfiguration>(() => {
    const items = (data?.density_by_region ?? []).slice(0, 10);
    return {
      type: 'bar',
      data: {
        labels: items.map((d) => d.region),
        datasets: [
          {
            label: 'Auktionen / 100.000 Einw.',
            data: items.map((d) => d.per_100k ?? 0),
            backgroundColor: items.map((d) =>
              !hasRegionFilter || d.selected ? '#7c3aed' : modeMeta.hexDim,
            ),
            hoverBackgroundColor: '#c026d3',
            borderRadius: 6,
            borderSkipped: false,
            barThickness: 18,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            callbacks: {
              label: (ctx) => {
                const item = items[ctx.dataIndex];
                if (!item) return '';
                const pop = item.population
                  ? ` (${item.count} Obj. / ${item.population.toLocaleString('de-DE')} Einw.)`
                  : ` (${item.count} Obj.)`;
                return `${(item.per_100k ?? 0).toLocaleString('de-DE', { maximumFractionDigits: 2 })} je 100k${pop}`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: { color: mutedTextColor, font: { size: 11 } },
          },
          y: {
            grid: { display: false },
            ticks: { color: textColor, font: { size: 11, weight: 'bold' } },
          },
        },
      },
    };
  }, [data?.density_by_region, gridColor, hasRegionFilter, modeMeta.hexDim, mutedTextColor, textColor, tooltipBg]);

  const bucketsConfig = useMemo<ChartConfiguration>(() => {
    const items = data?.value_buckets ?? [];
    return {
      type: 'bar',
      data: {
        labels: items.map((b) => b.label),
        datasets: [
          {
            label: `Objekte (${modeMeta.short})`,
            data: items.map((b) => b.count),
            backgroundColor: modeMeta.hex,
            hoverBackgroundColor: '#c026d3',
            borderRadius: 8,
            borderSkipped: false,
            maxBarThickness: 56,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          const hit = elements[0];
          if (!hit) return;
          const bucket = items[hit.index];
          if (!bucket) return;
          onDrilldown({
            minValue: bucket.min_eur ? String(Math.round(bucket.min_eur)) : '',
            maxValue: bucket.max_eur ? String(Math.round(bucket.max_eur)) : '',
          });
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            callbacks: {
              label: (ctx) => `${ctx.parsed.y} Objekte (Klick: filtern)`,
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: textColor, font: { size: 11 } },
          },
          y: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: { color: mutedTextColor, precision: 0, font: { size: 11 } },
          },
        },
      },
    };
  }, [data?.value_buckets, gridColor, modeMeta.hex, modeMeta.short, mutedTextColor, onDrilldown, textColor, tooltipBg]);

  const medianRegionConfig = useMemo<ChartConfiguration>(() => {
    const items = (data?.median_by_region ?? []).slice(0, 10);
    return {
      type: 'bar',
      data: {
        labels: items.map((r) => r.region),
        datasets: [
          {
            label: `Median (${modeMeta.short})`,
            data: items.map((r) => r.median_eur),
            backgroundColor: items.map((r) =>
              !hasRegionFilter || r.selected ? modeMeta.hex : modeMeta.hexDim,
            ),
            hoverBackgroundColor: '#c026d3',
            borderRadius: 6,
            borderSkipped: false,
            barThickness: 18,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            callbacks: {
              label: (ctx) => {
                const item = items[ctx.dataIndex];
                return `${formatEur(item?.median_eur)} (${item?.count ?? 0} Obj.)`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: {
              color: mutedTextColor,
              font: { size: 11 },
              callback: (val) => formatEurCompact(Number(val)),
            },
          },
          y: {
            grid: { display: false },
            ticks: { color: textColor, font: { size: 11, weight: 'bold' } },
          },
        },
      },
    };
  }, [data?.median_by_region, gridColor, hasRegionFilter, modeMeta.hex, modeMeta.hexDim, modeMeta.short, mutedTextColor, textColor, tooltipBg]);

  const categoryMixConfig = useMemo<ChartConfiguration>(() => {
    const items = (data?.by_category ?? []).filter((c) => c.count > 0);
    return {
      type: 'doughnut',
      data: {
        labels: items.map((c) => `${c.label} (${c.count})`),
        datasets: [
          {
            data: items.map((c) => c.count),
            backgroundColor: items.map((c) => getCategoryMeta(c.key).hex),
            borderColor: isDark ? '#0f172a' : '#ffffff',
            borderWidth: 2,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        onClick: (_evt, elements) => {
          const hit = elements[0];
          if (!hit) return;
          const cat = items[hit.index];
          if (cat) onDrilldown({ kategorie: cat.key });
        },
        plugins: {
          legend: {
            position: 'right',
            labels: {
              color: textColor,
              boxWidth: 12,
              boxHeight: 12,
              padding: 12,
              font: { size: 11 },
            },
          },
          tooltip: {
            backgroundColor: tooltipBg,
            callbacks: {
              label: (ctx) => {
                const item = items[ctx.dataIndex];
                return `${item?.label}: ${item?.count} (${item?.share_pct}%)`;
              },
            },
          },
        },
      },
    };
  }, [data?.by_category, isDark, onDrilldown, textColor, tooltipBg]);

  const timelineConfig = useMemo<ChartConfiguration>(() => {
    const items = data?.timeline ?? [];
    return {
      type: 'line',
      data: {
        labels: items.map((t) => t.label),
        datasets: [
          {
            label: 'Neu eingestellt',
            data: items.map((t) => t.new_count),
            borderColor: '#4f46e5',
            backgroundColor: 'rgba(79, 70, 229, 0.14)',
            tension: 0.35,
            fill: true,
            pointRadius: 3,
            pointHoverRadius: 5,
            borderWidth: 2.5,
          },
          {
            label: 'Aufgehoben',
            data: items.map((t) => t.cancelled_count),
            borderColor: '#ef4444',
            backgroundColor: 'rgba(239, 68, 68, 0.10)',
            tension: 0.35,
            fill: true,
            pointRadius: 3,
            pointHoverRadius: 5,
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              color: textColor,
              boxWidth: 10,
              boxHeight: 10,
              usePointStyle: true,
              font: { size: 11 },
            },
          },
          tooltip: { backgroundColor: tooltipBg },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: mutedTextColor, font: { size: 11 } },
          },
          y: {
            beginAtZero: true,
            grid: { color: gridColor },
            ticks: { color: mutedTextColor, precision: 0, font: { size: 11 } },
          },
        },
      },
    };
  }, [data?.timeline, gridColor, mutedTextColor, textColor, tooltipBg]);

  const cancelRateConfig = useMemo<ChartConfiguration>(() => {
    const items = (data?.cancel_rate_by_category ?? []).filter(
      (c) => c.total_count > 0,
    );
    return {
      type: 'bar',
      data: {
        labels: items.map((c) => c.label),
        datasets: [
          {
            label: 'Aufhebungsquote (%)',
            data: items.map((c) => c.cancel_rate_pct),
            backgroundColor: items.map((c) =>
              c.cancel_rate_pct >= 25
                ? '#ef4444'
                : c.cancel_rate_pct >= 12
                  ? '#f59e0b'
                  : '#10b981',
            ),
            borderRadius: 6,
            borderSkipped: false,
            barThickness: 18,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: tooltipBg,
            callbacks: {
              label: (ctx) => {
                const item = items[ctx.dataIndex];
                return `${item?.cancel_rate_pct}% (${item?.cancelled_count} von ${item?.total_count})`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            suggestedMax: 40,
            grid: { color: gridColor },
            ticks: {
              color: mutedTextColor,
              font: { size: 11 },
              callback: (val) => `${val} %`,
            },
          },
          y: {
            grid: { display: false },
            ticks: { color: textColor, font: { size: 11, weight: 'bold' } },
          },
        },
      },
    };
  }, [data?.cancel_rate_by_category, gridColor, mutedTextColor, textColor, tooltipBg]);

  const toggleCourt = (name: string) => {
    setParams((prev) => {
      const exists = prev.amtsgerichte.includes(name);
      return {
        ...prev,
        amtsgerichte: exists
          ? prev.amtsgerichte.filter((c) => c !== name)
          : [...prev.amtsgerichte, name],
      };
    });
  };

  const kpis = data?.kpis;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto zvg-scroll bg-slate-50 dark:bg-slate-950">
      {/* Sticky Filter Bar */}
      <div className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                Statistiken &amp; Marktanalyse
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wo gibt es viele oder günstige Zwangsversteigerungen? Alle Preise
                basieren auf dem amtlichen Schätzwert.
              </p>
            </div>

            {/* Price-mode segmented toggle with color-coded feedback */}
            <div
              className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              role="group"
              aria-label="Preisbasis umschalten"
            >
              {([100, 70, 50] as PriceMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={params.priceMode === mode}
                  onClick={() => setParams((prev) => ({ ...prev, priceMode: mode }))}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                    params.priceMode === mode
                      ? PRICE_MODE_META[mode].activeClass
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {mode === 100
                    ? 'Schätzwert (100 %)'
                    : mode === 70
                      ? 'Richtwert 70 %'
                      : 'Untergrenze 50 %'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframe chips */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {TIMEFRAME_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={params.timeframe === opt.value}
                  onClick={() =>
                    setParams((prev) => ({ ...prev, timeframe: opt.value }))
                  }
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${
                    params.timeframe === opt.value
                      ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-500'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Amtsgericht searchable multi-select */}
            <div className="relative" ref={courtPopoverRef}>
              <button
                type="button"
                onClick={() => setCourtMenuOpen((open) => !open)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  hasRegionFilter
                    ? 'bg-violet-50 dark:bg-violet-950/60 border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {params.amtsgerichte.length === 0
                    ? 'Gesamt-NRW'
                    : `${params.amtsgerichte.length} Amtsgericht${params.amtsgerichte.length > 1 ? 'e' : ''}`}
                </span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {courtMenuOpen && (
                <div className="absolute left-0 mt-1.5 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl z-40 p-2">
                  <div className="relative mb-2">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={courtQuery}
                      onChange={(e) => setCourtQuery(e.target.value)}
                      placeholder="Amtsgericht suchen…"
                      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500"
                    />
                    {courtQuery && (
                      <button
                        type="button"
                        onClick={() => setCourtQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label="Suche leeren"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="max-h-56 overflow-y-auto zvg-scroll space-y-0.5">
                    {courtOptions.length === 0 ? (
                      <p className="text-xs text-slate-400 px-2 py-3 text-center">
                        Kein Amtsgericht gefunden
                      </p>
                    ) : (
                      courtOptions.map((opt) => {
                        const checked = params.amtsgerichte.includes(opt.name);
                        return (
                          <button
                            key={opt.name}
                            type="button"
                            onClick={() => toggleCourt(opt.name)}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs text-left transition ${
                              checked
                                ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 font-semibold'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="truncate">{opt.name}</span>
                            <span className="tabular-nums text-[11px] text-slate-400 shrink-0">
                              {opt.count}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                  {params.amtsgerichte.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setParams((prev) => ({ ...prev, amtsgerichte: [] }))
                      }
                      className="w-full mt-2 pt-1.5 border-t border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                    >
                      Auswahl aufheben (Gesamt-NRW)
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Category select */}
            <select
              aria-label="Objektart filtern"
              value={params.kategorien[0] ?? ''}
              onChange={(e) =>
                setParams((prev) => ({
                  ...prev,
                  kategorien: e.target.value ? [e.target.value] : [],
                }))
              }
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500"
            >
              <option value="">Alle Objektarten</option>
              {CATEGORY_ORDER.map((key) => (
                <option key={key} value={key}>
                  {getCategoryMeta(key).label}
                </option>
              ))}
            </select>

            {/* Status toggle */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              role="group"
              aria-label="Status filtern"
            >
              {([
                { value: 'active', label: 'Nur Aktive' },
                { value: 'all', label: 'Alle inkl. Aufgehoben' },
              ] as { value: StatsStatus; label: string }[]).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={params.status === opt.value}
                  onClick={() =>
                    setParams((prev) => ({ ...prev, status: opt.value }))
                  }
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                    params.status === opt.value
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {!isDefault && (
              <button
                type="button"
                onClick={() => setParams(DEFAULT_STATS_PARAMS)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Zurücksetzen
              </button>
            )}

            {isLoading && (
              <span className="inline-flex items-center gap-1 text-xs text-violet-600 dark:text-violet-400 font-medium ml-auto">
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Aktualisiere…
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6">
        {error ? (
          <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Statistiken konnten nicht geladen werden
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {error}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReloadToken((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-indigo-700 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Erneut versuchen
            </button>
          </div>
        ) : (
          <>
            {/* Row 1: 4 KPI cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              {/* KPI 1: Active & Volume */}
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                <div
                  className={`h-1 w-full absolute top-0 left-0 bg-gradient-to-r ${modeMeta.borderAccent}`}
                  aria-hidden="true"
                />
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Aktive Angebote
                    </p>
                    <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {kpis ? kpis.active_count.toLocaleString('de-DE') : '—'}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 tabular-nums">
                  Volumen:{' '}
                  <strong className="font-bold">
                    {kpis ? formatEurCompact(kpis.total_volume_eur) : '—'}
                  </strong>{' '}
                  <span className="text-slate-400">({modeMeta.short})</span>
                </p>
              </div>

              {/* KPI 2: Median value */}
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                <div
                  className={`h-1 w-full absolute top-0 left-0 bg-gradient-to-r ${modeMeta.borderAccent}`}
                  aria-hidden="true"
                />
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Typischer Preis (Median)
                    </p>
                    <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {kpis ? formatEur(kpis.median_eur) : '—'}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <Wallet className="w-5 h-5" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 tabular-nums">
                  Ø-Wert: {kpis ? formatEur(kpis.avg_eur) : '—'}
                </p>
              </div>

              {/* KPI 3: Cancellation rate */}
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                <div
                  className="h-1 w-full absolute top-0 left-0 bg-gradient-to-r from-rose-500 to-amber-500"
                  aria-hidden="true"
                />
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Abgesagte Termine
                    </p>
                    <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {kpis
                        ? `${kpis.cancelled_ratio_pct.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`
                        : '—'}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                    <TrendingDown className="w-5 h-5" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 tabular-nums">
                  {kpis
                    ? `${kpis.cancelled_count} aufgehoben · inkl. Aktive`
                    : '—'}
                </p>
              </div>

              {/* KPI 4: Avg lead time */}
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                <div
                  className="h-1 w-full absolute top-0 left-0 bg-gradient-to-r from-violet-500 to-fuchsia-500"
                  aria-hidden="true"
                />
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Vorlauf bis Termin
                    </p>
                    <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {kpis?.avg_lead_time_days != null
                        ? `${kpis.avg_lead_time_days.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Tage`
                        : 'k. A.'}
                    </p>
                  </div>
                  <div className="w-9 h-9 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-950/60 text-fuchsia-600 dark:text-fuchsia-300 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 tabular-nums flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  {kpis
                    ? `${kpis.docs_ratio_pct.toFixed(0)} % mit Doks · ${kpis.no_limits_ratio_pct.toFixed(0)} % o. Grenzen`
                    : '—'}
                </p>
              </div>
            </div>

            {/* Chancen-Radar (Task 3/3) */}
            <ChancenRadar
              opportunities={data?.opportunities ?? []}
              priceMode={params.priceMode}
              maxBudgetEur={maxBudgetEur}
              onMaxBudgetChange={setMaxBudgetEur}
              onOpenDetail={onOpenDetail}
              onShowOnMap={onShowOnMap}
            />

            {/* Collapsible Detail Charts section (open on desktop, collapsed on mobile) */}
            <div className="space-y-3">
              <button
                type="button"
                aria-expanded={showCharts}
                onClick={() => setShowCharts((open) => !open)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-violet-300 dark:hover:border-violet-700 transition text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <BarChart3
                    className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <span className="block text-sm font-bold text-slate-900 dark:text-white">
                      Detail-Diagramme &amp; Markttrends
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {showCharts
                        ? '6 Detail-Diagramme ausblenden'
                        : '6 Detail-Diagramme anzeigen (Regionen, Preisverteilung, Trend)'}
                    </span>
                  </div>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                    showCharts ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {showCharts && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Row 2 left: Density per 100k */}
              <ChartCard
                title="Auktionen pro 100.000 Einwohner"
                subtitle="Top 10 NRW-Kreise / kreisfreie Städte"
                badge={
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800">
                    IT.NRW lokal
                  </span>
                }
                hint={
                  hasRegionFilter
                    ? 'Ausgewählte Bezirke sind violett hervorgehoben; übrige Regionen bleiben als Vergleichskontext sichtbar.'
                    : 'Normiert auf lokale IT.NRW-Einwohnerdaten — keine externen API-Abfragen.'
                }
              >
                <ChartCanvas
                  config={densityConfig}
                  ariaLabel="Balkendiagramm Auktionen pro 100.000 Einwohner"
                  isEmpty={(data?.density_by_region?.length ?? 0) === 0}
                />
              </ChartCard>

              {/* Row 2 right: Value buckets histogram */}
              <ChartCard
                title="Budget- &amp; Preisklassen-Verteilung"
                subtitle={`Anzahl Objekte nach ${modeMeta.label}`}
                badge={
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${modeMeta.badgeClass}`}
                  >
                    {modeMeta.short}
                  </span>
                }
                hint="Klick auf einen Balken öffnet die Hauptansicht mit passendem Preisfilter."
              >
                <ChartCanvas
                  config={bucketsConfig}
                  ariaLabel="Histogramm Budget- und Preisklassen-Verteilung"
                  isEmpty={
                    (data?.value_buckets?.every((b) => b.count === 0) ?? true)
                  }
                />
              </ChartCard>

              {/* Row 3 left: Median price by region */}
              <ChartCard
                title="Median-Preisniveau nach Region"
                subtitle={`Vergleich der Median-Werte (${modeMeta.short})`}
                badge={
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${modeMeta.badgeClass}`}
                  >
                    {modeMeta.short}
                  </span>
                }
                hint={
                  hasRegionFilter
                    ? 'Vergleichskontext bleibt sichtbar — ausgewählte Regionen sind farblich hervorgehoben.'
                    : undefined
                }
              >
                <ChartCanvas
                  config={medianRegionConfig}
                  ariaLabel="Balkendiagramm Median-Preisniveau nach Region"
                  isEmpty={(data?.median_by_region?.length ?? 0) === 0}
                />
              </ChartCard>

              {/* Row 3 right: Category mix doughnut */}
              <ChartCard
                title="Objektarten-Mix"
                subtitle="Verteilung nach Immobilienkategorie"
                hint="Klick auf ein Segment filtert direkt in der Ansicht „Entdecken“."
              >
                <ChartCanvas
                  config={categoryMixConfig}
                  ariaLabel="Donut-Diagramm Objektarten-Mix"
                  isEmpty={
                    (data?.by_category?.every((c) => c.count === 0) ?? true)
                  }
                />
              </ChartCard>

              {/* Row 4 left: Market trend timeline */}
              <ChartCard
                title="Markt-Trend im Zeitverlauf"
                subtitle="Monatliche Neu-Erfassungen vs. Aufhebungen"
              >
                <ChartCanvas
                  config={timelineConfig}
                  ariaLabel="Liniendiagramm Markt-Trend im Zeitverlauf"
                  isEmpty={(data?.timeline?.length ?? 0) === 0}
                />
              </ChartCard>

              {/* Row 4 right: Cancel rate by category */}
              <ChartCard
                title="Aufhebungsquote nach Objektart"
                subtitle="Ausfallrisiko je Kategorie (Basis: Aktive + Aufgehobene)"
                hint="Grün < 12 % · Gelb 12–25 % · Rot ≥ 25 %."
              >
                <ChartCanvas
                  config={cancelRateConfig}
                  ariaLabel="Balkendiagramm Aufhebungsquote nach Objektart"
                  isEmpty={
                    (data?.cancel_rate_by_category?.every(
                      (c) => c.total_count === 0,
                    ) ?? true)
                  }
                />
              </ChartCard>
                </div>
              )}
            </div>
          </>
        )}

        {/* Transparency footer */}
        <footer className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/70 p-3.5 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          <Info className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            Alle Geldwerte basieren auf den amtlichen Verkehrswerten (inkl.
            berechneter 70 %- und 50 %-Grenze). Tatsächliche Zuschlagspreise
            werden vom Justizportal nicht veröffentlicht. Einwohnerzahlen:{' '}
            {data?.population_source ?? 'IT.NRW (lokal hinterlegt)'}.
          </p>
        </footer>
      </div>
    </div>
  );
}
