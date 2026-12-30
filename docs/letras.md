# Letras de la biblioteca (API y pantallas)

Primeras rebanadas de la [etapa 2 del producto](producto.md#etapa-2--letras): modelo, reglas y rutas (API) y las [pantallas móviles](#pantallas) para ver y editar la letra. **No hay letras reales** en el repositorio: las pruebas usan solo textos inventados. Los acordes (etapa 3), con su API y sus pantallas, se describen en [acordes](acordes.md); esta guía sigue siendo la del texto.

## Qué hay

- **Una letra por canción** de la biblioteca compartida (no por iglesia): `SongLyrics`, con sus secciones ordenadas en `LyricsSection`. La migración `20261121120000_song_lyrics` es aditiva (dos tablas y un enum nuevos; no toca datos ni columnas existentes).
- **Secciones** con `type` (el id de un tipo del catálogo, ver abajo), `label` opcional que es solo la numeración (por ejemplo «1»), `text` y `repeat` (cuántas veces se canta seguida; 1 a 8, por defecto 1). El orden del arreglo es el orden de la canción. Límites: 60 secciones, 4000 caracteres por sección, 60 por etiqueta; sin caracteres de control; saltos de línea normalizados. La base repite los límites con restricciones `CHECK`.
- **Tipos de sección:** un catálogo para toda la biblioteca (`SectionType`, migración `20261203120000_section_types`): Intro, Verso, Precoro, Coro, Puente, Instrumental, Outro y Final, en ese orden. Cada tipo tiene nombre y palabras extra con que se reconoce al pegar o importar (por ejemplo «Estrofa», «E» para Verso o «Cierre» para Final). Verso y Coro son tipos del sistema: Verso es el de una sección nueva o sin encabezado y Coro es el que repite `{chorus}`. Una sección se muestra con **un solo nombre**: el del tipo más su numeración («Verso 1», «Coro 2», «Final»). La migración convirtió las secciones existentes (Estrofa → Verso, Cierre → Final; una etiqueta «Precoro» o «Instrumental» pasó a su tipo) y dejó en las etiquetas solo la numeración. El catálogo lo administra quien puede editar la biblioteca, desde la pantalla «Tipos de sección»: agregar, renombrar, cambiar sus palabras y quitar. El orden es fijo: los tipos iniciales en el orden de arriba y los nuevos al final. Nombre de 1 a 40 caracteres; palabras sin espacios sobrantes, en minúsculas, sin repetir, de 1 a 30 caracteres y hasta 20. Un nombre o una palabra que ya reconoce a otro tipo (comparados sin mayúsculas ni acentos) se rechaza, para que pegar e importar no sean ambiguos. Un tipo en uso no se puede quitar (la API dice en cuántas secciones está y la base lo restringe); Verso y Coro se renombran pero nunca se quitan.
- **Versionado:** cada letra lleva `version` (1 al crearla, +1 por reemplazo). Es un control de concurrencia optimista, no un historial: quien edita envía la versión que leyó (0 si aún no hay letra) y, si cambió, recibe `409 {"error":"Lyrics changed","version":n}` sin pisar nada. Dos creaciones simultáneas terminan con una ganadora y un `409`.
- **Publicable:** `published`, `true` al crear si la letra trae secciones (sin secciones, `false`); la persona que edita lo apaga en las que no deban verse. Los cantos que la duplicación crea, y los que importan `db:import-songs` y `db:apply-song-plan`, siguen naciendo **sin publicar**. Es explícito: omitirlo en un reemplazo conserva el valor guardado; no se puede publicar una letra sin secciones.

### Rutas

| Ruta | Quién | Resultado |
| --- | --- | --- |
| `GET /api/songs/:songId/lyrics` | Superadministrador, editores de biblioteca y quien pertenezca a al menos una iglesia (integrantes, editores de servicios, administradores) | `{version, published, canEdit, sections}`; cada sección trae `type` (id) y `typeName`. Una canción sin letra responde `version: 0`, `published: false`, `sections: []`. Sin ningún acceso: `403`; canción inexistente: `404`. |
| `PUT /api/songs/:songId/lyrics` | Superadministrador, editores de biblioteca, y administradores y editores de servicios de una iglesia (no los integrantes) | Reemplaza la letra completa: `{version, sections:[{type, label?, text, repeat?}], published?}`. `403` antes de validar o buscar la canción; `400` cuerpo inválido o un tipo que no existe; `404` canción inexistente; `409` versión desactualizada. |

| `GET /api/section-types` | Quien puede leer la biblioteca | `[{id, name, keywords, system, position, uses}]` en su orden; `uses` es cuántas secciones son de ese tipo. |
| `POST /api/section-types` | Quien puede escribir la biblioteca | `{name, keywords?}` → `201` con el tipo, al final del orden. `400` cuerpo inválido; `409 {error: 'Name taken'}` o `409 {error: 'Keyword taken', keyword}`. |
| `PATCH /api/section-types/:id` | Quien puede escribir la biblioteca | `{name?, keywords?}` → `200` con el tipo. Mismos `400` y `409`; `404` tipo inexistente. |
| `DELETE /api/section-types/:id` | Quien puede escribir la biblioteca | `204`; `409 {error: 'Type in use', sections}` si alguna sección lo usa; `409 {error: 'Protected type'}` para Verso y Coro; `404` tipo inexistente. |

En las rutas que escriben, `403` llega antes de validar o buscar el tipo.

Todas llevan `Cache-Control: no-store`. Administrar una iglesia o editar servicios **no** da permiso de escritura en General: al guardar un canto de General, la API crea la versión de la iglesia activa y devuelve su `songId`; si esa versión ya existía, responde `409 {"error":"Song replaced","songId":…}` sin escribir. Al leer un canto de General, quien edita en una iglesia recibe `makesCopy: true` (guardar lo copiará) o `replacedBy` (ya hay versión), y las pantallas pasan a ella ([versiones](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md)). Los tipos de sección y los sufijos de acordes siguen siendo comunes a todas las iglesias.

### Vista pública

Las versiones de un enlace con setlist (`CONGREGATION`, `PRAISE` y `FULL`; ver [compartir](compartir.md#vista-de-congregantes)) añaden `lyrics: [{name, text, repeat}]` a cada canción (`name` ya compuesto: «Coro 2») **solo si su letra está publicada**. Una letra sin publicar y una canción sin letra son indistinguibles (la clave `lyrics` no aparece). Las letras se leen en una consulta aparte filtrada por `published`, así que un texto privado nunca llega a la función que arma la respuesta. No se expone ningún id, versión ni la marca `published`. El `404` uniforme, la limitación de tasa y las cabeceras (`no-store`, `X-Robots-Tag`, `Referrer-Policy`) no cambian. La versión `PREACHING` no lleva setlist ni letras.

## Orden del canto y vistas

- Cada sección se escribe una vez y tiene una referencia estable (`ref`). El orden se guarda en la letra (`SongLyrics.arrangement`) y viaja como `order: [{section, times}]` (índice de la sección, 1 a 8 veces, hasta 120 entradas). Una letra sin orden se lee como cada sección una vez, con su `repeat`.
- Un cliente que no envía `order` conserva el guardado solo si el número de secciones no cambia.
- En el editor, el orden es la propia lista de tarjetas: se reordena arrastrando desde el asa de cada una y cada entrada lleva sus veces («×N»); «Repetir» agrega otra entrada de la misma sección como fila corta («Coro otra vez»). Una sección fuera del orden queda al final, avisa que no se mostrará y se agrega con «Agregar al orden». Quitar una sección la elimina junto con sus entradas; «Duplicar» crea una copia independiente al final.
- La vista ofrece **Comprimida** (cada entrada una vez con «×N») o **Extendida** (cada repetición completa) y **Ver acordes** (apagado de inicio si todos tus roles musicales son «Voces», «Batería» o «Proyección»). Se recuerdan en el dispositivo.
- La vista de congregantes y el cancionero siguen el orden en forma comprimida.
- Migración `20261129120000_song_arrangement`, aditiva.

## Identidad de una canción

- La identidad de una canción es su `id`; el título y el autor no la identifican. Por eso **editar nunca se rechaza** porque otra canción tenga el mismo título y autor (por ejemplo, al quitar el autor): guarda y responde `sameAs` con la otra canción, y la pantalla lo avisa con su nombre para decidir si son la misma. Quitar un enlace, el BPM o el autor no depende de esa coincidencia.
- **Crear** (alta, alta rápida y «Duplicar como arreglo nuevo») sigue rechazando un título y autor exactos que ya existen (`409 Song exists`, con la canción existente), porque casi siempre es un descuido.
- La base ya no tiene índice único sobre título y autor (migración `20261218120000_song_title_author_not_unique`), solo un índice de búsqueda; donde se busca una canción por título y autor (importar, plan de cantos), vale la más antigua.

## Decisiones tomadas con criterio restrictivo

El producto no las resuelve; cada una se puede relajar con una decisión explícita.

1. **Quién escribe:** en General, el superadministrador y los editores de biblioteca; en los cantos de una iglesia, quien la administre o edite sus servicios y el superadministrador. Un integrante, no.
2. **Quién lee:** cualquier persona con membresía en alguna iglesia, sin exigir iglesia activa (la biblioteca no pertenece a ninguna). Una cuenta sin membresías ni acceso de biblioteca (por ejemplo, un gestor de cuentas) no la ve.
3. **Publicar:** por decisión de producto (7 de diciembre de 2026) una letra nueva con secciones nace publicada y quien edita la retira con «Publicable»; retirarla sigue siendo una decisión explícita. La migración `20261207130000_lyrics_published_by_default` publicó además las letras existentes que tenían contenido propio, sin tocar las que solo repiten el título (relleno del plan de cantos) ni las vacías. Editar el texto de una letra ya publicada la mantiene publicada y el cambio se ve de inmediato en los enlaces existentes (coherente con «los cambios heredados siguen vigentes incluso en contenido publicado»). **En la interfaz**, guardar una letra que ya estaba publicada y sigue publicada exige una confirmación explícita («Guardar y mantener publicada»); quitar la marca «Publicable» antes de guardar la evita. La API no cambia: la confirmación es de la pantalla (criterio restrictivo, relajable con una decisión explícita).
4. **Dónde se muestra:** en la vista de congregantes y en las versiones del ministerio con setlist (alabanza y servicio completo), para que nadie tenga que abrir dos enlaces.
5. **Versionado:** solo control de concurrencia, sin historial ni restauración.
6. **Repetición:** las veces se guardan en el [orden del canto](#orden-del-canto-y-vistas); `repeat` queda para letras sin orden.
7. **Sin borrado:** no hay ruta para eliminar una letra (se deja vacía y sin publicar) y la base impide borrar una canción que tenga letra.

## Decisiones abiertas

- **Variaciones** (por ejemplo, un coro con otra letra en la segunda vuelta, o adaptaciones por iglesia o servicio que heredan de la base): no se modelan; el producto las prevé en etapas posteriores.
- **Historial de versiones:** ¿se necesita ver o restaurar versiones anteriores, o basta el control de concurrencia?
- **Quién publica:** hoy es quien edita. ¿Debe publicar una persona distinta, o requerir revisión?
- **Letras en la imagen del setlist:** hoy no.
- **Derechos de las letras:** el producto no dice si publicar exige alguna constancia de licencia; no se ha añadido ninguna.
- **ChordPro como fuente única:** resuelto en lo esencial para las secciones en [acordes](acordes.md#representación); la exportación e importación de ChordPro completo siguen abiertas.
- **Importación** de texto existente (TXT) y límites definitivos de tamaño.
- **Pantalla de biblioteca:** hoy la letra se abre desde la edición de una canción del setlist; no hay lista ni buscador de canciones con letra. La API de letras tampoco devuelve el título de la canción (las pantallas lo reciben del setlist; sin él muestran «Letra de la canción»).
- **Publicar por primera vez:** activar «Publicable» en una letra sin publicar no pide confirmación (es una decisión explícita de quien edita); ¿debe pedirla también?
- **Vista pública** de la letra (congregantes): sin pantalla propia en esta rebanada.

## Pantallas

Mockup: [letras.html](design/pantallas/letras.html) (ver [diseño](design.md#letra-de-una-canción)). Móvil primero, claro y oscuro, con los componentes de `apps/web/src/ui`.

| Ruta | Quién | Qué hace |
| --- | --- | --- |
| `/canciones/tipos` | Quien puede editar la biblioteca (`canCreate`); el resto ve un aviso | «Tipos de sección»: lista en orden con sus palabras y «En N secciones»; editar (nombre y «Palabras para reconocerlo», separadas por comas) en una hoja; quitar con confirmación, deshabilitado para Verso, Coro y los tipos en uso; «Agregar tipo» al final. Los conflictos de nombre o palabra se muestran en su campo. Se llega desde «Tipos de sección» en la biblioteca de canciones. |
| `/canciones/:songId/letra` | Cualquier integrante de una iglesia | Letra por secciones (un solo nombre: tipo y numeración, `×N` si se repite, texto con sus saltos). Estado «Publicada» o «Sin publicar», estado vacío si no hay letra. «Editar letra» o «Escribir letra» solo si `canEdit`. |
| `/canciones/:songId/letra/editar` | Quien puede editar letras (`canEdit`) | Una lista con una tarjeta por sección, plegada bajo su nombre («Verso 1», «Coro») y en el orden en que se canta, con su asa para arrastrar y sus veces («×N»); las repeticiones son filas cortas y las secciones fuera del orden quedan al final. Se abre una a la vez. Con ancho suficiente, a la derecha van fijos «Publicable», «Pegar canto completo» y «Así se verá» (el canto completo, en su orden, con acordes y lo aún sin guardar); con poco ancho hay dos pestañas, «Letra» y «Vista previa». Cada tarjeta tiene: tipo (del catálogo, en su orden), «Número» (se puede dejar vacío) y texto plano con los acordes encima ([acordes](acordes.md#editar-como-texto-plano)), con un contador («71/4000»); la primera vez en cada dispositivo se explica dónde van los acordes, hasta tocar «Entendido»; «Duplicar» (la copia toma el siguiente número libre de su tipo: Coro → Coro 2), quitar (con «Deshacer») y agregar (hasta 60); interruptor «Publicable». Quien no tiene permiso ve un aviso y no el formulario. |

- **Entrada:** «Ver letra» en la edición de una canción del setlist (cualquier integrante). Pasa el título, la ruta de regreso y la tonalidad de la entrada (para los [acordes](acordes.md#pantallas)) por el estado de navegación; solo se acepta una ruta interna como regreso.
- **Guardar:** reemplazo completo con la versión leída (`PUT`), con `published` siempre explícito; sin secciones se guarda sin publicar; una letra sin secciones inicia con «Publicable» encendido, así que al agregar la primera sección se publica salvo que se apague. Las tabulaciones y otros caracteres de control que la API rechaza se convierten en espacios antes de enviar. «Guardar» se habilita al cambiar algo; «Descartar cambios» vuelve a lo cargado; salir con cambios pide confirmación.
- **Letra ya publicada:** al guardarla sin quitar la marca «Publicable», una hoja avisa de que el cambio se verá de inmediato en los enlaces compartidos y pide «Guardar y mantener publicada».
- **409 (versión desactualizada):** aviso «La letra cambió mientras la editabas»: lo escrito se conserva en pantalla, «Guardar» queda deshabilitado y «Recargar la letra» trae la versión nueva (descarta lo escrito). La pantalla no vuelve a pedir la letra sola mientras se edita para no reemplazar el texto a escondidas.
- **403, 404 y otros fallos:** mensajes propios al leer y al guardar; el texto escrito no se pierde.
- La UI oculta lo no permitido, pero la API sigue siendo la que decide.

La biblioteca (`/canciones`) lista y busca canciones por páginas de 50 («Cargar más»), con filtros «Sin letra» y «Sin acordes» y la marca de lo que falta en cada canción; `GET /api/songs/access` indica si quien consulta puede crear (`/canciones/nueva`) y, con `canChoose`, si elige el destino. Quien edita la biblioteca cambia el título, el autor, el BPM (entero de 20 a 300, opcional) y la tonalidad base (`PATCH /api/songs/:songId`, mismo id, `409` si choca con otra canción; `key` se guarda en la letra y sube su versión, así un editor abierto con la anterior recibe `409` en lugar de pisarla) desde `/canciones/:songId/editar`; al registrar una canción (en la biblioteca o desde «Agregar canción» del setlist) el BPM también se puede escribir, sin ser obligatorio, y elimina (`DELETE`) solo una canción creada por error: sin letra y fuera de todo setlist, de lo contrario `409 Song in use`. Mockup: [canciones.html](design/pantallas/canciones.html).

En escritorio (≥1024 px) esa ruta es el panel derecho de la biblioteca, sin cambiar de página, y para quien también edita letras reúne todo: título y autor arriba, el editor completo de la letra debajo y un solo «Guardar». Guardar manda solo lo que cambió: primero título y autor y después la letra; si la canción no se guarda, la letra no se manda, y si la canción se guarda pero la letra no, lo dice y conserva los cambios. Con cambios sin guardar, elegir otra canción de la lista, «Nueva» o una sección de la navegación principal pregunta «¿Cambiar sin guardar?» («Descartar cambios» o «Seguir editando»), y cerrar o recargar la pestaña muestra el aviso del navegador. El editor de letra en su propia pantalla hace lo mismo con «¿Salir sin guardar?». En el teléfono son tres pantallas, siempre hacia adelante:

1. **Letra** (`/canciones/:songId/letra`): para leer; quien edita la biblioteca tiene un solo botón, «Editar canción».
2. **Editar canción** (`/canciones/:songId/editar`): título, autor, BPM y tonalidad base, y la letra solo para leer. La barra de abajo tiene una sola acción: con cambios, «Guardar cambios» y «Descartar cambios» (guardar se queda en la pantalla y avisa «Cambios guardados»); sin cambios, «Editar letra y acordes» («Escribir letra» si no tiene). Al final, «Duplicar como arreglo nuevo» y «Eliminar canción». Salir con cambios pregunta «¿Salir sin guardar?».
3. **Editar letra y acordes** (`/canciones/:songId/letra/editar`).

«Volver», y guardar la letra (con el aviso «Letra guardada»), regresan a la pantalla anterior sin apilar otra, así que atrás baja un nivel cada vez sin importar cuántas veces se abrió el editor. Si se entró directo a una dirección, «Volver» lleva al nivel de arriba (la letra) reemplazando la entrada. En escritorio la tonalidad base sigue en el editor del panel, junto al BPM.

El autor de una canción es opcional: sin autor se guarda vacío y la canción se identifica solo por su título. La migración `20261124120000_song_author_optional` relaja la restricción de la base, que seguía exigiendo de 1 a 120 caracteres y hacía fallar (`503`) crear o renombrar una canción sin autor.

## Verificación

Pantallas: pruebas de componente (`apps/web/src/lyrics/*.test.tsx` y el enlace desde `SetlistPage.test.tsx`) con textos inventados y un servidor ficticio en memoria con versión y 409. API: pruebas puras de reglas (`lyrics-rules.test.ts`) e integración sobre PostgreSQL aislado (`test/lyrics.integration.ts`, con `pnpm test:db`): permisos por tipo de cuenta, concurrencia, restricciones de base, publicación y fuga de datos en la vista pública.

## Orden para un servicio

- En el setlist, al abrir una canción, quien puede editar usa «Cambiar el orden para este servicio» para quitar, repetir y mover secciones. La biblioteca, otros servicios y otras iglesias no cambian.
- La entrada muestra «Orden propio». «Volver al orden original» quita el cambio y «Deshacer» una canción quitada lo conserva.
- El visor abierto desde el servicio, el modo en vivo y los enlaces para la congregación siguen ese orden. Si después se quita de la biblioteca una sección usada, desaparece de él; si no queda ninguna, vale el orden de la biblioteca.
- API: `PATCH /api/services/:serviceId/setlist/entries/:entryId` acepta `order` (`[{ ref, times }]`, de 1 a 120 entradas, o `null`). Se guarda en `SetlistEntry.arrangement`.

## Duplicar como arreglo nuevo

Desde «Editar canción», quien edita la biblioteca crea una **versión**: parte de una copia de las secciones, acordes, tonalidad y orden, queda sin publicar y se liga al original raíz (ver el [diseño de versiones](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md)). API: `POST /api/songs/:songId/duplicate` con `title` y `author`.

- Editar un canto de General desde una iglesia crea su versión **sustituta**: los setlists de la iglesia pasan a ella, los tonos y notas de sus integrantes se copian y el canto de General deja de aparecer en sus listas. Una versión creada con «Duplicar» no sustituye a nada.
- La versión de una iglesia es privada de esa iglesia. La que crea el superadministrador o un editor de biblioteca a partir de un canto de General queda en General.
- Título y autor no pueden repetirse dentro del mismo alcance (General o la iglesia); una versión de iglesia sí puede conservar los de su original.
- Al guardar la letra del original, las secciones que la versión aún comparte toman la corrección y sus acordes se mueven con las palabras. Si una palabra se sustituyó o un acorde ya no tiene dónde ir, la sección queda marcada `reviewChords`; nunca se quita en silencio.
- Una sección cuyo texto cambia la versión queda con `ownText` y ya no recibe correcciones. Las secciones nuevas del original no entran en las versiones; las que el original elimina se quedan en ellas como texto propio.

## Modo en vivo

- Se abre con «Modo en vivo» desde el setlist, para cualquier persona que pueda verlo (`/servicios/:serviceId/en-vivo`).
- Muestra los cantos seguidos con su tono en el servicio y su orden, y los momentos como separadores. Respeta «Comprimida / Extendida» y «Ver acordes».
- Mantiene la pantalla encendida si el dispositivo lo permite y recuerda en qué canto ibas. Los cambios de otra persona aparecen al volver a la pantalla o a la app.
- «Cambiar mi orden» mueve los cantos solo en el dispositivo; nunca se envía. Muestra «Tu orden», permite volver al del servicio y avisa si este cambió. Se borra al cerrar sesión.
- **Sin conexión, a petición.** Nada se descarga solo. En la pantalla del servicio, «Disponible sin conexión» (para quien puede compartirlo, dentro de «Compartir») guarda en el dispositivo el setlist, las participaciones, la predicación (si la hay), tus tonos y notas, y la letra de cada canto; al terminar dice «Guardado · fecha hora» y el botón pasa a «Actualizar copia». Si algo falla, lo dice y se puede reintentar.
- **Agregar canto.** Junto a «Cambiar mi orden», «Agregar canto» busca en la biblioteca descargada (sin red) o en la del servidor (con red) y agrega el canto **solo en este dispositivo**, al final de tu orden, con la marca «Agregado por ti». Nunca se envía: si a alguien le avisan de un canto de último momento, cada quien lo agrega en su teléfono. Se puede mover y quitar («Quitar»). Si después el setlist del servicio incluye ese canto, la copia personal se oculta. Sin red y sin biblioteca descargada, la hoja pide descargarla en Canciones; sin acceso a la biblioteca, lo dice.
- **Tu tono y tu nota.** Cada canto muestra «Tono base»; «Servicio» se agrega solo si difiere del base, y «Tu tono» solo si difiere del que ya suena. «Tu tono» abre «Bajar medio tono», «Subir medio tono» y «Restablecer». La nota personal (por ejemplo, «entrar suave», hasta 200 caracteres) va aparte: «Agregar nota» (o «Editar nota») abre el campo, y no depende de ver acordes. Ambos se guardan **en tu cuenta** y valen en todos los servicios y en la letra abierta desde Canciones. Tu tono manda sobre el del servicio; si es de otro modo que el tono base (por ejemplo, el canto cambió de Sol a Mim), no se aplica y una línea lo explica. Sin tono base solo se ofrece la nota. En el modo en vivo, si tocas en otro tono se indica en cuál debe sonar y dónde va el capo.
- **Cambios sin red.** Tu tono y tu nota se ven al instante aunque no haya red; quedan pendientes en el dispositivo y se envían al volver la red o al iniciar sesión. Si el servidor los rechaza (canto borrado o sin acceso), se descartan; si el rechazo llega al guardar con red, la pantalla lo avisa. Al cerrar sesión se borran tu orden, tus cantos agregados, los cambios pendientes y la biblioteca descargada.

### Biblioteca sin conexión

En Canciones, «Descargar biblioteca» baja **en una sola petición** (`GET /api/songs/library`) todos los cantos con letra, acordes, tono base y orden, y los guarda en el almacenamiento de caché del navegador (Cache Storage), no en `localStorage`, por tamaño. Muestra «Biblioteca guardada · fecha hora · N cantos» y el botón pasa a «Actualizar biblioteca». Si el navegador no puede guardarla, dice «Este navegador no puede guardar la biblioteca.»; si guardar falla, «No se pudo guardar la biblioteca; se conserva la copia anterior.». Solo lo ve quien puede leer la biblioteca, con el mismo permiso que las letras. Hoy la usa «Agregar canto» del modo en vivo.


## Importar una colección de cantos

Es un comando local para una carga inicial desde una carpeta de archivos `.cho`. No hay pantalla ni ruta del API, y las letras nunca entran al repositorio ni se imprimen.

- Primero se hace el **simulacro**, que no escribe nada: `pnpm --filter @plan-lyrics/api db:import-songs <carpeta>`. Con `--aplicar` escribe.
- `DATABASE_URL` se captura en tu terminal, sin pegarlo en el chat: `read -rs "DATABASE_URL?DATABASE_URL de Neon: " && export DATABASE_URL && echo`, y al terminar `unset DATABASE_URL`. Antes de aplicar en producción, crea un punto de restauración en Neon: el comando no se deshace solo.
- Todo se importa **sin publicar**. Un canto que ya tiene letra no se toca; uno que existe sin letra la recibe; los demás se crean. Por eso repetir la corrida es inocuo.
- Coincidencia: mismo título y autor; si no hay, el único canto sin letra con ese título (un archivo sin autor encaja con cualquier autor, uno con autor solo con un canto sin autor). Si hay varios, queda como ambiguo y no se escribe.
- El autor sale del paréntesis final del nombre del archivo («MI CANTO (JUAN PEREZ).cho»). `{title}` manda sobre el nombre. Título y autor se guardan con mayúscula inicial en cada palabra («Mi Canto», «Juan Perez»); no se agregan acentos que el archivo no trae.
- Los encabezados de los bloques se leen con los nombres y palabras del catálogo de tipos: el tipo y, como etiqueta, solo el número. «E1» y «Estrofa 1» se importan como Verso con etiqueta «1» (se ve «Verso 1»), «Coro 2» como Coro «2», «Final» como Final sin etiqueta, «Precoro» e «Instrumental» como su tipo. Un encabezado que empieza con un tipo toma ese tipo y deja el resto como etiqueta («Coro final» → Coro «final»); uno que no se reconoce conserva el tipo de su bloque, sin etiqueta (se puede agregar la palabra al tipo en «Tipos de sección» y volver a importar). `{chorus}` repite el último Coro en el orden del canto.
- Un archivo sin bloques entra como una sola sección Verso sin etiqueta, para ordenarla después en el editor. El texto suelto fuera de los bloques también.
- Se reportan como problema los archivos sin letra, con más de 60 secciones o con una sección de más de 4000 caracteres.

## Mi iglesia y General

La biblioteca de `Song` es **General**, común a todas las iglesias. Cada iglesia tiene además su repertorio, **Mi iglesia** (`ChurchSong`: iglesia, canto y la marca `isNew`). Un vínculo es una referencia, no una copia. Diseño y entregas: [biblioteca por iglesia](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md).

- **Llenado.** La migración vincula a cada iglesia con los cantos que ya aparecen en sus setlists. Después se agrega solo al poner un canto en un setlist, cuando quien dirige lo envía en su lista y al crear o duplicar un canto, y a mano con la selección múltiple.
- **Lista.** `GET /api/songs?scope=church|missing|general|all` (sin `scope`, `all`): `church` solo trae los cantos de la iglesia activa; `missing`, los de la biblioteca que aún no están en ella; cada fila lleva `inChurch` e `isNew` (de la iglesia activa). La pantalla abre en «Mi iglesia»; «General» (`?lista=general`) muestra toda la biblioteca y marca «En Mi iglesia»; dentro de General, el filtro «Faltan en Mi iglesia» (`&faltan=1`, pide `scope=missing`) deja solo lo que la iglesia aún no tiene, de modo que lo que se agrega sale de esa lista.
- **Propuestas a General.** En «Editar canción», «Proponer a General» envía un canto de la iglesia; al superadministrador le llega una notificación y lo revisa en `/propuestas-de-cantos` (entrada en Ajustes). Puede reemplazar el de General, agregarlo como otro canto o rechazarlo; quienes administran o editan la iglesia reciben una notificación con la decisión, que abre el canto. Reglas en el [diseño](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md), «Propuestas».
- **Rutas** (la iglesia sale de la sesión, nunca del cuerpo):

| Ruta | Quién | Resultado |
| --- | --- | --- |
| `POST /api/songs` y `POST /api/songs/:songId/duplicate` (campo `forChurch`) | Quien edita General y la iglesia activa | `forChurch: true` deja el canto solo en la iglesia activa; sin él va a General. `403` si no edita la iglesia. Los cantos de quien no edita General se quedan siempre en su iglesia. |
| `POST /api/songs/:songId/general` | Superadministrador | Pasa a General un canto de la iglesia activa: `200 {id}`, también si ya estaba. `409` con `Song exists` (General ya tiene ese título y autor), `Original in church` (es un arreglo y falta pasar su original) o `Song replaces another` (es la versión de un canto de General). La lectura de la letra trae `ofChurch` y, para el superadministrador, `toGeneral`. |
| `POST /api/songs/:songId/proposal` | Administrador o editor de servicios | Propone a General un canto de su iglesia: `201`, o `200` si ya estaba enviado. `409` con `Original in church` (falta su original). La lectura de la letra trae `propose`: `ready`, `original`, `sent` o `rejected`; el superadministrador lo recibe solo cuando no puede pasar el canto directo. |
| `GET /api/platform/song-proposals` y `GET …/:proposalId` | Superadministrador | Lo que espera decisión, y una propuesta con el canto, el de General con el que se compara, en qué difiere cada sección (`differs`) y `seen`, que identifica lo que se está viendo. |
| `POST /api/platform/song-proposals/:proposalId/decision` `{decision, seen?, title?}` | Superadministrador | `replace`, `add` (con título opcional) o `reject`. `409` con `Proposal changed` (el canto o el original cambió desde `seen`), `Already resolved`, `Song exists`, `Both in service` (un servicio tiene los dos cantos) o `Nothing to replace` (no es la versión de un canto de General). |
| `POST /api/songs/church` `{songIds}` | Administrador o editor de servicios | De 1 a 200 ids; agrega los que falten. `{added}`; `400` si algún id no existe (no agrega ninguno); `403` a un integrante. |
| `GET /api/songs/:songId/church` | Cualquier integrante | `{inChurch, isNew, visible, canEdit}`; `404` si el canto no existe. |
| `PUT /api/songs/:songId/church` `{isNew?, visible?}` | Administrador o editor de servicios | Marca o quita «Canto nuevo» y muestra u oculta el canto a la congregación de esta iglesia (y lo agrega si faltaba). Lo que no se envía no cambia. `{inChurch: true, isNew, visible}`. |

- **Selección múltiple.** En «General», quien edita servicios toca «Seleccionar», marca cantos (los que ya están en Mi iglesia aparecen deshabilitados) o usa «Seleccionar todo» (los cargados) y pulsa «Agregar a Mi iglesia»: una sola petición.
- **Cambio respecto a antes.** `isNew` ya no existe en `Song` ni en `PATCH /api/songs/:id` (responde `400`) ni en la lectura de la letra. La migración `20261215130000_drop_song_is_new` borra la columna después de copiarla a los vínculos; los cantos que ninguna iglesia usaba pierden la marca.
- **Visibilidad.** Cada iglesia decide sobre sus cantos (`ChurchSong.hidden`, «Visible para la congregación de <iglesia>»). La marca del canto (`Song.visibleToCongregation`, «Visible en la lista general») solo afecta a `/cantos` y solo la cambia quien edita General; si `PATCH /api/songs/:id` la recibe de una iglesia, cambia la marca de esa iglesia. Al pasar a General, un canto oculto en su iglesia entra oculto. Las páginas públicas están en [compartir.md](compartir.md).

## Aplicar un plan de cambios a la biblioteca

También es un comando local, para ajustes masivos después de una importación: tonalidades, autores, títulos, versiones nuevas y cantos descartados. Recibe un archivo JSON con una lista de pasos (el formato está en `apps/api/src/song-plan.ts`) que se arma fuera del repositorio.

- Simulacro: `pnpm --filter @plan-lyrics/api db:apply-song-plan <plan.json>`. Con `--aplicar` escribe. Igual que en la importación, `DATABASE_URL` se captura con `read -rs` y antes de aplicar en producción se crea un punto de restauración en Neon.
- Todo el plan corre en una sola transacción: si algún paso tiene problema (canto no encontrado, choque con otro canto, canto en uso en un programa o paso inválido), no se escribe nada y el reporte dice cuál fue.
- Un paso `song` busca su canto con `find` (que debe existir) o, sin `find`, por su propio título y autor (si no existe, lo crea). Con `find` cambia título y autor conservando el id; la tonalidad se guarda en la letra. Un canto sin letra recibe la de `copyLyricsFrom` (secciones y orden) o, si no hay, su título como única sección.
- Un paso `delete` elimina un canto con su letra, solo si ningún programa lo usa.
- Nada se publica.
