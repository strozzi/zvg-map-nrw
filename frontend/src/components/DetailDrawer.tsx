import { useEffect } from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Calendar,
  Download,
  ExternalLink,
  FileText,
  Gavel,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Scale,
  X,
} from 'lucide-react';
import type { DocumentItem, ListingDetail, ListingSummary } from '../types';
import {
  formatEur,
  formatFileSize,
  formatTermin,
  getCategoryMeta,
  getDocTypeLabel,
  isSafeExternalUrl,
  isSafeLocalDocUrl,
} from '../utils/format';
import { CategoryIcon } from './CategoryIcon';

interface DetailDrawerProps {
  listingId: string | null;
  summary: ListingSummary | null;
  detail: ListingDetail | null;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
}

export function DetailDrawer({
  listingId,
  summary,
  detail,
  isLoading,
  error,
  onClose,
}: DetailDrawerProps) {
  useEffect(() => {
    if (!listingId) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [listingId, onClose]);

  if (!listingId) return null;

  const item = detail ?? summary;
  const meta = getCategoryMeta(item?.objektart_kategorie);
  const isCancelled = item?.status === 'cancelled';

  const documents: DocumentItem[] = (detail?.documents ?? []).filter((doc) =>
    isSafeLocalDocUrl(doc.url),
  );
  const photoDocs = documents.filter(
    (doc) =>
      doc.doc_type === 'foto' ||
      (doc.mime_type && doc.mime_type.startsWith('image/')),
  );
  const fileDocs = documents.filter((doc) => !photoDocs.includes(doc));

  const sourceUrlSafe = isSafeExternalUrl(item?.source_url);

  const addressDisplay =
    detail?.adresse ||
    summary?.adresse ||
    [item?.plz, item?.ort].filter(Boolean).join(' ') ||
    'k. A.';

  return (
    <div
      className="fixed inset-0 z-[1000] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Objektdetails"
    >
      {/* Backdrop */}
      <button
        type="button"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/35 backdrop-blur-[1px] cursor-default"
        aria-label="Detailansicht schließen"
      />

      {/* Drawer panel */}
      <aside className="relative w-full max-w-xl bg-white h-full shadow-2xl flex flex-col border-l border-slate-200 overflow-hidden">
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 bg-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${meta.badgeClass}`}
              >
                <CategoryIcon
                  category={item?.objektart_kategorie}
                  className="w-3.5 h-3.5"
                />
                {meta.label}
              </span>
              {isCancelled && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                  <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                  Aufgehoben
                </span>
              )}
              {item?.wertgrenzen_weggefallen && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  5/10 &amp; 7/10 Wertgrenzen weggefallen
                </span>
              )}
            </div>

            <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
              {addressDisplay}
            </h2>
            {item && (
              <p className="text-xs text-slate-500 mt-0.5">
                AG {item.amtsgericht} · {item.aktenzeichen}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="shrink-0 w-9 h-9 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto zvg-scroll p-5 space-y-6">
          {/* Valuation Grid */}
          <section aria-label="Bewertung und Wertgrenzen">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2.5">
              Bewertung &amp; Wertgrenzen
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
                <span className="block text-[11px] font-medium text-indigo-700 mb-0.5">
                  Verkehrswert
                </span>
                <span
                  className={`text-sm sm:text-base font-bold tabular-nums ${
                    isCancelled
                      ? 'text-slate-500 line-through'
                      : 'text-indigo-950'
                  }`}
                >
                  {formatEur(item?.verkehrswert_eur)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <span className="block text-[11px] font-medium text-slate-600 mb-0.5">
                  50%-Grenze (5/10)
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                  {formatEur(item?.grenze_50_eur)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <span className="block text-[11px] font-medium text-slate-600 mb-0.5">
                  70%-Grenze (7/10)
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                  {formatEur(item?.grenze_70_eur)}
                </span>
              </div>
            </div>
            {item?.wertgrenzen_weggefallen && (
              <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Hinweis: Laut amtlicher Bekanntmachung sind die 5/10- und
                7/10-Wertgrenzen in diesem Termin weggefallen.
              </p>
            )}
          </section>

          {/* Loading / Error for full detail */}
          {isLoading && (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-4 justify-center bg-slate-50 rounded-xl border border-slate-200">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Lade vollständige Objektdaten &amp; Dokumente…</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              Detaildaten konnten nicht geladen werden: {error}
            </div>
          )}

          {/* Key Facts */}
          <section aria-label="Eckdaten">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2.5">
              Eckdaten
            </h3>
            <dl className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden">
              <FactRow
                icon={<Calendar className="w-4 h-4 text-indigo-500" />}
                label="Versteigerungstermin"
                value={formatTermin(item?.termin_iso, item?.termin_raw)}
              />
              {detail?.ort_der_versteigerung && (
                <FactRow
                  icon={<MapPin className="w-4 h-4 text-slate-400" />}
                  label="Ort der Versteigerung"
                  value={detail.ort_der_versteigerung}
                />
              )}
              <FactRow
                icon={<Gavel className="w-4 h-4 text-slate-400" />}
                label="Amtsgericht / Az."
                value={
                  item ? `AG ${item.amtsgericht} · ${item.aktenzeichen}` : 'k. A.'
                }
              />
              {detail?.art_der_versteigerung && (
                <FactRow
                  icon={<Scale className="w-4 h-4 text-slate-400" />}
                  label="Art der Versteigerung"
                  value={detail.art_der_versteigerung}
                />
              )}
              {detail?.grundbuch && (
                <FactRow
                  icon={<BookOpen className="w-4 h-4 text-slate-400" />}
                  label="Grundbuch"
                  value={detail.grundbuch}
                />
              )}
              {item?.objektart_raw && (
                <FactRow
                  icon={<CategoryIcon category={item.objektart_kategorie} className="w-4 h-4 text-slate-400" />}
                  label="Objektart (amtlich)"
                  value={item.objektart_raw}
                />
              )}
            </dl>
          </section>

          {/* Hinweis */}
          {detail?.hinweis && (
            <section aria-label="Amtlicher Hinweis">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                Amtlicher Hinweis
              </h3>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-950 whitespace-pre-line leading-relaxed">
                {detail.hinweis}
              </div>
            </section>
          )}

          {/* Description */}
          {detail?.beschreibung && (
            <section aria-label="Objektbeschreibung">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                Beschreibung
              </h3>
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                {detail.beschreibung}
              </div>
            </section>
          )}

          {/* Photos (locally served from /api/docs/...) */}
          {photoDocs.length > 0 && (
            <section aria-label="Lokale Objektfotos">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2.5 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                Fotos ({photoDocs.length})
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                {photoDocs.map((photo) => (
                  <a
                    key={photo.id}
                    href={photo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group block rounded-xl overflow-hidden border border-slate-200 bg-slate-100 hover:border-indigo-400 transition"
                  >
                    <img
                      src={photo.url}
                      alt={photo.original_filename || 'Objektfoto'}
                      loading="lazy"
                      className="w-full h-36 object-cover group-hover:scale-[1.02] transition-transform"
                    />
                    <div className="px-2.5 py-1.5 bg-white text-[11px] text-slate-600 truncate flex items-center justify-between gap-2">
                      <span className="truncate">{photo.original_filename}</span>
                      {photo.size_bytes !== null && (
                        <span className="text-slate-400 shrink-0 tabular-nums">
                          {formatFileSize(photo.size_bytes)}
                        </span>
                      )}
                    </div>
                  </a>
                ))}
              </div>
            </section>
          )}

          {/* Local Documents (PDFs etc.) */}
          <section aria-label="Lokale Dokumente">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Lokale Dokumente ({fileDocs.length})
            </h3>
            {isLoading && !detail ? (
              <p className="text-xs text-slate-500">Dokumente werden geladen…</p>
            ) : fileDocs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs text-slate-500 text-center">
                Für dieses Objekt liegen derzeit keine lokal gespeicherten PDF-Dokumente vor.
              </div>
            ) : (
              <ul className="space-y-2">
                {fileDocs.map((doc) => (
                  <li key={doc.id}>
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/40 transition group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-red-50 text-red-600 border border-red-100 flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate group-hover:text-indigo-700">
                            {getDocTypeLabel(doc.doc_type)}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            {doc.original_filename}
                            {doc.size_bytes !== null && (
                              <span> · {formatFileSize(doc.size_bytes)}</span>
                            )}
                          </p>
                        </div>
                      </div>
                      <Download
                        className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 shrink-0"
                        aria-hidden="true"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Sticky Footer: explicit user-clicked source link */}
        <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            Externer Link öffnet sich erst bei Klick
          </span>
          {sourceUrlSafe && item?.source_url ? (
            <a
              href={item.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition shrink-0"
            >
              <span>Originalquelle auf zvg-portal.de öffnen</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          ) : (
            <span className="text-xs text-slate-400">Keine Quell-URL</span>
          )}
        </div>
      </aside>
    </div>
  );
}

interface FactRowProps {
  icon: React.ReactNode;
  label: string;
  value: string;
}

function FactRow({ icon, label, value }: FactRowProps) {
  return (
    <div className="px-3.5 py-2.5 flex items-start gap-3">
      <div className="mt-0.5 shrink-0">{icon}</div>
      <div className="min-w-0 flex-1">
        <dt className="text-[11px] font-medium text-slate-500">{label}</dt>
        <dd className="text-sm text-slate-900 break-words">{value}</dd>
      </div>
    </div>
  );
}
