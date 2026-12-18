# Acordes de la biblioteca (API y pantallas)

[Etapa 3 del producto](producto.md#etapa-3--acordes): **conservar la relación entre letra y acordes y transponer respetando modo mayor/menor**. La primera rebanada es la API y sus reglas puras; la segunda, las [pantallas móviles](#pantallas). No hay letras ni canciones reales: las pruebas usan textos y acordes inventados. Complementa [letras](letras.md).

## Representación

Los acordes viajan **en línea dentro del texto de cada sección**, con marcas ChordPro: `[Am]Luz de la [C]mañana`. Se eligió esta forma frente a una lista `{offset, acorde}` por una razón: **un acorde que es parte del texto no se desalinea al editar la letra**; con posiciones numéricas, insertar una palabra antes obligaría a recalcular cada offset. También es la sintaxis nativa de ChordPro (la [guía](guia-chordpro.md) prevé un único ChordPro como fuente), así que una exportación futura no necesita traducción.

- `LyricsSection.chordPro` (nullable) guarda la sección con sus marcas; `text` sigue siendo el texto limpio y es lo único que usan la vista pública y los clientes que no conocen los acordes.
- **Una sola fuente en la práctica:** el servidor deriva `text` de `chordPro` y, si el cliente envía ambos, exige que coincidan exactamente (`400` si no). Los dos nunca pueden discrepar.
- Un `chordPro` sin ninguna marca se guarda como texto simple (`null`).
- `SongLyrics.key` (nullable) es la tonalidad del texto con acordes (`G`, `F#m`…; una nota y `m` opcional). Es dato interno.
- Las reglas viven en `apps/api/src/chord-rules.ts` (puras, sin base de datos) y se enlazan al cuerpo en `lyrics-rules.ts`.

### Acordes admitidos

Raíz `A`–`G` con `#` o `b` opcional, calidad de una **lista cerrada** (`m`, `5`, `6`, `m6`, `7`, `m7`, `maj7`, `maj9`, `maj13`, `9`, `m9`, `11`, `m11`, `13`, `m13`, `sus2`, `sus4`, `7sus4`, `add9`, `madd9`, `dim`, `dim7`, `m7b5`, `aug`, `aug7`, `7b5`, `7b9`, `7#9`, `7#5`) y bajo opcional (`C/G`, `Am7/G`). Cualquier otra cosa se rechaza en lugar de adivinarse. Límites: 200 acordes por sección, 8000 caracteres de `chordPro` (el texto sigue en 4000), sin caracteres de control; los saltos de línea y los bordes se normalizan igual que el texto.

## Transposición

- **Solo cálculo:** `GET /api/songs/:songId/lyrics?semitones=n` o `?toKey=D` devuelve la letra con los acordes y la tonalidad movidos, más `semitones`. No guarda nada ni cambia la versión. Un `#` en `toKey` debe ir codificado (`F%23m`).
- `semitones` va de -11 a 11; `toKey` exige tonalidad guardada **del mismo modo** (mayor con mayor, menor con menor). Sin tonalidad guardada solo funciona `semitones`. Con `semitones=0` o una `toKey` igual a la guardada, los acordes se devuelven tal cual, sin reescribir la enarmonía (un `Bb` en tono `G` sigue `Bb`). El nombre de `toKey` se devuelve en su grafía canónica (`A#` → `Bb`), aunque la grafía escrita decide sostenidos o bemoles de los acordes. Ambos a la vez, valores inválidos o una petición imposible son `400`. Otros parámetros se siguen ignorando.
- Solo se mueven la raíz y el bajo; la calidad y las extensiones se conservan tal cual (`Em7b5` → `Am7b5`).
- **Enarmonía:** la tonalidad destino decide sostenidos o bemoles. Si se escribe con alteración (`Bb`, `F#`) manda ella; si no, la armadura (mayores `F` y menores `Dm`, `Gm`, `Cm`, `Fm` con bemoles; el resto con sostenidos). Al transponer por semitonos se usa la tonalidad resultante con su nombre habitual (`Bb`, `Eb`, `Ab`, `Db`, `F#`; `C#m`, `Ebm`, `F#m`, `G#m`, `Bbm`). Sin tonalidad guardada, si los acordes de origen solo tienen bemoles se conservan bemoles; en cualquier otro caso, sostenidos. Un acorde enarmónico (`A#`) se reescribe con la grafía destino.

## API

| Ruta | Cambio |
| --- | --- |
| `GET /api/songs/:songId/lyrics` | Respuesta ampliada: `key` y, por sección, `chordPro` (ambos `null` si no hay). Con `semitones` o `toKey` calcula la transposición. Permisos sin cambios (miembros y editores leen). |
| `PUT /api/songs/:songId/lyrics` | Secciones aceptan `chordPro` (y `text` opcional si hay `chordPro`); el cuerpo acepta `key` (ausente la conserva, `null` la borra). Mismo control de versión, mismo `409`, mismos permisos: solo superadministrador y editores de biblioteca; el `403` sigue antes de validar. |

**Compatibilidad y pérdida de acordes (criterio restrictivo):** los campos nuevos son aditivos. Si la letra guardada tiene acordes y el `PUT` **omite** `chordPro` en alguna sección, cada sección con acordes guardados solo los conserva si ocupa **la misma posición y su texto es idéntico**. Si cualquier sección con acordes cambiaría, se movería o desaparecería (reordenar, corregir el texto, insertar o quitar secciones, duplicadas incluidas), la API responde `409 {"error":"chords_would_be_lost","sections":[{position,kind,label}]}` con las secciones afectadas y **no escribe nada**. Para cambiarlas a propósito, el cliente reenvía la sección con `chordPro` explícito (texto con acordes) o `chordPro: null` (borrar los acordes). La versión desactualizada se sigue informando antes (`409 Lyrics changed`).

**Normalización:** el texto derivado de `chordPro` se normaliza como cualquier texto (líneas y bordes recortados) y las posiciones de los acordes se ajustan, de modo que `text` siempre coincide con lo que se obtiene al interpretar el `chordPro` guardado (`Uno [G]` se guarda como `Uno[G]`). El tamaño máximo se valida antes de interpretar.

### Base de datos

La migración `20261122120000_lyrics_chords` es **aditiva**: dos columnas nulas (`SongLyrics.key`, `LyricsSection.chordPro`) con sus `CHECK`; no hay sentencias destructivas ni toca filas existentes.

## Vista pública

Sin cambios de contrato: la vista pública y la consulta de letras publicadas **seleccionan campo por campo** y nunca leen `chordPro` ni `key`; aunque la letra esté publicada, solo sale el texto limpio. Las pruebas de integración comprueban, en las versiones `CONGREGATION`, `PRAISE` y `FULL` de un enlace sobre una letra publicada con acordes y tonalidad, que no aparece ninguna marca, nombre de acorde, tonalidad ni BPM, y que los parámetros de transposición no afectan la ruta pública. El BPM de la biblioteca tampoco sale: la vista pública no lo selecciona.

## Decisiones tomadas con criterio restrictivo

1. Quién escribe acordes y tonalidad: los mismos que escriben letras. Quién lee: los mismos que leen letras.
2. Los acordes y la tonalidad **nunca** son públicos, publicada o no la letra.
3. Texto con acordes: los corchetes literales no se admiten en una sección con acordes (toda marca debe ser un acorde válido).
4. Lista cerrada de calidades; los acordes de otra forma se rechazan.
5. Transponer a una tonalidad exige mismo modo; cambiar de modo (relativo) no se hace en silencio.
6. La transposición es solo de lectura. Los acordes guardados cambian únicamente cuando quien edita la biblioteca lo pide al cambiar el [tono base](#cambiar-el-tono-base).
7. Un servicio sin tonalidad propia muestra la tonalidad base de la biblioteca (setlist, modo en vivo, documentos y enlaces del ministerio con el bloque de tonos).

## Pendientes y decisiones abiertas

- **Texto de una sección con acordes:** la pantalla de edición de la letra aún no envía `chordPro`; si el cambio de texto movería o perdería acordes, la API lo rechaza (`chords_would_be_lost`) y la pantalla lo avisa, pero hoy no hay un modo de cambiar a propósito el texto de una sección con acordes. ¿Una edición conjunta de texto y acordes, o rehacer los acordes desde la pantalla de acordes?
- **Editor avanzado** de acordes: no es prioridad de la primera etapa.
- **Importación de TXT** con acordes encima y exportaciones TXT/ChordPro: sin decidir.
- **Tonalidad por servicio u override de iglesia:** el producto prevé adaptaciones que heredan de la base; hoy la tonalidad contextual del setlist es independiente y no transpone la letra.
- **Texto plano con marcas:** una sección sin `chordPro` cuyo `text` contenga literalmente `[Am]` se publica tal cual (es texto). ¿Se debe rechazar o limpiar?
- **Lista cerrada de calidades de acorde:** ¿se amplía (`C6/9`, `m(maj7)`, `sus`, `6add9`) o se acepta cualquier sufijo sin validarlo? Hoy lo no listado se rechaza. También queda por decidir cómo guardar acordes sin texto asociado (pasajes instrumentales).
- **Matiz de notación:** alteraciones enarmónicas raras (`E#`, `Cb`) se aceptan como acorde y se reescriben al transponer; como tonalidad se rechazan.
- **Límites definitivos** de tamaño y número de acordes.
- **BPM:** se guarda en la canción (`Song.bpm`), se puede escribir al registrarla y se edita en «Editar canción». Se ve en el setlist del servicio y en el bloque de tonos de los enlaces del ministerio; nunca en la vista de la congregación.

## Pantallas

Mockup: [acordes.html](design/pantallas/acordes.html) (ver [diseño](design.md#acordes-de-una-canción)). Móvil primero, claro y oscuro, con los componentes de `apps/web/src/ui`. Consumen la API tal como está; no la cambian.

| Ruta | Quién | Qué hace |
| --- | --- | --- |
| `/canciones/:songId/letra` | Cualquier integrante de una iglesia | La letra de siempre, con cada acorde sobre la sílaba donde cae. Si la letra tiene acordes, una tarjeta muestra la tonalidad **base** y la **actual** y un control para transponer solo en pantalla. «Editar canción» solo si `canEdit`; desde ahí se abre «Editar letra y acordes» ([letras](letras.md)). |
| `/canciones/:songId/letra/editar` | Quien puede editar letras (`canEdit`) | Una sola pantalla para letra y acordes en [texto plano](#editar-como-texto-plano). La dirección anterior `/letra/acordes` redirige aquí. |

- **Transposición en el teléfono.** La web transpone con `apps/web/src/lyrics/transpose.ts`, una copia de las reglas del servidor (`apps/api/src/chord-rules.ts`): funciona sin red y no hace peticiones. `transpose.test.ts` compara ambas con todas las tonalidades y movimientos; si cambias una, cambia la otra. `?toKey` y `?semitones` del API siguen disponibles, pero las pantallas ya no los usan.
- **Tono contextual.** Desde un setlist, «Ver letra» lleva la tonalidad de esa entrada (`SetlistEntry.key`). Si la letra tiene tonalidad base **del mismo modo** y es distinta, los acordes se muestran en ese tono. Sin tono contextual, o de otro modo, o sin tonalidad base guardada, muestra los acordes guardados y una línea lo explica. **Nunca se guarda una copia por servicio**: el tono es solo de lectura.
- **Tu tono.** Si guardaste un tono preferido para el canto ([letras](letras.md#modo-en-vivo)) y es del mismo modo que la base, los acordes se te muestran en él. Es **cómo lo tocas tú**, no cómo suena: la canción suena en el tono del servicio (si lo tiene) o, si no, en el base. Manda la biblioteca y después el servicio; tu tono solo adapta lo que tocas, y el **capo** es el traste que lleva tu tono al tono en que suena (por ejemplo, base G, tocas en E: suena en G, capo 3; con servicio en A: suena en A, capo 5). La letra y el modo en vivo lo dicen en una línea: «Suena en A · Capo 5» (más allá del séptimo traste solo dice el tono). Mover los acordes a mano con tu tono puesto es solo para ti y no se ofrece guardarlo en el servicio ni en la base.
- **Transposición manual.** Medio tono arriba o abajo (−11 a +11), solo en pantalla y sin guardar. Se calcula **desde la base** (distancia al tono mostrado más lo movido); sin tonalidad base se mueve tal cual. «Volver al tono del servicio» (o «al tono base») la quita.

### Cambiar el tono base

- Al guardar un tono base distinto (del mismo modo) en una canción con acordes, se pregunta: **Transportar los acordes** (se reescriben para todos) o **Solo corregir el tono** (los acordes ya estaban bien y la etiqueta no).
- En «Letra», quien edita puede mover el tono y usar **Guardar como tono base**, que transporta tras confirmar.
- Desde la letra abierta desde un servicio, quien edita el servicio y mueve el tono ve **Guardar este tono**, que pregunta dónde: **Solo este servicio** (guarda el tono de ese canto en el setlist; la canción y sus acordes no cambian) o **Tono base** (transporta los acordes para todos, tras confirmar). Quien solo edita la biblioteca, o abre la letra desde Canciones, ve solo el tono base. Tu tono y la transposición manual siguen siendo personales y no se comparten.
- Se usa el `PUT` de la letra de siempre, con su control de versión; la API no cambia. Los tonos guardados por servicio y por persona no se tocan: son tonos, no distancias.

### Editar como texto plano

- Cada sección es un cuadro de texto de ancho fijo: los acordes en la línea de arriba y la letra abajo. ChordPro es solo el formato guardado.
- Una línea es de acordes cuando todo lo que no son barras (`|`, `-`, `:`) ni repeticiones (`x2`) es un acorde. Sin letra debajo, o si tiene barras, se guarda como línea instrumental con su espaciado.
- Una sección que no se toca se reenvía tal como estaba guardada: no se mueve ningún acorde. Una sección editada se vuelve a convertir; dos acordes que chocarían se muestran separados.
- **Pegar canto completo:** reconoce como encabezado el nombre de cada tipo de sección del catálogo y sus palabras (por ejemplo «Coro», «Verso 2», «Estrofa», «Precoro», «Cierre»), con número y `(x2)`; un acorde solo («E», «C7») nunca es encabezado. Cada sección toma su tipo y, como etiqueta, solo el número. Sin encabezados separa por líneas en blanco y numera los versos. Muestra el resultado antes de usarlo, pide confirmación si reemplaza secciones y se puede deshacer. Descarta el recuadro de datos y el pie de un TXT descargado. Cada sección distinta se guarda una vez y sus apariciones van al orden del canto.
- **Acordes poco comunes:** lo que parece un acorde y no se reconoce se marca con «Aceptar como acorde». El sufijo queda aceptado para toda la biblioteca (`GET` y `POST /api/chord-suffixes`; acepta quien puede editar letras). Sin aceptarlo, la línea se guarda como letra. Al transponer cambian la nota y el bajo; el sufijo se conserva.
- La tonalidad base se elige en la misma pantalla; si no se cambia, el guardado no la envía.
- La vista de congregantes omite las líneas instrumentales y las secciones que quedan vacías.
- **Guardar.** Reemplazo completo con la versión leída y `chordPro` explícito en cada sección (`null` sin acordes).
- **Hoja de una entrada del setlist.** Si la letra tiene tonalidad base, el selector de tono solo ofrece las tonalidades de **ese modo** (sin selector Mayor/Menor), lo dice en una línea y muestra una vista previa corta (dos líneas con acordes) en la tonalidad elegida. Un tono guardado antes de otro modo se conserva (no se borra en silencio) y un aviso dice que no se transpone. Sin tonalidad base, el selector sigue siendo libre.

### Supuestos de pantalla (no están en producto)

La lista de calidades de acorde se repite en `apps/web/src/lyrics/chords.ts` (no hay paquete compartido) y debe cambiar junto con `chord-rules.ts`; sin sugerencias de acordes de la tonalidad.

## Verificación


Pantallas: pruebas de componente (`apps/web/src/lyrics/LyricsChords.test.tsx`, `LyricsEditPage.test.tsx`, `plain-text.test.ts`, `chords.test.ts` y las del selector de tono en `SetlistPage.test.tsx`) con textos inventados y un servidor ficticio en memoria. API — reglas puras: `chord-rules.test.ts` (acordes, tonalidades, enarmonía, bajo, extensiones, transposición, marcas en línea y límites) y `lyrics-rules.test.ts` (cuerpo, `key`, parámetros y letra pública). Integración sobre PostgreSQL aislado: `test/chords.integration.ts` y `test/lyrics.integration.ts` con `pnpm test:db` (permisos, versión, compatibilidad, transposición sin persistir, restricciones de base y ausencia de acordes, tonalidad y BPM en las respuestas públicas).
