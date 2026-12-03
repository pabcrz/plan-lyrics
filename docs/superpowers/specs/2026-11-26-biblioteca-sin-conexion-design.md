# Biblioteca completa sin conexión

Fecha: 26 de noviembre de 2026. Depende de la PR 98 (lectura sin conexión de los próximos servicios).

> **Borrador sin aprobar.** Se implementa **después** de la entrega 1 del editor de cantos.

## Decisiones que sustituyen partes de este borrador

Falta reescribir las secciones afectadas antes de aprobar.

- La descarga de la biblioteca es **manual**, con un botón. No se descarga ni se actualiza sola: se evita consumo en Vercel.
- La biblioteca completa es para músicos. Los demás guardan solo setlists con sus letras, de 2 o 3 cultos como máximo (por definir si es automático o con botón).
- El enlace público compartido debe poder leerse sin conexión; ya existe «Guardar para leer sin conexión».

## Intención

Quien usa la aplicación necesita **toda la biblioteca** (de 350 a 500 canciones, con letras y acordes) disponible en su dispositivo. Viernes y domingo no hay buena señal en la iglesia; el resto de la semana generalmente sí. Además, quiere saber cuándo la información ya quedó guardada.

## Objetivos

- Leer y buscar cualquier canción sin conexión.
- Transponer sin conexión: el tono del servicio y a mano, medio tono por medio tono.
- Descargar sin que la persona tenga que pedirlo y avisar el resultado.
- Nunca dejar una biblioteca a medias: se conserva la anterior completa o se guarda la nueva completa.

## No objetivos

- Editar sin conexión (canciones, letras, setlists o servicios).
- Sincronizar solo los cambios.
- Cambiar la vista pública, el cancionero o los enlaces compartidos.

## Sería un fracaso si

- Aparece «guardada» y en la iglesia falta una canción.
- La descarga vuelve lenta la apertura de la aplicación.
- Una cuenta sin acceso conserva la biblioteca después de que el servidor se lo niega.

## Restricciones

- Leer la biblioteca requiere pertenecer a una iglesia o poder editarla (regla actual de la API).
- `localStorage` no alcanza: la biblioteca se guarda en IndexedDB.
- La web y la API se compilan como servicios separados en Vercel, cada uno con su carpeta raíz.
- Vercel limita el tamaño de cada respuesta de una función (alrededor de 4.5 MB).
- El navegador puede borrar datos guardados, sobre todo en iOS cuando la aplicación no está instalada.

## Enfoques considerados

| Enfoque | Ventaja | Costo | Decisión |
|---|---|---|---|
| Biblioteca completa, solo si cambió | Simple; nunca mezcla versiones | Un cambio vuelve a descargar todo | **Elegido** |
| Solo lo que cambió | Gasta menos datos | Registro de eliminaciones, migración y desfases | Descartado: no compensa para unos cuantos MB |
| Canción por canción | No cambia la API | Cientos de peticiones; puede quedar incompleta | Descartado |

La persona usuaria eligió el primero y pidió transponer a mano sin conexión.

## Diseño

### API

`GET /api/library?stamp=<sello>&offset=<n>`, con sesión y `Cache-Control: no-store`. Se usa una ruta propia para no chocar con `/api/songs/:songId`.

- El **sello** se calcula con la cantidad de canciones y de letras y la fecha de cambio más reciente de cada una. Cambia al crear, renombrar o eliminar una canción y al guardar una letra. No requiere migración.
- Si el sello enviado es el actual: `{ stamp, unchanged: true }`.
- Si no: `{ stamp, canEdit, total, songs, next }`, donde cada canción es `{ id, title, author, lyrics }` y `lyrics` es `null` o `{ version, published, key, sections }`. Se entregan 200 canciones por página para no acercarse al límite de respuesta; `next` es el siguiente `offset` o `null`.
- Sin acceso: `403`. Errores y registros, como en las rutas de letras.

### Descarga y almacenamiento

- Se revisa al abrir la aplicación con sesión y conexión, al recuperar la señal y después de guardar o eliminar una canción en ese dispositivo.
- La descarga corre en segundo plano y no bloquea ninguna pantalla.
- Si el sello cambia entre páginas, se vuelve a empezar (como máximo dos veces por intento).
- La biblioteca nueva reemplaza a la anterior en una sola transacción, solo cuando llegaron todas las páginas.
- Se pide almacenamiento persistente al navegador; si lo niega, todo sigue funcionando.
- Se borra al cerrar sesión, al entrar con otra cuenta y cuando la API responde `403`.

### Lectura

- Con conexión, la letra se pide a la API como hoy. La copia guardada se muestra mientras no llega la respuesta (incluida una señal que no responde) o cuando no hay red.
- Las pantallas de edición de letra y de acordes nunca parten de la copia guardada: piden la versión actual a la API.
- Sin conexión, **Canciones** muestra la biblioteca guardada, con búsqueda por título y autor sin distinguir mayúsculas ni acentos, y orden alfabético. El orden por uso queda deshabilitado, con una explicación.
- Esto sustituye la precarga de letras de la PR 98; la caché pequeña conserva servicios, setlists, participaciones y predicación.

### Transposición

- Se calcula en el dispositivo, con o sin conexión, en la pantalla de letra y en la vista previa de tono del setlist. Se elimina la precarga de tonos de la PR 98.
- La web lleva su propia copia de las reglas de acordes (`apps/api/src/chord-rules.ts` y la parte de transposición de `lyrics-rules.ts`). Una prueba compara ambas implementaciones con los mismos casos para detectar diferencias.
- La API conserva su transposición.

### Lo que se ve

En **Inicio** y en **Canciones**, una línea de estado. La fecha y hora son las de la última vez que se confirmó que la copia está al día:

```text
↓ Guardando biblioteca… 200 de 420
✓ Biblioteca guardada · 420 canciones · hoy 18:00
! No se pudo actualizar · tienes la del 24 nov   [Reintentar]
! No se pudo guardar la biblioteca en este dispositivo   [Reintentar]
```

En las tarjetas de servicio de **Inicio**, «Disponible sin conexión» cuando su setlist está guardado y la biblioteca contiene todas sus canciones. «Guardada» nunca se muestra con una descarga incompleta.

## Convergencia con el editor de cantos

Según el diseño del editor de cantos (rama local `feat/editor-de-cantos`):

- **Sufijos de acordes:** los aceptados por la persona usuaria (`GET /api/chord-suffixes`) viajan con la biblioteca y entran en el cálculo del sello. La transposición en el dispositivo mueve la nota y el bajo y conserva el sufijo.
- **Líneas de solo acordes:** se muestran y se transponen sin letra; la vista pública no cambia.
- **Orden del canto:** el orden de la letra viaja con la biblioteca; el orden propio de un servicio viaja con su setlist.
- **Modo en vivo:** usa la copia de setlists de `offline-cache` y las letras de esta biblioteca, que sustituyen la precarga de letras de próximos servicios. El orden personal se guarda en el dispositivo y se borra al cerrar sesión.
- **Orden de entrega:** ambas entregas cambian `LyricsPage.tsx`, `lyrics-api.ts` y las reglas de acordes, así que no se implementan a la vez. Va primero el editor de cantos (decidido).

## Pruebas

- API: sello (cada tipo de cambio), `unchanged`, paginación, acceso `403`.
- Web: reemplazo solo con descarga completa, reinicio por cambio de sello, borrado (cierre de sesión, otra cuenta, `403`), lectura y búsqueda sin conexión, paridad de transposición y cada estado visible.
- Manual, en un teléfono real: descargar con señal, activar modo avión, cerrar, abrir, buscar y transponer.

## Documentación

Actualizar [producto.md](../../producto.md): «modo offline» deja de estar fuera de alcance para **lectura** de servicios y biblioteca; editar sigue requiriendo conexión.

## Decisiones propuestas, por confirmar al aprobar

1. La descarga es automática, sin botón para activarla (el volumen es pequeño).
2. Las letras no publicadas también se guardan: quien las descarga ya puede leerlas.
3. Páginas de 200 canciones.
4. La línea de estado vive en Inicio y Canciones.

## Queda a criterio de quien implemente

Envoltura de IndexedDB (sin dependencias nuevas en producción; se admite `fake-indexeddb` para pruebas), estructura de módulos y textos secundarios.

## Estimaciones sin medir

El tamaño de la biblioteca (pocos MB) es un estimado; se debe medir con los datos reales antes de dar la entrega por terminada.
