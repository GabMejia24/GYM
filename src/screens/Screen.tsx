import type { ReactNode } from 'react';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

/** `aside` sits beside the heading. */
type Props = { title: string; aside?: ReactNode; children: ReactNode };

export function Screen({ title, aside, children }: Props) {
  useDocumentTitle(title);

  return (
    <>
      <header className={aside ? 'header with-aside' : 'header'}>
        <h1 tabIndex={-1}>{title}</h1>
        {aside}
      </header>
      {children}
    </>
  );
}
