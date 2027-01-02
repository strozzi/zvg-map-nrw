import type {
  FilterState,
  FiltersResponse,
  ListingDetail,
  ListingsResponse,
  ReferenceLocation,
  StatsQueryParams,
  StatsResponse,
  SyncStatus,
} from './types';

class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiError(detail, response.status);
  }

  return (await response.json()) as T;
}

export function fetchFilters(signal?: AbortSignal): Promise<FiltersResponse> {
  return fetchJson<FiltersResponse>('/api/filters', signal);
}

export interface PaginationParams {
  limit?: number;
  offset?: number;
  geocodedOnly?: boolean;
}

export function buildListingsQuery(
  filters: FilterState,
  pagination?: PaginationParams,
): string {
  const params = new URLSearchParams();

  if (filters.q.trim()) {
    params.set('q', filters.q.trim());
  }

  for (const ag of filters.amtsgerichte) {
    params.append('amtsgericht', ag);
  }

  for (const kat of filters.kategorien) {
    params.append('kategorie', kat);
  }

  if (filters.dateFrom) {
    params.set('date_from', filters.dateFrom);
  }
  if (filters.dateTo) {
    params.set('date_to', filters.dateTo);
  }

  const minNum = filters.minValue.replace(/[^\d.,]/g, '').replace(',', '.');
  if (minNum && !Number.isNaN(Number(minNum))) {
    params.set('min_value', String(Number(minNum)));
  }

  const maxNum = filters.maxValue.replace(/[^\d.,]/g, '').replace(',', '.');
  if (maxNum && !Number.isNaN(Number(maxNum))) {
    params.set('max_value', String(Number(maxNum)));
  }

  if (filters.refLocation) {
    params.set('ref_lat', String(filters.refLocation.lat));
    params.set('ref_lon', String(filters.refLocation.lon));
    const maxKmNum = Number(filters.maxKm);
    if (filters.maxKm && Number.isFinite(maxKmNum) && maxKmNum > 0) {
      params.set('max_km', String(maxKmNum));
    }
  }

  if (typeof pagination?.limit === 'number' && pagination.limit > 0) {
    params.set('limit', String(pagination.limit));
  }
  if (typeof pagination?.offset === 'number' && pagination.offset > 0) {
    params.set('offset', String(pagination.offset));
  }
  if (pagination?.geocodedOnly) {
    params.set('geocoded_only', 'true');
  }
  if (filters.newToday) {
    params.set('new_today', 'true');
  }

  params.set('status', filters.status);
  params.set('sort', filters.sort);

  const qs = params.toString();
  return qs ? `/api/listings?${qs}` : '/api/listings';
}

export function fetchListings(
  filters: FilterState,
  signal?: AbortSignal,
  pagination?: PaginationParams,
): Promise<ListingsResponse> {
  return fetchJson<ListingsResponse>(
    buildListingsQuery(filters, pagination),
    signal,
  );
}

export function fetchListingDetail(
  id: string,
  signal?: AbortSignal,
): Promise<ListingDetail> {
  return fetchJson<ListingDetail>(
    `/api/listings/${encodeURIComponent(id)}`,
    signal,
  );
}

export function geocodeLocation(
  query: string,
  signal?: AbortSignal,
): Promise<ReferenceLocation & { source: string }> {
  return fetchJson<ReferenceLocation & { source: string }>(
    `/api/geocode?q=${encodeURIComponent(query.trim())}`,
    signal,
  );
}

export function fetchSyncStatus(signal?: AbortSignal): Promise<SyncStatus> {
  return fetchJson<SyncStatus>('/api/sync/status', signal);
}

export async function triggerManualSync(): Promise<SyncStatus> {
  const response = await fetch('/api/sync/trigger', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiError(detail, response.status);
  }

  return (await response.json()) as SyncStatus;
}

export function buildStatsQuery(params: StatsQueryParams): string {
  const qs = new URLSearchParams();
  qs.set('timeframe', params.timeframe);
  qs.set('status', params.status);
  qs.set('price_mode', String(params.priceMode));

  if (params.dateFrom) qs.set('date_from', params.dateFrom);
  if (params.dateTo) qs.set('date_to', params.dateTo);
  for (const ag of params.amtsgerichte) {
    qs.append('amtsgericht', ag);
  }
  for (const kat of params.kategorien) {
    qs.append('kategorie', kat);
  }
  if (typeof params.maxBudgetEur === 'number' && params.maxBudgetEur > 0) {
    qs.set('max_budget_eur', String(params.maxBudgetEur));
  }

  return `/api/stats?${qs.toString()}`;
}

export function fetchStats(
  params: StatsQueryParams,
  signal?: AbortSignal,
): Promise<StatsResponse> {
  return fetchJson<StatsResponse>(buildStatsQuery(params), signal);
}

export { ApiError };
