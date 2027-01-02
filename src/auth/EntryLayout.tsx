import type { ReactNode } from 'react';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

// Positions of the darker tiles in each 9x9 block.
const STRONG = [2, 13, 20, 34, 43, 7];
const TILES = Array.from({ length: 81 }, (_, i) => (STRONG.includes(i) ? 'strong' : ''));
// Wide screens repeat the block, so the tiles never stretch.
const BLOCKS = [0, 1, 2, 3, 4];

/** The dumbbell of the app icon; scripts/make-icons.mjs draws the same shapes. */
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 512 512" aria-hidden="true">
      <g transform="rotate(-45 256 256)">
        <rect x="150" y="239" width="212" height="34" />
        <rect x="142" y="150" width="50" height="212" rx="18" />
        <rect x="320" y="150" width="50" height="212" rx="18" />
        <rect x="86" y="184" width="46" height="144" rx="17" />
        <rect x="380" y="184" width="46" height="144" rx="17" />
        <rect x="56" y="239" width="40" height="34" rx="12" />
        <rect x="416" y="239" width="40" height="34" rx="12" />
      </g>
    </svg>
  );
}

type Props = { documentTitle: string; title: string; children: ReactNode };

/** The frame shared by the screens shown before entering the app. */
export function EntryLayout({ documentTitle, title, children }: Props) {
  useDocumentTitle(documentTitle);

  return (
    <main className="entry">
      <div className="backdrop" aria-hidden="true">
        {BLOCKS.map((block) => (
          <div key={block} className="tiles">
            {TILES.map((tone, i) => (
              <i key={i} className={tone} />
            ))}
          </div>
        ))}
      </div>
      <div className="entry-body">
        <Logo />
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
