# Biblioteca por iglesia, entrega 1: Mi iglesia, filtro y selección múltiple

> **Para quien ejecute:** usa superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans. Los pasos usan casillas (`- [ ]`).

**Objetivo:** cada iglesia tiene un repertorio «Mi iglesia» dentro de la biblioteca compartida, con filtro en el buscador, marca «Nuevo» propia y selección múltiple para agregar cantos.

**Arquitectura:** una tabla `ChurchSong` (iglesia, canto, `isNew`) enlaza cada iglesia con los cantos de General que usa. General sigue siendo la tabla `Song` completa; nada se copia. Poner un canto en un setlist o en una propuesta aceptada lo agrega solo. «Nuevo» pasa del canto al vínculo.

**Tecnología:** Prisma + PostgreSQL, Hono (API), React + TanStack Query (web), Vitest.

**Diseño:** [2026-12-13-biblioteca-por-iglesia-design.md](../specs/2026-12-13-biblioteca-por-iglesia-design.md), entrega 1.

## Restricciones globales

- Todo texto visible en español; identificadores y comentarios de código en inglés; documentos y commits en español de México con tú. Commits convencionales, sin atribución de IA.
- La iglesia sale siempre de la sesión (`guarded`, encabezado `X-Church-Id`), nunca del cuerpo.
- Quien escribe en Mi iglesia es quien tiene `church.canEdit` (administrador o editor de servicios); un integrante solo lee.
- Nadie edita General distinto que hoy: esta entrega no cambia `canEditLibrary` ni los permisos de letras.
- `/cantos`, `/api/public/*` y «visible para la congregación» **no cambian** (pasan a la entrega 4).
- La columna `Song.isNew` no se borra; solo deja de leerse y escribirse.
- Rama de trabajo: la de esta sesión. La PR va a `develop` y se integra con merge commit.

## Enfoque de pruebas

- API: pruebas de integración en `apps/api/test/*.integration.ts` con `pnpm test:db` (levanta una base propia). Estilo de `setlist.integration.ts`: `seedFixtures`, `call(subject, method, path, body)`, usuarios `member`, `editor`, `admin`, `combined`, `library`, `b-editor`, `multi` e iglesias `church-a` y `church-b`. Para el usuario `multi` el encabezado `X-Church-Id` elige la iglesia.
- Web: Vitest + Testing Library (`pnpm --filter @plan-lyrics/web test`).
- Cierre: `pnpm check`.

## Foco de revisión

1. Aislamiento: la marca «Nuevo» y la membresía de Mi iglesia de la iglesia A no se ven ni se modifican desde la B.
2. Un integrante (sin `canEdit`) no agrega, no marca «Nuevo» y recibe 403 sin saber si el canto existe.
3. Agregar con ids repetidos, ya agregados o inexistentes: idempotente; si alguno no existe, 400 y no se agrega ninguno.
4. Poner el mismo canto en dos setlists a la vez no duplica ni falla (la clave primaria compuesta lo impide).
5. Un cliente viejo que mande `isNew` en `PATCH /api/songs/:songId` recibe 400 (no se pierde el dato en silencio).

---

## Tarea 1: Modelo, migración y ayuda `rememberSongs`

**Archivos:**
- Modificar: `apps/api/prisma/schema.prisma` (modelos `Song`, `Church`)
- Crear: `apps/api/prisma/migrations/20261215120000_church_songs/migration.sql`
- Crear: `apps/api/src/church-songs.ts`
- Prueba: `apps/api/test/church-songs.integration.ts`

**Interfaces:**
- Produce: modelo `ChurchSong { churchId, songId, isNew Boolean @default(false), createdAt }` con `@@id([churchId, songId])`, `@@index([songId])`, relaciones con borrado en cascada; `Song.churches ChurchSong[]` y `Church.songs ChurchSong[]`.
- Produce: `rememberSongs(tx: Tx, churchId: string, songIds: string[]): Promise<void>` — inserta los vínculos que falten (`createMany` con `skipDuplicates`), no toca los que ya existen.
- Consume: el tipo `Tx` que ya importan `setlist.ts` e `import-songs.ts`.

- [ ] **Paso 1: prueba que falla.** En `church-songs.integration.ts`, con la cabecera de `setlist.integration.ts` y `beforeEach` que borra `churchSong`, setlist, servicios, letras y cantos: `rememberSongs adds the missing links once and keeps isNew of existing ones` (crea dos cantos, marca uno con `isNew: true` en `church-a`, llama `rememberSongs(db, 'church-a', [ambos, ambos])` y espera 2 filas, con `isNew` intacto en la que ya existía) y `a link of church-a does not exist for church-b`.
- [ ] **Paso 2: ejecútala** (`pnpm test:db`); debe fallar por modelo/módulo inexistente.
- [ ] **Paso 3: esquema y migración.** Agrega el modelo con comentario de una línea. La migración crea la tabla con sus claves y llena los vínculos con `INSERT … SELECT DISTINCT` desde `SetlistEntry` unido a `Service` (iglesia) y `Song` (copia `Song.isNew`), solo donde `songId IS NOT NULL`. Corre `pnpm --filter @plan-lyrics/api db:generate` y comprueba que `pnpm --filter @plan-lyrics/api db:drift` no reporta diferencias.
- [ ] **Paso 4: implementa `rememberSongs`** en `church-songs.ts`.
- [ ] **Paso 5: ejecuta** `pnpm test:db`; debe pasar. Añade en el mismo archivo `migration backfills the churches that already used a song` si el arnés permite sembrar antes de migrar; si no, documenta el backfill en la descripción de la PR y verifícalo a mano contra una copia de la base.
- [ ] **Paso 6: commit** `feat(api): agrega el repertorio por iglesia (ChurchSong)`.

## Tarea 2: Lista de cantos con filtro y datos de Mi iglesia

**Archivos:**
- Modificar: `apps/api/src/setlist-rules.ts` (`songListQuery`), `apps/api/src/songs.ts` (`GET /api/songs`)
- Prueba: `apps/api/test/church-songs.integration.ts`

**Interfaces:**
- Produce: `GET /api/songs?scope=church|general|all` (sin `scope`: `all`, así el buscador del setlist sigue igual). `church` devuelve solo los cantos con vínculo para la iglesia activa; `general` y `all` devuelven toda la biblioteca (en esta entrega General es toda la tabla `Song`).
- Produce: cada fila lleva `inChurch: boolean` e `isNew: boolean` (este último de `ChurchSong` de la iglesia activa; `false` si no hay vínculo).
- Consume: `ChurchSong`, `guarded`.

- [ ] **Paso 1: pruebas que fallan:** `scope=church lists only the songs of the active church` (dos iglesias, un canto en cada una y uno en ninguna; `church-a` ve el suyo), `scope=general and no scope list every song and flag inChurch`, `isNew comes from the active church only` y `an invalid scope is a 400`.
- [ ] **Paso 2: ejecútalas;** fallan.
- [ ] **Paso 3: implementa.** `scope` entra en `songListQuery` como `z.enum(['church','general','all']).optional()`. El `where` añade `churches: { some: { churchId } }` solo con `church`. El `select` pide `churches: { where: { churchId }, select: { isNew: true } }` y la respuesta lo aplana a `inChurch`/`isNew`; deja de seleccionar `isNew` del canto. `visibleToCongregation` se queda como está.
- [ ] **Paso 4: ejecuta;** pasan, y las pruebas existentes de la lista (`setlist.integration.ts`) siguen en verde.
- [ ] **Paso 5: commit** `feat(api): filtra la lista de cantos por Mi iglesia`.

## Tarea 3: Agregar a Mi iglesia y «Nuevo» por iglesia

**Archivos:**
- Modificar: `apps/api/src/setlist-rules.ts`, `apps/api/src/songs.ts`, `apps/api/src/lyrics.ts` (`readLyrics`), `apps/api/src/proposal-view.ts`, `apps/api/src/copy-songs.ts`
- Prueba: `apps/api/test/church-songs.integration.ts`, ajustes en `apps/api/test/lyrics.integration.ts` y `apps/api/test/proposals-public.integration.ts` donde lean o escriban `isNew`

**Interfaces:**
- Produce: `POST /api/songs/church` con `{ songIds: string[] }` (1 a 200 ids) → `200 { added: number }`; `403` sin `canEdit`; `400` cuerpo inválido o algún id inexistente (no agrega ninguno).
- Produce: `GET /api/songs/:songId/church` → `{ inChurch: boolean, isNew: boolean }` (cualquier integrante; `404` si el canto no existe).
- Produce: `PUT /api/songs/:songId/church` con `{ isNew: boolean }` → `200 { inChurch: true, isNew }`; crea el vínculo si falta; `403` sin `canEdit`; `404` canto inexistente.
- Cambia: `isNew` sale de `newSongBody` y de la respuesta de `readLyrics`; `proposal-view` calcula `tooSoon` con el `isNew` del vínculo de la iglesia del enlace (sin vínculo, `false`); `copy-songs` deja de copiar `isNew`.
- Consume: `rememberSongs`.

- [ ] **Paso 1: pruebas que fallan** (cada una con las aserciones de estado y de datos guardados): `editor adds several songs and repeating the call adds none`, `a member gets 403 and nothing is stored`, `an unknown id is a 400 and adds none`, `PUT marks isNew for this church only` (la iglesia B no cambia), `PUT on a song not in the church creates the link`, `PATCH song with isNew is a 400`, `lyrics read no longer carries isNew`, `a proposal link treats a song as new only through its church link`.
- [ ] **Paso 2: ejecútalas;** fallan.
- [ ] **Paso 3: implementa** las tres rutas en `songs.ts` (no chocan con las existentes: cambia el método o la ruta). Valida el cuerpo con `z.strictObject`. En `proposal-view.ts`, el `select` de cantos pide `churches: { where: { churchId: row.churchId }, select: { isNew: true } }`.
- [ ] **Paso 4: actualiza** las pruebas existentes que mandaban `isNew` por `PATCH` o lo leían de la letra para que usen la ruta nueva.
- [ ] **Paso 5: ejecuta** `pnpm test:db` completo; pasa.
- [ ] **Paso 6: commit** `feat(api): agrega cantos a Mi iglesia y mueve «Nuevo» a la iglesia`.

## Tarea 4: Agregado automático

**Archivos:**
- Modificar: `apps/api/src/setlist.ts` (`POST …/setlist/entries`), `apps/api/src/proposal-links.ts` (aceptar propuesta), `apps/api/src/songs.ts` (`POST /api/songs` y `POST /api/songs/:songId/duplicate`)
- Prueba: `apps/api/test/church-songs.integration.ts`

**Interfaces:**
- Consume: `rememberSongs(tx, church.churchId, ids)` dentro de la misma transacción que la escritura.

- [ ] **Paso 1: pruebas que fallan:** `adding a song to a setlist links it to the church`, `accepting a proposal links every proposed song`, `creating a song links it to the creator's church`, `duplicating a song links the copy`, y `a rejected add (repeat rule or duplicate) leaves no link`.
- [ ] **Paso 2: ejecútalas;** fallan.
- [ ] **Paso 3: implementa.** En setlist, tras el `tx.setlistEntry.create` de un canto; en propuestas, con los `added`; en la creación y la duplicación, dentro de una transacción con el `db.song.create` (hoy no la usan: envuélvelas). Conserva el manejo de `P2002`.
- [ ] **Paso 4: ejecuta** `pnpm test:db`; pasa.
- [ ] **Paso 5: commit** `feat(api): agrega a Mi iglesia los cantos que se usan o se crean`.

## Tarea 5: Filtro «Mi iglesia / General» y «Nuevo» en la web

**Archivos:**
- Modificar: `apps/web/src/songs/songs-api.ts`, `apps/web/src/songs/SongsPage.tsx`, `apps/web/src/songs/SongRow.tsx`, `apps/web/src/songs/EditSongPage.tsx`, `apps/web/src/setlist/setlist-api.ts` (tipo `Song`), `apps/web/src/lyrics/lyrics-model.ts` (quita `isNew` de `Lyrics`)
- Prueba: `apps/web/src/songs/Songs.test.tsx`, `apps/web/src/songs/SongPanel.test.tsx`

**Interfaces:**
- Produce: `useLibrary(term, order, inverted, scope: 'church' | 'general')` agrega `&scope=` a la petición.
- Produce: `useChurchSong(songId): UseQueryResult<{ inChurch: boolean; isNew: boolean }>` y `useSetChurchNew(): (songId: string, isNew: boolean) => Promise<void>` (invalida `['songs']`).
- Cambia: `Song` gana `inChurch?: boolean`; la lista abre en «Mi iglesia».

- [ ] **Paso 1: pruebas que fallan** (en español, como las existentes): `la lista abre en «Mi iglesia» y pide scope=church`, `«General» pide scope=general y marca los que no están en Mi iglesia`, `el interruptor «Canto nuevo» guarda con PUT a /church y no manda isNew en el PATCH` (ajusta la prueba de `SongPanel.test.tsx:274-283`), y `la fila muestra «Nuevo» cuando la iglesia lo marcó`.
- [ ] **Paso 2: ejecútalas** (`pnpm --filter @plan-lyrics/web test`); fallan.
- [ ] **Paso 3: implementa.** En `SongsPage`, dos botones con `aria-pressed` («Mi iglesia», «General») junto a los de orden; el estado vive en la dirección (`?lista=general`) igual que `?q=`. En `SongRow`, una etiqueta «Nuevo» y, en General, «En Mi iglesia» para los vinculados. En `EditSongPage`, `isNew` se carga con `useChurchSong` y se guarda con `useSetChurchNew` después del `PATCH`; el interruptor solo se muestra a quien puede escribir en su iglesia (`church.canEdit`).
- [ ] **Paso 4: ejecuta** pruebas web y `pnpm typecheck`; pasan.
- [ ] **Paso 5: commit** `feat(web): agrega el filtro Mi iglesia / General y «Nuevo» por iglesia`.

## Tarea 6: Selección múltiple para agregar a Mi iglesia

**Archivos:**
- Modificar: `apps/web/src/songs/songs-api.ts`, `apps/web/src/songs/SongsPage.tsx`
- Crear: `apps/web/src/songs/SelectionBar.tsx`
- Prueba: `apps/web/src/songs/Songs.test.tsx`

**Interfaces:**
- Produce: `useAddToChurch(): (songIds: string[]) => Promise<{ added: number }>` (`POST /api/songs/church`, invalida `['songs']`).
- Produce: `SelectionBar({ count, onAdd, onCancel, busy })`.
- Consume: `Church.canEdit` (de `ChurchGate`) decide si se ofrece «Seleccionar».

- [ ] **Paso 1: pruebas que fallan:** `quien puede editar ve «Seleccionar»; un integrante no`, `marcar tres cantos de General y pulsar «Agregar a Mi iglesia» manda sus ids en un solo POST`, `tras agregar avisa «Se agregaron 3 cantos a Mi iglesia» y sale de la selección`, `«Seleccionar todo» marca los cantos cargados que aún no están en Mi iglesia`, `si la petición falla se conserva la selección y se muestra el aviso`.
- [ ] **Paso 2: ejecútalas;** fallan.
- [ ] **Paso 3: implementa.** El modo selección muestra una casilla por fila (ya no abre el panel) y `SelectionBar` fija abajo con el conteo, «Agregar a Mi iglesia» y «Cancelar». Los cantos ya en Mi iglesia aparecen marcados y deshabilitados. Usa los componentes de `../ui` y las clases de las filas actuales; el aviso con `showToast`.
- [ ] **Paso 4: ejecuta** pruebas, `pnpm lint` y `pnpm typecheck`; pasan. Revisa en el navegador (móvil y escritorio) con `pnpm dev`.
- [ ] **Paso 5: commit** `feat(web): agrega cantos a Mi iglesia con selección múltiple`.

## Tarea 7: Documentación

**Archivos:**
- Modificar: `docs/producto.md` (líneas sobre «no clonar canciones por iglesia» y bibliotecas separadas), `docs/letras.md` (pantalla de biblioteca, rutas nuevas, `isNew`), `docs/accesos.md` (quién agrega a Mi iglesia)

- [ ] **Paso 1:** reemplaza la decisión «biblioteca compartida; no clonar» por el modelo General + Mi iglesia (referencia, copia al editar en la entrega 2) y documenta las tres rutas nuevas, `scope`, y que «Nuevo» es por iglesia.
- [ ] **Paso 2: ejecuta** `pnpm check`; pasa.
- [ ] **Paso 3: commit** `docs: documenta Mi iglesia y el repertorio por iglesia`.

---

## Revisión contra el diseño

| Requisito de la entrega 1 | Tarea |
| --- | --- |
| Vínculo iglesia–canto y llenado inicial | 1 |
| Llenado automático por setlist y propuesta; creados quedan en la iglesia | 4 |
| Filtro «Mi iglesia / General» | 2, 5 |
| «Nuevo» por iglesia | 3, 5 |
| Selección múltiple: agregar | 6 |
| Documentación y producto.md | 7 |
| `/cantos` y «visible» sin cambios | Restricciones globales |
