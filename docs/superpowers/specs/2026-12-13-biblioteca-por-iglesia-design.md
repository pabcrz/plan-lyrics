# Biblioteca General y repertorio por iglesia

Fecha: 2026-12-13. Revisado el 2026-12-18 con las decisiones del dueño para la entrega 2. Estado: implementadas las entregas 1, 2 (falta ligar las duplicadas existentes), 3 y 4.

## Para qué

Hoy hay una sola biblioteca y quien administra o edita servicios en cualquier iglesia la modifica para todas. Cada iglesia canta un repertorio distinto y a veces con otra letra o acordes. Queremos una base común que se nutra entre todas, sin que una iglesia cambie lo que ven las demás.

## Cómo funciona

- **General:** la biblioteca común. El superadministrador la edita directo, sin copia ni aprobación, trabaje en la iglesia que trabaje: no hay una «iglesia principal». Sus altas y ediciones valen para todas las iglesias, salvo el canto nuevo o el arreglo que cree con «Solo esta iglesia» (decisión del 2026-12-23), que después puede pasar a General.
- **Mi iglesia:** el repertorio de cada iglesia. Se llena solo al poner un canto en un setlist, o a mano con «Agregar a Mi iglesia».
- Un canto agregado desde General es una **referencia**: las mejoras de General llegan solas.
- Quien administra o edita servicios en una iglesia **no edita General**: edita solo lo suyo. Al editar un canto de General se crea su **versión** de esa iglesia y esa iglesia deja de recibir las mejoras de ese canto.
- Una iglesia puede **crear cantos propios** y **proponer** que entren a General (entrega 3).
- Cada iglesia marca sus cantos como **«Nuevo»**, aunque ya existan en General.

## Versiones

Una canción tiene **versiones**. «Copia de una iglesia» y «arreglo» son lo mismo: una versión ligada a la canción original. Que una versión sea privada de una iglesia o esté en General solo depende de quién la ve; no es otra clase de cosa.

**Qué comparte una versión con su original y qué tiene propio:**

| | Compartido con el original | Propio de la versión |
| --- | --- | --- |
| Letra (texto de cada sección) | sí, mientras la sección no tenga texto propio | solo de las secciones con texto propio |
| Acordes | no | sí |
| Estructura y orden (intro, coro…) | no | sí |
| Tono base | no | sí |
| Enlaces de referencia (YouTube, Spotify) y BPM | no | sí |
| Título y autor | puede conservarlos | sí |

Ejemplo (texto inventado): un canto y su versión acústica tienen la misma letra, pero otros acordes (`G C Bm C` frente a `G Am G/B C`) y otra intro.

**Texto propio por sección.** Si una versión cambia la letra de una sección (por ejemplo el coro), solo esa sección pasa a tener texto propio. Las demás siguen compartidas con el original. Una sección con texto propio deja de recibir las correcciones del original; si su texto vuelve a ser idéntico al del original, vuelve a compartirse. Como la estructura es propia, las secciones nuevas del original no entran en las versiones, y las que el original elimina se quedan en ellas como texto propio. Al revisar una versión se resaltan las secciones con texto propio. No hay una regla automática de «ya es otra canción».

**Una versión liga siempre al original raíz.** Una versión de una versión queda ligada al mismo original, para que haya un solo nivel.

**Cómo se crean.** Quien tiene permiso de editar en su iglesia propone: un canto nuevo entra como **propuesta nueva**; un canto que ya existe entra como **versión (arreglo)** de ese canto. Aceptar como reemplazo del original, aceptar como versión adicional o rechazar es la entrega 3, pero el modelo de datos de la entrega 2 ya lo deja preparado (ver «Modelo de datos»).

**«Duplicar como arreglo nuevo».** Hoy crea un canto independiente, sin ligar. Pasa a crear una versión ligada a la original. Las duplicadas que ya existen se ligan solo después de revisarlas con la persona usuaria, una por una; nunca automáticamente.

## Objetivos

- Buscar filtrando entre «Mi iglesia» y «General».
- Que una iglesia edite sin afectar a las demás, y nunca vea lo propio de otra.
- Que el superadministrador edite General directo y apruebe lo que una iglesia propone.

## Fuera de alcance

- Subir archivos ChordPro desde la app.
- Comparar o fusionar versiones, o avisar a una iglesia que General cambió después de su versión.
- Historial de versiones.
- Tipos de sección y sufijos de acordes por iglesia: siguen siendo comunes.

## Permisos

| Quién | General | Cantos de su iglesia | Propuestas |
| --- | --- | --- | --- |
| Superadministrador | edita directo | edita los de cualquier iglesia (trabajando en ella) | aprueba o rechaza |
| Editor de biblioteca | edita directo | según su rol en la iglesia | no aprueba |
| Administrador y editor de servicios | solo lee; al editar crea su versión | edita | envía |
| Integrante | solo lee | solo lee | — |

Cambio respecto a hoy: administradores y editores de servicios dejan de editar General. Una versión o un canto propio solo los ve su iglesia, y los enlaces públicos de sus servicios. El superadministrador los ve al trabajar en esa iglesia; no hay una vista que mezcle iglesias. Se conserva lo que ya decía la tabla sobre el editor de biblioteca.

## Enfoques

1. **Una canción por versión (elegido).** Cada versión es una canción propia con su `songId`, ligada al original raíz. Setlists, enlaces, preferencias y vista sin conexión siguen apuntando a un solo `songId`.
2. **Capa encima.** Un solo canto y diferencias guardadas por iglesia. No hay que reapuntar nada, pero cada lectura tendría que saber la iglesia; un olvido muestra la versión equivocada.

## Modelo de datos

- `Song.churchId`: iglesia dueña; `null` es General. Una iglesia lee General y lo suyo; nunca lo de otra.
- `Song.baseSongId`: el original raíz del que esta canción es versión; `null` si es un original. Es la liga de la versión, esté en General o en una iglesia.
- `LyricsSection.baseRef`: la sección del original de la que deriva (su `ref`); `null` si nació en la versión (por ejemplo una intro nueva).
- `LyricsSection.ownText`: la sección ya tiene texto propio y no recibe correcciones. Compartida = tiene `baseRef` y no tiene texto propio.
- `Song.replacesSongId`: el canto de General al que esta versión sustituye en su iglesia, porque nació al editarlo. Una versión creada con «Duplicar como arreglo» no sustituye a ninguno: se suma. Hay una sola sustituta por canto e iglesia.
- `SongProposal`: lo que una iglesia propone a General: la canción propuesta, quién y cuándo, la versión del original sobre la que se hizo, y un estado (`PENDING`, `ACCEPTED_REPLACE`, `ACCEPTED_ADDITIONAL`, `REJECTED`). Si la canción propuesta no tiene `baseSongId`, es una propuesta nueva; si lo tiene, es una versión.
- Una versión guarda sus propias secciones con su texto y acordes ya completos (texto copiado, no calculado al leer). Así lista, letra, descarga sin conexión, enlaces públicos y transposición no cambian: leen filas propias. Corregir el original actualiza el texto de las secciones compartidas de sus versiones en la misma transacción (ver «Anclaje de acordes»).
- Título y autor únicos dentro de General y dentro de cada iglesia. Una versión de iglesia puede conservar los de su original porque vive en otro alcance. Se revisa al crear y editar, por alcance; no hay índice único en la base porque General ya tiene duplicados (PR #212).

## Reglas

**Qué crea la versión al editar un canto de General** (quien no edita General): cambiar título, autor, BPM, enlaces, tonalidad base, letra, acordes u orden. La marca «Nuevo», la visibilidad para la congregación y el tono o la nota de un servicio no la crean.

**Al crear la versión**, en una sola transacción, en la iglesia que edita:

- Los setlists (pasados y futuros) y las propuestas de enlace de esa iglesia apuntan a la versión, así que el historial de uso y las reglas de repetición se conservan.
- El tono y la nota personales de sus integrantes se **copian** (una persona puede estar en dos iglesias).
- Un cambio pendiente enviado sin conexión con el `songId` de General se aplica a la versión. Hoy solo el tono y la nota quedan pendientes sin conexión; también siguen a la versión la marca «Nuevo» y el agregar a un setlist.
- Guardar letra o datos con el `songId` de General, cuando la versión ya existe, se rechaza (409 `Song replaced`, con el id de la versión): los contadores de versión de cada letra avanzan por separado y una pantalla abierta podría sobrescribir el trabajo de la iglesia.
- Guardar sin cambios no crea versión; publicar u ocultar la letra, sin otro cambio, se aplica en General.
- La lista y la descarga sin conexión ya no muestran el canto de General sustituido, salvo a quien edita General.

**Tonos** (ya implementado en `playingKeys`): manda la biblioteca y luego el servicio; el tono personal solo es cómo lo toca cada quien y el capo lo lleva al tono en que suena. Con versiones, el tono base de la versión de una iglesia es el suyo.

**Datos por iglesia:** «Nuevo» está en el vínculo iglesia–canto. «Visible para la congregación» también, desde la entrega de la lista pública; el canto conserva su propia marca, que solo decide la lista general.

**Propuestas (hecho, 2026-12-29):**

- El superadministrador ve la lista, abre la versión de la iglesia (con las secciones de texto propio resaltadas) y decide.
- Propuesta nueva aceptada: ese mismo canto pasa a General y la iglesia queda referenciándolo.
- Versión aceptada **como reemplazo**: el original toma los acordes, la estructura y el texto de la versión; las demás iglesias que lo referencian reciben el cambio; las que tienen su propia versión no (donde el texto cambió, el suyo queda como texto propio).
- Al reemplazar, General toma también título, autor, tono base, BPM y enlaces de la versión; lo que ella tenga vacío se queda como estaba. La revisión muestra cada dato que cambia y las secciones que General perdería. Si alguna de las dos letras estaba publicada, queda publicada. Se rechaza si General ya tiene otro canto con ese título y autor.
- Tras el reemplazo, la iglesia que propuso **vuelve al canto de General**: sus setlists, sus marcas («Nuevo», oculto) y los tonos y notas de sus integrantes pasan a él, y su versión desaparece (decisión del 2026-12-29). Si alguien tenía tono en los dos cantos, queda el más reciente. Se rechaza si un servicio tiene los dos cantos.
- Solo la versión nacida al editar un canto de General puede reemplazarlo. Un arreglo («Duplicar como arreglo») no sustituye a ninguno: entra como un canto más o se rechaza.
- Versión aceptada **como versión adicional**: pasa a General ligada al original, que sigue como está. Necesita un título distinto, que se escribe al aceptarla.
- Rechazada: el canto sigue en la iglesia sin cambios.
- Si la iglesia vuelve a editar antes de la resolución, se revisa la versión actual; aprobar una versión que ya cambió se rechaza, como hoy al guardar una letra. Lo mismo si cambió el original mientras se revisaba.

En código se llaman «propuestas de canto» (`SongProposal`); «propuesta» a secas ya nombra los enlaces para sugerir cantos a un servicio.

**Destino de un canto nuevo (hecho, 2026-12-23):** quien edita General y también la iglesia activa elige al crear un canto (en Canciones o desde un setlist) o un arreglo: «General», marcado por defecto, o «Solo esta iglesia». A los demás no se les pregunta. El arreglo de un canto de la iglesia siempre se queda en ella.

**Pasar a General (hecho, 2026-12-23):** el superadministrador pasa directo, sin propuesta, un canto que solo tiene la iglesia en la que trabaja. Es el mismo canto: conserva letra, setlists y tonos personales, y sigue en Mi iglesia. No tiene regreso. Se rechaza si General ya tiene uno con el mismo título y autor. Un arreglo entra después que su original. La versión nacida al editar un canto de General no pasa por aquí: hay que decidir si reemplaza al original o se suma, y eso se hace con una propuesta.

**Buscador:** la pantalla Canciones abre en «Mi iglesia», con filtro para «General». Al agregar a un setlist se busca en ambas, con «Mi iglesia» primero. Un canto de General que la iglesia ya versionó no se muestra dos veces. «Quitar de Mi iglesia» solo aplica a referencias y no toca setlists.

**Selección múltiple:** en la pantalla Canciones se pueden marcar varios cantos, también después de buscar o filtrar, y aplicar de una vez «Agregar a Mi iglesia». Mostrar u ocultar a la congregación se hace en «Elegir cantos», dentro de Compartir. La usan quienes pueden editar los cantos de su iglesia.

**Lista pública para la congregación (hecho, 2026-12-23):** cada iglesia tiene `/cantos/<dirección>` con todos los cantos de Mi iglesia menos los que oculte. Nace apagada: quien administra la iglesia elige la dirección, porque al activarla se hacen públicos el nombre de la iglesia y sus cantos propios. `/cantos` y `/cancionero` siguen siendo generales, para todos.

**Lo que no cambia:** la descarga sin conexión y los enlaces para proponer cantos siguen mostrando todo lo que la iglesia puede ver: General y lo suyo.

## Anclaje de acordes (hallazgo del 2026-12-18, resuelto en la rebanada 2)

Un acorde se guarda como una marca con posición (caracteres desde el inicio del texto de su sección), dentro del texto de la sección. Antes de la rebanada 2, por lectura del código de `replace` (`apps/api/src/lyrics.ts`):

1. La regla actual (conservar los acordes de una sección cuando coinciden la posición de la sección y su texto) protege solo la canción que se guarda. Nada recorre sus versiones. Con texto compartido, una corrección en el original dejaría los acordes de las versiones en posiciones equivocadas, sin aviso.
2. La regla compara por **posición de la sección**: insertar una sección al inicio desplaza todas. Entre versiones debe usarse el `ref`, que es estable.
3. `ref` se conserva solo si el texto es idéntico en la misma posición. Si un cliente no manda `ref` y el texto cambia, la sección recibe uno nuevo: se pierden la liga con el original y su lugar en el orden (`orderOf` descarta refs desconocidas). El cliente web sí manda `ref` de las secciones existentes, pero la API no lo exige.
4. La regla es de todo o nada por sección: cualquier cambio de texto, aunque sea un acento, descarta los acordes de la sección. Con versiones eso ocurriría en cada una a la vez.

Cómo quedó (`apps/api/src/follow-original.ts` y `reanchor.ts`):

- La sección de una versión se liga a la del original por `baseRef`, no por posición.
- Al guardar el original, en la misma transacción, cada sección compartida toma el texto nuevo y sus acordes siguen a sus palabras; acentos, mayúsculas y puntuación no cuentan como cambio de palabra.
- Si una palabra se sustituyó, el acorde se queda en la nueva; si ya no tiene palabra, se quita. En ambos casos la sección queda marcada `reviewChords` hasta que se guarde con un cambio.
- La versión de la letra de cada versión tocada avanza, así que un editor abierto recibe «la letra cambió» en lugar de sobrescribir la corrección.
- No se exige `ref`: una sección guardada sin él y con texto distinto se trata como nueva de la versión y deja de recibir correcciones. El cliente web siempre lo manda.

El editor marca las secciones con `ownText` y `reviewChords`. La marca de revisión se quita guardando la sección con un cambio o con «Ya los revisé» (`reviewed: true` en la sección enviada).

## Datos existentes

- Todos los cantos actuales quedan en General (`churchId` nulo, sin `baseSongId`).
- Cada iglesia empieza con los cantos que aparecen en sus setlists (entrega 1).
- La columna `isNew` del canto se eliminó en la entrega 1; «Nuevo» vive en el vínculo.
- Los cantos que hoy son un «arreglo» duplicado y no están ligados se ligan solo tras revisarlos con la persona usuaria.

## Entregas y rebanadas

1. **Mi iglesia y filtro:** hecha.
2. **Edición propia y versiones**, en rebanadas de unas 400 líneas:
   1. **Modelo y aislamiento:** `Song.churchId` y `baseSongId`, `LyricsSection.baseRef` y `ownText`, `SongProposal`; migración; una función única de alcance (General más la iglesia activa) aplicada a todas las lecturas de cantos; pruebas de aislamiento entre iglesias.
   2. **Versiones en la API:** crear versión («Duplicar como arreglo» pasa a ligar), unicidad por alcance, texto propio por sección, propagación de correcciones del original con reanclaje de acordes y sus pruebas.
   3. **Permisos y copia al editar (hecha en la API):** quién edita General, la versión que crea al editar, reapuntado de setlists y copia de tonos personales.
   4. **Pantallas (hecha):** seguir la versión que crea o alcanza un guardado, permisos por canto en la interfaz, y «Texto propio» y «Revisa los acordes» en el editor, con «Ya los revisé». El selector de iglesia del superadministrador ya existía (modo soporte). No hay una pantalla que liste las versiones de un canto: se ven como cantos en la lista.
   5. **Ligar las duplicadas existentes**, revisándolas con la persona usuaria.
3. **Propuestas (hecha, 2026-12-29):** envío, revisión y aprobación (reemplazo, versión adicional, rechazo).
4. **Lista pública por iglesia (hecha, 2026-12-23):** dirección pública de cada iglesia y «visible» por iglesia, con la pantalla «Elegir cantos».

Cada entrega se publica sola. El orden de la 4 es libre.

## Riesgos

- Toda lectura de cantos debe filtrar por iglesia (lista, letra, descarga sin conexión, enlaces públicos y de propuesta): es control de acceso y lleva pruebas de aislamiento.
- El anclaje de acordes entre versiones (sección anterior).
- La migración modifica la base y reapunta datos al crear versiones: requiere pruebas con datos y respaldo previo.

## Documentos por actualizar

[producto.md](../../producto.md) (hoy dice que no se clonan canciones por iglesia), [letras.md](../../letras.md) y [accesos.md](../../accesos.md), cada uno en la rebanada que cambia su comportamiento.

## Queda para quien implemente

Rutas de la API y disposición de las pantallas, siguiendo los componentes actuales.
