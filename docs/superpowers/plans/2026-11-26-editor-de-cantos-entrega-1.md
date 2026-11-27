# Editor de cantos, entrega 1: plan de implementación

> **Para quien ejecute:** usa superpowers:executing-plans o subagent-driven-development, tarea por tarea, con casillas `- [ ]`.

**Meta:** pegar un canto en texto plano, editarlo en una sola pantalla como texto (acordes encima de la letra) y aceptar acordes poco comunes.

**Arquitectura:** el almacenamiento sigue siendo `chordPro` por sección. La web convierte entre texto plano y líneas con acordes en un módulo puro. El API amplía la lista de acordes, admite sufijos aceptados guardados en una tabla y conserva las líneas de solo acordes.

**Stack:** React 19, TanStack Query, Hono, Prisma, Zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-editor-de-cantos-design.md`

## Restricciones globales

- Base: `develop` **después de fusionar la PR #98** (cambia `lyrics-api.ts`, `LyricsPage.tsx` y `offline-cache.ts`). La PR de esta entrega va a `develop`.
- Pruebas solo con letras inventadas; ningún `.cho` ni letra real entra al repositorio.
- Textos de interfaz en español de México, con tú.
- Notación de letras (A–G); no Do, Re, Mi.
- Guardado con control de versión; el editor envía siempre `chordPro` explícito (texto o `null`).
- Límites actuales: 60 secciones, 4000 caracteres por sección, repetición de 1 a 8, acorde de hasta 16 caracteres.
- El orden del canto y «duplicar» son de la entrega 2.

## Decisiones del plan

- Sin orden separado todavía, el pegado se guarda **expandido**: cada entrada del orden es una sección con su «se canta». No se pierde estructura; la entrega 2 la compacta.
- El texto guardado se interpreta de forma estructural (nota A–G más sufijo). La lista de sufijos aceptados solo decide qué se admite al escribir; así el visor funciona sin conexión.

## Puntos de revisión

- Una línea de letra que parece acorde («A», «Do re mi»): solo es de acordes si **todos** sus elementos lo son.
- Acordes más allá del final de la letra: se conservan en orden, nunca se descartan.
- Texto con sangría común (TXT de La Cuerda): las columnas de acordes y letra se recorren juntas.
- Abrir y guardar sin cambios un canto existente no altera acordes ni posiciones.
- Una letra publicada no muestra líneas instrumentales ni acordes a la congregación.

---

### Tarea 1: acordes poco comunes (API)

**Archivos:** `apps/api/src/chord-rules.ts`, `lyrics-rules.ts`, `lyrics.ts`, `app.ts`, `prisma/schema.prisma`, migración nueva; pruebas `chord-rules.test.ts`, `lyrics-rules.test.ts`, `test/chords.integration.ts`.

**Interfaces:**
- Produce: `parseChord(token, accepted?: ReadonlySet<string>)`, `parseChordPro(source, accepted?)`, `serializeChordPro(text, chords, accepted?)`, `transposeChordPro(source, semitones, spelling, accepted?)`, `lyricsBodySchema(accepted: ReadonlySet<string>)`.
- Produce: modelo `AcceptedChordSuffix { suffix String @id; createdAt DateTime @default(now()) }`.
- Produce: `GET /api/chord-suffixes` → `{ suffixes: string[] }` (quien lee letras); `POST /api/chord-suffixes` `{ suffix }` → 200, idempotente (quien edita letras; otros 403). Sufijo: 1 a 12 caracteres de `A-Za-z0-9 # + - ( ) / ^ ø ° Δ`, sin espacios.

- [ ] Pruebas que fallan: `D2`, `Bsus`, `Am2`, `Cadd2` válidos; `parseChord('Gsus2add11')` es `null` sin aceptados y válido con `new Set(['sus2add11'])`; transponer `[Gsus2add11]` +2 da `[Asus2add11]`.
- [ ] Pruebas que fallan (integración): aceptar un sufijo, guardar una letra que lo usa y leerla transpuesta; un integrante recibe 403 al aceptar; un sufijo con espacio o de 13 caracteres recibe 400.
- [ ] `pnpm --filter api test` falla por lo esperado.
- [ ] Implementar: agregar `'2'`, `'sus'`, `'m2'`, `'add2'` a `SUFFIXES`; pasar `accepted` por las funciones; leer la tabla en `lyrics.ts` al validar y transponer.
- [ ] `pnpm test` y `LC_ALL=en_US.UTF-8 pnpm test:db` en verde.
- [ ] `git commit -m "feat(api): aceptar acordes poco comunes"`

### Tarea 2: líneas de solo acordes (API)

**Archivos:** `apps/api/src/lyrics-rules.ts`; pruebas `lyrics-rules.test.ts`, `test/chords.integration.ts`.

**Interfaces:** Produce: `isInstrumentalLine(text: string): boolean` (sin letras ni dígitos).

- [ ] Pruebas que fallan: `chordPro: '[E]    [Bm7]'` se acepta, `text` conserva solo espacios y las posiciones no se juntan; `'|[E] - - - |[Bm7] - - - |'` se guarda tal cual; una sección de solo acordes al inicio o al final del bloque no se recorta; una sección sin texto y sin acordes sigue rechazada.
- [ ] Prueba que falla: `publicLyrics` omite las líneas instrumentales y las secciones que queden vacías.
- [ ] Implementar en `normalize` y `canonicalChordPro`: no recortar los espacios de una línea instrumental con acordes; recortar solo líneas realmente vacías al inicio y al final; permitir texto en blanco únicamente si hay acordes.
- [ ] `pnpm test` y `test:db` en verde.
- [ ] `git commit -m "feat(api): conservar intros e instrumentales"`

### Tarea 3: convertidor de texto plano (web)

**Archivos:** crear `apps/web/src/lyrics/plain-text.ts` y `plain-text.test.ts`; modificar `chords.ts`.

**Interfaces:**
- Consume: `Line`, `ChordMark` de `chords.ts`.
- Produce: `isChord(token, accepted?: ReadonlySet<string>)` (para escribir) e `isStoredChord(token)` (estructural, para mostrar lo guardado; `parseLines` usa esta).
- Produce: `plainToLines(source: string, accepted): { lines: Line[]; unknown: string[] }` y `linesToPlain(lines: Line[]): string`.
- Produce: `parsePasted(source: string, accepted): { sections: Array<{ kind: SectionKind; label: string; lines: Line[] }>; order: Array<{ index: number; times: number }>; unknown: string[] }`.

- [ ] Pruebas que fallan:
  - `'E     Bm7\nuno dos tres'` → una línea `uno dos tres` con `E` en 0 y `Bm7` en 6.
  - `linesToPlain(plainToLines(x).lines) === x` para acordes sobre letra, solo letra, `'|E - - - |Bm7 - - - |'` y `'E    Bm7'`.
  - Dos acordes que chocarían se separan con al menos un espacio.
  - Encabezados `Estrofa.`, `Verso:`, `Coro. (x2)`, `Puente (x2)`, `Intro:` con progresión en la misma línea, `Intro2.`; Precoro → `VERSE` con etiqueta «Precoro»; Instrumental → `INTRO`; Final → `CLOSING`.
  - Sin encabezados: bloques separados por línea en blanco → «Estrofa 1», «Estrofa 2».
  - Bloque idéntico repetido → una sección y dos entradas en `order`; mismo nombre con un acorde distinto → «Coro 2»; encabezado sin cuerpo repite la sección anterior de ese nombre.
  - `'Gsus2add11'` en una línea de acordes aparece en `unknown`; `'A lo lejos'` es letra.
  - Tabulaciones → espacios; sangría común retirada; recuadro de encabezado y pie del TXT descartados cuando llevan las marcas `+---` y la línea de guiones bajos.
- [ ] `pnpm --filter web test` falla.
- [ ] Implementar. Una línea es de acordes si todos sus elementos son acordes o `|`, `-`, `:`; es sospechosa si al menos la mitad lo son y el resto empieza con A–G, y sus elementos no reconocidos van a `unknown`. Una línea de acordes sin letra debajo queda como línea instrumental.
- [ ] Pruebas en verde; `git commit -m "feat(web): convertir texto plano en secciones con acordes"`

### Tarea 4: editor único

**Archivos:** `LyricsEditPage.tsx`, `lyrics-model.ts`, `lyrics-api.ts`, `LyricsPage.tsx`, `ChordParts.tsx`, `calendar/ProductRoutes.tsx`; eliminar `ChordsEditPage.tsx` y su prueba después de trasladar sus casos; `docs/letras.md`, `docs/acordes.md`.

**Interfaces:**
- Consume: tarea 3 y las rutas de la tarea 1.
- Produce: `useChordSuffixes()` y `useAcceptChordSuffix()`; `DraftSection.text` pasa a ser el texto plano con acordes; `toBody(version, sections, published, key, accepted)`.

- [ ] Pruebas que fallan en `LyricsEditPage.test.tsx`:
  - Una letra con acordes se muestra como texto plano; guardar sin cambios no habilita «Guardar».
  - Editar el texto envía solo `chordPro` en esa sección; una sección sin acordes envía `text` y `chordPro: null`.
  - «Pegar canto completo» muestra las secciones detectadas y «Usar este texto» reemplaza el borrador, con confirmación si ya había contenido.
  - Un acorde no reconocido muestra «Aceptar como acorde»; al aceptarlo se llama al POST y la línea se vuelve de acordes. Sin aceptarlo se puede guardar como letra, con aviso.
  - La tonalidad base se elige en esta pantalla (casos trasladados de `ChordsEditPage.test.tsx`).
- [ ] Prueba que falla en `LyricsChords.test.tsx`: una línea instrumental muestra sus acordes y barras.
- [ ] Implementar: área de texto de ancho fijo sin ajuste de línea (desplazamiento horizontal); botón «Pegar canto completo» con hoja de vista previa; quitar «Editar acordes» y redirigir `/canciones/:songId/letra/acordes` al editor.
- [ ] Actualizar `docs/letras.md` y `docs/acordes.md`.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build` en verde.
- [ ] `git commit -m "feat(web): editar letra y acordes como texto en una sola pantalla"`

### Cierre

- [ ] `LC_ALL=en_US.UTF-8 pnpm test:db`.
- [ ] Probar en teléfono y escritorio con un texto pegado inventado.
- [ ] La migración se aplica al desplegar; avisarlo en la PR.
- [ ] Sin push ni PR sin autorización.
