import { forwardRef } from 'react';
import {
  Ban,
  Calendar,
  FileText,
  Gavel,
  Image as ImageIcon,
  MapPin,
  MapPinOff,
  Sparkles,
} from 'lucide-react';
import type { ListingSummary } from '../types';
import {
  formatDistanceKm,
  formatEur,
  formatTermin,
  getCategoryMeta,
} from '../utils/format';
import { CategoryIcon } from './CategoryIcon';

interface ListingCardProps {
  listing: ListingSummary;
  selected: boolean;
  onSelect: (id: string) => void;
}

export const ListingCard = forwardRef<HTMLButtonElement, ListingCardProps>(
  function ListingCard({ listing, selected, onSelect }, ref) {
    const meta = getCategoryMeta(listing.objektart_kategorie);
    const isCancelled = listing.status === 'cancelled';
    const hasCoords =
      typeof listing.lat === 'number' && typeof listing.lon === 'number';
    const addressLine =
      listing.adresse ||
      [listing.plz, listing.ort].filter(Boolean).join(' ') ||
      'Adresse siehe Bekanntmachung';

    return (
      <button
        ref={ref}
        type="button"
        onClick={() => onSelect(listing.id)}
        aria-pressed={selected}
        style={{ borderLeftColor: meta.hex }}
        className={`w-full text-left bg-white dark:bg-slate-900 rounded-xl border border-l-4 p-3.5 transition-all group focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-500 ${
          selected
            ? 'border-fuchsia-500 ring-2 ring-fuchsia-500/20 shadow-md'
            : 'border-slate-200 dark:border-slate-800 hover:border-violet-300 dark:hover:border-violet-700 hover:shadow-sm'
        } ${isCancelled ? 'opacity-80' : ''}`}
      >
        {/* Top Row: Category + Status + Distance */}
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${meta.badgeClass}`}
            >
              <CategoryIcon
                category={listing.objektart_kategorie}
                className="w-3 h-3"
              />
              {meta.label}
            </span>

            {listing.is_new_today && !isCancelled && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide bg-gradient-to-r from-emerald-500 to-teal-500 text-white border border-transparent shadow-sm"
                title="Heute neu eingelesen"
              >
                <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
                NEU
              </span>
            )}

            {isCancelled && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                <Ban className="w-3 h-3" aria-hidden="true" />
                Aufgehoben
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {typeof listing.distance_km === 'number' && (
              <span
                className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 tabular-nums"
                title="Luftlinien-Entfernung zum gewählten Standort"
              >
                {formatDistanceKm(listing.distance_km)}
              </span>
            )}
            {!hasCoords && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0"
                title="Keine Geokoordinaten verfügbar (nicht auf der Karte sichtbar)"
              >
                <MapPinOff className="w-3 h-3" aria-hidden="true" />
                Ohne Koord.
              </span>
            )}
          </div>
        </div>

        {/* Price Row */}
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <span
            className={`text-lg font-bold tracking-tight tabular-nums ${
              isCancelled
                ? 'text-slate-500 dark:text-slate-400 line-through'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {formatEur(listing.verkehrswert_eur)}
          </span>
          {(listing.grenze_50_eur !== null ||
            listing.grenze_70_eur !== null) && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {listing.grenze_50_eur !== null && (
                <span>50%: {formatEur(listing.grenze_50_eur)}</span>
              )}
              {listing.grenze_50_eur !== null &&
                listing.grenze_70_eur !== null && (
                  <span className="mx-1 text-slate-300 dark:text-slate-600">·</span>
                )}
              {listing.grenze_70_eur !== null && (
                <span>70%: {formatEur(listing.grenze_70_eur)}</span>
              )}
            </span>
          )}
        </div>

        {/* Address */}
        <div className="flex items-start gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
          <MapPin
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span className="line-clamp-2 leading-snug">{addressLine}</span>
        </div>

        {/* Raw object type subtitle if informative */}
        {listing.objektart_raw && (
          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mb-2.5 pl-5">
            {listing.objektart_raw}
          </p>
        )}

        {/* Footer metadata */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-1.5 min-w-0">
            <Calendar
              className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0"
              aria-hidden="true"
            />
            <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
              {formatTermin(listing.termin_iso, listing.termin_raw)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {listing.has_photos && (
              <span
                className="inline-flex items-center text-sky-600 dark:text-sky-400"
                title="Fotos vorhanden"
              >
                <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            )}
            {listing.doc_count > 0 && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-medium tabular-nums"
                title={`${listing.doc_count} verlinkte Dokumente`}
              >
                <FileText className="w-3 h-3" aria-hidden="true" />
                {listing.doc_count}
              </span>
            )}
          </div>
        </div>

        {/* Court + case reference */}
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
          <Gavel className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
          <span className="truncate">
            AG {listing.amtsgericht} · {listing.aktenzeichen}
          </span>
        </div>
      </button>
    );
  },
);
