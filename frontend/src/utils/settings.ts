import {
  INITIAL_FILTER_STATE,
  type FilterState,
  type ReferenceLocation,
  type SortOption,
  type StatusFilter,
} from '../types';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResetBehavior = 'defaults' | 'all';

export interface UserSettings {
  /** Punkt 1: Standard-Amtsgerichte (wird durch Punkt 2 überschrieben). */
  defaultAmtsgerichte: string[];
  /** Punkt 2: Standard-Standort (PLZ/Ort) — hat Vorrang vor Punkt 1. */
  defaultLocation: ReferenceLocation | null;
  /** Punkt 2: Standard-Umkreis in km ('' = alle km). */
  defaultMaxKm: string;
  /** Punkt 3: Standard-Objektarten (Kategorie-Keys). */
  defaultKategorien: string[];
  /** Punkt 4: Mindest-Verkehrswert in EUR ('' = kein Limit). */
  defaultMinValue: string;
  /** Punkt 4: Höchst-Verkehrswert in EUR ('' = kein Limit). */
  defaultMaxValue: string;
  /** Punkt 5: Standard-Status ('active' | 'cancelled' | 'all'). */
  defaultStatus: StatusFilter;
  /** Punkt 5: Standard-Sortierung. */
  defaultSort: SortOption;
  /** Punkt 6: Start-Ansicht auf Mobilgeräten. */
  mobileStartView: 'list' | 'map';
  /** Punkt 6: Karten-Legende auf Mobilgeräten initial eingeklappt. */
  mobileLegendCollapsed: boolean;
  /** Punkt 7: Verhalten des „Zurücksetzen“-Buttons. */
  resetBehavior: ResetBehavior;
  /** Punkt 10: Hell- / Dunkel- / Systemmodus. */
  theme: ThemeMode;
}

export const SETTINGS_STORAGE_KEY = 'zvg_map_nrw_settings_v1';

export const DEFAULT_USER_SETTINGS: UserSettings = {
  defaultAmtsgerichte: [],
  defaultLocation: null,
  defaultMaxKm: '',
  defaultKategorien: [],
  defaultMinValue: '',
  defaultMaxValue: '',
  defaultStatus: 'active',
  defaultSort: 'termin_asc',
  mobileStartView: 'list',
  mobileLegendCollapsed: true,
  resetBehavior: 'defaults',
  theme: 'system',
};

const VALID_STATUS: ReadonlySet<string> = new Set(['active', 'cancelled', 'all']);
const VALID_SORT: ReadonlySet<string> = new Set([
  'termin_asc',
  'termin_desc',
  'value_asc',
  'value_desc',
  'updated_desc',
  'distance_asc',
  'distance_desc',
]);
const VALID_RADIUS: ReadonlySet<string> = new Set(['', '10', '25', '50', '100']);
const VALID_THEME: ReadonlySet<string> = new Set(['system', 'light', 'dark']);
const VALID_RESET: ReadonlySet<string> = new Set(['defaults', 'all']);
const VALID_MOBILE_VIEW: ReadonlySet<string> = new Set(['list', 'map']);

function isValidReferenceLocation(value: unknown): value is ReferenceLocation {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.query === 'string' &&
    typeof obj.label === 'string' &&
    typeof obj.lat === 'number' &&
    Number.isFinite(obj.lat) &&
    typeof obj.lon === 'number' &&
    Number.isFinite(obj.lon)
  );
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)),
  );
}

function sanitizeNumericString(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? String(num) : '';
}

export function loadUserSettings(): UserSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_SETTINGS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_USER_SETTINGS };
    }

    const defaultLocation = isValidReferenceLocation(parsed.defaultLocation)
      ? parsed.defaultLocation
      : null;

    return {
      defaultAmtsgerichte: sanitizeStringArray(parsed.defaultAmtsgerichte),
      defaultLocation,
      defaultMaxKm:
        typeof parsed.defaultMaxKm === 'string' && VALID_RADIUS.has(parsed.defaultMaxKm)
          ? parsed.defaultMaxKm
          : '',
      defaultKategorien: sanitizeStringArray(parsed.defaultKategorien),
      defaultMinValue: sanitizeNumericString(parsed.defaultMinValue),
      defaultMaxValue: sanitizeNumericString(parsed.defaultMaxValue),
      defaultStatus:
        typeof parsed.defaultStatus === 'string' && VALID_STATUS.has(parsed.defaultStatus)
          ? (parsed.defaultStatus as StatusFilter)
          : DEFAULT_USER_SETTINGS.defaultStatus,
      defaultSort:
        typeof parsed.defaultSort === 'string' && VALID_SORT.has(parsed.defaultSort)
          ? (parsed.defaultSort as SortOption)
          : DEFAULT_USER_SETTINGS.defaultSort,
      mobileStartView:
        typeof parsed.mobileStartView === 'string' && VALID_MOBILE_VIEW.has(parsed.mobileStartView)
          ? (parsed.mobileStartView as 'list' | 'map')
          : DEFAULT_USER_SETTINGS.mobileStartView,
      mobileLegendCollapsed:
        typeof parsed.mobileLegendCollapsed === 'boolean'
          ? parsed.mobileLegendCollapsed
          : DEFAULT_USER_SETTINGS.mobileLegendCollapsed,
      resetBehavior:
        typeof parsed.resetBehavior === 'string' && VALID_RESET.has(parsed.resetBehavior)
          ? (parsed.resetBehavior as ResetBehavior)
          : DEFAULT_USER_SETTINGS.resetBehavior,
      theme:
        typeof parsed.theme === 'string' && VALID_THEME.has(parsed.theme)
          ? (parsed.theme as ThemeMode)
          : DEFAULT_USER_SETTINGS.theme,
    };
  } catch {
    return { ...DEFAULT_USER_SETTINGS };
  }
}

export function saveUserSettings(settings: UserSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearUserSettings(): void {
  try {
    window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Erzeugt den initialen bzw. per „Meine Defaults“ wiederhergestellten FilterState.
 * Prioritätsregel: Punkt 2 (defaultLocation) überschreibt Punkt 1 (defaultAmtsgerichte).
 */
export function buildFilterStateFromSettings(settings: UserSettings): FilterState {
  const hasLocation = settings.defaultLocation !== null;
  const sortRequiresLocation =
    settings.defaultSort === 'distance_asc' || settings.defaultSort === 'distance_desc';

  return {
    ...INITIAL_FILTER_STATE,
    amtsgerichte: hasLocation ? [] : [...settings.defaultAmtsgerichte],
    refLocation: hasLocation ? settings.defaultLocation : null,
    maxKm: hasLocation ? settings.defaultMaxKm : '',
    kategorien: [...settings.defaultKategorien],
    minValue: settings.defaultMinValue,
    maxValue: settings.defaultMaxValue,
    status: settings.defaultStatus,
    sort: !hasLocation && sortRequiresLocation ? 'termin_asc' : settings.defaultSort,
  };
}

export function hasCustomDefaultFilters(settings: UserSettings): boolean {
  return (
    settings.defaultAmtsgerichte.length > 0 ||
    settings.defaultLocation !== null ||
    settings.defaultKategorien.length > 0 ||
    settings.defaultMinValue !== '' ||
    settings.defaultMaxValue !== '' ||
    settings.defaultStatus !== DEFAULT_USER_SETTINGS.defaultStatus ||
    settings.defaultSort !== DEFAULT_USER_SETTINGS.defaultSort
  );
}

export function hasAnyCustomSettings(settings: UserSettings): boolean {
  return (
    hasCustomDefaultFilters(settings) ||
    settings.defaultMaxKm !== '' ||
    settings.mobileStartView !== DEFAULT_USER_SETTINGS.mobileStartView ||
    settings.mobileLegendCollapsed !== DEFAULT_USER_SETTINGS.mobileLegendCollapsed ||
    settings.resetBehavior !== DEFAULT_USER_SETTINGS.resetBehavior ||
    settings.theme !== DEFAULT_USER_SETTINGS.theme
  );
}

export function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function applyTheme(theme: ThemeMode): void {
  const root = document.documentElement;
  if (resolveIsDark(theme)) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
