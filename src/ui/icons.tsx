import type { ReactNode } from 'react';

// Line icons for the navigation.
// Each keeps its own viewBox and stroke width.

interface IconDef {
  viewBox: string;
  strokeWidth: number;
  body: ReactNode;
}

const ICONS = {
  navHoy: {
    viewBox: '0 0 24 24',
    strokeWidth: 2,
    body: <path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" />,
  },
  navCardio: {
    viewBox: '0 0 24 24',
    strokeWidth: 2,
    body: (
      <>
        <circle cx="12" cy="13.5" r="7.5" />
        <path d="M12 13.5V9.5M9.5 2.5h5" />
      </>
    ),
  },
  navProgress: { viewBox: '0 0 24 24', strokeWidth: 2, body: <path d="M3 4v16h18M6 15l5-6 4 3 6-8" /> },
  navRutina: {
    viewBox: '0 0 24 24',
    strokeWidth: 2,
    body: <path d="M3 12h18M6 7v10M18 7v10M9 9v6M15 9v6" />,
  },
  close: {
    viewBox: '0 0 24 24',
    strokeWidth: 2,
    body: <path d="M6 6l12 12M18 6L6 18" />,
  },
  navAjustes: {
    viewBox: '0 0 24 24',
    strokeWidth: 2,
    body: (
      <>
        <path d="M4 8h9M19 8h1M4 16h1M11 16h9" />
        <circle cx="16" cy="8" r="2.6" />
        <circle cx="8" cy="16" r="2.6" />
      </>
    ),
  },
} as const satisfies Record<string, IconDef>;

export type IconName = keyof typeof ICONS;

export const ICON_NAMES: IconName[] = Object.keys(ICONS) as IconName[];

export function Icon({ name, title }: { name: IconName; title?: string }) {
  const icon = ICONS[name];
  const accessibility =
    title === undefined
      ? { 'aria-hidden': 'true' as const }
      : { role: 'img' as const, 'aria-label': title };

  return (
    <svg
      width="1em"
      height="1em"
      viewBox={icon.viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth={icon.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...accessibility}
    >
      {icon.body}
    </svg>
  );
}
