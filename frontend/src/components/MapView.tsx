import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet.markercluster';
import { ChevronDown, ChevronUp, LocateFixed } from 'lucide-react';
import type { ListingSummary, ReferenceLocation } from '../types';
import {
  CATEGORY_ORDER,
  formatEur,
  formatTermin,
  getCategoryMeta,
  hasValidCoordinates,
} from '../utils/format';
import { createClusterIcon, createListingMarkerIcon } from '../utils/markers';

const NRW_CENTER: L.LatLngExpression = [51.4332, 7.6616];
const NRW_ZOOM = 8;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createReferencePinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'zvg-ref-marker',
    html: `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M14 1C6.82 1 1 6.82 1 14c0 9.4 13 21 13 21s13-11.6 13-21C27 6.82 21.18 1 14 1z" fill="#2563eb" stroke="#ffffff" stroke-width="2"/>
      <circle cx="14" cy="14" r="5" fill="#ffffff"/>
    </svg>`,
    iconSize: [28, 36],
    iconAnchor: [14, 35],
    tooltipAnchor: [0, -30],
  });
}

interface MapViewProps {
  listings: ListingSummary[];
  selectedId: string | null;
  onSelect: (id: string, source: 'map') => void;
  fitBoundsToken: number;
  selectionSource: 'list' | 'map' | 'radar' | null;
  isVisible: boolean;
  refLocation?: ReferenceLocation | null;
  maxKm?: string;
  mobileLegendCollapsed?: boolean;
}

export function MapView({
  listings,
  selectedId,
  onSelect,
  fitBoundsToken,
  selectionSource,
  isVisible,
  refLocation = null,
  maxKm = '',
  mobileLegendCollapsed = true,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const clusterRef = useRef<L.MarkerClusterGroup | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const refMarkerRef = useRef<L.Marker | null>(null);
  const refCircleRef = useRef<L.Circle | null>(null);
  const listingsByIdRef = useRef<Map<string, ListingSummary>>(new Map());
  const prevSelectedIdRef = useRef<string | null>(null);
  const pendingFitBoundsRef = useRef(false);
  const pendingFocusIdRef = useRef<string | null>(null);
  const hasCheckedMountFitRef = useRef(false);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [legendExpanded, setLegendExpanded] = useState(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return !mobileLegendCollapsed;
    }
    return true;
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setLegendExpanded(!mobileLegendCollapsed);
    }
  }, [mobileLegendCollapsed]);

  function fitToCurrentMarkers(options?: { fallbackToNRW?: boolean }) {
    const map = mapRef.current;
    if (!map) return;

    const coords: L.LatLngTuple[] = [];
    for (const item of listings) {
      if (hasValidCoordinates(item.lat, item.lon)) {
        coords.push([item.lat!, item.lon!]);
      }
    }
    if (refLocation && hasValidCoordinates(refLocation.lat, refLocation.lon)) {
      coords.push([refLocation.lat, refLocation.lon]);
    }

    if (coords.length > 1) {
      map.fitBounds(L.latLngBounds(coords), { padding: [48, 48], maxZoom: 14 });
    } else if (coords.length === 1) {
      map.flyTo(coords[0], 13, { duration: 0.5 });
    } else if (options?.fallbackToNRW) {
      map.flyTo(NRW_CENTER, NRW_ZOOM, { duration: 0.5 });
    }
  }

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: NRW_CENTER,
      zoom: NRW_ZOOM,
      minZoom: 6,
      maxZoom: 19,
      zoomControl: false,
      attributionControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    // Custom attribution without Leaflet's default external link
    L.control
      .attribution({ position: 'bottomright', prefix: false })
      .addAttribution('© OpenStreetMap-Mitwirkende')
      .addTo(map);

    // Strictly local tile proxy — zero external browser requests
    L.tileLayer('/api/tiles/{z}/{x}/{y}.png', {
      maxZoom: 19,
      minZoom: 6,
      tileSize: 256,
    }).addTo(map);

    const clusterGroup = L.markerClusterGroup({
      maxClusterRadius: 48,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 17,
      chunkedLoading: true,
      iconCreateFunction: (cluster) =>
        createClusterIcon(cluster.getChildCount()),
    });

    map.addLayer(clusterGroup);

    mapRef.current = map;
    clusterRef.current = clusterGroup;

    return () => {
      refMarkerRef.current?.remove();
      refCircleRef.current?.remove();
      refMarkerRef.current = null;
      refCircleRef.current = null;
      map.remove();
      mapRef.current = null;
      clusterRef.current = null;
      markersRef.current.clear();
    };
  }, []);

  function focusSelectedMarker(id: string) {
    const map = mapRef.current;
    const cluster = clusterRef.current;
    const currMarker = markersRef.current.get(id);
    if (!map || !cluster || !currMarker) return;

    cluster.zoomToShowLayer(currMarker, () => {
      const targetLatLng = currMarker.getLatLng();
      const targetZoom = Math.max(map.getZoom(), 14);
      map.flyTo(targetLatLng, targetZoom, { duration: 0.5 });
    });
  }

  // Ensure Leaflet recalculates dimensions when map becomes visible
  useEffect(() => {
    if (!isVisible || !mapRef.current) return;
    const timer = window.setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: false });
      if (pendingFocusIdRef.current) {
        const focusId = pendingFocusIdRef.current;
        pendingFocusIdRef.current = null;
        pendingFitBoundsRef.current = false;
        focusSelectedMarker(focusId);
      } else if (pendingFitBoundsRef.current) {
        pendingFitBoundsRef.current = false;
        fitToCurrentMarkers();
      }
    }, 60);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible]);

  // Render reference location marker and optional radius circle (zero external assets)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    refMarkerRef.current?.remove();
    refCircleRef.current?.remove();
    refMarkerRef.current = null;
    refCircleRef.current = null;

    if (!refLocation || !hasValidCoordinates(refLocation.lat, refLocation.lon)) {
      return;
    }

    const marker = L.marker([refLocation.lat, refLocation.lon], {
      icon: createReferencePinIcon(),
      zIndexOffset: 1500,
    })
      .bindTooltip(`Standort: ${escapeHtml(refLocation.label)}`, {
        direction: 'top',
        className: 'zvg-tooltip',
      })
      .addTo(map);
    refMarkerRef.current = marker;

    const km = Number(maxKm);
    if (maxKm && Number.isFinite(km) && km > 0) {
      refCircleRef.current = L.circle([refLocation.lat, refLocation.lon], {
        radius: km * 1000,
        color: '#2563eb',
        weight: 1.5,
        opacity: 0.65,
        fillColor: '#3b82f6',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(map);
    }

    return () => {
      refMarkerRef.current?.remove();
      refCircleRef.current?.remove();
      refMarkerRef.current = null;
      refCircleRef.current = null;
    };
  }, [refLocation, maxKm]);

  // Rebuild markers when listings array changes
  useEffect(() => {
    const cluster = clusterRef.current;
    const map = mapRef.current;
    if (!cluster || !map) return;

    cluster.clearLayers();
    markersRef.current.clear();
    listingsByIdRef.current.clear();

    const newMarkers: L.Marker[] = [];

    for (const item of listings) {
      listingsByIdRef.current.set(item.id, item);
      if (!hasValidCoordinates(item.lat, item.lon)) continue;

      const isSelected = item.id === selectedId;
      const isCancelled = item.status === 'cancelled';

      const marker = L.marker([item.lat!, item.lon!], {
        icon: createListingMarkerIcon(item.objektart_kategorie, {
          selected: isSelected,
          cancelled: isCancelled,
        }),
        zIndexOffset: isSelected ? 1000 : isCancelled ? -100 : 0,
      });

      const meta = getCategoryMeta(item.objektart_kategorie);
      const tooltipHtml = `
        <div style="min-width: 150px;">
          <div style="font-weight: 700; font-size: 13px; margin-bottom: 2px;">${escapeHtml(formatEur(item.verkehrswert_eur))}</div>
          <div style="color: #cbd5e1; font-size: 11px;">${escapeHtml(meta.label)}${isCancelled ? ' · Aufgehoben' : ''}</div>
          <div style="color: #e2e8f0; font-size: 11px; margin-top: 2px;">${escapeHtml(item.ort || item.amtsgericht)}</div>
          <div style="color: #94a3b8; font-size: 10px; margin-top: 2px;">${escapeHtml(formatTermin(item.termin_iso, item.termin_raw))}</div>
        </div>
      `;

      marker.bindTooltip(tooltipHtml, {
        direction: 'top',
        offset: [0, -8],
        className: 'zvg-tooltip',
      });

      marker.on('click', () => {
        onSelectRef.current(item.id, 'map');
      });

      markersRef.current.set(item.id, marker);
      newMarkers.push(marker);
    }

    cluster.addLayers(newMarkers);
    prevSelectedIdRef.current = selectedId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listings]);

  // Fit bounds only when filters change (fitBoundsToken increments)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitBoundsToken === 0) return;

    const skipMountFit =
      !hasCheckedMountFitRef.current &&
      Boolean(selectedId) &&
      (selectionSource === 'list' || selectionSource === 'radar');
    hasCheckedMountFitRef.current = true;
    if (skipMountFit) {
      pendingFitBoundsRef.current = false;
      return;
    }

    if (containerRef.current && containerRef.current.offsetWidth === 0) {
      pendingFitBoundsRef.current = true;
      return;
    }

    fitToCurrentMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitBoundsToken]);

  // Update marker highlight and smoothly pan/zoom when selectedId changes
  useEffect(() => {
    const prevId = prevSelectedIdRef.current;
    const map = mapRef.current;
    const cluster = clusterRef.current;

    if (prevId && prevId !== selectedId) {
      const prevMarker = markersRef.current.get(prevId);
      const prevItem = listingsByIdRef.current.get(prevId);
      if (prevMarker && prevItem) {
        prevMarker.setIcon(
          createListingMarkerIcon(prevItem.objektart_kategorie, {
            selected: false,
            cancelled: prevItem.status === 'cancelled',
          }),
        );
        prevMarker.setZIndexOffset(prevItem.status === 'cancelled' ? -100 : 0);
      }
    }

    if (selectedId) {
      const currMarker = markersRef.current.get(selectedId);
      const currItem = listingsByIdRef.current.get(selectedId);

      if (currMarker && currItem) {
        currMarker.setIcon(
          createListingMarkerIcon(currItem.objektart_kategorie, {
            selected: true,
            cancelled: currItem.status === 'cancelled',
          }),
        );
        currMarker.setZIndexOffset(1000);

        if (
          map &&
          cluster &&
          (selectionSource === 'list' || selectionSource === 'radar')
        ) {
          if (
            !isVisible ||
            (containerRef.current && containerRef.current.offsetWidth === 0)
          ) {
            pendingFocusIdRef.current = selectedId;
          } else {
            pendingFocusIdRef.current = null;
            focusSelectedMarker(selectedId);
          }
        } else if (map && selectionSource === 'map') {
          pendingFocusIdRef.current = null;
          const targetLatLng = currMarker.getLatLng();
          map.panTo(targetLatLng, { animate: true, duration: 0.35 });
        }
      }
    }

    prevSelectedIdRef.current = selectedId;
  }, [selectedId, selectionSource]);

  function handleResetView() {
    fitToCurrentMarkers({ fallbackToNRW: true });
  }

  return (
    <div className="relative w-full h-full">
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label="Interaktive Karte der Zwangsversteigerungen"
      />

      {/* Reset bounds button */}
      <button
        type="button"
        onClick={handleResetView}
        title="Auf alle Treffer zoomen"
        aria-label="Auf alle Treffer zoomen"
        className="absolute top-[86px] right-[10px] z-[400] w-[34px] h-[34px] rounded-[10px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-[0_4px_12px_rgba(15,23,42,0.08)] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-indigo-600 dark:hover:text-indigo-400 transition"
      >
        <LocateFixed className="w-4 h-4" aria-hidden="true" />
      </button>

      {/* Compact category legend (bottom left) */}
      <div className="absolute bottom-3 left-3 z-[400] bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-xl shadow-md overflow-hidden max-w-[200px]">
        <button
          type="button"
          onClick={() => setLegendExpanded((prev) => !prev)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          aria-expanded={legendExpanded}
        >
          <span>Legende</span>
          {legendExpanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
          )}
        </button>

        {legendExpanded && (
          <ul className="px-3 pb-2 pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1">
            {CATEGORY_ORDER.map((key) => {
              const meta = getCategoryMeta(key);
              return (
                <li
                  key={key}
                  className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white dark:border-slate-800 shadow-sm"
                    style={{ backgroundColor: meta.hex }}
                  />
                  <span className="truncate">{meta.label}</span>
                </li>
              );
            })}
            <li className="flex items-center gap-2 text-[11px] text-red-700 dark:text-red-400 pt-1 border-t border-slate-100 dark:border-slate-800">
              <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-red-600 opacity-75 border border-dashed border-white dark:border-slate-800" />
              <span>Aufgehoben</span>
            </li>
          </ul>
        )}
      </div>
    </div>
  );
}
