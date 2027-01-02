import type { ListingSummary } from '../types';
import { getCategoryMeta } from './format';

const CSV_HEADERS = [
  'ID',
  'Amtsgericht',
  'Aktenzeichen',
  'Objektart',
  'Kategorie',
  'Adresse',
  'PLZ',
  'Ort',
  'Verkehrswert_EUR',
  'Grenze_50_EUR',
  'Grenze_70_EUR',
  'Entfernung_km',
  'Termin',
  'Status',
  'Dokumente_Anzahl',
  'Portal_URL',
] as const;

const FORMULA_PREFIX_RE = /^[=+\-@]/;
const NEEDS_QUOTING_RE = /[;"\r\n]/;

/**
 * Neutralizes CSV formula injection and applies RFC-4180 quoting for `;`-separated cells.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }

  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }

  if (NEEDS_QUOTING_RE.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

function formatStatusLabel(status: string): string {
  if (status === 'active') return 'Aktiv';
  if (status === 'cancelled') return 'Aufgehoben';
  return status;
}

function formatDistanceKm(distanceKm: number | null | undefined): string {
  if (typeof distanceKm !== 'number' || Number.isNaN(distanceKm)) {
    return '';
  }
  return distanceKm.toFixed(1).replace('.', ',');
}

/**
 * Builds a UTF-8 (BOM) semicolon-delimited CSV string for the given listings.
 */
export function buildListingsCsv(listings: ListingSummary[]): string {
  const rows: string[] = [CSV_HEADERS.join(';')];

  for (const item of listings) {
    const cells: (string | number | null | undefined)[] = [
      item.id,
      item.amtsgericht,
      item.aktenzeichen,
      item.objektart_raw,
      getCategoryMeta(item.objektart_kategorie).label,
      item.adresse,
      item.plz,
      item.ort,
      item.verkehrswert_eur,
      item.grenze_50_eur,
      item.grenze_70_eur,
      formatDistanceKm(item.distance_km),
      item.termin_iso || item.termin_raw || '',
      formatStatusLabel(item.status),
      item.doc_count,
      item.source_url,
    ];
    rows.push(cells.map(escapeCsvCell).join(';'));
  }

  return `\uFEFF${rows.join('\r\n')}`;
}

export function buildCsvFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `zvg-nrw-${year}-${month}-${day}.csv`;
}

/**
 * Triggers a client-side browser download of the filtered listings as CSV.
 */
export function exportListingsCsv(listings: ListingSummary[]): void {
  if (listings.length === 0) {
    return;
  }

  const csvContent = buildListingsCsv(listings);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = buildCsvFilename();
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}
