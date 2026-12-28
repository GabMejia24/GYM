import type { ReactNode } from 'react';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

// Positions of the darker tiles in each 9x9 block.
const STRONG = [2, 13, 20, 34, 43, 7];
const TILES = Array.from({ length: 81 }, (_, i) => (STRONG.includes(i) ? 'strong' : ''));
// Wide screens repeat the block, so the tiles never stretch.
const BLOCKS = [0, 1, 2, 3, 4];
// Three rows of three, as in the app icon.
const LOGO = [0, 1, 2, 3, 4, 5, 6, 7, 8];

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
        <div className="logo" aria-hidden="true">
          {LOGO.map((square) => (
            <i key={square} />
          ))}
        </div>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
