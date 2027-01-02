import { useId } from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'w-8 h-8',
  md: 'w-9 h-9',
  lg: 'w-12 h-12',
};

/**
 * Custom ImmoHammer SVG emblem (house roof + stylized auction gavel + spark)
 * with a vibrant Indigo -> Fuchsia -> Amber gradient. 100% local, zero external requests.
 */
export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `ih-grad-${uid}`;
  const shineId = `ih-shine-${uid}`;

  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="ImmoHammer Logo"
      className={`${SIZE_CLASSES[size]} shrink-0 drop-shadow-sm ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4f46e5" />
          <stop offset="52%" stopColor="#c026d3" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id={shineId} x1="8" y1="4" x2="40" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Rounded emblem badge */}
      <rect width="48" height="48" rx="13" fill={`url(#${gradId})`} />
      <rect width="48" height="26" rx="13" fill={`url(#${shineId})`} />

      {/* House roof */}
      <path
        d="M9 22L24 9.5L39 22"
        stroke="#ffffff"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Stylized auction gavel head */}
      <rect
        x="16.2"
        y="19.8"
        width="10.8"
        height="6.4"
        rx="1.9"
        transform="rotate(-38 16.2 19.8)"
        fill="#ffffff"
      />

      {/* Gavel handle */}
      <path
        d="M24.6 23.6L32.8 31.8"
        stroke="#ffffff"
        strokeWidth="3.6"
        strokeLinecap="round"
      />

      {/* Impact base */}
      <path
        d="M14 36.8H34"
        stroke="#ffffff"
        strokeWidth="3.6"
        strokeLinecap="round"
      />

      {/* Subtle spark accent */}
      <circle cx="35.5" cy="13.5" r="2.2" fill="#fef08a" />
    </svg>
  );
}

interface BrandWordmarkProps {
  className?: string;
}

export function BrandWordmark({ className = '' }: BrandWordmarkProps) {
  return (
    <span className={`font-extrabold tracking-tight ${className}`}>
      <span className="text-slate-900 dark:text-white">Immo</span>
      <span className="bg-gradient-to-r from-indigo-600 via-fuchsia-600 to-amber-500 dark:from-indigo-400 dark:via-fuchsia-400 dark:to-amber-400 bg-clip-text text-transparent">
        Hammer
      </span>
    </span>
  );
}
