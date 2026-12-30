# Etapa 3: registro

Rama: etapa-3 · Sale de: db18a47 · Último commit: correcciones de revisión (git log -1)

## Respuestas del usuario
- T7. Corregir pasos y permitir borrar solo cardio.
- T9. Limitar las repeticiones al rango actual.
- Se aplican las recomendaciones de 7.1. Peso máximo de cada entreno durante 12 semanas o todo el historial, corrección sin límite de antigüedad, semana sin entrenos corta la racha, borrado lógico con confirmación.

## Diferencias con las instrucciones
- T7 y T9 siguen las dos respuestas anotadas arriba.
- T10. La compilación exige HTTPS. Se usó la dirección local con HTTPS solo para compilar, sin enviar solicitudes. Para el desarrollo se usó HTTP en 127.0.0.1:54340.
- Navegador con sesión y servidor simulados en un montaje de prueba temporal, sin credenciales reales. PostgreSQL se comprobó por separado con PGlite y el cliente de Supabase.
- La instalación inicial quedó incompleta y se repitió con npm ci. Las pruebas de servidor necesitaron permiso para abrir el puerto local. Se limitaron las ejecuciones completas a dos trabajadores.

## Lo que NO se probó
- Teléfono real, cuenta del usuario y producción. Tampoco un lector de pantalla real, ni una actualización de la PWA instalada en el teléfono.
- La revisión en Chrome cubrió Progreso, la gráfica, el detalle, la apertura del editor de series, el foco y la copia al simular una caída de red. La edición, los conflictos y la reconexión se comprobaron con pruebas automatizadas.
- El historial sin conexión está limitado a las páginas leídas y a la última gráfica guardada. Para otro ejercicio se aprovechan los entrenos disponibles. La consulta de constancia cubre 104 semanas.

## Acciones fuera del repositorio
Ninguna.

## Tareas
Punto de partida bfeb757 comprobado frente a db18a47. Tipos y 1162 pruebas correctos, dos de ellas repetidas aparte por el bloqueo del puerto local.

### T1. Reglas
- Commit: e3e0390 · Compute workout records and weekly consistency
- Hecho y decisiones: Reglas puras y pruebas escritas primero.
- Tipos correctos y 1173 pruebas superadas. Conversión, Epley, repeticiones, semanas neutras y cambio de año.
- Límites: los indicados arriba.

### T2. Base de datos
- Commit: 203fbfd · Read progress and paginated history with account isolation
- Hecho y decisiones: Cinco funciones, bests y nueve semanas ficticias. Actualizadas las listas exactas de claves y permisos.
- Tipos correctos y 1174 pruebas superadas. PGlite sobre 0003 con comparación de filas y respuesta previa, otra cuenta, permisos y 64 entrenos con empates.
- Límites: los indicados arriba.

### T3. Lecturas
- Commit: ddfb400 · Map history reads and cache progress by account
- Hecho y decisiones: API, copia opcional y servidor de pruebas, sin cambiar VERSION.
- Tipos correctos y 1176 pruebas superadas. Aislamiento y borrado de copia, daño y precisión del cursor.
- Límites: los indicados arriba.

### T4. Progreso
- Commit: e180249 · Show consistency and accessible exercise charts in Progress
- Hecho y decisiones: Gráfica SVG, selector, constancia y máximos históricos. Repeticiones al peso máximo como en el boceto. Actualizadas las listas de pestañas e iconos.
- Tipos correctos y 1180 pruebas superadas. Ruta, estados vacíos, un punto sin línea y plan guardado.
- Límites: revisión visual en T10.

### T5. Historial
- Commit: 4d68db8 · Browse finished workouts by month and inspect saved sets
- Hecho y decisiones: Últimos cinco, páginas de 20, detalle y unión local por id.
- Tipos correctos y 1181 pruebas superadas. 53 sesiones con empates, nombre guardado, duración y series de ejercicio saltado.
- Límites: los indicados arriba.

### T6. Corregir y borrar
- Commit: 385b4ff · Resolve offline corrections without duplicating finished workouts
- Hecho y decisiones: correct independiente de update, marca persistente, elección entre versiones, copia al confirmar y descarte lógico. Si el otro ya borró, el historial no da su op y se conserva la corrección hasta decidir descartarla.
- Tipos correctos y 1185 pruebas superadas. Reinicio sin señal, reenvío único, dos versiones, corrección de peso y RIR, borrado confirmado. Corregida carrera de lectura tras confirmar.
- Límites: dos dispositivos simulados. Sin historial completo puede faltar la sugerencia anterior hasta recargar al quitar la última serie.

### T7. Cardio y pasos
- Commit: 8e18b8f · Page through activity and reconcile older cardio deletions
- Hecho y decisiones: Historial por meses, correcciones con op y versión, borrado solo de cardio. P1 busca hasta la última página.
- Tipos correctos y 1187 pruebas superadas. Borrado rechazado fuera de los primeros 50 y pasos antiguos con versión superior.
- Límites: los indicados arriba.

### T8. Récords
- Commit: a4b4525 · Show new records before completing a workout
- Hecho y decisiones: Comparación previa con bests y entrenos locales. Se omite en días anteriores o con correcciones en espera.
- Tipos correctos y 1189 pruebas superadas. Tres récords antes de guardar, series saltadas y primera vez.
- Límites: los indicados arriba.

### T9. Detalles aplazados
- Commit: 38a95b2 · Guard rapid taps, note recovery and suggested repetitions
- Hecho y decisiones: P4 limita al rango actual, P5 protege los checks, P6 muestra la nota para copiar, P7 descarte y aviso, P10 cancela al cambiar alturas y permite clic derecho.
- Tipos correctos y 1193 pruebas superadas. Casos de doble toque, cierre externo, repeticiones fuera de rango, descarte y menú contextual.
- Límites: si no cabe la pausa sigue solo en memoria y se avisa.

### T10. Repaso final
- Commit: Verify progress across offline sync and historical corrections
- Hecho y decisiones: Chrome con marcos de 320, 375 y 1280 px. Ajustes de altura de controles y cuadros. Desglose cronológico de récords y uso de páginas en caché si falta la gráfica. Arreglado un conflicto falso al borrar justo tras corregir, consultando la copia confirmada en el mismo render. El editor conserva la versión leída al abrirlo.
- Tipos correctos y 1195 pruebas superadas. Alta sin conexión y sincronización sin duplicados, inserción de un día anterior, corrección seguida de borrado con verificación de serie, RIR y fecha. Compilación para /GYM/ correcta. Tres pruebas adicionales de servidor en una copia de db18a47, con ent_0004 y lectura del cliente anterior. ent_load idéntica salvo bests. Sin cambios en migraciones anteriores ni dependencias. Revisión del diff e historial sin datos reales detectados.
- Límites: Vite avisa de un archivo JS minificado superior a 500 kB. Las últimas mejoras del desglose y de la caché se comprobaron con pruebas automáticas, sin otro recorrido visual. Pendiente revisión antes de publicar.

### Revisión de T1 a T7 · Correcciones de T5 y T6
- Commit: Preserve offline sets across correction conflicts and cap cached history
- Se corrige la limitación descrita en T6. Si el entreno sigue abierto se consulta la versión de los abiertos antes de buscar en el historial. Se pueden unir las series o elegir una versión. La unión guarda un único entreno terminado con el mismo identificador y la operación leída del otro dispositivo.
- Si el entreno se descartó en el otro teléfono, la base no expone su operación. Al elegir la versión local, la app conserva el original descartado y guarda un único entreno visible con identificadores nuevos. Si falta espacio, conserva el documento rechazado. Si falla la lectura, ofrece reintentar.
- La copia detallada en localStorage se limita a los 40 entrenos más recientes, también al confirmar un cambio. Las páginas adicionales solo se mantienen en memoria. Las series pendientes siguen en la cola independiente.
- Tipos correctos y 1200 pruebas superadas en 50 archivos. Se reprodujeron los dos fallos antes de corregirlos. Pruebas de cierre y corrección sin señal con otro teléfono aún entrenando, elección de unión, recuperación tras descarte, almacenamiento lleno, 53 entrenos en pantalla y confirmaciones fuera de orden.
- Pruebas locales con teléfonos simulados. Sin prueba en dispositivos físicos ni cambios en la base real, las migraciones o main.

### Revisión de Claude
- El último commit llegó cortado: TrainingProvider.tsx, documents.ts, useHistory.ts y el final de una prueba se reescribieron aquí a partir de las pruebas y de este registro. Pueden diferir de los de Codex.
- Guardar una serie sin cambios al corregir ya no muestra un aviso de error.
- Tipos correctos y 1200 pruebas superadas. Compilación para /GYM/ correcta. Recorrido en Edge con la base local: progreso, historial, corregir, quitar una serie, borrar, actividad y terminar. La versión publicada (db18a47) guardó un entreno con ent_0004 aplicada.
