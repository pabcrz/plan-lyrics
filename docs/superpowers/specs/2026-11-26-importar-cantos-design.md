# Importación masiva de cantos desde ChordPro

Estado: **descartado**. Lo sustituye [editor de cantos](2026-11-26-editor-de-cantos-design.md), entrega 4.

## Intención

La biblioteca tiene cantos que son solo títulos. Ya existe una colección de 375 archivos `.cho` con las letras estructuradas en versos, coros y puentes. El editor de la biblioteca debe poder cargarlos de una vez y reemplazar los títulos vacíos con esa letra, en lugar de escribir y editar cada canto desde cero.

## Alcance

1. **Pantalla «Importar cantos»**, solo para quien puede editar la biblioteca (el mismo permiso que crear cantos). Se llega desde la lista de cantos.
2. **El editor elige los archivos `.cho`** desde su computadora (varios a la vez). Los archivos nunca viajan dentro del repositorio.
3. **Vista previa antes de escribir nada:** una fila por archivo con título, autor y el resultado esperado: *Nuevo*, *Reemplaza la letra de «X»*, *Ambiguo* (varios cantos con ese título) o *Con problemas* (con el motivo).
4. **Importar:** crea los cantos nuevos y reemplaza la letra de los existentes. Al terminar, un resumen: creados, reemplazados, omitidos y con error, con el motivo de cada uno.
5. Todo queda como **borrador** (sin publicar). Publicar sigue siendo una decisión por canto.

## Decisiones del usuario

- Si el canto ya existe, **se reemplaza** su letra. Hoy los cantos existentes son solo títulos, sin letra.

## Reglas de lectura del archivo

- `{title: …}` da el título; si falta, se usa el nombre del archivo sin extensión. Un paréntesis final en el nombre, por ejemplo «(MARCOS WITT)», es el autor y se quita del título. Sin paréntesis, el autor queda vacío (el API ya lo admite).
- `{start_of_verse label="…"}` → VERSE, `{start_of_chorus …}` → CHORUS. Un `label` que empieza con «Puente» → BRIDGE; «Final» → CLOSING; «Intro» → INTRO. Un verso o coro sin etiqueta se importa sin etiqueta.
- `{chorus}` (repetir el coro) → una copia del último coro, en esa posición.
- Si el archivo trae acordes (`[Am]`), se conservan con el lector de ChordPro que ya existe; hoy ninguno los trae.
- Otras directivas se ignoran sin fallar. Un archivo sin secciones, vacío, con más de 60 secciones o con una sección que supera los límites de `LYRICS_LIMITS` se marca *Con problemas* y no se importa.

## Cómo se emparejan con la biblioteca

1. Mismo título y mismo autor (sin acentos ni mayúsculas, como ya compara el API) → ese canto.
2. Si no, y existe **un solo** canto con ese título cuyo autor está vacío o es el del archivo → ese canto. Si el autor del canto estaba vacío y el archivo trae uno, se completa.
3. Si hay varios candidatos → *Ambiguo*: no se importa y se explica por qué.
4. Si no hay ninguno → se crea.

## Seguridad de los datos

- Reemplazar usa el mismo guardado con versión que el editor de letras. Si el canto ya tiene acordes, el API rechaza el reemplazo con `chords_would_be_lost`: esa fila se informa como *Con problemas* y no se pierde nada.
- Si dos personas editan a la vez y la versión cambió, esa fila se informa como *Cambió mientras se importaba*; el resto sigue.
- No hay deshacer. La vista previa avisa cuántas letras existentes se van a reemplazar antes de confirmar.

## No alcance

- Incluir los archivos en el repositorio o en una semilla de datos (`AGENTS.md` lo prohíbe).
- `repetition-plan.json`, `collection-manifest.json` y `REVIEW.md`: son datos provisionales de la estandarización, no se leen.
- Importar acordes en formato «encima de la letra» (TXT) y exportar a ChordPro: siguen sin decidir.
- Publicar automáticamente; fusionar duplicados.

## Enfoque

**Elegido: el navegador lee y valida los archivos y los envía uno por uno** con los endpoints que ya existen (`POST /api/songs`, `GET` y `PUT /api/songs/:id/lyrics`). No hay API nueva: toda la validación (límites, acordes, permisos, versión) sigue en un solo lugar, y los archivos no salen de la computadora hasta importar. El costo es que son dos o tres peticiones por canto (unas 900 para 375); se envían de pocas en pocas y con una barra de avance.

Descartados: un endpoint masivo (más código de servidor y una segunda ruta de validación para el mismo guardado) y un script local con credenciales (no hay forma sencilla de autenticarlo).

## Interfaz

Ruta `/canciones/importar`, con botón «Importar cantos» en la lista de cantos para quien puede crearlos. Selector de archivos `.cho` (varios). Resumen arriba («375 archivos: 190 nuevos, 180 reemplazan una letra, 3 ambiguos, 2 con problemas») y la lista de filas, filtrable por resultado. Botón «Importar N cantos». Barra de avance y resumen final con los fallos. Textos en español de México, con tú. Se reutilizan los componentes y el estilo de las pantallas de cantos.

## Pruebas

- Pruebas unitarias del lector (`parseCho`): etiquetas, `{chorus}`, título y autor del nombre, límites, directivas desconocidas.
- Pruebas de la pantalla: vista previa, importación con éxito, ambiguo, conflicto de versión y reemplazo.
- Sin migraciones ni cambios en `apps/api`.
