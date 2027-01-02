import type { ObjektartKategorie } from '../types';

export interface CategoryMeta {
  key: ObjektartKategorie;
  label: string;
  shortLabel: string;
  hex: string;
  badgeClass: string;
  chipActiveClass: string;
  dotClass: string;
}

export const CATEGORY_META: Record<ObjektartKategorie, CategoryMeta> = {
  einfamilienhaus: {
    key: 'einfamilienhaus',
    label: 'Einfamilienhaus',
    shortLabel: 'EFH',
    hex: '#4f46e5',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    chipActiveClass: 'bg-indigo-600 text-white border-indigo-600',
    dotClass: 'bg-indigo-600',
  },
  eigentumswohnung: {
    key: 'eigentumswohnung',
    label: 'Eigentumswohnung',
    shortLabel: 'ETW',
    hex: '#0284c7',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    chipActiveClass: 'bg-sky-600 text-white border-sky-600',
    dotClass: 'bg-sky-600',
  },
  mehrfamilienhaus: {
    key: 'mehrfamilienhaus',
    label: 'Mehrfamilienhaus',
    shortLabel: 'MFH',
    hex: '#7c3aed',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
    chipActiveClass: 'bg-violet-600 text-white border-violet-600',
    dotClass: 'bg-violet-600',
  },
  grundstueck: {
    key: 'grundstueck',
    label: 'Grundstück',
    shortLabel: 'Grundstück',
    hex: '#059669',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    chipActiveClass: 'bg-emerald-600 text-white border-emerald-600',
    dotClass: 'bg-emerald-600',
  },
  gewerbe: {
    key: 'gewerbe',
    label: 'Gewerbe',
    shortLabel: 'Gewerbe',
    hex: '#d97706',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    chipActiveClass: 'bg-amber-600 text-white border-amber-600',
    dotClass: 'bg-amber-600',
  },
  sonstiges: {
    key: 'sonstiges',
    label: 'Sonstiges',
    shortLabel: 'Sonstiges',
    hex: '#475569',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    chipActiveClass: 'bg-slate-700 text-white border-slate-700',
    dotClass: 'bg-slate-600',
  },
};

export const CATEGORY_ORDER: ObjektartKategorie[] = [
  'einfamilienhaus',
  'eigentumswohnung',
  'mehrfamilienhaus',
  'grundstueck',
  'gewerbe',
  'sonstiges',
];

export function getCategoryMeta(key: string | null | undefined): CategoryMeta {
  if (key && key in CATEGORY_META) {
    return CATEGORY_META[key as ObjektartKategorie];
  }
  return CATEGORY_META.sonstiges;
}

const eurFormatter = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

const eurCompactFormatter = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  notation: 'compact',
  maximumFractionDigits: 1,
});

export function formatEur(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'k. A.';
  }
  return eurFormatter.format(value);
}

export function formatEurCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'k. A.';
  }
  return eurCompactFormatter.format(value);
}

const dateFormatter = new Intl.DateTimeFormat('de-DE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const dateTimeFormatter = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const timeFormatter = new Intl.DateTimeFormat('de-DE', {
  hour: '2-digit',
  minute: '2-digit',
});

export function formatTermin(
  terminIso: string | null | undefined,
  terminRaw?: string | null,
): string {
  if (terminIso) {
    const parsed = new Date(terminIso);
    if (!Number.isNaN(parsed.getTime())) {
      const hasTime = terminIso.includes('T') && !terminIso.endsWith('T00:00:00');
      if (hasTime) {
        return `${dateFormatter.format(parsed)}, ${timeFormatter.format(parsed)} Uhr`;
      }
      return dateFormatter.format(parsed);
    }
  }
  return terminRaw?.trim() || 'Termin offen';
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'k. A.';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return `${dateTimeFormatter.format(parsed)} Uhr`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  bekanntmachung: 'Bekanntmachung',
  gutachten: 'Gutachten',
  expose: 'Exposé',
  foto: 'Foto',
  sonstiges: 'Dokument',
};

export function getDocTypeLabel(docType: string | null | undefined): string {
  if (!docType) return 'Dokument';
  return DOC_TYPE_LABELS[docType] || 'Dokument';
}

export function isSafeExternalUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatDistanceKm(km: number | null | undefined): string {
  if (km === null || km === undefined || !Number.isFinite(km)) {
    return '';
  }
  if (km < 100) {
    return `${km.toLocaleString('de-DE', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} km`;
  }
  return `${Math.round(km).toLocaleString('de-DE')} km`;
}

export function hasValidCoordinates(
  lat: number | null | undefined,
  lon: number | null | undefined,
): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}
