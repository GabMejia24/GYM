# App de gimnasio: diseño

28 de diciembre de 2026. **Aprobado por el usuario el mismo día**, con dos añadidos suyos: un apartado para agregar ejercicios y una zona de cardio con los pasos del día. Boceto: `boceto.html`. Lo marcado como *propuesta* lo decidió Claude y se puede cambiar. La etapa 1 se publicó el 28 de diciembre y la 2, el 29.

## Para qué

Anotar el entreno sin que la app estorbe. La actual es lenta (vive en un marco de Google, carga todo en cada lectura y redibuja la pantalla con cada serie) y muestra demasiado a la vez.

**Sale bien si:**
- Anotar una serie igual a la prevista es **un toque**.
- La pantalla responde en menos de 100 ms, con o sin señal.
- Abrir la app y empezar la sesión del día son dos toques.
- Ninguna serie anotada se pierde.

**Sale mal si** hay que mirar la app más que la barra, o si para entrenar hay que configurar algo antes.

## Decidido por el usuario

- App nueva, desde cero, sin historial.
- Aspecto de Mi plan 2027 en tono oscuro.
- Libras como unidad principal, con opción de cambiar a kilos.
- Prioridad: fluidez y facilidad.
- Un apartado para agregar ejercicios.
- Una zona de cardio que mida el tiempo y donde anotar a mano los pasos del día, que ve en su reloj.
- La rutina del usuario ya está cargada en su cuenta. Es privada y no está en este repositorio.

## Pantallas

Cuatro pestañas: Hoy, Cardio, Rutina y Progreso.

**Hoy.** La semana en siete cuadros, la sesión que toca con sus ejercicios y un botón grande para empezar. Si hay una sesión sin terminar, el botón dice "Continuar". Si es día de descanso, lo dice y permite elegir otra sesión. Debajo, los pasos de hoy.

*Check por ejercicio (pedido por el usuario el 28 de diciembre):* en la misma lista de Hoy, cada ejercicio tiene un check. Al marcarlo se tacha y se destaca el siguiente, sin salir de la pantalla. Marcar el primero empieza el entreno. *Propuesta:* el check anota las series que falten con el peso y las repeticiones previstos; si aún no hay peso, solo lo da por hecho. Desmarcarlo quita solo lo que anotó el check. Al completar las series en la pantalla de entrenar, el ejercicio aparece tachado también en Hoy.

**Entrenar.** Pantalla completa, sin pestañas, un ejercicio cada vez:
- Peso y repeticiones ya puestos. Se cambian con − y +, o tocando el número para escribirlo.
- "Serie hecha" guarda, empieza el descanso y prepara la serie siguiente. Tras la última, pasa al siguiente ejercicio.
- Tocar una serie hecha permite corregirla o quitarla.
- Se puede ir a cualquier ejercicio en cualquier orden, por si una máquina está ocupada.
- "Más" guarda lo secundario: RIR, discos por lado, nota, cambiar ejercicio, añadir uno y saltar. Los cambios valen solo para ese día.
- La pantalla no se apaga durante la sesión, si el teléfono lo permite.

**Terminar.** Duración, series y récords. Sensación y nota son opcionales.

**Cardio.** Se elige la actividad (caminar, correr, bicicleta, elíptica o escaladora) y se cronometra con empezar, pausar y terminar. También se pueden anotar los minutos a mano. Debajo, los pasos de hoy y lo último hecho.

**Rutina**, con dos apartados:
- *Semana:* los siete días. Al tocar uno se ven sus ejercicios, con series, repeticiones y descanso. Dejando presionado un ejercicio se arrastra para cambiarlo de posición (pedido por el usuario, etapa 2).
- *Ejercicios:* una lista ya cargada, con buscador por nombre o músculo, y el botón "Crear ejercicio" (nombre, músculo y con qué se hace). Desde aquí o desde un día se añaden a la rutina.

**Progreso.** Peso por ejercicio, récords y constancia. Series por músculo y peso corporal van después.

**Ajustes**, en un icono: unidad, descanso habitual, barra y discos, y cerrar sesión.

## Reglas

**Pesos**
- Cada serie guarda el número y la unidad con que se anotó. **Cambiar a kilos no reescribe nada:** solo convierte lo que se muestra, así que ir y volver no altera los pesos.
- Lo convertido se muestra redondeado a 0.5.
- La unidad es una sola para toda la app. *Propuesta:* no elegirla por ejercicio.

| | Libras | Kilos |
|---|---|---|
| Subida en básicos | 5 | 2.5 |
| Subida en accesorios | 2.5 | 1 |
| Barra | 45 | 20 |
| Discos | 45, 35, 25, 10, 5, 2.5 | 25, 20, 15, 10, 5, 2.5, 1.25 |

**Qué peso aparece puesto**
- Primera vez: vacío, se pide el peso una vez y se copia a las demás series.
- Si la última vez se hicieron todas las series previstas y todas llegaron al máximo de repeticiones: sube el peso y vuelve al mínimo de repeticiones.
- Si no: el mismo peso y las repeticiones de la última vez.
- Si se cambia el peso en una serie, las siguientes sin hacer lo copian.
- Peso corporal: solo repeticiones, con lastre opcional.
- Un ejercicio puede medirse en repeticiones, segundos o metros, y ser por lado.

**Récords:** peso máximo, más repeticiones con un mismo peso y máximo estimado (Epley). La primera vez de un ejercicio no es récord. Se comparan en una misma unidad.

**Constancia:** semanas seguidas con todas las sesiones previstas hechas. **Cada semana guarda lo que tenía previsto**, así que cambiar la rutina no altera el pasado. Las sesiones opcionales, como el domingo, no cuentan.

**Cardio y pasos**
- El cronómetro cuenta con la hora real: sigue bien con el teléfono bloqueado o la app cerrada.
- Hay un solo número de pasos por día. Anotarlo otra vez reemplaza el anterior, y se puede corregir un día pasado.
- *Propuesta:* el cardio y los pasos no cuentan para la constancia, que mide las sesiones previstas. Sin meta de pasos.

**Guardado**
- Todo se guarda primero en el teléfono y se envía después, con un identificador por operación para que un reenvío no duplique.
- Si el servidor rechaza algo, **se conserva en el teléfono** y se avisa con opción de reintentar. Nunca se borra solo.
- Cerrar la app a mitad de sesión no pierde nada: al abrirla se continúa donde estaba.

**Descanso:** cuenta con la hora real, por lo que sigue bien aunque se bloquee el teléfono. Avisa con sonido y vibración con la app abierta. **Límite conocido:** una web no puede garantizar el aviso con el teléfono bloqueado; se estudiará con notificaciones en la etapa 4, y dependerá de tener señal.

## Aspecto

Misma letra, formas redondeadas, barra flotante, hojas y movimiento que Mi plan 2027. Fondo casi negro, tarjetas gris oscuro y el rojo del sello como único color fuerte. El cuadro sellado del mandala pasa a ser la serie hecha: cada ejercicio es una fila de cuadros que se van llenando.

## Cómo se construye

Tres formas consideradas:

| Forma | A favor | En contra |
|---|---|---|
| **App nueva con la base de gastos y la cola sin conexión del mandala** (elegida) | Rápida, probada en las otras dos, un solo acceso | Hay que rehacer las pantallas |
| Arreglar la app vieja | Menos trabajo inicial | Sigue atada a Google, que es la causa de la lentitud |
| App nativa del teléfono | Avisa mejor con el teléfono bloqueado | Tienda o instalación aparte, otra tecnología que mantener |

- React y TypeScript, con datos en el proyecto `mis-planes` de Supabase y tablas con prefijo `ent_`. Repositorio propio y publicación en GitHub Pages.
- Prefijo `entreno` para caché y datos locales: la app vieja borra lo que empieza por `gym-`.
- Las reglas de pesos, récords y constancia, en funciones puras con pruebas escritas antes.
- Al marcar una serie solo se actualiza lo que cambia, no la pantalla entera.
- Repositorio público: ningún peso, rutina ni entreno real en código o pruebas.

## Etapas

| Etapa | Contenido | Al terminar |
|---|---|---|
| 1 | Acceso, biblioteca, rutina y ajustes de unidad | Rutina montada |
| 2 | Hoy, entrenar, descanso, cardio, pasos y uso sin señal | **Se puede entrenar con ella** |
| 3 | Progreso, récords, constancia, e historial de cardio y pasos | Sustituye a la vieja |
| 4 | Semana de descarga, series por músculo, peso corporal, copia de seguridad y aviso de descanso | Completa |

## Fuera por ahora

- Traer datos de la app vieja. Esa app no se toca.
- Conexión con el mandala.
- Leer los pasos del reloj automáticamente: se anotan a mano.
- Distancia, pulso y calorías del cardio.
- Temas de color, tema claro.
- Consejos de entrenamiento: la app aplica las reglas de arriba, no prescribe.
