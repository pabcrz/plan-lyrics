# Editor de cantos, entrega 4: importación inicial de los `.cho`

**Spec madre:** `docs/superpowers/specs/2026-11-26-editor-de-cantos-design.md` · **Base:** `develop` (con la PR #102).

## Intención

Tienes una colección de unos 375 archivos `.cho` con letras. Esta entrega los lleva a la biblioteca una sola vez (de 3 a 5 corridas en total), sin pantalla nueva y sin que las letras pasen por el repositorio. Después de importar, cada canto se corrige y se publica desde el editor.

## Lo que se vio en la colección

Solo estructura y cifras; ninguna letra se leyó ni se copió.

- 375 archivos, todos en UTF-8.
- 223 traen estructura: bloques de verso y coro con etiqueta («Verso 1», «Coro», «E1», «Puente», «Final»), 18 usan `{chorus}` para repetir el coro y 189 traen `{title}`.
- 152 son texto corrido de unas 19 líneas, sin encabezados ni líneas en blanco entre estrofas.
- Ninguno trae acordes.
- 77 nombres de archivo terminan con el autor entre paréntesis, por ejemplo «(MARCOS WITT)».

## Metas

- Importar los 375 como letras **sin publicar**, listas para revisarse en el editor.
- Probar antes de escribir: una corrida de simulacro que muestra qué pasaría y no toca la base.
- Poder correrlo varias veces sin duplicar ni pisar nada.

## No metas

- Sin pantalla en la web ni ruta nueva en el API.
- Sin detectar estrofas en los 152 textos corridos ni inventar acordes.
- Sin publicar, sin borrar y sin reemplazar letras que ya existen.
- Sin deshacer automático. La vía de vuelta es el respaldo de Neon (ver Riesgos).

## Antiobjetivos

- Que una letra de la colección llegue al repositorio, a un registro de la terminal, a una prueba o a un mensaje de error.
- Que una corrida modifique un canto que alguien ya trabajó.

## Enfoques considerados

1. **Comando local contra la base (elegido).** Un script en `apps/api` que lee la carpeta, convierte y escribe con las mismas reglas del API. Sin sesión de Clerk, sin red intermedia, y la lógica de escritura se reutiliza.
2. **Llamar al API por HTTP.** Exigiría una sesión de Clerk desde un script y volver a validar todo por fuera. Es más pesado y no aporta nada para un uso de 3 a 5 veces.
3. **Pantalla de importación en el navegador.** Ya se descartó en el diseño del 2026-11-26: sube las letras por la web para un uso casi único.

## Diseño

**Tres piezas en `apps/api/src`:**

- `import-cho.ts`: función pura `convertCho(fileName, content)` que devuelve título, autor, secciones y orden, o el motivo por el que no se puede.
- `import-songs.ts`: `planImport` y `applyImport` contra la base. Reutilizan `lyricsBodySchema`, `nameKey` y la función `replace` de `lyrics.ts`, que se exporta.
- `import-songs-cli.ts`: lee argumentos y entorno, recorre la carpeta, imprime el resumen. Mismo estilo que `bootstrap-owner-cli.ts`: sin `dotenv`, sin imprimir excepciones crudas.

**Uso:** `pnpm --filter @plan-lyrics/api db:import-songs <carpeta>` hace el simulacro; con `--aplicar` escribe. `DATABASE_URL` viene del entorno. Se captura en tu terminal con `read -rs`, nunca en el chat (`docs/despliegue.md`).

**Conversión de un archivo:**

- Título: `{title}` si existe; si no, el nombre del archivo sin extensión y sin el «(AUTOR)» final.
- Autor: lo que va entre paréntesis al final del nombre, con mayúscula inicial en cada palabra («MARCOS WITT» → «Marcos Witt»). Sin paréntesis, vacío. Las claves de comparación ignoran mayúsculas y acentos, así que esto solo afecta a lo que se ve.
- Con estructura: cada bloque `start_of_verse` / `start_of_chorus` es una sección. La etiqueta es la del bloque y el tipo sale del bloque, afinado por la etiqueta (Puente→BRIDGE, Final→CLOSING, Intro→INTRO, Coro→CHORUS). «E1», «E2»… y «Estrofa 1», «Estrofa 2»… son estrofas, el equivalente a verso: pasan a la etiqueta «Verso 1», «Verso 2»… con tipo VERSE (decisión tuya). `{chorus}` suma el último coro al orden del canto, sin copiar el texto. Las directivas desconocidas se ignoran.
- Sin estructura: una sola sección VERSE con la etiqueta «Sin estructurar» y toda la letra. En el editor se separa pegando el texto de nuevo con encabezados.
- Un archivo que no cabe en los límites (más de 60 secciones, o una sección de más de 4000 caracteres) se reporta como problema y no se escribe.

**Coincidencia con la biblioteca**, en este orden:

1. Mismo título y mismo autor: es ese canto.
2. Si no, un único canto con el mismo título y autor vacío (o igual): es ese.
3. Más de uno que encaja: se omite y se reporta como ambiguo.
4. Ninguno: se crea.

**Qué se escribe.** Un canto nuevo se crea con su letra sin publicar. Un canto que ya existe solo recibe la letra si no tiene secciones; si ya tiene, se omite. Esa regla hace que repetir la corrida sea inocua. Cada canto va en su propia transacción.

**Resumen de salida.** Cantidades de creados, completados, omitidos por ya tener letra, ambiguos y con problema, y la lista de nombres de archivo de los tres últimos grupos con el motivo. Nunca se imprime texto de letras.

## Pruebas

- Unitarias de `convertCho` con letras inventadas: con y sin estructura, `{chorus}`, autor en el nombre, límites, directivas desconocidas.
- De integración de `applyImport` (base real): crea, completa un canto vacío, omite uno con letra, ambiguo, idempotencia, nada publicado.
- Verificación manual en una rama de Neon antes de tocar producción.

## Riesgos y lo que no se verifica desde aquí

- Escribir en producción no se deshace solo. Antes de aplicar, crea un punto de restauración en Neon; tras la importación, los cantos creados son fáciles de reconocer porque ninguno está publicado.
- La sintaxis exacta de las directivas se confirma contra la forma de los archivos, no contra su contenido, al escribir el plan.
- Esta entrega no prueba lo que verás en el editor con los 152 textos sin estructura hasta que los abras.

## Decisiones mías, para que las revises

- `{chorus}` se resuelve en el orden, no copiando texto, porque el orden por etiquetas ya existe desde la entrega 2.
- El autor se capitaliza solo para mostrarlo.
- Un canto con letra existente se omite en vez de preguntarse; no hay opción para pisarlo.
- El simulacro es el comportamiento por omisión y `--aplicar` es el único modo de escribir.
