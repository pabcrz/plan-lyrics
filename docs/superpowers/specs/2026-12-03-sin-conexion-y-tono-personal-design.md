# Sin conexión manual, cantos personales y tono preferido

## Intención

En algunos cultos (los viernes y los domingos en la tarde) no hay internet. Quien toca necesita tener su setlist en el teléfono y, cuando a última hora le piden un canto que no ensayó («para la ofrenda va este»), poder buscarlo, agregarlo a **su** setlist y ver la letra, el orden y los acordes **en el tono en que lo toca**, todo sin red.

Cada músico toca en su tono. Por ejemplo, el teclado toca en Do y la guitarra en La con capo, o bajan un canto medio tono y alguien prefiere no leer en Si♭. Esa preferencia es personal, se recuerda por canto y va con la cuenta.

## Metas

1. **Descarga manual por servicio.** Un botón visible, «Disponible sin conexión», en la página del servicio. Se dejan de hacer descargas automáticas al abrir el inicio.
2. **Biblioteca sin conexión.** «Descargar biblioteca» baja en **una sola petición** todos los cantos con letra, acordes, tono base y orden.
3. **Cantos personales en el setlist.** Desde el modo en vivo, cualquier persona agrega cantos de la biblioteca descargada a su setlist. Viven solo en su dispositivo y nunca se envían.
4. **Tono preferido por canto, guardado en la cuenta.** Cada persona fija su tono para un canto y una nota libre («capo 1»). La app muestra el tono base, el del servicio y el suyo, y transpone **en el teléfono**, con o sin red.

## No metas

- La app no calcula el capo; la nota es texto libre.
- Los cantos personales no se comparten ni se envían al setlist oficial.
- No se edita el setlist oficial sin red.
- No se quita la transposición del servidor: se sigue usando con red donde ya se usa.

## Anti-metas (sería un fracaso aunque funcione)

- Que la app vuelva a pedir datos sola en segundo plano (el problema de consumo de peticiones con ~30 usuarios).
- Que el tono preferido de una persona cambie lo que ven las demás.
- Que, sin red, un canto se vea en un tono distinto del que se ve con red para la misma preferencia, porque el cálculo del teléfono y el del servidor no coinciden.
- Que la descarga de biblioteca dé acceso a letras a quien hoy no puede leerlas.

## Restricciones

- Lectura de letras: mismo permiso que `GET /api/songs/:songId/lyrics` (`libraryAccess(...).read`); sin él, `403`.
- La caché de consultas guardada en `localStorage` tiene un límite de 2.5 M caracteres. La biblioteca (unos 500 cantos con acordes) **no** entra ahí.
- Al cerrar sesión no queda nada de la cuenta en el dispositivo (`forgetCache`): esto incluye la biblioteca, los cantos personales y las preferencias pendientes de enviar.
- Las tonalidades preferidas son del mismo modo que el tono base (mayor con mayor, menor con menor), como la transposición actual (`semitonesBetween`).

## Enfoques considerados

| Enfoque | Qué implica | Decisión |
| --- | --- | --- |
| Cantos agregados sin red que llegan a todo el equipo | Cola de envío, choques con cambios hechos en línea, permisos y regla de repetición | Descartado: no todos tienen red; cada quien agrega el suyo (decisión de la persona usuaria). |
| **Cantos personales en el dispositivo** | Como «Cambiar mi orden»: se guardan en el teléfono y nunca se envían | **Elegido.** |
| Biblioteca canto por canto | Unas 500 peticiones | Descartado: es justo el consumo que se quiere evitar. |
| Biblioteca solo con títulos | Sin red no hay letra ni acordes | Descartado: no sirve para el canto sorpresa. |
| **Biblioteca en una petición, guardada en Cache Storage** | Un endpoint nuevo; el almacenamiento de caché del navegador no tiene el límite de `localStorage` | **Elegido.** |
| Tono preferido solo en el dispositivo | Simple, pero se pierde al cambiar de teléfono | Descartado por la persona usuaria: «si lo vamos a hacer, mejor de una vez asumir el costo». |
| **Tono preferido en la cuenta** | Tabla, migración, endpoints y envío pendiente al reconectar | **Elegido.** |
| Capo calculado por la app | Más controles y más casos | Descartado por la persona usuaria; queda como nota libre. |

## Diseño

### 1. Descarga manual por servicio

- `HomePage` deja de llamar a `saveUpcoming` al montar y se quita el botón «actualizar copia».
- `ServicePage` muestra el botón **«Disponible sin conexión»**. Al tocarlo descarga **ese** servicio: setlist, participaciones, predicación (si aplica) y la letra de cada canto. Ya no pide versiones transpuestas al servidor, porque el teléfono transpone.
- Estado visible: «Guardado · hoy 18:40» (de `dataUpdatedAt` del setlist), «Descargando…» o «No se pudo descargar todo». Con un servicio ya guardado, el botón pasa a ser «Actualizar copia».
- Sigue usando la caché persistida actual (`persistCache` / `restoreCache`). Lo esencial (`church`, `my-churches`, `agenda`) nunca se recorta.

### 2. Biblioteca sin conexión

- **API:** `GET /api/songs/library`, con sesión y el mismo `libraryAccess(...).read`; `Cache-Control: no-store`. Responde `[{ id, title, author, lyrics: { key, order, sections } | null }]`, con las secciones con `type`, `typeName`, `label`, `text`, `chordPro` y `ref`, igual que la lectura individual. Aplica las mismas reglas de visibilidad que `readLyrics` (lo que una persona no puede leer de un canto, tampoco lo descarga). Se arma con **una** consulta (`findMany` con `include`), no una por canto. Las funciones de Vercel limitan la respuesta a unos 4.5 MB; 500 cantos rondan 1.5 MB, así que se responde completo. Si algún día se acerca al límite, se pagina (decisión del diseño). Sin permiso, `403`; ante fallo, `503` con el log seguro de siempre.
- **Web:** «Descargar biblioteca» en Canciones. Guarda la respuesta en Cache Storage (`caches.open`) bajo una clave de la cuenta y muestra «Biblioteca guardada · fecha · N cantos». `forgetCache` la borra.
- Sin Cache Storage (contexto no seguro o navegador antiguo), el botón explica que este navegador no puede guardarla.
- Quien no tiene permiso de leer letras no ve el botón. En el modo en vivo, «Agregar canto» le explica que necesita ese permiso.

### 3. Cantos personales

- En el modo en vivo, junto a «Cambiar mi orden», hay un botón **«Agregar canto»** que abre una búsqueda en la biblioteca: la descargada sin red, la de `/api/songs` con red.
- El canto se guarda en el dispositivo por servicio, junto a «mi orden» (`my-order.ts`), y aparece al final de tu orden con la marca «Agregado por ti». Se puede mover y quitar.
- Si el setlist oficial ya incluye ese canto, la copia personal se oculta para que no aparezca dos veces.
- Su letra sale de la biblioteca descargada, o con red de `GET /api/songs/:id/lyrics`.

### 4. Tono preferido y nota

- **Datos:** tabla `SongPreference` con `userId` (FK a `User`, `onDelete: Cascade`), `songId` (FK a `Song`, `onDelete: Cascade`), `key String?`, `note String?` (máx. 200 caracteres), `updatedAt` y `@@unique([userId, songId])`. Una fila sin `key` ni `note` se borra.
- **API:**
  - `GET /api/me/song-preferences` devuelve todas las preferencias de la cuenta en una petición: `[{ songId, key, note, updatedAt }]`.
  - `PUT /api/me/song-preferences/:songId` recibe `{ key: string|null, note: string|null }` y valida que `key` sea una tonalidad válida (`parseKey`). Que sea del mismo modo que el tono base se resuelve al mostrarla, porque el tono base puede cambiar después. Responde `200` con la fila, o `204` si quedó vacía y se borró. Un canto inexistente da `404`.
  - Ambas rutas son solo de la cuenta que llama: no reciben `userId` y no hay forma de leer las de otra persona.
- **Web:**
  - Las preferencias se piden junto con la descarga del servicio y la de la biblioteca, y quedan en la caché persistida.
  - Si cambias tu tono sin red, se aplica al momento y se guarda como pendiente en el dispositivo. Al volver la red se envía (gana el último cambio). Si el servidor lo rechaza, se descarta el pendiente y se avisa.
- **Lo que ves en cada canto** (modo en vivo y letra):

  ```
  Cántico nuevo
  Tono base Do · Servicio Si♭ · Tu tono La   [−] [+]  Restablecer
  Nota: capo 1                                  (editar)
  ```

  - Orden de prioridad: **tu tono** → tono del servicio → tono base.
  - «Servicio» solo aparece si ese día se canta en otro tono.
  - Si tu tono guardado es de otro modo que el tono base actual (alguien cambió el canto de mayor a menor), no se aplica y se explica por qué.
  - Un canto sin tono base no permite fijar tono; sí admite nota.

### 5. Transposición en el teléfono

- Se pasa a la web la lógica de `apps/api/src/chord-rules.ts` necesaria para transponer: `transposeChord`, `parseKey`, `keySpelling` y `transposeKeyName`, con el mismo resultado que el servidor.
- `useShownLyrics` transpone en el teléfono cuando hay tono preferido o de servicio y deja de depender de la red para eso. La prueba de paridad compara, para un conjunto de cantos y tonos, la salida del cliente con la del servidor.

## Lo que decidió la persona usuaria

- Descarga **manual**, visible por servicio, sin descargas automáticas.
- Cantos agregados sin red: **solo en el dispositivo** de cada quien; se comunican de palabra.
- Tono preferido por canto, **guardado en la cuenta**, con **tono base** y **tono preferido** a la vista.
- **Sin cálculo de capo**; nota personal opcional.

## Decisiones del diseño (corregibles)

- La biblioteca se guarda en Cache Storage, no en `localStorage`, por tamaño.
- Si tu tono es fijo y el servicio cambia de tono, sigues viendo tu tono, con el del servicio al lado para que ajustes el capo.
- La copia personal de un canto se oculta si el oficial ya lo trae.
- Con conflicto entre dispositivos sin red, gana el último cambio.
- Ya no se piden versiones transpuestas al servidor al descargar un servicio.

## Para quien construye

- La migración de `SongPreference` va en `apps/api/prisma/migrations`, siguiendo el formato existente. Requiere revisión porque toca la base de producción.
- La lógica de transposición se duplica entre la API y la web (hoy no hay paquete compartido en `packages/`). La prueba de paridad protege contra divergencias. Crear un paquete compartido queda fuera de este alcance.
- Hay que actualizar `docs/producto.md`, `docs/acordes.md` y la sección de sin conexión de la documentación que corresponda.
