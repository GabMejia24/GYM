# Etapa 4: registro

Hecha por Claude en la rama `etapa-4`, desde la etapa 3 publicada (`6c867b4`). Base de datos: `ent_0005_extras.sql`.

## Hecho

- **Copia de seguridad:** en Ajustes. `ent_export` y `ent_note_export`. Antes de descargar intenta enviar lo pendiente y avisa si algo quedó fuera. `supabase/tools/restore.ts` escribe el SQL para una cuenta vacía y no se conecta a nada. Una prueba falla si una tabla o columna nueva no está en la copia.
- **Series por músculo:** en Progreso, esta semana y la anterior. Va por el músculo que el ejercicio tiene ahora: corregirlo cambia también lo pasado.
- **Peso corporal:** en Progreso, uno por día, con su unidad. Un día borrado se guarda sin peso y con versión, para que un envío atrasado no lo devuelva. Se anota y corrige hasta 59 días atrás, como los pasos.
- **Semana de descarga:** la app solo la propone. Cuenta las semanas seguidas con algún entreno antes de la actual; aviso discreto desde 6 y más claro desde 8. Mitad de las series hacia arriba, mismo peso, sin subir. No cuenta como "última vez", ni en el servidor ni en el teléfono.

## Decisiones

- Activar, quitar o posponer la descarga se guarda en el teléfono. Otro teléfono la reconoce cuando ya hay un entreno de descarga esa semana.
- Un entreno sin la clave `deload`, de una app sin actualizar, conserva la marca guardada.
- La base de datos se aplica antes de publicar la app: Progreso usa `ent_sets_since`.

## Sin hacer

- **Aviso de descanso con el teléfono bloqueado (8.5):** pide medir antes en el teléfono del usuario.
- Sin probar en un teléfono real ni con la cuenta del usuario.
