# Etapa 3: registro

Rama: etapa-3 · Sale de: db18a47 · Último commit: ver git log -1

## Respuestas del usuario
- T7. Corregir pasos y permitir borrar solo cardio.
- T9. Limitar las repeticiones al rango actual.
- Se aplican las recomendaciones de 7.1. Peso máximo de cada entreno durante 12 semanas o todo el historial, corrección sin límite de antigüedad, semana sin entrenos corta la racha, borrado lógico con confirmación.

## Diferencias con las instrucciones
- Ninguna adicional.

## Lo que NO se probó
- Teléfono real, cuenta del usuario y producción.

## Acciones fuera del repositorio
Ninguna.

## Tareas
Punto de partida bfeb757 comprobado frente a db18a47. Tipos y 1162 pruebas correctos, dos de ellas repetidas aparte por el bloqueo del puerto local.

### T1. Reglas
- Commit: Compute workout records and weekly consistency
- Hecho y decisiones: Reglas puras y pruebas escritas primero.
- Tipos correctos y 1173 pruebas superadas. Conversión, Epley, repeticiones, semanas neutras y cambio de año.
- Límites: los indicados arriba.

### T2. Base de datos
- Commit: Read progress and paginated history with account isolation
- Hecho y decisiones: Cinco funciones, bests y nueve semanas ficticias. Actualizadas las listas exactas de claves y permisos.
- Tipos correctos y 1174 pruebas superadas. PGlite sobre 0003 con comparación de filas y respuesta previa, otra cuenta, permisos y 64 entrenos con empates.
- Límites: los indicados arriba.

### T3. Lecturas
- Commit: Map history reads and cache progress by account
- Hecho y decisiones: API, copia opcional y servidor de pruebas, sin cambiar VERSION.
- Tipos correctos y 1176 pruebas superadas. Aislamiento y borrado de copia, daño y precisión del cursor.
- Límites: los indicados arriba.

### T4. Progreso
- Commit: Show consistency and accessible exercise charts in Progress
- Hecho y decisiones: Gráfica SVG, selector, constancia y máximos históricos. Repeticiones al peso máximo como en el boceto. Actualizadas las listas de pestañas e iconos.
- Tipos correctos y 1180 pruebas superadas. Ruta, estados vacíos, un punto sin línea y plan guardado.
- Límites: revisión visual en T10.

### T5. Historial
- Commit: Browse finished workouts by month and inspect saved sets
- Hecho y decisiones: Últimos cinco, páginas de 20, detalle y unión local por id.
- Tipos correctos y 1181 pruebas superadas. 53 sesiones con empates, nombre guardado, duración y series de ejercicio saltado.
- Límites: los indicados arriba.

### T6. Corregir y borrar
- Commit: Resolve offline corrections without duplicating finished workouts
- Hecho y decisiones: correct independiente de update, marca persistente, elección entre versiones, copia al confirmar y descarte lógico. Si el otro ya borró, el historial no da su op y se conserva la corrección hasta decidir descartarla.
- Tipos correctos y 1185 pruebas superadas. Reinicio sin señal, reenvío único, dos versiones, corrección de peso y RIR, borrado confirmado. Corregida carrera de lectura tras confirmar.
- Límites: dos dispositivos simulados. Sin historial completo puede faltar la sugerencia anterior hasta recargar al quitar la última serie.

### T7. Cardio y pasos
- Commit: Page through activity and reconcile older cardio deletions
- Hecho y decisiones: Historial por meses, correcciones con op y versión, borrado solo de cardio. P1 busca hasta la última página.
- Tipos correctos y 1187 pruebas superadas. Borrado rechazado fuera de los primeros 50 y pasos antiguos con versión superior.
- Límites: los indicados arriba.

### T8. Récords
- Commit: Show new records before completing a workout
- Hecho y decisiones: Comparación previa con bests y entrenos locales. Se omite en días anteriores o con correcciones en espera.
- Tipos correctos y 1189 pruebas superadas. Tres récords antes de guardar, series saltadas y primera vez.
- Límites: los indicados arriba.

### T9. Detalles aplazados
- Commit: Guard rapid taps, note recovery and suggested repetitions
- Hecho y decisiones: P4 limita al rango actual, P5 protege los checks, P6 muestra la nota para copiar, P7 descarte y aviso, P10 cancela al cambiar alturas y permite clic derecho.
- Tipos correctos y 1193 pruebas superadas. Casos de doble toque, cierre externo, repeticiones fuera de rango, descarte y menú contextual.
- Límites: si no cabe la pausa sigue solo en memoria y se avisa.
