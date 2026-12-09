# Editor de cantos, entrega 4: importación local de los `.cho` — plan de implementación

> **Para quien ejecute:** usa superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans. Los pasos usan casillas `- [ ]`.

**Meta:** un comando local que importa una carpeta de `.cho` a la biblioteca como letras sin publicar.

**Arquitectura:** una función pura convierte cada archivo; una capa con la base decide (coincidir, crear, completar, omitir) y reutiliza `replace` de `lyrics.ts`; un CLI delgado lee la carpeta e imprime el resumen. Simulacro por omisión.

**Tecnología:** TypeScript, Prisma 7, Zod, Vitest (`apps/api`), `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-01-importar-cantos-local-design.md`

## Restricciones globales

- Textos de usuario y documentación en español de México, con tú.
- Pruebas solo con letras inventadas. Nada de la colección entra al repositorio, a pruebas, a registros ni a mensajes de error; el CLI imprime nombres de archivo y motivos, jamás texto de letras.
- Sin commits con coautoría ni atribución de IA. Commits convencionales en español.
- Todo se importa con `published: false`. Nunca se borra ni se pisa una letra con secciones.
- Las pruebas de integración se corren con `LC_ALL=en_US.UTF-8 pnpm test:db`.

## Forma real de los archivos (solo estructura)

- Bloques `{start_of_verse: label="Verso 1"}` … `{end_of_verse}` y `{start_of_chorus: label="Coro"}` … `{end_of_chorus}`; `{title: …}` y `{chorus}` aparecen sueltos. El `label` puede faltar (137 bloques).
- Etiquetas vistas (en minúsculas): «verso N», «eN», «N», «verso», «e», «estr», «estrofa N», «verso N.N», «coro», «coro N», «puente», «final», «pre coro», «precoro», «pre-coro», «pre», «song».
- La carpeta trae también un `.pdf`, un `.md` y dos `.json`: solo se leen los `.cho`.

## Foco de revisión

Cada línea tiene su prueba en la tarea que dueña el código.

1. Un canto sin autor en el nombre y otro con autor del mismo título («TU FIDELIDAD» y «TU FIDELIDAD (MARCOS WITT)») no deben anularse entre sí, sin importar el orden de la corrida (tarea 2).
2. Archivos con BOM o saltos `\r\n`: el texto no debe arrastrarlos (tarea 1).
3. Un archivo sin ninguna línea de letra, o con una sección de más de 4000 caracteres, se reporta y no rompe la corrida (tareas 1 y 2).
4. Texto suelto fuera de los bloques de un archivo con estructura no se pierde (tarea 1).
5. El simulacro no deja nada escrito, ni siquiera cuando dos archivos apuntan al mismo canto (tarea 2).

---

### Tarea 1: Convertir un archivo (`convertCho`)

**Archivos:**
- Crear: `apps/api/src/import-cho.ts`
- Prueba: `apps/api/src/import-cho.test.ts`

**Interfaces:**
- Produce:
  ```ts
  type ImportSection = { kind: 'INTRO'|'VERSE'|'CHORUS'|'BRIDGE'|'OUTRO'|'CLOSING'; label: string | null; text: string }
  type ChoResult =
    | { ok: true; title: string; author: string; sections: ImportSection[]; order?: Array<{ section: number; times: number }> }
    | { ok: false; reason: 'empty' }
  export function convertCho(fileName: string, content: string): ChoResult
  ```
  `order` solo existe cuando hay `{chorus}`: una entrada por sección en el orden del archivo y una entrada con `times: 1` hacia el último coro por cada `{chorus}`.

- [ ] **Paso 1: escribir las pruebas que fallan** (letras inventadas), con estas aserciones:
  - Título de `{title: …}` gana sobre el nombre del archivo; sin `{title}`, el título es el nombre sin `.cho` ni «(AUTOR)» final.
  - `«MI CANTO (JUAN PEREZ).cho»` → `title: 'MI CANTO'`, `author: 'Juan Perez'`; sin paréntesis final → `author: ''`.
  - Dos bloques `verse` con `label="E1"` y `label="Estrofa 2"` → etiquetas `Verso 1` y `Verso 2`, tipo `VERSE`; `label="verso 3"`, `label="3"`, `label="verso"`, `label="estr"`, `label="e"` también son `Verso …` (los sin número: `Verso`).
  - `label="Coro"` → `CHORUS`; `«Puente»` → `BRIDGE`; `«Final»` → `CLOSING`; `«Intro»` → `INTRO`; `«Pre coro»`, `«precoro»`, `«pre-coro»`, `«pre»` → etiqueta `Precoro`, tipo del bloque. Sin `label`: `label: null` y tipo del bloque. Cualquier otra etiqueta se conserva como está.
  - `{chorus}` entre dos versos → `order` con las tres entradas más el coro repetido; sin `{chorus}`, `order` es `undefined`.
  - Texto suelto no vacío fuera de los bloques → sección `VERSE` con etiqueta `Sin estructurar` en el lugar donde aparece.
  - Archivo sin ningún bloque → una sola sección `VERSE` «Sin estructurar» con todas las líneas que no son directivas.
  - BOM al inicio y `\r\n` no aparecen en el resultado.
  - Directivas desconocidas se ignoran; archivo sin letra → `{ ok: false, reason: 'empty' }`.
- [ ] **Paso 2:** correr `pnpm --filter @plan-lyrics/api test import-cho` y comprobar que falla por `convertCho` inexistente.
- [ ] **Paso 3:** implementar `convertCho` en `apps/api/src/import-cho.ts`: quitar BOM y normalizar saltos; recorrer líneas con una regex de directiva `^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$`; el `label` sale de `label="…"` dentro del valor; una función `labelOf(raw, directiveKind)` aplica las reglas de arriba (una tabla de expresiones, sin lógica por archivo). El texto de cada sección son sus líneas sin espacios sobrantes en los bordes.
- [ ] **Paso 4:** correr las pruebas y comprobar que pasan.
- [ ] **Paso 5: commit** `feat(api): convertir un archivo .cho a secciones de letra`.

---

### Tarea 2: Escribir en la base (`importSongs`)

**Archivos:**
- Modificar: `apps/api/src/lyrics.ts` (exportar `replace`, y su tipo `Tx`; sin cambiar su comportamiento).
- Crear: `apps/api/src/import-songs.ts`
- Prueba: `apps/api/test/import-songs.integration.ts` (calcado del arranque de `setlist.integration.ts`: base real, limpiar `songLyrics` y `song` al terminar).

**Interfaces:**
- Consume: `convertCho` (tarea 1), `lyricsBody` de `lyrics-rules.ts`, `nameKey` de `people-rules.ts`, `replace(tx, songId, body)` de `lyrics.ts`.
- Produce:
  ```ts
  export type ImportFile = { file: string; content: string }
  export type ImportReport = {
    created: number; filled: number
    skipped: Array<{ file: string }>            // el canto ya tenía letra
    ambiguous: Array<{ file: string }>
    problems: Array<{ file: string; reason: 'empty' | 'invalid' | 'changed' }>
  }
  export function importSongs(db: PrismaClient, files: ImportFile[], apply: boolean): Promise<ImportReport>
  ```

**Reglas por archivo**, dentro de una transacción, en orden alfabético de archivo:
1. `convertCho`; si falla, `problems: empty`.
2. Armar el cuerpo `{ version, sections, order, published: false }` y validarlo con `lyricsBody`; si no pasa (más de 60 secciones, sección de más de 4000 caracteres…), `problems: invalid`.
3. Buscar el canto: clave exacta (`titleKey`, `authorKey`) → ese. Si no hay, candidatos con el mismo `titleKey` **sin letra** (sin secciones) y con autor vacío (si el archivo trae autor) o con cualquier autor (si el archivo no lo trae): uno solo → ese; varios → `ambiguous`; ninguno → crear el canto.
4. Canto exacto con letra → `skipped`. Canto sin letra → llamar `replace` con la versión que tenga (0 si no existe `SongLyrics`); resultado `stale` → `problems: changed`.
5. `apply === true`: una transacción por archivo. `apply === false`: una sola transacción para toda la corrida que termina en un error propio, para deshacerlo todo y devolver el reporte tal cual (así una pareja de archivos hacia el mismo canto se comporta igual que al aplicar), con `timeout` amplio.

- [ ] **Paso 1: escribir las pruebas de integración que fallan**, con estas aserciones (todas con letras inventadas):
  - Archivo estructurado nuevo → un `Song` y un `SongLyrics` con `published: false` y las secciones esperadas; `created: 1`.
  - Canto existente sin letra → se llena (`filled: 1`) sin cambiar su `id`; con letra → `skipped` y la letra no cambia.
  - Correr dos veces: la segunda no crea nada, todo `skipped`.
  - **Foco 1:** «TU CANTO» (sin autor) y «TU CANTO (ANA LOPEZ)» en la misma corrida, en cualquier orden de nombres → dos cantos, `created: 2`.
  - Dos cantos sin letra con el mismo título y autores distintos, y un archivo sin autor → `ambiguous`, sin escribir.
  - Una sección de 4001 caracteres → `problems: invalid` y el resto de archivos sí se importa.
  - **Foco 5:** con `apply: false` y dos archivos al mismo canto, el reporte es igual al de aplicar y la base queda sin ningún `Song` ni `SongLyrics` nuevos.
  - Con `{chorus}`, la letra guardada tiene el orden con el coro repetido (`arrangement` con la `ref` del coro dos veces).
- [ ] **Paso 2:** correr `LC_ALL=en_US.UTF-8 pnpm --filter @plan-lyrics/api test:integration` (o el script de integración que ya use `setlist.integration.ts`) y comprobar que falla por `importSongs` inexistente.
- [ ] **Paso 3:** exportar `replace` y `Tx` en `lyrics.ts`; implementar `importSongs` según las reglas de arriba. Los errores de la base no se interpretan: suben al CLI, que los reporta sin detalle.
- [ ] **Paso 4:** correr las pruebas de integración y comprobar que pasan; correr también las de `lyrics.integration.ts` para confirmar que exportar `replace` no cambió nada.
- [ ] **Paso 5: commit** `feat(api): importar cantos con simulacro y reglas de coincidencia`.

---

### Tarea 3: CLI, documentación y cierre

**Archivos:**
- Crear: `apps/api/src/import-songs-cli.ts`
- Modificar: `apps/api/package.json` (script `"db:import-songs": "tsx src/import-songs-cli.ts"`), `docs/letras.md` (sección «Importar una colección de cantos»).

**Interfaces:**
- Consume: `importSongs`, `connectDatabase` de `database.ts`.
- Produce: `pnpm --filter @plan-lyrics/api db:import-songs <carpeta> [--aplicar]`. Códigos de salida: 0 correcto o ayuda, 1 falla de la base, 2 argumentos o entorno inválidos. Mismo estilo que `bootstrap-owner-cli.ts`: sin `dotenv`, validar `DATABASE_URL`, sin imprimir excepciones crudas, `--help` con el uso.

- [ ] **Paso 1:** escribir el CLI: acepta exactamente una carpeta y, opcionalmente, `--aplicar`; lee solo los archivos `.cho` (sin distinguir mayúsculas) como UTF-8; arma `ImportFile[]`; llama a `importSongs`; imprime «Simulacro» o «Aplicado» y las cantidades, y para `skipped`, `ambiguous` y `problems` solo el nombre del archivo y el motivo. Al terminar un simulacro con cambios pendientes, dice en una línea cómo aplicar.
- [ ] **Paso 2:** probarlo a mano contra la base de pruebas: una carpeta temporal con tres archivos inventados (uno estructurado, uno corrido, uno vacío) en `mktemp -d`, primero sin `--aplicar` (la base queda igual) y luego con él; borrar la carpeta temporal al terminar. Comprobar que ningún texto de letra aparece en la salida.
- [ ] **Paso 3:** documentar en `docs/letras.md`: qué hace, simulacro primero, captura de `DATABASE_URL` con `read -rs`, punto de restauración en Neon antes de aplicar, qué se omite y por qué, cómo repetir la corrida, y que los cantos sin estructura quedan con «Sin estructurar» para ordenarse en el editor.
- [ ] **Paso 4: cierre.** Correr `LC_ALL=en_US.UTF-8 pnpm test:db` (lint, typecheck, pruebas, build, deriva y humo) y comprobar que termina en verde.
- [ ] **Paso 5: commit** `feat(api): comando para importar una colección de cantos` y `docs: documentar la importación de cantos`.

## Lo que este plan no cubre

- La corrida real sobre tus 375 archivos y la base de producción: la haces tú, en tu terminal, después de revisar el simulacro.
- Un archivo cuyo nombre trae un paréntesis que no es autor (por ejemplo una versión del canto) terminará con ese texto como autor; se corrige en el editor.
