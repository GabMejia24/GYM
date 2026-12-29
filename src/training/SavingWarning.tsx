/** For when what is noted is only in memory. */
export function SavingWarning() {
  return (
    <div className="card notice warning">
      <p className="name" role="alert">
        Este teléfono no está guardando lo que anotas. Si cierras la app, podrías perderlo.
      </p>
    </div>
  );
}
