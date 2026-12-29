# Reglas para agentes

Lee `docs/instrucciones.md` y `docs/diseno.md` completos antes de programar.

## Las dos más importantes

1. **No publiques ni toques la base de datos real.** No hagas push ni merge a `main`: todo lo que llega a `main` se publica solo. No apliques migraciones ni SQL en Supabase. Trabaja en `etapa-3` y dirige las pull requests a `etapa-3`.
2. **Termina la etapa 3 y para.** La etapa 4 no empieza hasta que Claude revise la 3 y el usuario lo diga.

## También

- No edites `ent_0001`, `ent_0002` ni `ent_0003`: ya están aplicadas.
- Repositorio público: ningún dato personal, rutina, peso real ni clave. Datos de prueba, inventados.
- Ningún entreno anotado se pierde ni se duplica.
- Sin dependencias nuevas.
- Textos de la app en español; código, comentarios y commits en inglés.
- Antes de cada commit: `npm run typecheck` y `npm test`.
- Al terminar cada tarea, actualiza `docs/registro-etapa-3.md` y di también lo que no probaste.
