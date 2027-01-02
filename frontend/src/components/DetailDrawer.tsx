import { useEffect, useRef, useState } from 'react';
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
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>(
    'idle',
  );
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopyStatus('idle');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [listingId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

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

  // All documents & photos are passive click-only links streamed live via /api/documents/{id} — NEVER auto-loaded via <img>
  const documents: DocumentItem[] = (detail?.documents ?? []).filter(
    (doc) => doc.url.startsWith('/api/documents/') || isSafeExternalUrl(doc.url),
  );

  function copyTextFallback(text: string): boolean {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    try {
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }

  async function handleCopyAktenzeichen() {
    if (!item?.aktenzeichen) return;
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(item.aktenzeichen);
        copied = true;
      } catch {
        // Clipboard API may be unavailable on non-HTTPS LAN origins
      }
    }
    if (!copied) {
      copied = copyTextFallback(item.aktenzeichen);
    }

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopyStatus(copied ? 'copied' : 'error');
    copyTimerRef.current = window.setTimeout(
      () => {
        setCopyStatus('idle');
        copyTimerRef.current = null;
      },
      copied ? 1800 : 2500,
    );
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
        className="absolute inset-0 bg-slate-900/35 dark:bg-black/60 backdrop-blur-[1px] cursor-default"
        aria-label="Detailansicht schließen"
      />

      {/* Drawer panel */}
      <aside className="relative w-full max-w-xl bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col border-l border-slate-200 dark:border-slate-700 overflow-hidden">
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start justify-between gap-3">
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
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                  <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                  Aufgehoben
                </span>
              )}
              {item?.wertgrenzen_weggefallen && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  5/10 &amp; 7/10 Wertgrenzen weggefallen
                </span>
              )}
            </div>

            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug">
              {addressDisplay}
            </h2>
            {item && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                AG {item.amtsgericht} · {item.aktenzeichen}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="shrink-0 w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto zvg-scroll p-5 space-y-6">
          {/* Valuation Grid */}
          <section aria-label="Bewertung und Wertgrenzen">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2.5">
              Bewertung &amp; Wertgrenzen
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white p-3 shadow-md">
                <span className="block text-[11px] font-medium text-white/90">
                  Verkehrswert
                </span>
                <span className="block text-[10px] text-white/75 mb-1">
                  Amtlicher Schätzwert
                </span>
                <span
                  className={`text-sm sm:text-base font-bold tabular-nums ${
                    isCancelled ? 'text-white/75 line-through' : 'text-white'
                  }`}
                >
                  {formatEur(item?.verkehrswert_eur)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3">
                <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  50%-Grenze
                </span>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                  Untergrenze im 1. Termin
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatEur(item?.grenze_50_eur)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3">
                <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  70%-Grenze
                </span>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                  Übliches Mindestgebot
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatEur(item?.grenze_70_eur)}
                </span>
              </div>
            </div>
            {item?.wertgrenzen_weggefallen && (
              <p className="mt-2 text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                Hinweis: Laut amtlicher Bekanntmachung sind die 5/10- und
                7/10-Wertgrenzen in diesem Termin weggefallen.
              </p>
            )}
          </section>

          {/* Loading / Error for full detail */}
          {isLoading && (
            <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 py-4 justify-center bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Lade vollständige Objektdaten &amp; Dokumente…</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              Detaildaten konnten nicht geladen werden: {error}
            </div>
          )}

          {/* Key Facts */}
          <section aria-label="Eckdaten">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2.5">
              Eckdaten
            </h3>
            <dl className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-800/50 overflow-hidden">
              <FactRow
                icon={<Calendar className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />}
                label="Versteigerungstermin"
                value={formatTermin(item?.termin_iso, item?.termin_raw)}
              />
              {detail?.ort_der_versteigerung && (
                <FactRow
                  icon={<MapPin className="w-4 h-4 text-slate-400 dark:text-slate-500" />}
                  label="Ort der Versteigerung"
                  value={detail.ort_der_versteigerung}
                />
              )}
              <FactRow
                icon={<Gavel className="w-4 h-4 text-slate-400 dark:text-slate-500" />}
                label="Amtsgericht / Az."
                value={
                  item ? `AG ${item.amtsgericht} · ${item.aktenzeichen}` : 'k. A.'
                }
              />
              {detail?.art_der_versteigerung && (
                <FactRow
                  icon={<Scale className="w-4 h-4 text-slate-400 dark:text-slate-500" />}
                  label="Art der Versteigerung"
                  value={detail.art_der_versteigerung}
                />
              )}
              {detail?.grundbuch && (
                <FactRow
                  icon={<BookOpen className="w-4 h-4 text-slate-400 dark:text-slate-500" />}
                  label="Grundbuch"
                  value={detail.grundbuch}
                />
              )}
              {item?.objektart_raw && (
                <FactRow
                  icon={<CategoryIcon category={item.objektart_kategorie} className="w-4 h-4 text-slate-400 dark:text-slate-500" />}
                  label="Objektart (amtlich)"
                  value={item.objektart_raw}
                />
              )}
            </dl>
          </section>

          {/* Hinweis */}
          {detail?.hinweis && (
            <section aria-label="Amtlicher Hinweis">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                Amtlicher Hinweis
              </h3>
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 p-3.5 text-sm text-amber-950 dark:text-amber-100 whitespace-pre-line leading-relaxed">
                {detail.hinweis}
              </div>
            </section>
          )}

          {/* Description */}
          {detail?.beschreibung && (
            <section aria-label="Objektbeschreibung">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                Beschreibung
              </h3>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                {detail.beschreibung}
              </div>
            </section>
          )}

          {/* Materials & Documents (passive click-only links streamed live via /api/documents/{id} — zero disk storage, zero auto-loads) */}
          <section aria-label="Materialien und Dokumente">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Materialien &amp; Dokumente ({documents.length})
            </h3>
            {isLoading && !detail ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Dokumentenlinks werden geladen…</p>
            ) : documents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-4 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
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
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/40 transition group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                              isPhoto
                                ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 border-sky-100 dark:border-sky-900'
                                : 'bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 border-red-100 dark:border-red-900'
                            }`}
                          >
                            {isPhoto ? (
                              <ImageIcon className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <FileText className="w-4 h-4" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-700 dark:group-hover:text-indigo-300 flex items-center gap-1.5">
                              <span>{getDocTypeLabel(doc.doc_type)}</span>
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300">
                                {isPhoto ? 'Foto' : 'PDF'}
                              </span>
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {doc.original_filename}
                              {doc.size_label && <span> · {doc.size_label}</span>}
                            </p>
                          </div>
                        </div>
                        <ExternalLink
                          className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 shrink-0"
                          aria-hidden="true"
                        />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-1.5 leading-relaxed">
              <Info className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Dokumente und Fotos werden erst bei Klick live von{' '}
                <strong>zvg-portal.de</strong> gestreamt (keine lokale Speicherung).
              </span>
            </p>
          </section>
        </div>

        {/* Sticky Footer: copy Aktenzeichen + open zvg-portal.de search (showZvg blocks external Referer) */}
        <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2.5">
          {item?.aktenzeichen ? (
            <button
              type="button"
              onClick={handleCopyAktenzeichen}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400 dark:hover:border-indigo-500 hover:text-indigo-700 dark:hover:text-indigo-300 transition text-xs font-medium"
            >
              {copyStatus === 'copied' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Kopiert</span>
                </>
              ) : copyStatus === 'error' ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
                  <span className="text-red-600 dark:text-red-400">Kopieren fehlgeschlagen</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="font-mono">{item.aktenzeichen}</span>
                </>
              )}
            </button>
          ) : (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Externer Link öffnet sich erst bei Klick</span>
          )}
          <a
            href={ZVG_SEARCH_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 text-white text-xs font-semibold hover:brightness-110 shadow-sm transition shrink-0"
          >
            <span>Portal-Suche auf zvg-portal.de</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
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
        <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</dt>
        <dd className="text-sm text-slate-900 dark:text-slate-100 break-words">{value}</dd>
      </div>
    </div>
  );
}
