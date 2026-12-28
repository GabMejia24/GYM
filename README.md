# Mi entreno

App instalable (PWA) para llevar la rutina del gimnasio. React, TypeScript, Vite y Supabase.

## Requisitos

Node 24.15 o posterior de la serie 24.

## Puesta en marcha

1. `npm install`
2. Copia `.env.example` como `.env.local` y completa los valores.
3. `npm run dev`

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run dev:db` | Servidor de prueba local en vez de Supabase (puerto 54340); muestra los valores de `.env.local` y la cuenta de prueba. Con la variable `SEED=1` empieza con una rutina inventada |
| `npm run build` | Compila en `dist/` (incluye `404.html` para GitHub Pages) |
| `npm run preview` | Sirve la compilación |
| `npm run typecheck` | Revisa los tipos |
| `npm test` | Todas las pruebas |
| `npm run test:app` | Pruebas de la app (jsdom) |
| `npm run test:db` | Pruebas de la base de datos (PGlite) |
| `npm run icons` | Regenera los iconos de `public/` |

## Publicar en GitHub Pages

La app se publica desde el repositorio `GYM`, en https://gabmejia24.github.io/GYM/, donde sustituye a la anterior: conserva el nombre `sw.js` para tomar el relevo de su service worker y, al abrirse, borra las cachés `gym-` que esa dejó.

El flujo `.github/workflows/deploy.yml` comprueba, compila y publica con cada cambio en `main`, o a mano desde la pestaña Actions. La ruta base sale del nombre del repositorio (`BASE_PATH`); en local es `/`.

1. Aplica en Supabase las migraciones pendientes de `supabase/migrations` **antes** de publicar código que las necesite, en orden y cada una en su propia transacción, que empiece así:

   ```sql
   begin;
   set local lock_timeout = '5s';
   -- contenido del archivo de la migración
   commit;
   ```

   Las claves foráneas hacia `auth.users` bloquean un momento los inicios de sesión, también los de las otras apps que comparten el proyecto. Si no consigue el bloqueo en 5 segundos, la migración falla sin cambiar nada: vuelve a intentarlo más tarde.
2. En el repositorio, Settings > Pages > Source: **GitHub Actions**.
3. Las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` del flujo son públicas. Nunca uses la clave secreta ni `service_role`.
4. En Supabase, Authentication > URL Configuration, añade la dirección publicada a Redirect URLs. El proyecto de Supabase se comparte con otras apps: no cambies su Site URL.
