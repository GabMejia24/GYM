import { EntryLayout } from '@/auth/EntryLayout';

export function SetupScreen({ missing }: { missing: string[] }) {
  return (
    <EntryLayout documentTitle="Falta conectar la app" title="Falta conectar la app">
      <div className="card">
        <p>Estos datos faltan o no son válidos:</p>
        <ul>
          {missing.map((name) => (
            <li key={name}>
              <code>{name}</code>
            </li>
          ))}
        </ul>
        <p>
          Añádelos en el archivo <code>.env.local</code> y vuelve a abrir la app.
        </p>
      </div>
    </EntryLayout>
  );
}
