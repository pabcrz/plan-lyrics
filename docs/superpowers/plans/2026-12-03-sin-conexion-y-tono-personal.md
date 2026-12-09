# Sin conexión manual, cantos personales y tono preferido — plan de implementación

> **Para quien ejecute:** usa superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans. Los pasos usan casillas `- [ ]`.

**Meta:** descargar a mano un servicio y la biblioteca para leerlos sin red, agregar cantos personales al setlist desde el teléfono y ver cada canto en el tono preferido de cada persona, guardado en su cuenta.

**Arquitectura:** la transposición se porta a la web, para que el teléfono calcule sin red y sin peticiones. La API suma dos piezas: la biblioteca completa en una petición y las preferencias por cuenta (tabla `SongPreference`). La web reemplaza la descarga automática por botones explícitos, guarda la biblioteca en Cache Storage, los cantos personales junto a «mi orden» y las preferencias pendientes en `localStorage` hasta reconectar.

**Tecnología:** TypeScript, Hono, Prisma 7, Zod, Vitest (API con base de pruebas, web con jsdom), React 19, TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-03-sin-conexion-y-tono-personal-design.md`

## Restricciones globales

- Textos de usuario y documentación en español de México, con tú.
- Pruebas solo con letras inventadas.
- Commits convencionales en español, sin coautoría ni atribución de IA. Rama `feat/sin-conexion-tono` desde `origin/develop`. Sin push ni PR sin autorización.
- Nada se descarga solo: toda petición de copia sin conexión sale de un botón.
- Lectura de letras y biblioteca: mismo permiso que `GET /api/songs/:songId/lyrics` (`libraryAccess(...).read`); sin él, `403 {"error":"Forbidden"}`.
- Las rutas nuevas responden `Cache-Control: no-store`; ante fallo, `503 {"error":"Access unavailable"}` y un log JSON con `event` y `code` seguro.
- Nota personal: máximo 200 caracteres. Tono: el formato de `parseKey` (`C`, `C#`, `Db`, … `Bbm`, `Bm`).
- Al cerrar sesión (`forgetCache`) se borran la biblioteca, los cantos personales y las preferencias pendientes.
- Prioridad del tono mostrado: **tu tono** → tono del servicio → tono base. Un tono de otro modo que el base no se aplica, y la pantalla lo explica.

## Puntos de revisión

1. **Tu tono es de otro modo que el tono base actual** (alguien cambió el canto de Sol a Mim): no se aplica, se ve el tono del servicio o el base, y aparece el aviso. Prueba en la tarea 6.
2. **Canto sin tono base**: no se ofrece [−]/[+], pero sí la nota. Prueba en la tarea 6.
3. **Cambio de tono sin red y después cierre de sesión**: el pendiente se descarta y no se envía con la siguiente cuenta. Prueba en la tarea 6.
4. **Canto personal que después se agrega al setlist oficial**: la copia personal se oculta y no queda duplicado. Prueba en la tarea 8.
5. **Cache Storage no disponible o sin espacio al descargar la biblioteca**: se avisa y se conserva la copia anterior. Prueba en la tarea 7.

---

### Tarea 1: Transposición en la web, igual a la del servidor

**Archivos:**
- Crear: `apps/web/src/lyrics/transpose.ts`
- Prueba: `apps/web/src/lyrics/transpose.test.ts`

**Interfaces:**
- Produce: `transposeLyrics(lyrics: Lyrics, toKey: string): Lyrics | null`, que devuelve la letra con `key: toKey`, `semitones` y cada `chordPro` y `text` movidos, o `null` si `toKey` es de otro modo o `lyrics.key` es `null`. Produce también `sameMode(a: string, b: string): boolean`.
- Copia de `apps/api/src/chord-rules.ts`: `parseKey`, `keySpelling`, `transposeKeyName`, `transposeChord`, `transposeChordPro` y lo privado que necesitan, con los mismos nombres. La web ya tiene `semitonesBetween` en `chords.ts`: se reutiliza, no se duplica.

- [ ] **Paso 1: Prueba que falla.** `the phone transposes exactly like the server`: importa `transposeChordPro as serverTranspose` y `planTransposition` de `../../../api/src/chord-rules.ts`. Para cada base de `['C','G','D','A','E','F','Bb','Eb','Am','Em','F#m']`, cada destino del mismo modo y la fuente `'[G]Hola [D/F#]mundo [Em7]sí [Cmaj7]no [Bb]bemol'`, verifica que `transposeLyrics(...).sections[0].chordPro` sea igual a `serverTranspose(fuente, plan.semitones, plan.spelling)` y que `.key` sea igual a `plan.key`. Agrega `transposeLyrics(letraEnSol, 'Em')` → `null` y `transposeLyrics({ ...letra, key: null }, 'A')` → `null`.
  - Si `tsc` de la web rechaza la importación desde `apps/api`, mueve la prueba a `apps/api/src/transpose-parity.test.ts` e importa el archivo de la web. La comparación es la misma.
- [ ] **Paso 2:** `npx vitest run src/lyrics/transpose.test.ts` (en `apps/web`) → FALLA: no existe el módulo.
- [ ] **Paso 3:** implementa `transpose.ts`. `transposeLyrics` usa `semitonesBetween(lyrics.key, toKey)`, `keySpelling(toKey)` y `transposeChordPro` por sección. El `text` de una sección con acordes sale del `chordPro` transpuesto vía `parseLines`/`linesToPlain`, como lo arma hoy el servidor; mira `transposeLyrics` en `apps/api/src/lyrics.ts` y copia su comportamiento.
- [ ] **Paso 4:** misma orden → PASA. Luego `npx tsc --noEmit` → sin errores.
- [ ] **Paso 5: Commit** `feat(web): transposición de acordes en el teléfono, igual a la del servidor`.

### Tarea 2: El teléfono transpone; ya no se pide al servidor

**Archivos:**
- Modificar: `apps/web/src/lyrics/shown-lyrics.ts`
- Modificar las pruebas que esperaban `?toKey=` o `?semitones=`: `apps/web/src/lyrics/LyricsChords.test.tsx`, `apps/web/src/setlist/LivePage.test.tsx`, `apps/web/src/lyrics/LyricsPage.test.tsx`

**Interfaces:**
- Consume: `transposeLyrics` y `sameMode` (tarea 1).
- Produce: `useShownLyrics(songId: string, serviceKey?: string, preferredKey?: string)`, que devuelve `{ query, stored, lyrics, hasChords, shownKey: string | null, source: 'preferred' | 'service' | 'base', mismatch: string | undefined }`. `mismatch` es el texto del aviso cuando el tono preferido o el del servicio no se pueden aplicar. Se quitan `online`, `unavailable`, `failed`, `waiting` y el parámetro `offset`, que nadie usa. `useTransposedLyrics` queda solo si algo más lo usa; si no, se borra.

- [ ] **Paso 1: Prueba que falla** en `LivePage.test.tsx`, `the service key is shown without asking the server`: con el canto en G, `key: 'A'` en la entrada y `fetch` que falla para cualquier URL con `?toKey=`, el artículo muestra el acorde `A` y no existe ninguna llamada con `toKey`.
- [ ] **Paso 2:** `npx vitest run src/setlist/LivePage.test.tsx` → FALLA: hoy se pide `?toKey=A`.
- [ ] **Paso 3:** reescribe `useShownLyrics` con la prioridad preferido → servicio → base, sin petición de transposición. Actualiza las pantallas que leían `unavailable`, `failed` o `unusable` para usar `mismatch`, y quita el texto «Sin conexión no se pueden mover los acordes».
- [ ] **Paso 4:** `npx vitest run` → todo PASA. Ajusta las pruebas viejas solo donde afirmaban la petición al servidor, no el resultado visible.
- [ ] **Paso 5: Commit** `refactor(web): mostrar acordes en el tono del servicio sin pedirlo al servidor`.

### Tarea 3: Preferencias de tono en la cuenta (API)

**Archivos:**
- Modificar: `apps/api/prisma/schema.prisma`, con el modelo `SongPreference` y las relaciones `User.songPreferences` y `Song.preferences`
- Crear: `apps/api/prisma/migrations/20261205120000_song_preference/migration.sql`
- Crear: `apps/api/src/song-preferences.ts` y montarla en `apps/api/src/app.ts` junto a `lyricsRoutes`
- Prueba: `apps/api/test/song-preferences.integration.ts`

**Interfaces:**
- Modelo: `SongPreference { id String @id @default(cuid()); userId String; songId String; key String?; note String?; createdAt; updatedAt; user User onDelete: Cascade; song Song onDelete: Cascade; @@unique([userId, songId]) }`.
- Produce: `songPreferenceRoutes(config: SessionConfig, db?: PrismaClient)`.
  - `GET /api/me/song-preferences` responde `200 [{ songId, key, note, updatedAt }]`.
  - `PUT /api/me/song-preferences/:songId` recibe `{ key: string|null, note: string|null }` estricto. Responde `200 { songId, key, note, updatedAt }`, o `204` si ambos son `null` (borra la fila).
  - Errores: sin sesión `401`; sin `libraryAccess.read` `403`; cuerpo inválido (tono que no pasa `parseKey`, nota de más de 200 caracteres tras `trim`, campos extra) `400 {"error":"Invalid request"}`; canto inexistente `404`.
  - Exporta `libraryAccess` desde `lyrics.ts` para reutilizarla; no la dupliques.

- [ ] **Paso 1: Pruebas que fallan**, con el arranque de `lyrics.integration.ts`:
  - `each account keeps its own key and note per song, and nobody reads another's`: `member` guarda `{key:'A',note:'capo 1'}`; `editor` guarda `{key:'D',note:null}` para el mismo canto. Cada GET devuelve solo lo suyo.
  - `clearing both fields deletes the preference`: PUT `{key:null,note:null}` → `204` y el GET queda vacío.
  - `invalid keys, long notes and extra fields are refused, and nothing is stored`: `{key:'H',note:null}`, `{key:null,note:'x'.repeat(201)}` y `{key:'A',note:null,extra:1}` → `400`.
  - `without session, without library access or for a missing song, nothing happens`: `401`, `403` (`accounts`) y `404`.
  - `deleting a song deletes its preferences`.
- [ ] **Paso 2:** `pnpm test:db` (base de pruebas lista) y luego, en `apps/api`, `npx vitest run --config vitest.integration.ts test/song-preferences.integration.ts` → FALLA.
- [ ] **Paso 3:** escribe la migración (SQL con FK en cascada e índice único) y las rutas. `PUT` usa `upsert` por `userId_songId`; `204` usa `deleteMany`.
- [ ] **Paso 4:** misma orden → PASA. Luego en `apps/api`: `npx tsc --noEmit`, `npx vitest run`, `npx vitest run --config vitest.integration.ts` y `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (el script `db:drift`).
- [ ] **Paso 5: Commit** `feat(api): tono preferido y nota personal por canto, guardados en la cuenta`. **Riesgo: item 1, migración.** Va en su propio commit.

### Tarea 4: Biblioteca completa en una petición (API)

**Archivos:**
- Modificar: `apps/api/src/lyrics.ts`, con la ruta `GET /api/songs/library` en `lyricsRoutes` y el mismo `guard`
- Prueba: `apps/api/test/lyrics.integration.ts`

**Interfaces:**
- Produce: `GET /api/songs/library`, que responde `200 [{ id, title, author, lyrics: { key, order, sections } | null }]` ordenado por `titleKey`. Las `sections` tienen la misma forma que en `readLyrics` (`clientSection`, `orderOf`). Es una sola consulta `db.song.findMany({ select: { …, lyrics: { select: lyricsSelect } } })`.
- Registra la ruta **antes** de `/api/songs/:songId/...` si hay posibilidad de choque con `songRoutes`. Verifica que `/api/songs/library` no la capture otra ruta.

- [ ] **Paso 1: Pruebas que fallan:**
  - `the whole library comes in one answer, with the same lyrics a single read gives`: dos cantos, uno con letra y acordes y otro sin letra. `library[0].lyrics` es igual a `{ key, order, sections }` de `read(...)`, y el canto sin letra trae `lyrics: null`. `cache-control: no-store`.
  - `without session or library access the library is not given`: `401` y `403` (`accounts`).
- [ ] **Paso 2:** ejecútalas → FALLAN.
- [ ] **Paso 3:** implementa la ruta.
- [ ] **Paso 4:** pasan; luego la suite de la API.
- [ ] **Paso 5: Commit** `feat(api): biblioteca completa con letras en una sola petición`.

### Tarea 5: Descarga manual por servicio

**Archivos:**
- Modificar: `apps/web/src/offline-cache.ts`, para reemplazar `saveUpcoming` por `saveService`
- Modificar: `apps/web/src/calendar/HomePage.tsx`, para quitar el efecto automático, el botón de copia y su estado
- Modificar: `apps/web/src/setlist/ServicePage.tsx`, con el botón «Disponible sin conexión»
- Pruebas: `apps/web/src/offline-cache.test.ts`, `apps/web/src/calendar/HomePage.test.tsx`, `apps/web/src/setlist/ServicePage.test.tsx` y la prueba sin conexión de jueves/viernes/domingo en `apps/web/src/setlist/LivePage.test.tsx`

**Interfaces:**
- Produce: `saveService(client: QueryClient, api: ApiFetch, service: { id: string; church?: string; preaching?: boolean }): Promise<boolean>`. Siempre vuelve a pedir: setlist, `assignments`, `preaching` (si aplica), la letra de cada canto y `['song-preferences']` (`GET /api/me/song-preferences`). Devuelve `false` si faltó algo. No pide transposiciones.
- `ServicePage`: un botón `Disponible sin conexión` (o `Actualizar copia` si ya hay setlist en caché) y el estado `Guardado · {día} {hh:mm}` a partir de `dataUpdatedAt` del setlist, `Descargando…` o `No se pudo descargar todo. Revisa tu conexión e inténtalo de nuevo.`. Sin red, el botón queda deshabilitado.

- [ ] **Paso 1: Pruebas que fallan:**
  - En `HomePage.test.tsx`: `opening home downloads nothing for offline use`. Al montar no hay llamadas a `/setlist`, `/lyrics` ni `/assignments`.
  - En `ServicePage.test.tsx`: `a service is downloaded for offline use only when asked, and says when`. Al tocar el botón se piden el setlist, cada letra y las preferencias, y aparece `Guardado · `.
  - En `LivePage.test.tsx`: reescribe la prueba de jueves/viernes/domingo para que use `saveService` por servicio y no `saveUpcoming`.
- [ ] **Paso 2:** ejecútalas → FALLAN.
- [ ] **Paso 3:** implementa. Borra `saveUpcoming`, `MAX_SAVED` y `FRESH`, y adapta sus pruebas en `offline-cache.test.ts` a `saveService`, conservando el caso de la iglesia por servicio.
- [ ] **Paso 4:** `npx vitest run` y `npx tsc --noEmit` → PASAN.
- [ ] **Paso 5: Commit** `feat(web): descarga manual de un servicio para usarlo sin conexión`.

### Tarea 6: Tu tono y tu nota en cada canto

**Archivos:**
- Crear: `apps/web/src/lyrics/song-preferences.ts`
- Crear: `apps/web/src/lyrics/KeyControl.tsx`
- Modificar: `apps/web/src/setlist/LivePage.tsx` (`LiveSong`), `apps/web/src/lyrics/LyricsPage.tsx`, `apps/web/src/offline-cache.ts` (`forgetCache`) y `apps/web/src/main.tsx` (envío al reconectar)
- Pruebas: `apps/web/src/lyrics/song-preferences.test.ts`, `apps/web/src/setlist/LivePage.test.tsx`

**Interfaces:**
- Consume: `useShownLyrics(songId, serviceKey, preferredKey)` (tarea 2) y `transposeKeyName` (tarea 1).
- Produce:
  - `useSongPreferences()` usa la consulta `['song-preferences']`, que devuelve `Map<string, { key: string|null; note: string|null }>`, y aplica encima los pendientes del dispositivo.
  - `useSetSongPreference()` devuelve `(songId: string, value: { key: string|null; note: string|null }) => Promise<void>`. Actualiza la caché al instante. Con red hace PUT; sin red, o si el envío falla por red, lo guarda en `localStorage['plan-lyrics.pending-preferences']` (`Record<songId, value>`). Si el servidor responde 400, 403 o 404, descarta el pendiente y avisa.
  - `flushPendingPreferences(api)` envía cada pendiente y lo borra si tuvo éxito. Se llama en el evento `online` y al iniciar sesión.
- `KeyControl({ songId, baseKey, serviceKey })` muestra `Tono base X · Servicio Y · Tu tono Z`, los botones `Bajar medio tono`, `Subir medio tono` y `Restablecer`, y `Nota: …` con un campo para editar (máximo 200). Sin tono base, solo la nota.

- [ ] **Paso 1: Pruebas que fallan:**
  - `your key is remembered per song and shown in every service`: con la preferencia `{key:'A'}` del canto en G, en el modo en vivo se ve `Tu tono A` y el acorde `A`; el tono del servicio `B` se ve como `Servicio B`.
  - `changing your key without network applies at once and is sent when the network returns`: `onLine=false`. Tocar `Subir medio tono` muestra `Tu tono G#`/`Ab` según `keySpelling`, y no hay PUT. Al disparar `online` se envía un solo PUT con ese valor y el pendiente desaparece.
  - (Punto de revisión 1) `a saved key of another mode is not applied and the screen says why`.
  - (Punto de revisión 2) `a song without a base key offers only the note`.
  - (Punto de revisión 3) `signing out drops pending changes`: después de `forgetCache()`, `flushPendingPreferences` no envía nada.
- [ ] **Paso 2:** ejecútalas → FALLAN.
- [ ] **Paso 3:** implementa. `forgetCache` borra `plan-lyrics.pending-preferences`.
- [ ] **Paso 4:** suite, tipos y lint de la web → PASAN.
- [ ] **Paso 5: Commit** `feat(web): tono preferido y nota personal por canto, también sin conexión`.

### Tarea 7: Biblioteca sin conexión

**Archivos:**
- Crear: `apps/web/src/songs/offline-library.ts`
- Modificar: `apps/web/src/songs/SongsPage.tsx`, con el botón y el estado; `apps/web/src/offline-cache.ts` (`forgetCache`)
- Prueba: `apps/web/src/songs/offline-library.test.ts`, `apps/web/src/songs/Songs.test.tsx`

**Interfaces:**
- Produce:
  - `type LibrarySong = { id: string; title: string; author: string; lyrics: Pick<Lyrics, 'key' | 'order' | 'sections'> | null }`.
  - `downloadLibrary(api: ApiFetch): Promise<{ count: number; savedAt: number }>` pide `GET /api/songs/library` y lo guarda en `caches.open('plan-lyrics-library')` bajo `/offline/library` con la cabecera `x-saved-at`. Lanza `LibraryStorageUnavailable` si no existe `caches` y propaga el error si `put` falla; en ese caso la copia anterior queda intacta, porque solo se escribe cuando la respuesta ya llegó completa.
  - `readLibrary(): Promise<{ songs: LibrarySong[]; savedAt: number } | null>`.
  - `forgetLibrary(): Promise<void>`.
  - `useOfflineLibrary()` envuelve `readLibrary` en la consulta `['offline-library']`, que no se persiste en `localStorage`.
- `SongsPage`: el botón `Descargar biblioteca` y el estado `Biblioteca guardada · {fecha} · {N} cantos`, `Descargando…`, `Este navegador no puede guardar la biblioteca.` o `No se pudo guardar la biblioteca; se conserva la copia anterior.`. Solo lo ve quien tiene acceso de lectura a la biblioteca.
- La consulta `['offline-library']` se excluye de `persistCache`: agrégala a una lista de claves que no se persisten.

- [ ] **Paso 1: Pruebas que fallan** (con un `caches` falso en memoria):
  - `the library is downloaded in one request and read back without network`.
  - (Punto de revisión 5) `without Cache Storage, or when saving fails, the previous copy stays and the screen says so`.
  - `signing out deletes the downloaded library`.
- [ ] **Paso 2:** ejecútalas → FALLAN.
- [ ] **Paso 3:** implementa.
- [ ] **Paso 4:** suite y tipos → PASAN.
- [ ] **Paso 5: Commit** `feat(web): descargar la biblioteca para leerla sin conexión`.

### Tarea 8: Cantos personales en el modo en vivo

**Archivos:**
- Modificar: `apps/web/src/setlist/my-order.ts`, con los cantos agregados por servicio
- Crear: `apps/web/src/setlist/AddMySong.tsx`, la hoja de búsqueda
- Modificar: `apps/web/src/setlist/LivePage.tsx`
- Prueba: `apps/web/src/setlist/LivePage.test.tsx`

**Interfaces:**
- Consume: `useOfflineLibrary()` (tarea 7), `useSongs(query, enabled)` (con red), `useShownLyrics` (tarea 2) y `KeyControl` (tarea 6).
- Produce:
  - En `my-order.ts`, el tipo `Saved` pasa a `{ mine: string[]; official: string[]; added?: Array<{ id: string; songId: string; title: string; author: string }> }`. El `id` de un agregado es `mine:<uuid>` y entra en `mine` para poder moverlo.
  - `useMyOrder` suma `add(song)` y `removeAdded(id)`, y devuelve `added` sin los cantos cuyo `songId` ya está en el setlist oficial. Lo guardado viejo, sin `added`, sigue leyéndose igual.
  - `forgetMyOrders` (ya se llama en `forgetCache`) también los borra.
- En el modo en vivo: el botón `Agregar canto` junto a `Cambiar mi orden`, y la hoja con `Buscar en la biblioteca`. Los resultados vienen de la biblioteca descargada; si no la hay, de `/api/songs` con red; si no hay ninguna de las dos, el texto `Descarga la biblioteca en Canciones para agregar cantos sin conexión.`. Quien no tiene permiso de leer letras ve `Necesitas acceso a la biblioteca para agregar cantos.`. El canto aparece con la marca `Agregado por ti` y el botón `Quitar {título}`. Su letra se toma de la biblioteca descargada o de `useShownLyrics`.

- [ ] **Paso 1: Pruebas que fallan:**
  - `without network, a song from the downloaded library is added to my setlist with its lyrics and chords, and nothing is sent`.
  - `added songs stay on this device and can be moved and removed`.
  - (Punto de revisión 4) `a personal song is hidden once the official setlist has it`.
- [ ] **Paso 2:** ejecútalas → FALLAN.
- [ ] **Paso 3:** implementa.
- [ ] **Paso 4:** suite, tipos y lint de la web → PASAN.
- [ ] **Paso 5: Commit** `feat(web): agregar cantos personales al setlist, también sin conexión`.

### Tarea 9: Documentación y cierre

**Archivos:**
- Modificar: `docs/producto.md` (sin conexión manual, cantos personales, tono preferido), `docs/acordes.md` (transposición en el teléfono, paridad con el servidor) y `docs/persistencia-local.md` (tabla `SongPreference`)

- [ ] **Paso 1:** actualiza los tres documentos con lo construido, sin prometer nada que no exista.
- [ ] **Paso 2:** ejecuta las suites completas, tipos y lint de `apps/web` y `apps/api` (incluida la integración). Todo PASA.
- [ ] **Paso 3: Commit** `docs: sin conexión manual, cantos personales y tono preferido`.
