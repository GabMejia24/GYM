import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigationType } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { BAD_LINK, NOT_CHANGED } from '@/auth/messages';
import { useGym, useStaleNotice } from '@/gym/GymProvider';
import { UnsavedNotices } from '@/gym/UnsavedNotices';
import { SyncNotices } from '@/training/SyncNotices';
import { Icon, type IconName } from '@/ui/icons';

const SECTIONS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Hoy', icon: 'navHoy' },
  { to: '/cardio', label: 'Cardio', icon: 'navCardio' },
  { to: '/rutina', label: 'Rutina', icon: 'navRutina' },
  { to: '/progreso', label: 'Progreso', icon: 'navProgress' },
];

/**
 * After moving to another screen, other than through history, starts it at the top with focus on
 * its heading.
 * Going back or forward keeps the browser's own position.
 */
function useScreenStart() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const previous = useRef(pathname);
  const arrived = useRef(false);

  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (type === 'POP') return;
    window.scrollTo(0, 0);
    arrived.current = true;
  }, [pathname, type]);

  // Later than the scroll: a sheet that goes with the old screen gives the focus away first.
  useEffect(() => {
    if (!arrived.current) return;
    arrived.current = false;
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [pathname]);
}

export function Shell() {
  const { linkError, accountChanged, dismissNotices } = useAuth();
  const notice = accountChanged ? NOT_CHANGED : linkError ? BAD_LINK : null;
  const { reload } = useGym();
  const staleNotice = useStaleNotice();
  const { pathname } = useLocation();
  useScreenStart();
  // A new section fades in.
  const section = pathname.split('/')[1];

  return (
    <div className="shell">
      <nav className="nav">
        {SECTIONS.map(({ to, label, icon }) => (
          <Link key={to} to={to} aria-current={to === `/${section}` ? 'page' : undefined}>
            <Icon name={icon} />
            {label}
          </Link>
        ))}
      </nav>
      <main className="screen">
        {notice && (
          <div className="card notice">
            <p role="alert">{notice}</p>
            <button className="link" type="button" onClick={dismissNotices}>
              Cerrar aviso
            </button>
          </div>
        )}
        {staleNotice && (
          <div className="card notice">
            <p role="alert">{staleNotice}</p>
            <button className="link" type="button" onClick={() => void reload()}>
              Actualizar
            </button>
          </div>
        )}
        <UnsavedNotices />
        <SyncNotices />
        <div className="page" key={section}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
