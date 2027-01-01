import {
  Building2,
  Factory,
  Home,
  Layers,
  MapPin,
  Trees,
} from 'lucide-react';

interface CategoryIconProps {
  category: string | null | undefined;
  className?: string;
}

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: CategoryIconProps) {
  switch (category) {
    case 'einfamilienhaus':
      return <Home className={className} aria-hidden="true" />;
    case 'eigentumswohnung':
      return <Building2 className={className} aria-hidden="true" />;
    case 'mehrfamilienhaus':
      return <Layers className={className} aria-hidden="true" />;
    case 'grundstueck':
      return <Trees className={className} aria-hidden="true" />;
    case 'gewerbe':
      return <Factory className={className} aria-hidden="true" />;
    default:
      return <MapPin className={className} aria-hidden="true" />;
  }
}
