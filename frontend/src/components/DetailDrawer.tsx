import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Gavel,
  Image as ImageIcon,
  Info,
  Loader2,
  MapPin,
  Scale,
  X,
} from 'lucide-react';
import type { DocumentItem, ListingDetail, ListingSummary } from '../types';
import {
  formatEur,
  formatTermin,
  getCategoryMeta,
  getDocTypeLabel,
  isSafeExternalUrl,
} from '../utils/format';
import { CategoryIcon } from './CategoryIcon';

const ZVG_SEARCH_URL = 'https://www.zvg-portal.de/index.php?button=Termine+suchen';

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
  const [copiedAz, setCopiedAz] = useState(false);

  useEffect(() => {
    setCopiedAz(false);
  }, [listingId]);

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

  // All documents & photos are passive external links — NEVER auto-loaded via <img>
  const documents: DocumentItem[] = (detail?.documents ?? []).filter((doc) =>
    isSafeExternalUrl(doc.url),
  );

  const sourceUrlSafe = isSafeExternalUrl(item?.source_url);

  async function handleCopyAktenzeichen() {
    if (!item?.aktenzeichen) return;
    try {
      await navigator.clipboard.writeText(item.aktenzeichen);
      setCopiedAz(true);
      window.setTimeout(() => setCopiedAz(false), 1800);
    } catch {
      // Clipboard API may be unavailable on non-HTTPS LAN origins
    }
  }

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

          {/* External Materials on zvg-portal.de (passive links only — zero external auto-loads) */}
          <section aria-label="Materialien auf zvg-portal.de">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Materialien auf zvg-portal.de ({documents.length})
            </h3>
            {isLoading && !detail ? (
              <p className="text-xs text-slate-500">Dokumentenlinks werden geladen…</p>
            ) : documents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs text-slate-500 text-center">
                Für dieses Objekt wurden keine Anhänge auf zvg-portal.de verlinkt.
              </div>
            ) : (
              <ul className="space-y-2">
                {documents.map((doc) => {
                  const isPhoto = doc.doc_type === 'foto';
                  return (
                    <li key={doc.id}>
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/40 transition group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                              isPhoto
                                ? 'bg-sky-50 text-sky-600 border-sky-100'
                                : 'bg-red-50 text-red-600 border-red-100'
                            }`}
                          >
                            {isPhoto ? (
                              <ImageIcon className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <FileText className="w-4 h-4" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate group-hover:text-indigo-700 flex items-center gap-1.5">
                              <span>{getDocTypeLabel(doc.doc_type)}</span>
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                                extern
                              </span>
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {doc.original_filename}
                              {doc.size_label && <span> · {doc.size_label}</span>}
                            </p>
                          </div>
                        </div>
                        <ExternalLink
                          className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 shrink-0"
                          aria-hidden="true"
                        />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Helpful note about zvg-portal.de Referer protection */}
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 flex items-start gap-2 leading-relaxed">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 space-y-1.5">
                <p>
                  Dokumente werden nicht lokal gespeichert, sondern direkt auf{' '}
                  <strong>zvg-portal.de</strong> geöffnet. Falls das Portal wegen seiner
                  Referer-Prüfung <code>error</code> anzeigt, öffne bitte die{' '}
                  <a
                    href={ZVG_SEARCH_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-indigo-700 hover:text-indigo-900"
                  >
                    Portal-Suche
                  </a>{' '}
                  und suche nach dem Aktenzeichen:
                </p>
                {item?.aktenzeichen && (
                  <button
                    type="button"
                    onClick={handleCopyAktenzeichen}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-slate-300 bg-white text-slate-700 hover:border-indigo-400 hover:text-indigo-700 transition font-mono text-[11px]"
                  >
                    {copiedAz ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                        <span>Kopiert</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>{item.aktenzeichen}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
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
