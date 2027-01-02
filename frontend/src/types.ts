export type ObjektartKategorie =
  | 'einfamilienhaus'
  | 'eigentumswohnung'
  | 'mehrfamilienhaus'
  | 'grundstueck'
  | 'gewerbe'
  | 'sonstiges';

export type ListingStatus = 'active' | 'cancelled';

export type StatusFilter = 'active' | 'cancelled' | 'all';

export type SortOption =
  | 'termin_asc'
  | 'termin_desc'
  | 'value_asc'
  | 'value_desc'
  | 'updated_desc'
  | 'distance_asc'
  | 'distance_desc';

export interface ReferenceLocation {
  query: string;
  label: string;
  lat: number;
  lon: number;
}

export type DocType =
  | 'bekanntmachung'
  | 'gutachten'
  | 'expose'
  | 'foto'
  | 'sonstiges';

export interface ListingSummary {
  id: string;
  zvg_id: string;
  land_abk: string;
  amtsgericht: string;
  aktenzeichen: string;
  objektart_raw: string | null;
  objektart_kategorie: ObjektartKategorie | string;
  adresse: string | null;
  plz: string | null;
  ort: string | null;
  verkehrswert_eur: number | null;
  grenze_50_eur: number | null;
  grenze_70_eur: number | null;
  termin_iso: string | null;
  termin_raw: string | null;
  status: ListingStatus | string;
  wertgrenzen_weggefallen: boolean;
  lat: number | null;
  lon: number | null;
  distance_km?: number | null;
  geocode_status: string;
  doc_count: number;
  has_photos: boolean;
  first_seen_at?: string | null;
  is_new_today?: boolean;
  source_url: string;
  updated_at: string;
}

export interface DocumentItem {
  id: number;
  file_id: string;
  doc_type: DocType | string;
  original_filename: string;
  size_label: string | null;
  url: string;
  external_url?: string | null;
}

export interface ListingDetail extends ListingSummary {
  art_der_versteigerung: string | null;
  grundbuch: string | null;
  objekt_lage_raw: string | null;
  beschreibung: string | null;
  strasse: string | null;
  verkehrswert_raw: string | null;
  ort_der_versteigerung: string | null;
  hinweis: string | null;
  portal_updated_at?: string | null;
  first_seen_at?: string | null;
  last_seen_at?: string | null;
  documents: DocumentItem[];
}

export interface ListingsResponse {
  total: number;
  geocoded_count: number;
  limit?: number | null;
  offset?: number;
  has_more?: boolean;
  items: ListingSummary[];
}

export interface FilterOption {
  name: string;
  count: number;
}

export interface CategoryOption {
  key: ObjektartKategorie | string;
  label: string;
  count: number;
}

export interface ScrapeRunInfo {
  id?: number;
  started_at?: string | null;
  finished_at?: string | null;
  states?: string;
  items_found?: number;
  items_inserted?: number;
  items_updated?: number;
  items_cancelled?: number;
  docs_indexed?: number;
  geocoded_ok?: number;
  status?: string;
  error_message?: string | null;
}

export interface FiltersResponse {
  amtsgerichte: FilterOption[];
  kategorien: CategoryOption[];
  status_counts: {
    active: number;
    cancelled: number;
    all: number;
  };
  value_range: {
    min: number | null;
    max: number | null;
  };
  date_range: {
    min: string | null;
    max: string | null;
  };
  new_today_count?: number;
  new_today_since?: string | null;
  last_scrape_run: ScrapeRunInfo | null;
}

export interface FilterState {
  q: string;
  amtsgerichte: string[];
  kategorien: string[];
  dateFrom: string;
  dateTo: string;
  minValue: string;
  maxValue: string;
  status: StatusFilter;
  sort: SortOption;
  refLocation: ReferenceLocation | null;
  maxKm: string;
  newToday: boolean;
}

export const INITIAL_FILTER_STATE: FilterState = {
  q: '',
  amtsgerichte: [],
  kategorien: [],
  dateFrom: '',
  dateTo: '',
  minValue: '',
  maxValue: '',
  status: 'active',
  sort: 'termin_asc',
  refLocation: null,
  maxKm: '',
  newToday: false,
};

export interface SyncStatus {
  state: 'idle' | 'queued' | 'running';
  all_synced: boolean;
  remaining_pending: number | null;
  last_items_found: number;
  last_items_inserted: number;
  last_items_updated: number;
  max_new_per_run: number;
  last_run_started_at: string | null;
  last_run_finished_at: string | null;
  last_trigger: string | null;
  last_error: string | null;
  can_trigger: boolean;
}

export type AppPage = 'discover' | 'stats';

export type StatsTimeframe = 'upcoming' | '30d' | '3m' | '12m' | 'all';
export type StatsStatus = 'active' | 'all';
export type PriceMode = 100 | 70 | 50;

export interface StatsQueryParams {
  timeframe: StatsTimeframe;
  dateFrom?: string;
  dateTo?: string;
  amtsgerichte: string[];
  kategorien: string[];
  status: StatsStatus;
  priceMode: PriceMode;
  maxBudgetEur?: number | null;
}

export interface StatsKPIs {
  total_count: number;
  active_count: number;
  cancelled_count: number;
  new_today_count: number;
  total_volume_eur: number;
  median_eur: number | null;
  avg_eur: number | null;
  cancelled_ratio_pct: number;
  avg_lead_time_days: number | null;
  no_limits_ratio_pct: number;
  docs_ratio_pct: number;
  photos_ratio_pct: number;
}

export interface RegionDensityItem {
  region: string;
  count: number;
  population: number | null;
  per_100k: number | null;
  selected: boolean;
}

export interface ValueBucketItem {
  key: string;
  label: string;
  min_eur: number | null;
  max_eur: number | null;
  count: number;
}

export interface RegionMedianItem {
  region: string;
  count: number;
  median_eur: number;
  selected: boolean;
}

export interface CategoryMixItem {
  key: string;
  label: string;
  count: number;
  share_pct: number;
  median_eur: number | null;
}

export interface TimelinePoint {
  month: string;
  label: string;
  new_count: number;
  cancelled_count: number;
}

export interface CategoryCancelRateItem {
  key: string;
  label: string;
  cancelled_count: number;
  total_count: number;
  cancel_rate_pct: number;
}

export interface OpportunityItem {
  id: string;
  amtsgericht: string;
  aktenzeichen: string;
  objektart_kategorie: string;
  objektart_raw: string | null;
  adresse: string | null;
  ort: string | null;
  region: string;
  verkehrswert_eur: number;
  effective_value_eur: number;
  grenze_50_eur: number | null;
  grenze_70_eur: number | null;
  peer_median_eur: number | null;
  discount_pct: number | null;
  termin_iso: string | null;
  termin_raw: string | null;
  wertgrenzen_weggefallen: boolean;
  doc_count: number;
  has_gutachten: boolean;
  has_photos: boolean;
  score: number;
  reasons: string[];
}

export interface StatsResponse {
  price_mode: PriceMode;
  timeframe: StatsTimeframe;
  status: StatsStatus;
  population_source: string;
  kpis: StatsKPIs;
  density_by_region: RegionDensityItem[];
  value_buckets: ValueBucketItem[];
  median_by_region: RegionMedianItem[];
  by_category: CategoryMixItem[];
  timeline: TimelinePoint[];
  cancel_rate_by_category: CategoryCancelRateItem[];
  opportunities: OpportunityItem[];
}

