import { Link } from 'react-router';

export const LOST = 'No se guardó: este entreno ya no está abierto en este teléfono.';

/** In place of a screen whose workout has gone while something was being saved to it. */
export function Lost({note}:{note?:string}) {
  return (
    <main className="screen train">
      <div className="card">
        <p className="message" role="alert">
          {LOST}
        </p>
        {note && <p className="name">{note}</p>}
        <Link className="button large" to="/">
          Volver a Hoy
        </Link>
      </div>
    </main>
  );
}
