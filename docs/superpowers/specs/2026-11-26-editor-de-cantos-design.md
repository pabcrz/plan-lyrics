# Editor de cantos: pegar texto plano, ordenar y ver

Diseño. Estado: pendiente de aprobación. Base: `develop`.

## Intención

Hoy las listas se preparan en La Cuerda, donde no se pueden corregir letras, acordes ni estructura. Se quiere preparar, corregir y ensayar cada canto dentro de Plan & Lyrics, sin aprender ChordPro, para que músicos, voces y proyección sigan la misma estructura.

## Objetivos

1. Pegar texto plano (con o sin acordes encima de la letra) y obtener un canto con secciones.
2. Escribir cada sección una sola vez y armar el orden del canto con sus etiquetas.
3. Duplicar una sección para cambiar un acorde o la letra sin tocar la original.
4. Ver el canto en versión comprimida o extendida, con o sin acordes.
5. Aceptar acordes poco comunes.
6. Cambiar el orden de un canto solo para un servicio, sin afectar la biblioteca.
7. Tocar un servicio completo desplazándose de corrido, sin entrar y salir de cada canto.

## Editor

- **Pegar canto completo.** Convierte el texto y muestra el resultado antes de guardar, para corregirlo.
- **Una tarjeta por sección,** editada como texto plano de ancho fijo: línea de acordes arriba y línea de letra abajo. Los acordes se mueven con espacios; no se colocan uno por uno. ChordPro queda como formato interno.
- Se puede guardar solo la letra y agregar los acordes después.
- Se aceptan líneas de solo acordes (intros e instrumentales). Hoy no se puede.
- Acciones por sección: renombrar, duplicar (la copia es independiente, por ejemplo «Coro 2») y quitar. Quitar una sección la saca también del orden, con «Deshacer».
- Esta edición sustituye las dos pantallas actuales (letra y acordes) por una.

## Conversión del texto pegado

- Encabezado reconocido: Intro, Estrofa, Verso, Precoro, Coro, Puente, Instrumental, Final, con número opcional, seguido de «.» o «:» y con «(xN)» opcional.
- Sin encabezados, separa por líneas en blanco y propone «Estrofa 1», «Estrofa 2».
- Es línea de acordes cuando todos sus elementos son acordes o símbolos de compás (`|`, `-`, `:`). Los acordes se asocian a la columna de la letra de abajo.
- Si una línea parece de acordes pero tiene alguno no reconocido, se marca para aceptarlo o corregirlo; nunca se adivina.
- Bloques idénticos se guardan una vez y se repiten en el orden. Mismo nombre con cualquier diferencia crea «Coro 2».
- «(xN)» se convierte en N veces en el orden.
- Las tabulaciones se convierten en espacios. Se ignora el recuadro de encabezado y pie del TXT de La Cuerda cuando se reconoce; lo demás queda visible para borrarlo.

## Orden del canto

- Lista de etiquetas que se agregan tocando; cada entrada lleva número de veces (1 a 8) y se puede mover o quitar.
- Editar una sección cambia todas sus apariciones.

## Orden para un servicio

- Desde una canción del setlist se puede cambiar su orden: quitar, repetir y mover secciones. Por ejemplo, cantar solo Coro, Puente y Estrofa 2.
- El cambio se guarda en esa entrada del setlist. No modifica la biblioteca, otros servicios ni otras iglesias, y no lleva historial.
- Solo cambia el orden y las veces. La letra y los acordes se editan en la biblioteca.
- Lo hace quien puede editar el setlist del servicio.
- «Volver al orden original» quita el cambio.
- La entrada avisa que tiene un orden propio. Todo lo que muestra ese servicio (visor y enlaces compartidos) lo sigue.
- Si después se quita de la biblioteca una sección usada en ese orden, desaparece de él; el resto se conserva.
- Para unir dos cantos se ponen seguidos en el setlist, cada uno con su orden.

## Modo en vivo

- Se abre desde el setlist de un servicio. Muestra todos sus cantos seguidos en una sola pantalla, en el orden de la lista, para recorrerla de arriba abajo.
- Cada canto aparece con su título, su tonalidad en ese servicio (con los acordes transpuestos como hoy en el visor) y su orden: el propio del servicio si existe; si no, el de la biblioteca.
- Respeta «Ver acordes» y la versión comprimida o extendida.
- Los momentos sin canto (por ejemplo, «Ofrenda») aparecen como separadores. Un canto sin letra muestra su título y lo indica.
- Para cambiar el orden oficial, quien puede editar regresa al setlist; al volver, el modo en vivo ya lo refleja y conserva el canto en el que ibas.
- Los cambios que haga otra persona aparecen al volver a la pantalla o a la app; no hay actualización en tiempo real.
- La pantalla no se apaga mientras el modo en vivo está abierto, si el dispositivo lo permite.
- Lo usa cualquier persona que hoy puede ver el setlist del servicio.

### Mi orden (con o sin conexión)

- Desde el modo en vivo, cualquier persona puede mover los cantos solo para sí.
- Se guarda únicamente en su dispositivo. Nunca se envía al servidor ni cambia el orden oficial ni el de otras personas, también al recuperar la conexión.
- Mientras exista, el modo en vivo muestra «Tu orden» y la acción «Volver al orden del servicio».
- Si después cambia el orden oficial, se conserva el propio y se avisa «El orden del servicio cambió», con la opción de usarlo. Un canto agregado aparece al final; uno quitado desaparece.
- Se borra al cerrar sesión.
- Sin conexión funciona sobre lo que la aplicación guarda en el dispositivo para lectura (la precarga de la PR #98 se va a reducir a 2 o 3 servicios como máximo; falta decidir si será manual o automática, y el modo en vivo no asume más). El orden propio de cada canto, definido para el servicio, viaja con esa copia.
- Dependencia: el diseño de biblioteca sin conexión (en revisión, rama `feat/biblioteca-sin-conexion`) mueve las letras a una biblioteca completa en el dispositivo. Si se aprueba, el modo en vivo lee las letras de ahí y los setlists de la caché sin conexión.
- Pruebas: reordenar sin conexión, conservarlo tras recargar y avisar cuando cambia el orden oficial.

## Nuevo arreglo permanente

«Duplicar como arreglo nuevo» crea otro canto en la biblioteca, con una copia de sus secciones y su orden. Pide un título o autor distinto. Los dos cantos quedan independientes.

## Vistas

- **Comprimida:** cada entrada del orden una vez, con «×N» y su texto.
- **Extendida:** cada repetición escrita completa. Ejemplo: Coro, Coro, Estrofa, Coro, Coro, Puente, Puente, Coro, Coro.
- Entradas seguidas de la misma sección se juntan en la comprimida («Coro ×2»).
- **Ver acordes:** interruptor por persona. Arranca apagado si sus únicos roles musicales en la iglesia activa se llaman «Voces»; en otro caso, encendido.
- Ambas preferencias se recuerdan en el dispositivo.
- La vista de congregantes nunca muestra acordes y sigue el orden en forma comprimida.

## Acordes poco comunes

- La lista integrada se amplía (`2`, `sus`, entre otros).
- Un acorde con nota válida y sufijo desconocido muestra «Aceptar como acorde». El sufijo se guarda para toda la biblioteca. Al transponer cambian la nota y el bajo; el sufijo se conserva.
- Puede aceptarlo quien puede editar letras.

## Datos

- Las secciones guardadas pasan a ser únicas. El orden se guarda aparte en la letra, como lista de (sección, veces).
- Migración aditiva: una letra existente sin orden se lee como cada sección una vez, con su «se canta» actual.
- El orden propio de un servicio se guarda en la entrada del setlist (opcional; sin él se usa el de la biblioteca).
- Los sufijos aceptados se guardan en una tabla nueva.
- Todo lo que lee la letra (visor, enlaces compartidos) sigue el orden.
- Se conserva el control de versión al guardar.

## Enfoques considerados

- **A. Un solo cuadro de texto** para todo el canto: rápido en computadora, pesado en teléfono y exige un formato.
- **B. Tarjetas actuales con orden y duplicar:** poco cambio, pero conserva los acordes uno por uno.
- **C. Tarjetas con texto plano (elegido):** pegado completo, edición como texto y orden por etiquetas.

## No alcance

- Notación latina (Do, Re, Mi).
- Variantes de letra o acordes por iglesia o por servicio: la biblioteca es compartida, así que una corrección se ve en todas las iglesias. Solo el orden puede ser propio de un servicio.
- Traer cantos desde una dirección de internet.
- Editar letras, acordes o el orden oficial sin conexión; sincronizar cambios hechos sin conexión.
- Historial de versiones.

## Entregas

1. Pegar y convertir, edición en texto plano y acordes poco comunes.
2. Orden del canto, duplicar secciones y vistas.
3. Orden para un servicio, «Duplicar como arreglo nuevo» y modo en vivo.
4. Importación inicial de los `.cho`, como comando local (uso de 3 a 5 veces), reutilizando la conversión. Su diseño se escribe después de la entrega 2.

Los archivos de letras nunca se agregan al repositorio.

## Pruebas

Pruebas unitarias del convertidor con textos inventados (acordes, encabezados, repeticiones, bloques duplicados, solo letra, solo acordes), del API (orden, migración de lectura, sufijos) y de las pantallas.
