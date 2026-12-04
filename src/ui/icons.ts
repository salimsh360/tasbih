import { s } from './dom';

/** Line icons drawn for the app (24×24, round strokes). */
const PATHS: Record<string, string[]> = {
  chevron: ['M6 9l6 6 6-6'],
  close: ['M6 6l12 12M18 6L6 18'],
  plus: ['M12 5v14M5 12h14'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  undo: ['M9 14L4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  list: ['M9 6h11M9 12h11M9 18h11', 'M4.5 6h.01M4.5 12h.01M4.5 18h.01'],
  chart: ['M5 20V11M12 20V5M19 20v-7'],
  sliders: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  moon: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'],
  cloud: ['M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5H7z'],
  refresh: ['M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4', 'M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4'],
  download: ['M12 4v11M7 10l5 5 5-5M5 20h14'],
  upload: ['M12 16V5M7 10l5-5 5 5M5 20h14'],
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  paste: ['M9 4h6v3H9z', 'M8 5.5H6V20h12V5.5h-2'],
  trash: ['M4 7h16M10 11v6M14 11v6', 'M6 7l1 13h10l1-13M9 7V4h6v3'],
  edit: ['M4 20h4L19 9l-4-4L4 16v4z'],
  target: ['M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 12h.01'],
  external: ['M14 5h5v5M19 5l-8 8', 'M18 14v5H5V6h5'],
  share: ['M12 3v12M8 7l4-4 4 4', 'M6 11v9h12v-9'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v5M12 8h.01'],
  reset: ['M4 12a8 8 0 1 0 2.4-5.7L4 8.5', 'M4 4v4.5h4.5'],
};

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, size = 22): SVGSVGElement {
  return s(
    'svg',
    {
      class: 'icon',
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    (PATHS[name] ?? []).map((d) => s('path', { d })),
  );
}
