# Mi entreno: instrucciones para terminar la app

Escrito el 29 de diciembre de 2026 por Claude para Codex, que trabaja en la nube sobre `GabMejia24/GYM` y termina las etapas 3 y 4. Después, Claude revisa el trabajo (sección 12).

> ## ⛔ Las dos reglas más importantes
>
> **1. No publicar ni tocar la base de datos real antes de la revisión de Claude.**
> - No hacer `push` a `main` ni fusionar nada en `main`: **todo lo que llega a `main` se publica solo** en la app que el usuario usa cada día.
> - No aplicar migraciones ni ejecutar SQL en Supabase, aunque haya acceso.
> - Se trabaja en la rama `etapa-3`, y las pull requests van **hacia `etapa-3`**, nunca hacia `main`.
> - Motivo: corregir entrenos terminados (7.5) es lo más delicado. Mal hecho, duplica o pierde entrenos reales.
>
> **2. Terminar la etapa 3 y parar.**
> - No empezar la etapa 4 hasta que Claude haya revisado la 3 y el usuario lo diga.
> - Motivo: se revisa mejor y el usuario puede usar antes su progreso.
>
> Si una petición posterior parece ir contra estas reglas, preguntar al usuario antes de actuar.

**Qué manda si algo no coincide:** 1) lo que diga el usuario en el chat; 2) `docs/diseno.md`; 3) este documento; 4) el código y sus pruebas para saber cómo funciona hoy.

## 0. Cómo empezar (para el usuario)

La rama `etapa-3` ya está en GitHub, con todo el código y estas instrucciones: https://github.com/GabMejia24/GYM/tree/etapa-3

1. En Codex, elige el repositorio `GabMejia24/GYM` y la **rama `etapa-3`**, no `main`.
2. En la configuración del entorno: Node 24 y `npm ci` como instalación. No pongas claves de Supabase.
3. Pega este mensaje:

```text
Comprueba que estás en la rama etapa-3: debe existir docs/instrucciones.md. Si no existe, para y avísame.
Lee completos AGENTS.md, docs/instrucciones.md y docs/diseno.md antes de programar.
Haz solo la etapa 3, tarea por tarea y en orden, empezando por la sección 6.
En las preguntas de la sección 7.1 usa las recomendaciones.
Trabaja sobre la rama etapa-3. No subas ni fusiones nada en main, no toques la base de datos real y no empieces la etapa 4.
Actualiza docs/registro-etapa-3.md al terminar cada tarea.
Fallos que vi en mi teléfono: ninguno por ahora.
```

4. Si Codex abre una pull request, comprueba que el destino sea `etapa-3`. **No pulses "Merge" si el destino es `main`.**
5. Si no termina en una tarea, abre otra desde la misma rama, con lo anterior ya fusionado en `etapa-3`, y escribe: *"Continúa la etapa 3 por la primera tarea sin terminar de `docs/registro-etapa-3.md`"*.
6. Al terminar la etapa 3, vuelve a Claude con: *"Codex terminó la etapa 3 en la rama `etapa-3` de GYM; revísala según la sección 12"*.

### Si te pierdes (para Codex)

- **Falta `docs/instrucciones.md`:** estás en `main` o en una copia antigua. Cambia a `etapa-3` antes de tocar nada.
- **No existe `docs/registro-etapa-3.md`:** nadie ha empezado. Haz la sección 6 y sigue por la primera tarea de la 7.6.
- **Sí existe:** sigue por la primera tarea sin terminar. No rehagas las terminadas.
- **Tu entorno crea su propia rama:** es normal. Que salga de `etapa-3` y que su pull request vuelva a `etapa-3`.
- **No puedes subir cambios:** déjalos en un commit, dilo claramente y no busques otro camino.
- **Algo de aquí no coincide con el código:** no lo adivines. Anótalo en el registro y pregunta si cambia lo que verá el usuario.

## 1. Estado en una mirada

| Qué | Estado |
|---|---|
| Etapa 1: acceso, ejercicios, rutina, ajustes | Publicada |
| Etapa 2: Hoy, entrenar, descanso, cardio, pasos, sin conexión | Publicada |
| Anotar un día anterior | Publicado |
| Prueba real del usuario en su teléfono | **Pendiente.** Lo que falle va antes que cualquier etapa nueva |
| Rama `etapa-3` en GitHub, con estas instrucciones | Subida el 29 de diciembre. Aún no tiene código nuevo |
| Etapa 3: progreso, récords, constancia, historial | Sin empezar. Sección 7 |
| Etapa 4: descarga, músculos, peso corporal, copia, aviso | Sin empezar. Sección 8 |

- App: https://gabmejia24.github.io/GYM/
- Código: repositorio público `GabMejia24/GYM`. La etapa 3 sale de `main`, commit `db18a47`, que es lo que está publicado.
- Base de datos: proyecto de Supabase **compartido con otras dos apps**. Aplicadas: `ent_0001`, `ent_0002` y `ent_0003`.
- Última comprobación, sobre ese mismo contenido: 1162 pruebas y tipos bien.
- Hay un manual de uso con capturas, privado del usuario. Lo actualiza Claude.

### Otros documentos

| Archivo | Para qué |
|---|---|
| `AGENTS.md` | Reglas cortas |
| `docs/diseno.md` | Diseño aprobado por el usuario. Leerlo entero |
| `docs/boceto.html` | Boceto aprobado, con datos de ejemplo; la pantalla Progreso está dibujada ahí |
| `README.md` | Comandos y publicación |

## 2. Reglas que no se rompen

1. **No publicar ni tocar la base real sin un sí explícito del usuario en el chat, uno por cada acción.** Aprobar un plan no autoriza a publicar.
2. **No editar `ent_0001`, `ent_0002` ni `ent_0003`.** Todo cambio va en un archivo nuevo.
3. **El repositorio es público.** Nada de correos, nombres, rutina, pesos, entrenos reales ni claves en código, pruebas, mensajes de commit o historial. Los datos de prueba son inventados.
4. **No tocar las otras apps del usuario**, ni sus tablas o funciones: las de `fin_` y las que no empiezan por `ent_` no son de esta.
5. **Ningún entreno anotado se pierde.** Lo que el servidor rechaza se conserva en el teléfono y se avisa. Nunca se borra solo.
6. **La app publicada debe seguir funcionando con la base ya migrada.** La base se actualiza antes que la app, y un teléfono puede tardar días en actualizarse. Por eso `ent_load` solo añade claves y las funciones existentes conservan firma y significado.
7. Todo lo de la base empieza por `ent_`. Todo lo guardado en el navegador, por `entreno:`. Nunca `gym-` ni `gym.`: la app vieja borra esas cachés y todas comparten dominio.
8. No usar `git push --force` ni reescribir commits ya subidos.
9. No añadir dependencias. Si alguna pareciera necesaria, preguntar antes.
10. No pedir al usuario su rutina, sus pesos ni sus claves: no hacen falta.

### Cómo se escribe

- Textos en español, de tú, claros y breves. Código, comentarios y commits en inglés.
- Rojo (`--seal`) solo en el botón principal y en lo hecho. Colores, radios y tiempos, desde `src/styles/tokens.css`.
- Controles de 44 px o más. Que funcione a 320, 375 y 1280 px, con teclado y con lector de pantalla.
- Números con `formatNumber` y `formatWeight` (formato `es-DO`: `102.5`, `8,500`).
- Los comentarios explican el porqué, no lo que ya dice el código.
- Commits pequeños, en imperativo y en inglés, como los del historial.

## 3. Qué se construyó

**Etapa 1**
- Entrar, salir y recuperar la contraseña. El registro está cerrado.
- Biblioteca con buscador; crear, editar, archivar y recuperar ejercicios.
- Sesiones con sus ejercicios, semana de lunes a domingo y sesiones opcionales.
- Ajustes: libras o kilos y descanso habitual.

**Etapa 2**
- **Hoy:** la semana, la sesión que toca, elegir otra, continuar, un check por ejercicio y los pasos.
- **Entrenar:** un ejercicio por pantalla, "Serie hecha", corregir y quitar series, descanso, RIR, discos por lado, notas, cambiar, añadir y saltar ejercicios.
- **Peso sugerido** según la última vez.
- **Terminar:** duración, series, sensación y nota.
- **Cardio:** cronómetro con pausa, minutos a mano, corregir y borrar. Pasos del día, también de días anteriores.
- **Rutina:** arrastrar ejercicios para ordenarlos.
- **Sin conexión:** abre, entrena y envía al volver.
- **Dos teléfonos:** continuar en uno lo empezado en otro sin perder series.
- **Entreno olvidado:** tras 12 horas sin anotar pregunta si terminarlo.

**Después:** "Anotar un día anterior", desde Hoy, hasta 59 días atrás.

**Lo que hoy no existe:** pestaña Progreso, historial de entrenos, récords, constancia y corregir un entreno después de "Listo".

## 4. Cómo está hecha por dentro

React 19, TypeScript, Vite, PWA y Supabase. Sin librerías de estado ni de gráficos. Las pruebas usan Vitest: `app` con jsdom y `db` con PGlite, un Postgres real en memoria.

| Carpeta | Qué contiene |
|---|---|
| `src/auth/` | Sesión, entrada y contraseña |
| `src/gym/` | Rutina, biblioteca, ajustes y `api.ts`, el único sitio que llama a la base |
| `src/training/` | Reglas y piezas del entreno |
| `src/offline/` | Lo guardado en el teléfono y la cola de envío |
| `src/screens/` | Pantallas |
| `src/shell/` | Pestañas, avisos y actualización |
| `src/ui/` | Hojas (`Sheet`, `ConfirmSheet`), iconos y movimiento |
| `src/test/` | Servidor y sesión simulados, y `phone.tsx` para abrir la app en pruebas |
| `supabase/migrations/`, `supabase/tests/` | Base de datos y sus pruebas |

### 4.1 Un entreno es un documento

`Workout` (`src/training/types.ts`) se guarda entero en el teléfono y se envía entero.

- `outbox.ts` guarda una clave por documento. Tipos actuales: `workout`, `cardio` y `steps`.
- Cada cambio de un entreno o cardio lleva un `op` al azar. `known` son los `op` que el teléfono ya vio. El servidor acepta el cambio solo si conoce lo que hay guardado; si no, responde `out_of_date` u `other_device`.
- Para editar algo **leído del servidor** se hace `put` con `base` igual al `op` leído.
- Los pasos usan un número de versión: gana el más alto.
- Errores `P0001`, `22…` y `23…` son rechazos definitivos y se conservan. Cualquier otro error se reintenta.
- `documents.ts` une lo del teléfono con lo leído. **Toda pantalla nueva debe pasar por ahí o hacer la misma unión**; leer solo del servidor haría desaparecer lo que aún no se envió.
- `TrainingProvider.tsx` lee del teléfono, cambia y guarda en un solo paso. No calcular un cambio a partir de lo que React tiene en pantalla: puede estar atrasado.

### 4.2 Base de datos

Ninguna tabla es accesible desde la app: solo funciones `security definer`, con `search_path = ''`, RLS en todas las tablas y permiso solo para `authenticated`. Las funciones que escriben empiezan con `ent_lock()`.

| Tabla | Contenido |
|---|---|
| `ent_settings` | Unidad, descanso, barras y discos |
| `ent_exercises` | Biblioteca. Un solo `muscle` por ejercicio |
| `ent_sessions`, `ent_session_items`, `ent_week` | Rutina |
| `ent_workouts` | Entrenos, con `week_plan`, `op` y `device` |
| `ent_workout_exercises` | Copia de lo previsto ese día |
| `ent_sets` | Series con el peso y la unidad **con que se anotaron** |
| `ent_cardio`, `ent_steps` | Cardio y pasos |

`ent_load()` devuelve, además de la rutina: entrenos abiertos completos; terminados de los últimos 14 días, solo `id`, sesión y fecha; la última vez de cada ejercicio; los últimos 20 cardios y 60 días de pasos.

### 4.3 Cosas que no se ven a simple vista

- **Entreno de un día anterior:** empieza y termina a las 12:00:00.000 de su día. `isPast` lo reconoce por eso. Nunca se le muestra duración. `isPast` usa la hora local del teléfono, así que en otra zona horaria no lo reconocería: en el historial, ocultar también la duración cuando `finishedAt <= startedAt`.
- **`WorkoutExercise.id` no es el del ejercicio** de la biblioteca (`exerciseId`). Un mismo ejercicio puede salir dos veces en un entreno.
- **`reps` guarda segundos o metros** cuando `measure` es `seconds` o `meters`.
- **`weight` nulo** es peso corporal sin lastre, no un dato que falta. `reps` es siempre lo que se hizo; `perSide` significa que es por cada lado.
- **Un ejercicio puede estar hecho sin series:** `checkedAt` con `done` vacío. Cuenta como hecho, pero no aporta peso ni récords.
- **`weekPlan` puede repetir una sesión** si está prevista dos días. No convertirlo en conjunto: se perdería la cuenta.
- **Las fechas son locales**, `AAAA-MM-DD`. Para convertirlas, `new Date(`${date}T12:00`)`. `new Date('AAAA-MM-DD')` es UTC y en República Dominicana cae en el día anterior.
- **`toUnit` redondea a 0.5.** Sirve para mostrar, no para comparar récords (sección 7.3).
- **`dataCache.ts` tiene `VERSION`.** Subirla descarta la copia del teléfono, y quien actualice sin señal se queda sin datos hasta conectarse. Preferir campos opcionales y tolerar su ausencia, como `repsMax` en `LastTime`.
- **El check de Hoy anota series** con el peso y las repeticiones previstas. Con repeticiones fijas cuenta como cumplido y sube el peso la próxima vez. El usuario lo sabe.

## 5. Comandos y prueba local

Hace falta Node 24.15 o posterior de la serie 24, y `npm ci` antes de nada:

```bash
npm run typecheck
npm test
npm run test:app
npm run test:db
npm run build
```

Para una sola prueba: `npx vitest run --project app src/training/workout.test.ts`.

**Ver la app con datos inventados**, en dos terminales:

```bash
SEED=1 npm run dev:db
```

```bash
npm run dev
```

La primera imprime los valores que hay que poner en `.env.local`, que no viene en el repositorio, y la cuenta de prueba. `VITE_SUPABASE_URL` tiene que apuntar a `http://127.0.0.1:54340`. **Nunca a `supabase.co`:** se trabajaría sobre los datos reales.

Si el entorno no tiene navegador, no pasa nada: hacer todas las comprobaciones con pruebas y escribir en el registro qué quedó sin ver en pantalla. No afirmar que se vio.

## 6. Antes de empezar: comprobar el punto de partida

- [ ] La rama de partida es `etapa-3` y `git diff --stat db18a47 HEAD -- src supabase scripts public` sale vacío la primera vez.
- [ ] `npm run typecheck` y `npm test` pasan. Se esperan 1162 pruebas. Si falla una, repetirla sola: hubo pruebas inestables por tiempos y ya se corrigieron.
- [ ] Si el mensaje del usuario trae fallos vistos en su teléfono, corregirlos primero, cada uno con su prueba.
- [ ] Crear `docs/registro-etapa-3.md` con el modelo de la sección 11.

## 7. Etapa 3: progreso, récords, constancia e historial

**Al terminar, el usuario podrá:** ver cómo sube cada ejercicio, saber cuándo bate un récord, ver sus semanas seguidas completas, y consultar y corregir lo que ya hizo.

### 7.1 Puntos por decidir

El diseño no cierra estos puntos. **Si el usuario no contesta otra cosa, vale la recomendación:** no parar por esto, y anotarlo en el registro.

| Pregunta | Recomendación |
|---|---|
| ¿Qué enseña la gráfica de cada ejercicio? | El peso más alto de cada entreno, últimas 12 semanas, con opción de ver todo |
| ¿Se puede corregir cualquier entreno terminado, o solo los recientes? | Cualquiera |
| ¿Una semana sin ningún entreno corta la racha? | Sí. Sin vacaciones ni pausas en esta etapa |
| ¿Se puede borrar un entreno terminado? | Sí, con confirmación. Se guarda como descartado, no se elimina de la base |

### 7.2 Pantallas

Cuarta pestaña, **Progreso**, en `src/shell/Shell.tsx` (`SECTIONS`) y ruta en `src/App.tsx`. Orden: Hoy, Cardio, Rutina, Progreso. Comprobar que las cuatro caben a 320 px.

**`/progreso`**, de arriba abajo:
1. **Constancia:** "N semanas seguidas completas" y una fila por semana, las últimas ocho, con un cuadro por sesión prevista y relleno el hecho.
2. **Ejercicio:** selector con los que tienen series. Peso actual, cuánto más que al principio del periodo, gráfica y tres récords.
3. **Entrenos:** los últimos cinco y "Ver todos".

**`/progreso/entrenos`**: lista por meses, de más nuevo a más viejo, con "Ver más". Cada fila: sesión, día, series y duración si la tiene.

**`/progreso/entrenos/:id`**: ejercicios con sus series, notas, sensación, "Corregir" y "Borrar entreno".

**Cardio:** "Ver todo" lleva al historial completo de cardio y pasos, con la misma forma de lista.

**Terminar:** se añade "Récords" al resumen cuando los haya.

La gráfica es SVG propio, como en el boceto. Con un solo entreno se enseña el dato, sin línea. Necesita una descripción en texto para lector de pantalla. No depender solo del color.

Hay que escribir los estados vacíos ("Aquí verás tu progreso cuando termines tu primer entreno"), el de sin conexión con copia y el de sin conexión sin copia.

### 7.3 Reglas exactas

Van en funciones puras, en `src/training/progress.ts`, **con las pruebas escritas antes**.

**Récords.** Son tres por ejercicio:

| Récord | Cuándo |
|---|---|
| Peso máximo | Una serie supera el mayor peso anterior |
| Más repeticiones con un peso | Se supera lo hecho antes **con ese mismo peso** |
| Máximo estimado (Epley) | `peso × (1 + reps / 30)` supera el mayor anterior. Con 1 repetición es el propio peso |

- La primera vez de un ejercicio no es récord. La primera vez con un peso nuevo tampoco lo es de repeticiones.
- Peso máximo y Epley solo con peso mayor que cero. Epley, además, solo con `measure = 'reps'`.
- Sin peso (nulo o cero) solo cuenta el de repeticiones, segundos o metros.
- Si el ejercicio cambió de medida, solo se compara con lo hecho en la misma.
- No cuentan los entrenos abiertos ni los descartados. Un ejercicio saltado con series hechas sí cuenta.
- Se cuenta como mucho un récord de cada tipo por ejercicio y entreno: el mejor.
- Los entrenos se ordenan por `startedAt` y, si empatan, por `id`. Uno de un día anterior entra en su fecha, así que anotarlo puede cambiar los récords posteriores: se calculan siempre, no se guardan.

**Comparar pesos en libras y kilos.** Convertir sin redondear, con 0.45359237. Si las unidades son iguales, comparar exacto. Si son distintas, una diferencia de hasta 0.25 kg es el mismo peso. Motivo: 100 lb se muestran como 45.5 kg, y anotar 45.5 kg al cambiar de unidad daría un récord falso. Casos obligados en las pruebas:

| Antes | Ahora | Resultado |
|---|---|---|
| 100 lb | 45.5 kg | Mismo peso |
| 100 lb | 46 kg | Más peso |
| 45.5 kg | 100 lb | Mismo peso |
| 100 lb | 102.5 lb | Más peso |

La tolerancia vale también para "mismo peso" en el récord de repeticiones. Para Epley entre unidades distintas, exigir una mejora mayor que `0.25 × (1 + reps / 30)` kg.

**Constancia**
- La semana va de lunes a domingo, según `date`.
- Una semana está completa si, por cada sesión de su `weekPlan`, hay tantos entrenos terminados de esa sesión como veces aparece. El día no importa.
- Las opcionales no están en `weekPlan` y no cuentan. Cardio y pasos, tampoco.
- **Qué `weekPlan` usar:** el del último entreno empezado esa semana que no sea de un día anterior. Si todos lo son, el del último de ellos. Motivo: uno anotado después copia la rutina de hoy, no la de entonces.
- Semana con entrenos y `weekPlan` vacío: no suma ni corta.
- La semana en curso suma si ya está completa. Si no, no corta: la racha se cuenta desde la anterior.
- Una semana pasada sin entrenos corta la racha.
- Lo que está solo en el teléfono también cuenta.

**Corregir un entreno terminado**
- Se puede cambiar peso, repeticiones y RIR, quitar y añadir series, y cambiar nota y sensación. No la fecha ni la sesión.
- Se reutilizan `changeSet`, `removeSet`, `addSet` y `SetEditor`. No arranca el descanso ni cambia `finishedAt`.
- Si se queda sin ninguna serie, check ni nota, ofrecer borrarlo.
- Las sugerencias, los récords y la racha usan lo corregido.

### 7.4 Base de datos: `supabase/migrations/ent_0004_progress.sql`

Solo funciones nuevas y claves nuevas en `ent_load`. **No hacen falta tablas ni columnas.** Copiar el estilo de `ent_0003`: `security definer`, `stable`, `search_path = ''`, `not_found` si no hay sesión, `revoke` a todos y `grant` a `authenticated`.

| Función | Devuelve |
|---|---|
| `ent_history(p_before timestamptz, p_before_id uuid, p_limit int)` | Entrenos terminados y no descartados, completos y con `device` y `op`, ordenados por `started_at desc, id desc`. Página por la pareja `(started_at, id)`. Límite entre 1 y 50 |
| `ent_exercise_history(p_exercise_id uuid)` | Por entreno: `id`, `date`, `started_at`, `measure` y sus series. De más viejo a más nuevo |
| `ent_consistency()` | `id`, `session_id`, `date`, `started_at` y `week_plan` de los terminados, de las últimas 104 semanas |
| `ent_cardio_history(p_before timestamptz, p_before_id uuid, p_limit int)` | Como `cardio` de `ent_load`, por páginas |
| `ent_steps_history(p_before date, p_limit int)` | Como `steps` de `ent_load`, por páginas |

Y en `ent_load`, una clave nueva, `bests`: por ejercicio y medida, cada peso distinto con su máximo de repeticiones, `{ exercise_id, measure, weight, unit, reps }`, solo de entrenos terminados y no descartados. De ahí salen los tres récords sin leer todo el historial, y funciona sin conexión.

Trampas:
- `create or replace function public.ent_load()` obliga a copiar **entera** la de `ent_0003` y añadir la clave. Comparar ambas al final: la única diferencia debe ser esa.
- Una paginación solo por fecha pierde o repite entrenos: los de un mismo día anterior empiezan los dos a las 12:00.
- `started_at` tiene microsegundos en Postgres y milisegundos en JavaScript. Enviar de vuelta el texto recibido, sin pasarlo por `Date`.
- Añadir cada función a las listas de `supabase/tests/security.test.ts` y probar que otro usuario no ve nada.

### 7.5 Guardar correcciones: el punto delicado

El servidor ya lo permite: `ent_save_workout` acepta un entreno terminado si `p_known` contiene el `op` guardado. Lo que falta está en el teléfono:

1. `update()` de `TrainingProvider` solo toca el entreno abierto, **y debe seguir así**: evita que un segundo toque cambie uno ya terminado. Crear aparte `correct(id, read, change)`, que:
   - parte del documento del teléfono si existe y, si no, de la copia leída con `ent_history`;
   - hace `put` con `base` igual al `op` leído cuando no hay copia en el teléfono;
   - rechaza entrenos abiertos.
2. **Conflicto.** Si otro teléfono lo corrigió antes, el servidor responde `out_of_date` u `other_device`. Hoy `waysOut` ofrecería "Guardar como otro entreno", porque no está entre los abiertos: **eso duplicaría el entreno** en récords y racha. Hay que distinguir una corrección de un entreno que se cerró en otro sitio, leer la copia actual y ofrecer "Usar lo de este teléfono" (`put` con el `op` nuevo) o "Dejar lo del otro". La marca que los distinga tiene que sobrevivir a cerrar la app.
3. El proveedor olvida un documento cuando está enviado y hubo una lectura posterior (`isSettled`). El historial guardado en pantalla o en caché tiene que releerse después de cada corrección; si no, volvería a verse lo viejo.
4. `lastTimes`, `bests` y `recent` vienen de `ent_load`: recargar tras confirmar.
5. `lastTimeOf` y los récords deben contar una vez un entreno que esté a la vez en el teléfono y en lo leído. Unir por `id`, con preferencia por el del teléfono si no está confirmado.
6. `bests` no lleva `id` de entreno. Si se baja una serie que era récord, el valor viejo sigue ahí hasta recargar: aceptable, pero no anunciar récords con datos pendientes de releer tras una corrección.

**Récords al terminar.** Calcularlos en `/entrenar/terminar` **antes** de "Listo", comparando con `bests` y con los terminados que siguen en el teléfono. Después de enviarlo, `bests` ya incluye este entreno y ninguno parecería récord. En uno de un día anterior, `bests` puede incluir entrenos posteriores: no anunciar récords al terminarlo; se ven en Progreso.

### 7.6 Tareas, en orden

Cada una termina con tipos y pruebas en verde, un commit y su línea en el registro.

- [ ] **T1. Reglas.** `src/training/progress.ts` y su prueba: comparación de pesos, tres récords, racha y resumen de un entreno. Sin pantallas.
- [ ] **T2. Base de datos.** `ent_0004_progress.sql`, pruebas en `supabase/tests/progress.test.ts`, seguridad y datos inventados de varias semanas en `seed.ts`. Probar que `ent_0004` se aplica sobre una base con datos de `ent_0003` y que no cambia ninguna fila.
- [ ] **T3. Lecturas.** Tipos y métodos en `api.ts`, `bests` en `GymData` como opcional en la copia del teléfono, y copia de la última lectura de Progreso con clave `entreno:progress:<usuario>`. Ampliar `src/test/fakeRest.ts` y `clearAccount`.
- [ ] **T4. Progreso.** Pestaña, constancia, selector, gráfica y récords.
- [ ] **T5. Historial de entrenos.** Lista por páginas y detalle, solo lectura.
- [ ] **T6. Corregir y borrar.** Todo lo de 7.5. **La de más riesgo: hacerla sola, sin mezclar otra.**
- [ ] **T7. Historial de cardio y pasos.** Corregir y borrar también los antiguos. Resolver el pendiente P1 de la sección 9.
- [ ] **T8. Récords en Terminar.**
- [ ] **T9. Detalles aplazados.** Los de la sección 9 marcados para la etapa 3.
- [ ] **T10. Repaso final.** Recorrido en navegador, `npm run build`, comparar `ent_load`, buscar datos privados y completar el registro.

### 7.7 Casos que hay que comprobar

1. Entreno terminado **sin señal**: aparece en historial, récords y racha antes de enviarse, y una sola vez después.
2. Corregir sin señal, cerrar la app, abrirla y recuperar la conexión: llega una vez y nada vuelve atrás.
3. Dos teléfonos corrigen el mismo entreno: no se duplica y el usuario elige.
4. Cambiar de libras a kilos y volver: ni la gráfica ni los récords cambian de forma falsa.
5. Cambiar o archivar la rutina: las semanas pasadas y los nombres de entrenos viejos no cambian.
6. Domingo por la noche, cambio de mes y de año: la semana del 28 de diciembre de 2026 termina el 3 de enero de 2027.
7. Entreno de un día anterior: sin duración y dentro de su semana.
8. Ejercicio de peso corporal, de segundos, por lado, repetido en un entreno y hecho con check sin series.
9. La app publicada hoy (`db18a47`) sigue funcionando contra la base con `ent_0004`.
10. Más de 50 entrenos: "Ver más" no salta ni repite.

## 8. Etapa 4: completar

**No empezar hasta que Claude revise la etapa 3 y el usuario lo diga.** Rama `etapa-4`, desde la 3 ya revisada. Son cinco partes independientes: cada una se entrega y se revisa por separado. **Orden recomendado:** copia de seguridad, series por músculo, peso corporal, descarga y aviso de descanso. La copia va primero porque protege lo que ya existe.

Antes de cada parte, escribir en el registro un plan corto y enseñárselo al usuario.

### 8.1 Copia de seguridad

- En Ajustes: "Descargar copia" y la fecha de la última. Archivo `mi-entreno-AAAA-MM-DD.json`.
- Descarga con `Blob`, `URL.createObjectURL` y un enlace con `download`; liberar la dirección un minuto después, porque algunos navegadores la leen tarde. El navegador nunca confirma que el archivo se guardó: decir "Copia enviada a descargar. Comprueba que está en tus descargas".
- `ent_export()` devuelve `{ format: 'mi-entreno', version: 1, exported_at, tables }` con todas las tablas `ent_` del usuario, incluidos descartados y archivados.
- La fecha de la última copia va en una función propia; no cambiar la firma de `ent_save_settings`.
- Si hay algo sin enviar en el teléfono, intentar enviarlo antes y avisar si la copia no lo incluye.
- `supabase/tools/restore.ts` genera el SQL para una cuenta vacía y no se conecta a nada. Rechaza formatos, versiones, tablas y columnas desconocidas, escapa los textos, cambia `user_id` por el de la cuenta destino y lo mete todo en una transacción. Prueba obligada: exportar, restaurar en otra PGlite y comparar tabla por tabla.
- Una prueba debe fallar si se añade una tabla `ent_` y se olvida en la copia.
- Avisar en pantalla de que el archivo contiene datos personales.

### 8.2 Series por músculo

- En Progreso, series hechas por músculo en la semana, con la anterior como referencia.
- Cuenta cada serie hecha en su `muscle`. Un ejercicio por lado cuenta sus series una vez. No cuentan descartados ni checks sin series.
- Usa el músculo que el ejercicio tiene ahora. No se guarda el de entonces: si el usuario lo corrige, cambia también el pasado. Decirlo en el registro.
- Hoy solo hay un músculo por ejercicio. Los secundarios y el mapa del cuerpo de la app vieja quedan fuera salvo que el usuario los pida.
- Es información, sin objetivos ni consejos.

### 8.3 Peso corporal

- Un número por día, con su unidad, que se puede corregir; gráfica en Progreso.
- Tabla `ent_body_weight (user_id, date, version, weight, unit)` y `ent_save_body_weight`, copiando el modelo de `ent_steps`: gana la versión más alta.
- Hace falta **borrar** un día mal anotado. Guardarlo como borrado con versión, para que un envío atrasado no lo devuelva.
- Funciona sin señal: nuevo tipo en `outbox.ts` (`Doc`, `Kept`, `isBody`, `RANK`), en `api.send`, en `documents.ts` y en los textos de `SyncNotices`. Buscar todos los sitios con `kind === 'steps'`: varios usan "si no es cardio, son pasos" y tratarían mal un tipo nuevo.
- Es un dato sensible: nunca en registros, pruebas ni capturas reales.
- No cambia el peso de los ejercicios de peso corporal.

### 8.4 Semana de descarga

Reglas de la app anterior: mitad de las series redondeando hacia arriba, mismo peso y aviso entre las semanas 6 y 8.

Preguntar al usuario: ¿la app solo la propone y la activa él? **Recomendado: sí.**

- Contar semanas seguidas con al menos un entreno desde la última descarga. Una semana sin entrenar reinicia la cuenta. Aviso discreto en la 6 y más claro en la 8. Se puede posponer una semana.
- Se activa para la semana en curso y vale desde el siguiente entreno. Uno ya abierto no cambia.
- `startWorkout` pone `sets = ceil(sets / 2)` y mantiene peso y repeticiones de la última vez, **sin subir**.
- Columna `deload boolean not null default false` en `ent_workouts`. `ent_save_workout` debe aceptar que **falte** la clave y usar `false`: hay teléfonos con la versión anterior y entrenos en cola sin ella.
- Un teléfono sin actualizar que reenvíe un entreno de descarga no debe borrar la marca: si la clave falta en uno ya guardado, se conserva la que había.
- `last_times` del servidor y `lastTimeOf` del teléfono ignoran los de descarga. Si se cambia solo uno, el peso sugerido dependería de si hay señal.
- Cuenta para la racha. Los récords valen igual.

### 8.5 Aviso de descanso con el teléfono bloqueado

**Dejarlo para el final, y tratarlo primero como una prueba.** Una web no puede asegurarlo: depende de la señal y del sistema.

- Otra app del mismo proyecto de Supabase ya envía notificaciones, pero su tarea se ejecuta **cada 5 minutos**: no sirve para un descanso de 90 segundos. No modificarla ni reutilizar sus tablas.
- Hacer una prueba pequeña y medir en el teléfono del usuario antes de construir nada: cuánto tarda el aviso con la pantalla bloqueada, con wifi y con datos.
- Opciones para programarlo: `pg_cron` con intervalos de segundos, o una función que espere hasta la hora. **Comprobar en la documentación actual de Supabase** los límites de tiempo y el coste; este documento no los da por sabidos.
- Condiciones: un descanso cancelado, cambiado o terminado no avisa; un aviso atrasado más de 15 segundos no se envía; en iPhone la app tiene que estar instalada en la pantalla de inicio; el permiso se pide solo al tocar un botón.
- El aviso no lleva peso, ejercicio ni datos del entreno: se lee con el teléfono bloqueado.
- Claves privadas solo en los secretos de Supabase. Las crea el usuario.
- Si la prueba tarda o falla a menudo, decírselo al usuario y recomendar no hacerlo. Es un final válido: el diseño ya lo da como límite conocido.

### 8.6 Cierre

- [ ] Repaso de accesibilidad y de textos.

## 9. Pendientes conocidos

Ninguno impide usar la app.

| | Qué pasa | Cuándo |
|---|---|---|
| P1 | Un borrado de cardio rechazado, de algo más antiguo que los últimos 20, puede quedarse sin resolver: la app no puede releer esa entrada | Etapa 3, T7 |
| P2 | Un entreno terminado no se puede corregir | Etapa 3, T6 |
| P3 | Las semanas sin entrenos no guardan qué había previsto | Resuelto por regla en 7.3 |
| P4 | Si la última vez se hicieron 12 y hoy tocan de 8 a 10, propone 12. El diseño dice "las repeticiones de la última vez" | Etapa 3, T9: limitar al rango de hoy, salvo que el usuario diga otra cosa |
| P5 | Un doble toque en "Listo" puede caer sobre un check de Hoy | Etapa 3, T9 |
| P6 | La nota escrita en "Más" se pierde sin aviso si el entreno se cierra en otro teléfono en ese momento | Etapa 3, T9 |
| P7 | Con la memoria del teléfono llena, una pausa del cronómetro puede no guardarse, y falta "Descartar" por debajo de 4 horas | Etapa 3, T9 si es sencillo |
| P8 | Con dos pestañas abiertas y la memoria llena, una puede no ver lo de la otra | Aceptado |
| P9 | Dos pestañas que escriben en el mismo instante: gana una. Bloquear haría esperar al anotar | Aceptado |
| P10 | Al arrastrar: cambio de altura a mitad, aviso con un ejercicio que falta y clic derecho | Etapa 3, T9 si es sencillo |
| P11 | Otra cuenta que entre desde otra pestaña durante un envío | Aceptado mientras haya una sola cuenta |

**Sin probar nunca:** un teléfono real y el uso de la app publicada con la sesión del usuario iniciada por Claude.

## 10. Publicar: no le toca a Codex

Lo hace Claude después de revisar, con dos permisos separados del usuario. Se explica aquí para no hacerlo sin querer.

1. **Primero la base de datos.** La migración se aplica entera, en una sola transacción con `lock_timeout`, contando las filas de todas las apps antes y después. Desde entonces no se edita.
2. **Después la app.** Fusionar en `main` dispara `.github/workflows/deploy.yml`, que prueba, compila y **publica sin preguntar**.

Si fuera al revés, la app nueva llamaría a funciones que no existen y fallaría en el teléfono del usuario. Si algo sale mal, se vuelve a publicar el contenido anterior: por eso las migraciones solo añaden cosas.

## 11. Registro que Codex debe dejar

Archivo `docs/registro-etapa-3.md`, dentro de la rama; para la etapa 4, `docs/registro-etapa-4.md`. **Actualizarlo al terminar cada tarea**, no al final. Es público: sin datos personales.

```markdown
# Etapa 3: registro

Rama: etapa-3 · Sale de: db18a47 · Último commit: ...

## Respuestas del usuario
- (pregunta) → (respuesta)

## Tareas
### T1. Reglas
- Commits: ...
- Hecho: ...
- Pruebas: cuántas pasan y qué cubren las nuevas
- Decisiones que no estaban en el documento, y por qué
- Dudas o partes flojas

## Diferencias con las instrucciones
## Lo que NO se probó
## Acciones fuera del repositorio
(debe decir "ninguna")
```

Decir lo que falló o se dejó a medias. No escribir "probado" si solo compila. Si una prueba existente estorba, no borrarla ni aflojarla sin explicarlo.

**Cuándo parar y preguntar:** si hace falta cambiar una migración aplicada, tocar otra app, perder o convertir datos guardados, añadir una dependencia, o si el diseño y este documento se contradicen.

## 12. Revisión de Claude al volver

Punto de comparación: `git diff db18a47..etapa-3`. Leer primero el registro y comprobarlo, no darlo por bueno.

1. **Lo intocable:** `ent_0001` a `ent_0003` sin cambios, sin dependencias nuevas, sin datos privados en el diff ni en el historial, y nada publicado ni aplicado en la base real.
2. **Comprobaciones propias:** tipos, todas las pruebas y compilación. Pruebas antiguas borradas o aflojadas.
3. **Riesgo alto:** corregir entrenos (7.5). Conflictos, duplicados, cierre de la app a mitad y copias viejas.
4. **Base de datos:** `ent_load` comparada con la anterior, permisos, otro usuario, paginación con horas iguales y la versión publicada contra la base nueva.
5. **Reglas:** tablas de 7.3 y casos de 7.7, uno por uno.
6. **Navegador:** 320, 375 y 1280 px, sin señal y con teclado.
7. **Resultado:** lista de fallos por gravedad, correcciones y, con dos permisos separados, publicar.
8. Decidir si `AGENTS.md` y `docs/` se quedan en `main`, y actualizar el manual y las notas.
