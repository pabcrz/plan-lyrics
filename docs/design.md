# Diseño visual — Plan & Lyrics

**Estado: propuesta v0, en construcción.** Esta guía registra las decisiones visuales que se van tomando a partir de los mockups HTML. No añade requisitos: el alcance sigue en el [producto](producto.md) y la secuencia de trabajo en la [propuesta de diseño](propuestas/diseno.md). Los valores no son tokens oficiales hasta que se aprueben.

## Referencias visuales

Mockups HTML autocontenidos, sin build, con datos ficticios. Se abren directamente en el navegador; los enlaces entre pantallas son relativos, así que las carpetas deben mantenerse juntas.

| Capa | Archivo | Contenido |
| --- | --- | --- |
| Fundamentos | [fundamentos/index.html](design/fundamentos/index.html) | Color, tipografía, espaciado, forma, estados y temas. |
| Componentes | [componentes/index.html](design/componentes/index.html) | Componentes móviles comunes, construidos solo con los fundamentos. |
| Pantalla | [pantallas/calendario.html](design/pantallas/calendario.html) | Calendario multimes y detalle del servicio. |
| Pantalla | [pantallas/lote-mensual.html](design/pantallas/lote-mensual.html) | Creación mensual en lote: período, directores, revisión y resultado. |
| Pantalla | [pantallas/servicio-nuevo.html](design/pantallas/servicio-nuevo.html) | Servicio individual: fecha, título, hora, estado, dirección y participaciones. |
| Pantalla | [pantallas/ajustes-iglesia.html](design/pantallas/ajustes-iglesia.html) | Ajustes de la iglesia: nombre, días de servicio, horas habituales y domingo con dos servicios. |
| Pantalla | [pantallas/personas.html](design/pantallas/personas.html) | Directorio de personas: lista con búsqueda y filtro por rol, ficha y alta. |
| Pantalla | [pantallas/participaciones.html](design/pantallas/participaciones.html) | Participaciones: roles, habituales y rotación por día o entre todos. |
| Pantalla | [pantallas/setlist.html](design/pantallas/setlist.html) | Setlist del servicio: canciones y momentos ordenados, tonalidad y enlace de referencia. |
| Pantalla | [pantallas/compartir.html](design/pantallas/compartir.html) | Compartir: enlaces del ministerio (crear, revocar, reactivar), setlist en imagen, lista mensual de dirección y PDF de predicaciones. |
| Pantalla | [pantallas/letras.html](design/pantallas/letras.html) | Letra de una canción: vista por secciones para cualquier integrante y edición (tipo, etiqueta, repeticiones, texto, orden, publicable) para editores de biblioteca, con confirmación al guardar una letra publicada y aviso de conflicto de versión. |
| Pantalla | [pantallas/inicio.html](design/pantallas/inicio.html) | Inicio: el siguiente servicio en una tarjeta destacada (titulada «Hoy», «Este domingo»…) y los demás en una sola lista, cada uno con dirección, hora y setlist; el calendario del mes va debajo (plegable en móvil, fijo a la derecha en escritorio); tocar un servicio o un día con servicio abre la pantalla del servicio; «Ver anteriores» muestra los servicios de este mes que ya pasaron. En móvil, una barra de meses bajo el título (‹ mes ›, y «Hoy») cambia de mes sin bajar al calendario; en «Todas», «Ver el resto del mes» al final de la lista. En Inicio las invitaciones salen de una en una, debajo del servicio destacado y en este orden: activar avisos, la guía y el color por iglesia; al cerrar o aceptar una aparece la siguiente. «Activar avisos» es una invitación que desaparece al activarlos: la campanita junto a «Apariencia» (barra superior en móvil, pie de la barra lateral en escritorio) abre «Avisos» para desactivarlos. Sin sección «Calendario» aparte. Menú igual para todos los roles: Inicio, Canciones, Personas y «Más» (solo si hay algo dentro) en móvil; barra lateral con «Nuevo servicio» en escritorio (≥1024 px), presente en todas las pantallas, también en las secundarias (Ajustes, Compartir, Participaciones, formularios…), donde marca la sección a la que pertenecen. La acción principal vive en el encabezado, no en la barra. |
| Pantalla | [pantallas/servicio.html](design/pantallas/servicio.html) | Servicio: estado, título, fecha, hora y dirección, con el setlist (canciones y momentos), las participaciones y la predicación en una sola pantalla; quien edita puede agregar, reordenar y cambiar. Sustituye al detalle en hoja y a la pantalla de setlist. |
| Pantalla | [pantallas/canciones.html](design/pantallas/canciones.html) | Biblioteca de canciones: lista con búsqueda por título o autor para cualquier integrante (cada fila muestra arriba el título y el tono base, si la letra lo tiene, en una columna fija a la derecha; abajo el autor y, con un reloj, el tiempo desde el último uso («7 días», «ayer» o «Sin usar»; al ordenar por uso, «7 días, 3 veces»), que los lectores de pantalla oyen completo («Usada hace 7 días»); la búsqueda sigue escrita al regresar de una canción y otro «atrás» la limpia) y alta de canción (título y autor) para editores de biblioteca; abrir una canción lleva a su letra. Cuarta pestaña «Canciones» en la barra inferior. En escritorio (≥1024 px) la biblioteca se divide (la navegación es la barra lateral de todas las secciones): lista con búsqueda a la izquierda y panel de la canción a la derecha: nueva, o edición con título, autor (opcional), BPM y el editor de la letra con un solo «Guardar», y eliminar. En el teléfono, Letra → Editar canción (título, autor, BPM, tonalidad base y la letra para leer, con una sola acción abajo) → Editar letra y acordes; atrás baja un nivel cada vez. |
| Pantalla | [pantallas/acordes.html](design/pantallas/acordes.html) | Acordes: letra con acordes sobre cada sílaba en el tono del servicio o el base, transposición solo en pantalla, edición de acordes y de la tonalidad base, y selector de tono del setlist limitado al modo de la canción. |

El recorrido de wireframes previo vive en [`design/programacion-mensual`](../design/programacion-mensual/mapa-y-recorrido.md); la alternativa 04 fue la referencia que originó estas pantallas.

## Principios

- **Móvil primero.** Se diseña a 390 px; escritorio se deriva después.
- **Limpio, con personalidad propia.** Base serena (azul) con un acento musical; el motivo recurrente es el pentagrama.
- **Navegación inferior** con barra de pestañas en móvil.
- **El estado nunca depende solo del color.** Cada estado combina forma, texto o ícono.

## Fundamentos

### Color

Un único par `--h` (tono) y `--c` (intensidad) gobierna el acento y el tinte de los neutros, en OKLCH. Cambiar de tema equivale a cambiar esos dos números.

| Tema | `--h` | `--c` | Situación |
| --- | --- | --- | --- |
| Azul | 235 | 0.11 | Predeterminado. |
| Salvia | 178 | 0.085 | Opcional (fue el predeterminado). |
| Índigo | 272 | 0.15 | Opcional. |
| Ocre | 62 | 0.105 | Opcional. |
| Granate | 15 | 0.13 | Opcional. |
| Morado | 310 | 0.14 | Opcional. |
| Rosa | 350 | 0.15 | Opcional. |
| Terracota | 38 | 0.13 | Opcional. |
| Bosque | 145 | 0.10 | Opcional. |
| Turquesa | 205 | 0.10 | Opcional. |
| Grafito | 260 | 0.025 | Opcional. |

En todos, el contraste de botones, texto de acento y etiquetas supera 4.5:1 en modo claro y oscuro.

Tokens semánticos: `--bg`, `--surface`, `--surface-2`, `--line`, `--line-strong`, `--text`, `--text-2`, `--text-3`, `--accent`, `--on-accent`, `--accent-soft`, `--focus`. Modo claro y oscuro por `data-mode`.

En modo claro todo es blanco: las tarjetas, buscadores y filtros se dibujan con un borde del color del tema, que también va en etiquetas y acciones; la barra de navegación es del mismo blanco que el fondo. El modo oscuro tiñe fondo y superficies.

### Tipografía

| Uso | Familia |
| --- | --- |
| Títulos y texto de interfaz | Figtree |
| Letra y acordes de las canciones | Source Sans 3 |
| Editor de canciones y direcciones | Spline Sans Mono |
| Titulares de la portada pública, Inicio, el servicio, Canciones, la letra, el modo en vivo, Personas, las pantallas de «Más» y las páginas públicas | Baloo 2 |

Baloo 2 se usa solo en titulares, fechas destacadas y tonos. En «Apariencia» cada persona elige la tipografía: «Amigable» (Baloo 2 y Figtree, la predeterminada), «Clásica» (Lora y Source Sans 3) o «Legible» (Atkinson Hyperlegible Next); las letras de los cantos no cambian. Las tarjetas llevan las cuatro esquinas iguales. Los mockups de `docs/design/` conservan la tipografía anterior (Bricolage Grotesque) como referencia histórica.

Pendiente: autoalojar las fuentes en lugar de cargarlas desde Google Fonts.

### Espaciado, forma y táctil

- Espaciado en base 4: 4, 8, 12, 16, 24, 32, 48, 72 px.
- Radios: 6, 10, 16 px y circular.
- Objetivo táctil: 44 px (48 px en acciones principales).
- Movimiento: 140 ms (rápido) y 240 ms (base), con salida suave.

### Estados del servicio

| Estado | Marca | Nota |
| --- | --- | --- |
| Borrador | Punto vacío, borde punteado | Aún no visible para el equipo. |
| Publicado | Punto lleno | |
| Completado | Marca de verificación | |
| Cancelado | Cruz y texto tachado | |

## Componentes

Inventario común: botones con jerarquía (principal, secundaria, discreta, destructiva), campos con etiqueta, ayuda y error, filas por fecha, selector de personas, avisos, hojas inferiores y barra de pestañas. El detalle y los estados de cada uno están en [componentes/index.html](design/componentes/index.html). Una pantalla no crea componentes nuevos solo para cambiar su apariencia. El botón «atrás» del teléfono cierra la hoja abierta (la de arriba si hay varias) sin salir de la pantalla, en los navegadores con `CloseWatcher` (Chrome y los basados en él).

## Pantallas

### Calendario y detalle del servicio

Cuadrícula mensual con marca por estado, agenda del mes y detalle del servicio con participaciones. Navegación entre meses desde el calendario y, en móvil, desde una barra bajo el título. Los servicios creados en lote llegan como borrador, con el mes y la fecha seleccionados y un aviso.

### Creación mensual en lote

Cuatro vistas: período, directores, revisión y resultado. Aplica las reglas de [Creación mensual en lote](producto.md): uno a tres días de la semana, directores asignados en orden cronológico y lote parcial permitido. El selector de días es el mismo de Ajustes (Dom a Sáb). Al terminar, enlaza con el calendario.

### Servicio individual

Formulario de una sola vista, sin selector de iglesia: el servicio pertenece a la iglesia activa.

- **Fecha:** las próximas fechas habituales como opciones, con la hora habitual debajo, más «Otra fecha» para un servicio especial. Una fecha que ya alcanzó su máximo de servicios se muestra tachada, con borde punteado y la etiqueta «Ocupado» o «Completo», y no se puede elegir. «Otra fecha» abre el mismo calendario mensual del inicio en lugar del campo de fecha del sistema: los días pasados, sin culto o completos no se pueden elegir. Editar un servicio usa las mismas opciones, con su fecha actual primero.
- **Fechas y horas:** la app no usa los selectores del sistema. Una fecha (incluidos los rangos «Desde» y «Hasta» de enlaces y documentos) se elige en el calendario mensual; una hora, en la rueda.
- **Domingo con dos servicios:** si la iglesia lo habilita, aparece un selector Mañana / Tarde con la hora de cada uno; la franja ya creada queda deshabilitada. Ningún otro día admite dos servicios.
- **Título y hora:** llegan precargados desde la configuración de la iglesia (días habituales y su hora) y se pueden editar. Un día no habitual se trata como servicio especial: sin hora precargada.
- **Selector de hora:** un campo que abre una hoja inferior con una rueda deslizable de tres columnas (hora, minutos cada 15 y a.m./p.m.) en lugar del reloj nativo del dispositivo. Incluye «Listo» y «Sin hora fija». En un domingo con dos servicios, la rueda se limita a la franja: a.m. para la mañana y p.m. para la tarde.
- **Estado:** borrador o publicado al crear; completado y cancelado se cambian después.
- **Dirección:** obligatoria. Usa el mismo selector de personas del lote; sin director no se crea el servicio y el error aparece junto al campo.
- **Participaciones:** vista previa de las habituales y los turnos que se cargarán según el día.

Al crear, enlaza con el calendario igual que el lote.

### Ajustes de la iglesia

Primera sección de configuración general. Lo definido aquí alimenta los formularios de servicio.

- **Nombre** de la iglesia activa.
- **Días de servicio:** siete botones (Dom a Sáb) de selección múltiple, de contorno: el elegido lleva borde de acento y relleno suave, el mismo tono que aparece al pasar el cursor. Cada día elegido muestra una tarjeta con el título habitual y la hora de inicio.
- **Hora:** el mismo selector de rueda del servicio individual, cada 15 minutos.
- **Dos servicios los domingos:** interruptor dentro de la tarjeta del domingo. Activado, el domingo tiene franja de mañana (hasta antes de las 12:00 p.m.) y de tarde (desde las 12:00 p.m.), cada una con su título y hora. Solo el domingo ofrece esta opción.
- **Guardar:** el botón se habilita al cambiar algo; «Descartar cambios» vuelve a lo guardado. Se exige un nombre, al menos un día y un título en cada servicio.
- **Supuesto de diseño:** guardar no modifica los servicios ya creados; solo cambia lo que se precarga a partir de ahora.

### Directorio de personas

Destino de la pestaña «Personas». Tres vistas: lista, ficha y alta. Aplica las reglas de [Personas y dirección del servicio](producto.md).

- **Lista:** orden alfabético y búsqueda por nombre sin distinguir acentos; cada fila muestra la etiqueta «Con cuenta» cuando la persona está vinculada. Sin resultados, ofrece agregar el nombre buscado. El filtro por rol (Todas, Batería, Guitarra, Piano, Voces) y los roles de cada fila dependen de las participaciones y aún no existen.
- **Ficha:** nombre y teléfono editables por editores y administradores (un integrante solo ve el nombre de los demás, y su propio teléfono); guardar y descartar aparecen solo al cambiar algo. Un aviso recuerda que esa información es general; si la persona participa en otra iglesia, lo dice sin nombrarla y aclara que sus roles y turnos no se comparten.
- **En esta iglesia:** habitual, rotación y próxima participación, en solo lectura, cuando existan las participaciones; mientras tanto la sección es un texto simple. Se editarán en la configuración de participaciones, no aquí.
- **Cuenta de acceso:** solo muestra el estado. Vincular o desvincular se indica como tarea del superadministrador o del gestor de cuentas.
- **Alta:** nombre completo obligatorio y teléfono opcional, sin pedir cuenta. Si ya existe (mismo correo, o mismo nombre sin distinguir mayúsculas ni acentos cuando falta algún correo), no se crea otra persona: si está en la iglesia, un aviso enlaza con su ficha; si está en otra, el aviso ofrece «Agregar a» esta iglesia o escribir un correo distinto para distinguirla. No hay casilla para crearla de todos modos.
- **Días en que puede ir:** en la ficha de la persona, quien edita marca los días de servicio de la iglesia en que se la propone al armar los servicios (todos marcados es «cualquier día»; no se puede dejar ninguno). Solo aparece si la iglesia tiene dos o más días de servicio. Asignarla a mano a otro día siempre se puede.
- **Quitar de la iglesia:** solo el administrador, con hoja de confirmación. No borra a la persona del sistema ni de servicios pasados. Sus participaciones en servicios de hoy en adelante quedan «Pendiente» para reasignar (la hoja avisa cuántos servicios) y deja sin director o sin predicador los servicios próximos que dirigía o predicaba. No hay «Deshacer» todavía.
- **Dirección en el servicio individual:** el selector usa este directorio (búsqueda sin acentos). Escribir un nombre nuevo ofrece «Agregar como persona nueva» con la misma regla del nombre completo; si ya existe, ofrece usar a esa persona. Siempre queda guardada en el directorio: elegir «solo para este servicio» aún no existe.
- **Supuestos de diseño** (no están en producto): el teléfono como único dato personal además del nombre; quitar a una persona de la iglesia la oculta del directorio y del selector sin borrarla (marca de baja en su vínculo con la iglesia).

### Participaciones

Configuración por iglesia de los roles musicales y su equipo. Dos vistas: lista de roles y detalle de un rol.

- **Roles:** en orden alfabético (Batería, Guitarra, Piano, Voces), cada uno con su resumen. «Agregar rol» pide un nombre y rechaza duplicados.
- **Equipo:** lo que se carga en cada servicio nuevo. Con una sola persona, siempre entra.
- **Van todos / Se turnan:** con dos o más personas, un control de dos opciones. «Se turnan» asigna una por servicio, en orden alfabético.
- **Próximos servicios:** vista previa de quién quedaría asignado. Aclara que no cambia los servicios ya creados.

### Setlist del servicio

Vive en el detalle del servicio, con el servicio como contexto.

- **Lista:** canciones sueltas y momentos en el orden en que ocurren. Los cantos llevan número corrido en todo el setlist; los momentos no llevan número y se distinguen con fondo tenue e ícono, no solo por color. Cada canción muestra arriba el título y la tonalidad (la del servicio o, si no tiene, la base de la biblioteca), y abajo el autor y su BPM si la biblioteca lo tiene (si no, nada); así todas las filas tienen la misma forma aunque el título sea largo. Las asas aparecen solo para quien edita, con más de una entrada y tras pulsar «Editar» junto a «Setlist», que se vuelve «Listo» para ocultarlas; así un dedo que se desplaza por la lista no mueve nada sin querer. «Editar» solo agrega las asas (y «Agregar canto» dentro de cada momento): la lista se ve igual que al leer, sin enlaces en las filas, y «Escuchar» sigue a la mano. Con ellas a la vista, se reordena arrastrando el asa de cada fila (la fila sigue al dedo, las demás se apartan y la lista se desplaza sola cerca de los bordes); con teclado, las flechas arriba y abajo sobre el asa, con aviso de la nueva posición. Con «Editar» abierto, tocar una fila abre su edición; sin él, abre la canción. Resumen de canciones y momentos arriba.
- **En lectura:** filas compactas separadas por una línea, sin tarjeta por canto ni enlaces en la fila; un momento reúne sus cantos sobre fondo tenue. Arriba, «Modo en vivo» y «Escuchar».
- **Momentos con cantos:** se ven igual al leer y al editar. Cada momento es un título con sus cantos debajo, sobre fondo tenue. «Agregar canto o momento» va al final del setlist. El encabezado dice el nombre y cuántos lleva: «Ofrenda · 2 cantos», «Oración · 1 canto» o «Anuncios · Sin cantos». Quien edita tiene dentro del bloque «Agregar canto», que abre la misma búsqueda y alta de la biblioteca y deja el canto al final del bloque. Al arrastrar, un momento se lleva todo su bloque y un canto solo se mueve dentro de su nivel (dentro de su momento o entre los elementos sueltos); con teclado, las flechas siguen la misma regla. Arrastrar nunca cambia a qué momento pertenece un canto.
- **Agregar:** hoja con dos pestañas. *Canción* busca en la biblioteca compartida y marca «Ya está» las ya incluidas; *Momento* ofrece Ofrenda y uno libre; la predicación es una sección propia del servicio, no un momento.
- **Editar canción:** arriba, el autor, los logos de sus enlaces, «Ver letra» y «Editar canción» (solo quien edita la biblioteca). Debajo, «Solo en este servicio» reúne en una lista Tono, Orden, Momento y Enlace, cada uno con su valor actual; al tocar una fila se abren ahí mismo sus opciones, una a la vez. El tono muestra las doce notas, mayor o menor; el enlace se valida como YouTube, YouTube Music o Spotify y, si está vacío, se ofrecen los de la canción. Si al guardar el enlace no es válido, su fila se abre con el error. «Listo» es el único botón con relleno; «Quitar del setlist» va como texto.
- **Logos de los enlaces:** en la letra y en la edición de una canción, cada enlace de referencia es el logo de su sitio, con 44 px de área de toque y nombre accesible («Escuchar en Spotify»). En la letra van junto al estado de publicación. Si no caben, bajan de línea.
- **Momento de una canción:** en la edición de una canción, la fila «Momento» (Ninguno o cada momento del setlist) la mete al final de un bloque o la saca; al salir queda suelta justo después del bloque. Solo aparece si el setlist tiene momentos.
- **Quitar:** desde la edición, con «Deshacer», que repone todo como estaba: un canto vuelve a su lugar exacto (dentro de su momento, si tenía) y un momento vuelve con sus cantos dentro. Al quitar un momento con cantos, la hoja avisa que sus cantos quedan en el setlist, sueltos y en el mismo lugar.
- **Las demás vistas:** el enlace público (en todas sus versiones), el modo en vivo y el setlist en imagen muestran el mismo bloque: el momento encabeza sus cantos con «Ofrenda · 2 cantos», los cantos siguen con número corrido y los momentos sin número. En el enlace público, el bloque conserva la fila de siempre (tono de ancho fijo con fondo de acento y una línea entre cantos) dentro de un recuadro. Un momento sin cantos se muestra solo con su nombre; en la imagen no aparece.
- **Aviso fijo:** tonos, BPM y notas son internos y no aparecen en la vista pública.
- **Supuesto de diseño:** una canción no se repite en el mismo setlist; un momento sí.

### Modo en vivo

- **Un canto por pantalla:** solo se ve el canto actual, siempre desde arriba; su título, con el tono al lado, está en la barra de arriba. Subir y bajar es para leer; para cambiar de canto están las flechas o deslizar el dedo a los lados.
- **El setlist, a un toque:** el título de la barra abre «Ir a un canto», con los momentos, «Cambiar mi orden» y «Agregar canto».
- **Barra fija arriba:** volver al setlist, el título del canto con su tono y «Ajustes». Ocupa el lugar del nombre del servicio y no se mueve, con o sin controles.
- **Barra fija abajo:** canto anterior, siguiente y «Canto 2 de 5 · Ver lista» (abre el setlist).
- **Modo lectura:** un toque sobre la letra oculta la barra de abajo; la de arriba se queda igual. Otro toque, Escape o el botón de «Ajustes» lo alternan. Un toque sobre un botón o un enlace, o al seleccionar texto, no lo activa. Si se quita el último canto en este modo, los controles vuelven.
- **Ajustes a la mano:** el botón «Ajustes» de la barra de arriba despliega un panel sobre la letra: primero tu tono del canto abierto (solo con los acordes encendidos), después acordes, letra extendida y tamaño de la letra, y al final tu nota, que está siempre. Se cierra tocando fuera.
- **Capo:** si tu tono es distinto al del servicio (o al base), bajo el título dice en cuál debe sonar y en qué traste va el capo: «Suena en C · Capo 3». Más allá del séptimo traste solo dice el tono.
- **Mi orden:** se cambia arrastrando cada fila desde su asa; con teclado, con las flechas arriba y abajo.
- **Sin perder el lugar:** al cambiar acordes, versión o tamaño, la sección que se estaba leyendo se queda donde estaba.

### Enlace público como himnario

- **Encabezado:** si el enlace es de un solo servicio, el título es su nombre especial o su fecha; en el de alabanza, precedido de «Alabanza». Con varias fechas, el título es el tipo de enlace y arriba hay un acceso a cada fecha. Guardar una copia y la vigencia del enlace van al final.
- **Índice:** cada servicio lista sus cantos con número, título, autor y momento; el título manda. La línea entera es el botón y lleva una flecha. Un canto sin letra publicada se lista sin flecha y no se abre.
- **Lista de cantos y cancionero:** usan el mismo índice y las mismas páginas. El número de cada canto es su lugar en la lista completa y buscar no lo cambia. «Guardar como PDF» del cancionero imprime todas las letras seguidas.
- **Un canto por página:** siempre empieza arriba. Se pasa con «Anterior» y «Siguiente» (en los enlaces del ministerio, el nombre del canto), botones compactos con flecha, o deslizando el dedo; «Índice» o el botón «atrás» del teléfono regresan a la lista.
- **Para cantar:** letra en Lora, sangrada y con el mismo peso en todas las partes. A la izquierda van el número del verso o el nombre de la parte («Coro», «Puente»), del mismo tamaño. Las repeticiones se dibujan «// … //» («///» si son tres); la letra guardada no cambia, y si ya trae las marcas no se duplican.

### Tamaño de la letra

«A−» y «A+» agrandan letra y acordes en cinco pasos. Está en el modo en vivo, la letra de una canción y las páginas públicas (enlace compartido, lista de cantos y cancionero); se recuerda en el dispositivo. Los documentos impresos no cambian.

### Letra de una canción

Se llega desde la edición de una canción del setlist («Ver letra»); aún no hay pantalla de biblioteca. Dos vistas y una hoja. Los datos y permisos están en [letras](letras.md).

- **Ver:** cualquier integrante de una iglesia. Estado «Publicada» o «Sin publicar» (forma y texto, no solo color), secciones en orden con un solo nombre, el tipo (Intro, Verso, Precoro, Coro, Puente, Instrumental, Outro, Final) y su numeración opcional («Verso 1», «Coro 2»), y «×N» si se repite, y el texto con sus saltos de línea. Una canción sin letra muestra un estado vacío. Quien no puede editar no ve botones de edición; lo explica una línea.
- **Editar:** solo editor de biblioteca o superadministrador. Una tarjeta por sección con tipo (selector nativo con el catálogo), «Se canta» (de 1 a 8 veces, con botones), «Número (opcional)» y texto; subir, bajar y quitar por sección (quitar ofrece «Deshacer»), «Agregar sección» (hasta 60) y el interruptor «Publicable» (sin secciones no se puede activar). «Guardar» y «Descartar cambios» se habilitan al cambiar algo. Quien abre la pantalla sin permiso lo lee en un aviso y vuelve a la vista.
- **Confirmar:** al guardar una letra que **ya estaba publicada y sigue publicada**, una hoja avisa de que el cambio se verá de inmediato en los enlaces compartidos y ofrece «Guardar y mantener publicada» o «Seguir editando». Desactivar «Publicable» antes de guardar evita la hoja.
- **Conflicto:** si otra persona guardó antes (409), un aviso lo explica y ofrece «Recargar la letra»; los cambios propios se conservan en pantalla hasta recargar.
- **Tipos de sección** (`/canciones/tipos`, enlace «Tipos de sección» en la biblioteca, solo para quien la edita): lista del catálogo en su orden con las palabras en texto tenue y «En N secciones»; editar y quitar por fila; el orden es fijo (los nuevos al final). Quitar se deshabilita para Verso y Coro y para un tipo en uso, con el motivo; pide confirmación en una hoja. Editar abre una hoja con «Nombre» y «Palabras para reconocerlo»; «Agregar tipo» al final con los mismos campos. Ver [letras](letras.md#pantallas).
- **Supuestos de diseño** (no están en producto): tipo con selector nativo y orden por botones (sin arrastre) para teclado y lectores de pantalla; el título de la canción llega desde el setlist porque la API de letras no lo devuelve.

### Acordes de una canción

Amplía la pantalla de letra; los datos y reglas están en [acordes](acordes.md). Mockup: [acordes.html](design/pantallas/acordes.html).

- **Ver:** cada acorde va sobre la sílaba donde cae (tipografía de datos, color de acento); la línea se parte en tramos «acorde + texto» para que la alineación no dependa de una fuente monoespaciada. Encima, una sola fila para transponer solo en pantalla: botón de bajar, la tonalidad **actual** en grande (con la **base** y la distancia debajo) y botón de subir; cada toque es medio tono y «Volver al tono base» aparece solo si se movió. Al llegar desde un setlist se muestra el tono de ese servicio si es del mismo modo que la base; si no, el base, y una línea lo dice. Nada se guarda.
- **Editar acordes:** solo editor de biblioteca o superadministrador. Tonalidad base (modo y nota, tocar de nuevo la quita) y, por sección, cada línea con sus acordes como botones sobre la sílaba y un botón «+» para agregar uno. La hoja «Acorde» tiene el texto del acorde, la posición en la línea (un carácter por toque) con vista previa en vivo, «Listo», «Quitar acorde» y «Cancelar».
- **Avisos:** acorde inválido (junto al campo, dice qué se acepta); versión desactualizada (409, igual que en la letra) y acordes que se perderían (409 `chords_would_be_lost`, con la lista de secciones afectadas; no se guardó nada).
- **Setlist:** la hoja de una entrada solo ofrece tonalidades del mismo modo que la base de la canción y muestra una vista previa corta transpuesta.
- **Supuestos de diseño** (no están en producto): posición por pasos de un carácter en lugar de arrastrar (accesible con teclado y lector de pantalla); el acorde se escribe como texto y la API lo valida; guardar acordes no pide la confirmación de «letra publicada» porque los acordes nunca son públicos.

## Pendientes

- El resto de los ajustes de la iglesia. Falta un punto de entrada a los ajustes y a las participaciones desde la navegación.
- Unificar tokens en `apps/web` (Tailwind 4) cuando se implemente.
- Probar teclado en pantalla, modo claro de las tarjetas por día y contraste en todos los temas.
- Casos de producto abiertos que afectan estas pantallas: franja del domingo en el lote, lote sin directores y homónimos.
