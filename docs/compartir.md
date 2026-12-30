# Compartir servicios (API e interfaz)

Parte de la etapa 1 (ver [Compartir servicios](producto.md#compartir-servicios) en el plan de producto). Quien recibe lo compartido no necesita cuenta. Misma regla de iglesia que [servicios y calendario](servicios-calendario.md#iglesia-activa): en las rutas autenticadas la iglesia sale siempre del acceso de la sesión y nunca del cliente (`400` si el cuerpo trae `churchId`; los ids de otra iglesia no existen: `404`).

## Los enlaces

| Enlace | Versión | Para quién | Qué muestra |
| --- | --- | --- | --- |
| **Alabanza** | `CONGREGATION` | La congregación | Los cantos con su letra. Predicador y tema solo si la iglesia lo activa. |
| **Predicaciones** | `PREACHING` | Quienes predican | Predicador, tema, citas y notas por fecha. Sin cantos, tonos ni BPM. |
| **Ministerio** | `MINISTRY` | Pastores, líderes, directores y predicadores | El rol por fechas: nombre especial, tema, quién dirige y quién predica. Sin cantos, citas ni notas. |
| **Personalizado** | `CUSTOM` | Una excepción | La lista de cantos con su autor y solo lo que se active: letra, tonos y BPM, predicación (y sus notas) y nombres. Todo empieza apagado. |

Los tres primeros no tienen opciones; el personalizado va al final. Alabanza no ofrece tonos: para eso está el personalizado. Un servicio con nombre especial («Navidad», «Bautizos») se titula con ese nombre y la fecha va debajo; el de alabanza dice «Alabanza Navidad» o «Alabanza» y la fecha.

**Un solo enlace por versión, alcance y opciones.** Pedir uno que ya existe y sigue activo devuelve el mismo (`200` en lugar de `201`), con sus fechas y su vigencia al día. Uno revocado o vencido no se reutiliza.

`PRAISE` y `FULL` llevan setlist y personas. Compartir ya no las ofrece: solo las crea el aviso de participación para quien toca o predica sin cuenta, y siguen valiendo en los enlaces ya enviados.

## Reglas de los enlaces

Un enlace de solo lectura, sin iniciar sesión, por **un servicio** o por un **rango de fechas** (hasta 366 días). La versión decide qué muestra: las de arriba, más `PRAISE` (fechas, quién dirige y setlists) y `FULL` (alabanza y predicación, con horario y orden de los cantos). `CONGREGATION` se detalla en la [vista de congregantes](#vista-de-congregantes).

### Rutas

Las tres de gestión exigen sesión y que quien llama administre o edite servicios (`403` para integrantes, `401` sin sesión). Responden `Cache-Control: no-store`.

| Ruta | Resultado |
| --- | --- |
| `GET /api/share-links` | Todos los enlaces activos de la iglesia y los que vencieron o se revocaron en los últimos 30 días, del más reciente al más antiguo. Los anteriores dejan de listarse, pero no se borran. |
| `POST /api/share-links` | `201` con el enlace, o `200` con el que ya estaba activo para la misma versión, alcance y bloques. Cuerpo estricto: `{version, scope, blocks?}`; `scope` es `{kind:"service", serviceId}` o `{kind:"range", from, to}` (`YYYY-MM-DD`); `blocks` es `{keys?, notes?, people?, lyrics?, preaching?}`. |
| `POST /api/share-links/:id/revoke` | Revoca ahora mismo. `409 {"error":"Link inactive"}` si ya estaba desactivado. |
| `POST /api/share-links/:id/reactivate` | Vuelve a activarlo por 15 días desde hoy. `409 {"error":"Link active"}` si sigue activo y `409 {"error":"Reactivation used"}` si ya se reactivó una vez. |
| `GET /api/public/links/:token` | **Pública.** La vista del enlace (ver abajo). |

Un enlace se presenta como `{id, version, scope, blocks:{keys,notes,people}, status:"ACTIVE"|"EXPIRED"|"REVOKED", activeUntil, reactivated, canReactivate, createdAt, path}`. `path` (`/m/<token>`) solo existe mientras el enlace funciona; la interfaz arma la dirección completa con su propio origen.

Errores al crear: `400 Invalid request` (cuerpo con campos de más, rango invertido o de más de un año, bloque que la versión no puede mostrar), `404` (servicio de otra iglesia o cancelado), `409 {"error":"No services in scope"}` (el rango no tiene servicios), `400 {"error":"Scope in the past"}` (su vigencia ya habría terminado), `409 {"error":"Preaching disabled"}` (predicación o sus notas con la predicación apagada) y `503 {"error":"Sharing unavailable"}` si el servidor no tiene `SHARE_LINK_SECRET`.

### Vigencia

- Activo desde que se crea hasta **7 días después** de la fecha del servicio, si es de uno solo, o **15 días después** de la del último que incluye, si es de un rango (esa fecha, inclusive, en `America/Mexico_City`). Si un servicio cambia de fecha, su enlace lo sigue y dura al menos 7 días después de la nueva. Los enlaces creados con la regla anterior (30 días) conservan su fecha. Se calcula al crear y se guarda: un servicio agregado después al rango no la prolonga, salvo que se vuelva a pedir el mismo enlace. Los servicios cancelados no cuentan.
- Se puede revocar en cualquier momento (solo si está activo). Un enlace desactivado, vencido o revocado, se **reactiva por 15 días desde el día de la reactivación**, con la misma dirección, de solo lectura.
- Cambiar de estado es una sola sentencia condicional: dos personas a la vez no pueden ganar ambas.

### Bloques

`keys` (tonos y BPM) y `notes` (notas de predicación) están **apagados por defecto**; `people` (quién dirige y predica) está encendido. Pedir un bloque que la versión no puede mostrar (`notes` en alabanza, `keys` en predicación, cualquiera de los dos en ministerio) es `400`, nunca se ignora en silencio. En `CUSTOM` los cinco empiezan apagados, también `people`; `lyrics` y `preaching` solo existen ahí, y `notes` exige `preaching`. El bloque de tonos muestra la tonalidad contextual del servicio (o, si no tiene, la base de la biblioteca) y, junto a ella, el BPM de la biblioteca solo en las canciones que lo tienen (`bpm` no viene si la canción no lo tiene). Cada canción va en dos renglones: arriba el título y el tono, abajo el autor y el BPM. La versión de la congregación nunca lo muestra.

### Vista pública

`GET /api/public/links/:token` no necesita sesión y devuelve solo lo que la versión y los bloques incluyen: fechas, franja, el nombre especial del servicio si lo tiene (en todas las versiones; un título generado desde la fecha no se envía) y, según el caso, horario (solo `FULL`), director, setlist (canciones con título y autor, las secciones de las letras publicadas (`lyrics`, sin acordes y en el orden propio del servicio), momentos y, con `keys`, tonalidad; una canción que pertenece al momento que la precede trae `inMoment: true`, y si no, el campo no viene), predicador, tema, citas y notas. **Nunca** devuelve ids internos, enlaces de referencia de las canciones, datos de otra iglesia ni, sin el bloque, las notas. Las fechas «No hay culto» del rango salen con su motivo. La respuesta sigue lo que la iglesia tenga hoy: con la predicación apagada no se muestra nada de ella aunque esté guardada.

- Token inexistente, mal formado, vencido o revocado: el mismo `404 {"error":"Not found"}`; no se dice cuál.
- Todas las respuestas llevan `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow, noarchive` y `Referrer-Policy: no-referrer`.
- Límite de tasa de 120 peticiones por minuto por dirección (`429` con `Retry-After`), en memoria de cada proceso. Detrás de un proxy, todas las peticiones comparten la dirección del proxy: ajustarlo cuando exista el despliegue.

### Token

72 bits, 12 caracteres URL-safe. La base guarda un `nonce` aleatorio y el **hash SHA-256** del token, nunca el token. El token es el HMAC del `nonce` con el secreto del servidor (`SHARE_LINK_SECRET`, al menos 32 caracteres), de modo que quien gestiona enlaces puede volver a copiar uno existente (el diseño aprobado lo pide) y una copia de la base por sí sola no revela ningún enlace. **Rotar el secreto no invalida los enlaces ya creados:** se buscan por su hash, así que siguen abriendo hasta vencer (aunque volver a copiarlos daría una dirección que no abre); para apagar uno hay que revocarlo. Sin el secreto la API sigue sirviendo y revocando enlaces, pero no los crea. En local se define en `apps/api/.env.local` (ignorado por Git) con una cadena aleatoria propia; nunca se versiona.

## Vista de congregantes

La versión `CONGREGATION` de un enlace (se crea con `POST /api/share-links` como las demás, con `{version:"CONGREGATION", scope}`) es la vista pública del setlist para la iglesia:

- **Muestra** por fecha: la fecha, su franja, el nombre especial del servicio si lo tiene, y el setlist con título y autor de cada canción (y los momentos) y, de las canciones con letra publicada, sus secciones (`lyrics`). **Nunca** muestra directores, equipos ni listas de personas, horario, tonalidades, BPM, enlaces de referencia, citas ni notas. Añade la letra de una canción **solo si está publicada** (ver [letras](letras.md)); las versiones del ministerio con setlist (alabanza y servicio completo) también la llevan.
- **Sin bloques:** no admite ninguno (`400` si se pide alguno en `true`); la base lo repite con una restricción `CHECK`. Lo único opcional lo decide la iglesia, no el enlace.
- **Interruptor de la iglesia** `Church.congregationShowsPreacher` (apagado por defecto): encendido, y solo con la predicación en uso, cada servicio añade `preaching: {preacher?, topic?}` (o `null` si no tiene) y nada más. Se lee al responder, así que apagarlo lo quita de inmediato de los enlaces ya compartidos. Lo expone `GET /api/active-church` como `congregationShowsPreacher` y lo edita `PUT /api/active-church` (campo **opcional**: si se omite, el valor guardado no cambia, así que la pantalla de ajustes no lo altera). Como todo ajuste de la iglesia, solo lo cambia quien la administra.
- **Reglas del enlace:** las mismas que las del ministerio (vigencia, revocación, una reactivación). Producto dice que la vista de congregantes «sigue sus propias reglas» pero no las define.

## Datos de los documentos

La imagen del setlist y la lista mensual de dirección usan datos que ya entregan las rutas de servicios, setlist y «No hay culto». Para el PDF de predicaciones hay una ruta nueva:

| Ruta | Quién | Resultado |
| --- | --- | --- |
| `GET /api/preaching-document?from=&to=` | Administrador o editor | `{church, from, to, services:[{date, slot, preacher, topic, passages, notes}], closedDates:[{date, reason}]}` con las secciones de predicación del rango (servicios cancelados no) y sus notas. `403` para integrantes (las notas son internas), `409 Preaching disabled` con la predicación apagada, `400` con fechas inválidas, invertidas o de más de un año. Nunca incluye otra iglesia. |

## Documentos compartibles (interfaz)

`/compartir/documento/:kind` con `imagen`, `rol` y `predicaciones`, solo para quien edita. Cada pantalla tiene sus opciones, una **vista previa** y las acciones fijas abajo. Los documentos son **siempre claros**, como impresos, aunque la app esté en modo oscuro.

- **Alabanza en imagen:** elige un servicio (del mes anterior al segundo mes siguiente, sin cancelados; por omisión el próximo). La imagen lleva «Alabanza · fecha» (o «Alabanza Navidad · fecha» si el servicio tiene nombre especial; en un domingo doble agrega «mañana» o «tarde»), la iglesia y las canciones numeradas, cada una con su autor entre paréntesis. Los momentos («Ofrenda») no son canciones y no salen; tampoco la tonalidad ni el enlace de referencia. Sin canciones, aviso y descarga deshabilitada.
- **Lista mensual de dirección:** formato imagen o PDF, rango de fechas (por omisión el mes actual), mensaje o versículo opcional al pie (hasta 200 caracteres). Título «Rol alabanza», el mes (o las dos fechas si cruza meses), una línea por fecha con su director (un domingo doble, una por franja) y «No hay culto · motivo» en su lugar.
- **PDF de predicaciones:** tabla con fecha, quién predica, tema y citas, y los puntos a considerar con su formato mínimo; «No hay culto» en su lugar. Solo con la predicación en uso.

### Cómo se generan (y por qué)

- **Imagen: canvas 2D en el cliente.** `documents.ts` coloca cada línea (ajuste de texto por palabras, columna de fechas, alto según el contenido) y dibuja un PNG de 1080 px de ancho con `toBlob`; sin dependencias. Se descartó el SVG a PNG: depende de cómo cada navegador rasteriza texto dentro de un SVG y complica las fuentes; el canvas da el mismo resultado en todos y se prueba con la capa pura de posicionamiento. «Descargar» crea el archivo en el navegador; «Compartir» usa el menú del sistema con el archivo si el navegador lo permite (si no, lo dice y sugiere descargarlo).
- **PDF: la impresión del navegador** con una hoja de estilo dedicada (`@media print` en `styles.css`: página A4 con márgenes, todo lo que no es la hoja lleva `no-print`). Se pone el nombre del documento como título mientras se imprime para que «Guardar como PDF» lo use. Se descartó una librería de PDF: añade decenas de kilobytes para un documento de una tabla, y la impresión ya da texto seleccionable y paginado. Límite: no hay archivo que compartir desde la aplicación; el PDF se guarda desde el cuadro de impresión.

## Decisiones tomadas y pendientes

Producto no define lo siguiente; se aplicó el criterio más restrictivo y queda pendiente de decisión:

- **Congregantes:** su enlace caduca y se revoca como los del ministerio; no muestra horario; la vista previa de la imagen es HTML y el PNG se dibuja aparte con los mismos datos.
- **Quién ve los documentos:** igual que los enlaces, solo quien administra o edita servicios; el PDF de predicaciones incluye notas, por eso no se ofrece a integrantes.

- **Reactivaciones:** un enlace se reactiva **una sola vez**. Producto deja abierto si uno reactivado puede reactivarse de nuevo.
- **Quién ve los enlaces:** quien administra o edita servicios (el listado trae enlaces que funcionan); los integrantes no.
- **Servicios en borrador:** solo aparecen en los enlaces de predicación, porque los temas se comparten antes de que exista la lista. Los demás enlaces los omiten hasta que se publican; los cancelados no aparecen en ninguno. El enlace de propuesta del director funciona con un borrador.
- **Contenido vivo:** el enlace muestra lo que hay en ese momento en su rango; solo su vigencia queda fija.
- **Alcance máximo** de un rango: 366 días.
- **Sin edición de la biblioteca** por quien comparte: la vista pública solo lee.
- **Sin ajuste de «cuántos días»:** los plazos (7 y 15 días) no se configuran por enlace.

## Interfaz web

- **Entrada:** el botón de compartir del encabezado del calendario (solo para quien administra o edita servicios). Un integrante que abre `/compartir` ve un aviso y la API nunca recibe la petición.
- `/compartir`: los cuatro enlaces («Predicaciones» solo si la iglesia usa la predicación), las imágenes y PDF, y la lista de enlaces activos, con los vencidos y revocados de los últimos 30 días plegados en «Anteriores», cada uno con su estado (`Activo hasta …`, `Venció el …`, `Revocado a mano`). Tocar uno abre una hoja: activo, con la dirección completa, «Copiar enlace», «Compartir» (solo si el navegador ofrece el menú de compartir) y «Revocar enlace» con confirmación; desactivado, «Reactivar por 15 días» o, si ya se reactivó, el aviso de que debe crearse uno nuevo.
- **Desde el servicio:** quien administra o edita ve **Compartir**, que abre **Compartir alabanza**, **Exportar imagen** y la copia sin conexión (no en servicios cancelados ni de otra iglesia). «Compartir alabanza» prepara el enlace de ese servicio ahí mismo, listo para copiar o enviar. No se ofrece en fechas pasadas; en un borrador se explica que hace falta publicarlo.
- `/compartir/enlace?para=alabanza|predicaciones|ministerio|personalizado`: se elige el alcance (un servicio próximo o un rango de fechas; alabanza y personalizado empiezan en un servicio, los otros en el mes en curso completo, para que pedirlo otro día devuelva el mismo enlace). Solo el personalizado tiene opciones. Avisa cuántos servicios incluye, hasta cuándo estaría activo y si todos ya pasaron (si el enlace nacería vencido, no deja crearlo); es solo una ayuda, la API lo calcula de nuevo. Al crear se abre la hoja «Enlace listo».
- `/m/:token` (**pública**, sin Clerk ni sesión): la vista de solo lectura. Muestra por fecha el horario (completo), quién dirige, el setlist numerado con autor (y tonalidad si el enlace la lleva), y la predicación con predicador, tema, citas y notas con su formato mínimo, siempre como texto. Las fechas «No hay culto» salen con la leyenda. Un enlace inexistente, vencido o revocado se ve igual («Este enlace no está disponible»); `429` y los fallos de conexión se distinguen y ofrecen reintentar. La propia página pide no ser indexada (`<meta name="robots">`) ni citar su origen (`referrer`) mientras está abierta, además de las cabeceras de la API.
- La dirección completa se arma con el origen de la página; la API solo entrega la ruta `/m/<token>`.

Verificado a 390 px con un arnés temporal no versionado (doble de Clerk, `fetch` simulado): sin desbordamiento horizontal en la lista, el formulario, las hojas ni la vista pública. 

## Guardar para leer sin conexión y cancionero público

- **Guardar un enlace.** En la vista pública de un enlace (`/m/<token>`), «Guardar para leer sin conexión» deja una copia de lo que se ve (con las letras publicadas, si tiene setlist) en este dispositivo; quien abre el enlace no necesita cuenta. Si después el enlace no responde (sin conexión o vencido), se muestra esa copia con el aviso «Copia guardada en este dispositivo»; con conexión, la copia se actualiza sola.
- **Cancionero.** `GET /api/public/songbook` (pública, sin sesión, con el mismo límite de tasa y las mismas cabeceras `no-store` y `noindex` que los enlaces) devuelve las canciones con letra **publicada**, por título: `[{title, author, sections:[{kind, label, text, repeat}]}]`. Nunca acordes, tonos, ids ni datos de iglesias. La página `/cancionero` las muestra con búsqueda y «Guardar como PDF» (impresión del navegador), y guarda una copia local para leerlas sin conexión. Es abierta a quien conozca la dirección: una letra deja de verse al despublicarla.
- **Lista de cantos para la congregación.** `GET /api/public/songs` (pública, sin sesión, con el mismo límite de tasa y las mismas cabeceras `no-store` y `noindex`) devuelve **todos los cantos de la biblioteca que siguen visibles**, tengan o no letra: `[{id, title, author?, key?, bpm?, hasLyrics?}]`, por título. Los campos vacíos no salen; `id` es un identificador opaco del canto y `hasLyrics` aparece solo si tiene letra **publicada**. Nunca letras, acordes ni datos de iglesias. Cada canto de General tiene el interruptor «Visible en la lista general» en «Editar canción» (lo cambian solo quienes editan General); los cantos que ya existían quedan visibles y los nuevos también. Es abierta a quien conozca la dirección.
  - **Página `/cantos`.** La muestra sin cuenta, con buscador por título o autor (sin distinguir mayúsculas ni acentos), sin más filtros por ahora. Los cantos con letra publicada se abren en la misma lista: la letra se pide al abrirlos (una vez por visita), no al cargar la página, con `GET /api/public/songs/:songId/lyrics` (mismas protecciones; devuelve `{sections:[{name, text, repeat}]}` sin acordes, y el mismo 404 para un canto desconocido, oculto o con letra sin publicar). Guarda una copia en el dispositivo para abrirla sin conexión. Pendiente: las marcas de último uso, que dependen de la iglesia y no caben en una lista pública sin iglesia.
- **Cantos de cada iglesia (`/cantos/<dirección>`).** Muestra los cantos de «Mi iglesia», vengan de General o sean solo de ella, menos los que la iglesia oculta; si cambió un canto de General, sale su versión. Usa la misma página que `/cantos`, con el nombre de la iglesia.
  - **Apagado hasta activarlo.** Nace sin dirección (`Church.songPage` nulo). Quien administra la iglesia la elige, la cambia o la desactiva en «Compartir»; al hacerlo, la dirección anterior responde `404` y el dispositivo que vuelve a abrirla con conexión borra su copia. La dirección lleva de 3 a 60 letras minúsculas o números, con guiones entre palabras, y no se repite entre iglesias.
  - **Es pública y se puede adivinar.** No lleva un código secreto como los enlaces de servicios: al activarla, cualquiera puede ver el nombre de la iglesia y sus cantos visibles.
  - **Qué se ve.** Quien administra o edita servicios lo decide en «Elegir cantos» o en «Editar canción». Lo oculto tampoco sale en las propuestas de setlist. Un canto «por registrar» no sale en la página hasta que alguien del equipo lo confirma, aunque esté marcado como visible; «Elegir cantos» lo indica y lo cuenta aparte. La migración `20261223140000_church_song_page` dejó oculto en cada iglesia lo que estaba oculto para todas; lo que se oculte o muestre entre aplicarla y publicar el código solo cambia la lista general, así que publica el código enseguida.
  - **Rutas públicas** (mismas protecciones que `/api/public/songs`): `GET /api/public/churches/:address/songs` devuelve `{church, songs}` y `GET /api/public/churches/:address/songs/:songId/lyrics` devuelve la letra publicada. Todo lo demás responde el mismo `404`.
  - **Rutas de gestión:** `GET /api/song-page` (administrador o editor de servicios) devuelve `{address, songs:[{id, title, author, visible, pending?}]}`; `PUT /api/song-page` `{address}` (solo administrador; `null` la desactiva) responde `409` con `Address taken` si otra iglesia la usa.

## Vista previa en el chat

Al pegar un enlace, WhatsApp muestra un título y un resumen de lo que trae. Solo dice lo que el enlace ya muestra (si oculta nombres, tampoco salen aquí).

| Enlace | Ejemplo |
| --- | --- |
| Un servicio | «Alabanza · viernes 18 de diciembre», o «Alabanza · Navidad» si tiene nombre especial: quién dirige o predica, el tema y los primeros tres cantos |
| Varias fechas | «Predicación · diciembre»: «dom 13: Gálatas 1, Arely · dom 20: Aniversario, Hipólito», hasta cuatro fechas a partir de hoy (si ya pasaron todas, las primeras del rango) |
| Propuesta del director | La fecha del servicio y quién dirige |
| `/cantos` y `/cancionero` | Cuántos cantos hay y los tres más nuevos |
| `/cantos/<dirección>` | Lo mismo, con el nombre de la iglesia y solo sus cantos visibles |

La imagen es siempre el ícono de la aplicación. WhatsApp guarda la vista previa: un mensaje ya enviado no cambia.

## Propuesta de setlist del director

Quien dirige un servicio, con o sin cuenta, arma su lista de cantos desde un enlace especial. **Lo que envía entra directo al borrador del servicio**: no hay una copia aparte ni un paso para aceptarla. El mismo enlace muestra siempre la lista de hoy y sirve para cambiarla hasta que el servicio se publica. Quien lo tenga puede cambiar el borrador, pero nunca publicarlo.

- **Enlace.** Quien edita servicios abre un servicio **en borrador** y pulsa «Propuesta del director» → «Crear enlace» (si ya se publicó, la API responde `409 Service published`). Está ligado a **ese servicio** y vence el día del servicio (inclusive) y, si cambias la fecha del servicio, sigue a la nueva fecha; se puede revocar en cualquier momento (fuera de borrador, desde «Editar servicio» → «Enlace del director»). La dirección es `/p/<token>`, con el mismo esquema de token que los enlaces del ministerio (`SHARE_LINK_SECRET`; sin él, la API responde `503`). Un token desconocido, vencido, revocado o de un servicio cancelado responde el mismo `404`.
- **Lo que ve quien dirige** (`GET /api/public/proposals/:token`, pública y con las mismas protecciones que `/api/public/*`: `no-store`, `noindex`, sin referrer y límite de tasa): el nombre de la iglesia, el servicio, los cantos que tiene hoy el borrador (`list`, con la `version` del setlist) y los que puede elegir. Sin buscar ve los de Mi iglesia; al buscar aparecen también los de la biblioteca general (`inChurch: false`). Cada uno trae un estado para esa fecha:
  - `AVAILABLE`: se puede elegir.
  - `BLOCKED`: lo frena la regla «Evitar repetir canciones» de Ajustes; muestra la fecha del uso que choca: «Se cantó el 30 de nov.» si ya pasó o «Programado el 6 de dic.» si es un servicio por venir. Si se puede calcular, agrega «disponible desde el 14 de dic.»: con la regla por semanas es la fecha exacta; con la regla por cultos es el primer servicio ya programado donde el canto queda libre, y si todavía no hay uno, no se muestra.
  - `TOO_SOON`: el canto tiene la marca «Canto nuevo» y el servicio no deja las semanas de anticipación que fijan los Ajustes («Disponible desde el 22 de dic.»).
  Nunca letra, acordes, ids de la iglesia ni, para elegir, cantos ocultos a la congregación.
- **Cantos «por registrar».** Si un canto no está en ninguna biblioteca, quien dirige escribe su título y lo agrega. Si el título escrito ya existe para esa iglesia, se usa ese canto con sus reglas (un canto oculto se rechaza). Se guarda como un canto **propio de la iglesia** solo con título (`Song.pending`), así que en el setlist funciona como cualquier otro, incluida la regla de repetición. Quien edita lo ve con la marca «Por registrar» y la quita al guardar sus datos en «Editar canción» o con «Confirmar así». No aparece en las listas públicas de cantos. Si quien dirige lo quita de su lista y nadie más lo usa ni le puso letra, tono o nota, se borra.
- **Marca «Canto nuevo».** Es un interruptor que se pone **a mano** en «Editar canción» (no se deduce del uso) y es **de cada iglesia** (`ChurchSong.isNew`, ver [letras](letras.md#mi-iglesia-y-general)): un canto puede ser nuevo para una y conocido para otra. Se quita cuando el canto deja de ser nuevo. Las semanas de anticipación se fijan en **Ajustes → Anticipación para cantos nuevos** (de 0 a 26; 0 apaga la regla; por omisión 2). Se cuentan **desde el día en que el director envía** la propuesta hasta la fecha del servicio.
- **Enviar** (`PUT /api/public/proposals/:token` con `{version, songs: [{songId} | {title}]}` en orden). Todo o nada:
  - Solo se revisan los cantos que se **agregan**; los que ya estaban en el setlist se quedan. Uno bloqueado, demasiado nuevo, oculto o desconocido rechaza el envío con `409 {error: 'Song rules', blocked: [{songId, title?, reason, date?}]}`.
  - Si el setlist cambió desde `version`, responde `409 Setlist changed`: nadie pisa el trabajo del otro. Si solo cambiaron tonos o momentos, la página vuelve a enviar sola; si cambiaron los cantos, junta ambas listas y pide revisarla.
  - Si el servicio ya no está en borrador, responde `409 Proposal closed`; si no caben los cantos, `409 Setlist full`.
  - El cuerpo no puede pasar de 16 KiB (`413`) y el enlace admite **20 envíos** (`429` después).
- **Tonos, orden propio, enlaces y momentos** no se ven en el enlace, pero se conservan: los cantos que se quedan mantienen los suyos. Al reordenar, los cantos intercambian lugares y los momentos no se mueven. Un canto nuevo entra después del que lo precede, y solo queda dentro de un momento si cae entre dos de sus cantos.
- **Lo que no se ha enviado** se guarda en el dispositivo de quien dirige y vuelve a aparecer al abrir el enlace.
- **Publicado.** El enlace muestra la lista del servicio solo para consulta. Si en ese dispositivo quedaban cambios sin enviar, avisa que no llegaron.
- **Aviso.** Cada envío manda un [aviso](servicios-calendario.md#avisos) a los administradores y editores de la iglesia que los tengan activados; al tocarlo se abre el servicio. Además, mientras nadie lo haya visto, el servicio muestra «Llegó la lista de quien dirige» y su tarjeta en Inicio dice «Llegó la lista de cantos». «Entendido» quita ambos para todo el equipo hasta el siguiente envío. Si el aviso falla, la lista se guarda igual.
- **Rutas con sesión** (solo para quien edita): `GET /api/proposal-links?serviceId=` lista los enlaces, cuándo se envió la lista (`sentAt`) y si falta verla (`unseen`); `POST /api/proposal-links` crea; `POST /api/proposal-links/:id/revoke` revoca; `POST /api/proposal-links/seen` con `{serviceId, sentAt}` marca como vista la lista enviada hasta ese momento.
- **Migración.** `20261224120000_proposal_to_draft` agrega `Song.pending` y `ProposalLink.seenAt`, y pasa al borrador la última propuesta que esperaba en cada servicio futuro **en borrador**, al final del setlist y sin repetir cantos, aunque su enlace esté revocado (antes también se podía aceptar). Las que esperaban en un servicio ya publicado no se pasan. `ProposalLink.songIds` y `acceptedAt` quedan sin uso hasta que una migración posterior los quite. Se aplica a mano con `pnpm db:migrate:deploy`, justo **antes** de publicar el código: una propuesta enviada con el código anterior después de migrar no llega al borrador y hay que pedir que se vuelva a enviar.
- **Fuera de alcance:** avisos por correo o WhatsApp, y el proceso de aprobación del contenido de un canto nuevo (ocurre fuera de la app; aquí solo se guarda su resultado en la marca).
