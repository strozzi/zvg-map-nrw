import L from 'leaflet';
import { getCategoryMeta } from './format';

const CATEGORY_ICON_SVG: Record<string, string> = {
  einfamilienhaus:
    '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1v-8.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  eigentumswohnung:
    '<rect x="5" y="4" width="14" height="17" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 8h2m2 0h2M9 12h2m2 0h2M10 21v-4h4v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  mehrfamilienhaus:
    '<path d="M4 21V7l6-3v17M10 21V10l10-3v14M2 21h20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><path d="M14 12h2m-2 4h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  grundstueck:
    '<path d="M4 17 9 7l6 4 5-5v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-1Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 11v8" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2 2" stroke-linecap="round"/>',
  gewerbe:
    '<path d="M3 9h18v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M3 9 5.5 4h13L21 9M9 21v-6h6v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  sonstiges:
    '<path d="M12 21s-6-5.2-6-10.2a6 6 0 1 1 12 0C18 15.8 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="10.5" r="2" fill="currentColor"/>',
};

const CANCELLED_HEX = '#dc2626';

export function createListingMarkerIcon(
  category: string,
  options: { selected?: boolean; cancelled?: boolean } = {},
): L.DivIcon {
  const { selected = false, cancelled = false } = options;
  const meta = getCategoryMeta(category);
  const bg = cancelled ? CANCELLED_HEX : meta.hex;
  const svgInner =
    CATEGORY_ICON_SVG[category] ?? CATEGORY_ICON_SVG.sonstiges;

  const size = selected ? 42 : 34;
  const anchorY = selected ? 42 : 34;

  const classes = [
    'zvg-marker',
    selected ? 'zvg-marker--selected' : '',
    cancelled ? 'zvg-marker--cancelled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const html = `
    <div class="${classes}" style="--marker-color: ${bg}; width: ${size}px; height: ${size}px;">
      <div class="zvg-marker__body">
        <svg viewBox="0 0 24 24" width="${selected ? 20 : 16}" height="${selected ? 20 : 16}" aria-hidden="true">
          ${svgInner}
        </svg>
      </div>
      <span class="zvg-marker__tip"></span>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'zvg-marker-wrapper',
    iconSize: [size, size],
    iconAnchor: [size / 2, anchorY],
    tooltipAnchor: [0, -size + 2],
  });
}

export function createClusterIcon(count: number): L.DivIcon {
  let sizeClass = 'zvg-cluster--sm';
  let dim = 38;
  if (count >= 50) {
    sizeClass = 'zvg-cluster--lg';
    dim = 50;
  } else if (count >= 10) {
    sizeClass = 'zvg-cluster--md';
    dim = 44;
  }

  return L.divIcon({
    html: `<div class="zvg-cluster ${sizeClass}"><span>${count}</span></div>`,
    className: 'zvg-cluster-wrapper',
    iconSize: L.point(dim, dim),
  });
}
