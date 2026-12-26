import { useId } from 'react';
import globe from './discovery.png';

// Use the supplied artwork's red channel as coverage. This removes the black
// background while preserving the original coastline and the tab's active color.
export function DiscoveryGlobe() {
  const id = useId();
  return (
    <svg className="discovery-globe" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <filter id={id} colorInterpolationFilters="sRGB">
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.16 0 0 0 0" />
        </filter>
        <mask id={id + '-shape'}>
          <image href={globe} x="-35" y="-18" width="142" height="92" filter={`url(#${id})`} />
        </mask>
      </defs>
      <rect width="64" height="64" fill="currentColor" mask={`url(#${id}-shape)`} />
    </svg>
  );
}
