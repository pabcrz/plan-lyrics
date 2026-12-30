# Plan de producto — fuente oficial

Este documento es la única fuente oficial de requisitos, prioridades, alcance y funcionalidades previstas de Plan & Lyrics. Describe intención futura, no infraestructura ni funciones implementadas. La [propuesta técnica](propuesta-tecnica.md) es subordinada y no redefine el producto.

## Prioridad de producto

1. **Organizar servicios y calendario.** Planificar quién participa, quién dirige y qué ocurre, con permisos adecuados.
2. **Letras.** Incorporar letras estructuradas por secciones, variaciones y repeticiones.
3. **Acordes.** Preservar alineación y permitir transposición.

El repertorio de letras permanece local y no se publica en este repositorio por el momento. La calidad de un editor de ChordPro no debe desplazar la organización de servicios.

## Alcance previsto

### Etapa 1 — servicios y organización

- Trabajar dentro de la iglesia activa, determinada por el contexto de acceso de la persona. La jerarquía es iglesia → servicio (fecha, director y participaciones) → setlist → canciones (BPM, orden, letra y demás datos según su etapa). Crear un servicio no pide seleccionar ni registrar una iglesia: pertenece automáticamente a la iglesia activa.
- Crear servicios con título, fecha, director, hora de inicio opcional y estado (borrador, publicado, completado o cancelado); organizarlos en una vista tipo calendario. El director es obligatorio al crear un servicio, individual o en lote; las demás participaciones se completan con las habituales y la rotación.
- Incluir en la primera entrega creación de servicios en lote y generación automática de turnos. Cada servicio se puede completar después con su setlist manualmente; crear un lote no establece recurrencia automática.
- Designar dirección y participantes, asignando a cada persona un rol musical para ese servicio. No incluir confirmaciones de asistencia ni estados de aceptación o rechazo de asignaciones.
- Ordenar canciones y otros momentos del servicio; registrar tonalidad contextual y enlaces de referencia manuales a YouTube, YouTube Music o Spotify. Cada canción de la biblioteca guarda los enlaces que se quieran (ninguno es obligatorio; se agregan o quitan cuando sea) y un servicio puede poner uno propio que los reemplaza solo ahí. Al leer un servicio, «Escuchar» abre todos sus cantos como una lista temporal de YouTube o YouTube Music, armada con esos enlaces; no usa la cuenta de nadie ni guarda la lista. No se prevé más integración automática con esos servicios.
- Diseñar primero para móvil, con límites de acceso aplicados correctamente en servidor.
- Presentar los calendarios con semanas de domingo a sábado.
- Distinguir **permisos de acceso** de **roles musicales**. Los accesos acordados se describen a continuación; ser baterista, guitarrista u otro participante no concede permisos de edición.

### Configuración general y fechas de servicio

- Configurar por iglesia su nombre, sus días habituales de reunión y la hora de inicio de cada uno desde su panel general. Los días varían por iglesia; ejemplos acordados: martes/miércoles/viernes/domingo, jueves/domingo y viernes/domingo. Esta configuración no crea servicios recurrentes automáticamente: sirve para que el formulario de servicio y el lote lleguen con la hora ya cargada. La hora sigue siendo editable en cada servicio y los servicios especiales de días no habituales se crean con su propia fecha y hora, sin pasar por esa configuración.
- Usar la zona horaria de Ciudad de México (`America/Mexico_City`) para el calendario y la sugerencia de fechas. El 4 de noviembre citado durante el diseño es contexto del ejemplo, no una fecha fija del producto.
- Sugerir por defecto la fecha de reunión más cercana según los días configurados de la iglesia activa. Permitir crear un servicio especial en cualquier día de la semana, aunque no sea habitual. Hoy coincide con un día de reunión y es una fecha válida durante todo el día, sin comparar con la hora del servicio. No se pueden crear servicios con fechas anteriores a hoy, ni individuales ni en lote; "hoy" se determina con la zona horaria de la iglesia (`America/Mexico_City`).
- Una fecha admite un solo servicio, con una excepción: el domingo, si la iglesia activa lo habilita en su configuración general, admite dos, uno matutino (antes del mediodía) y uno vespertino, cada uno con su hora habitual. Es una opción por iglesia: no se impone ni se crean ambos automáticamente. Ningún otro día admite dos servicios. Falta precisar cómo el lote selecciona una franja y cómo participan ambas en las rotaciones.
- Distinguir los días habituales de una fecha con un servicio ya registrado. Una fecha que ya alcanzó su máximo de servicios (uno, o dos en un domingo con la opción habilitada) no se puede elegir para crear otro servicio; si el domingo tiene dos franjas, solo se ofrece la que sigue libre. Cómo resuelve el lote las fechas ocupadas sigue pendiente.

### Fechas sin culto

- Un editor de servicios o un administrador puede marcar una fecha como «No hay culto» (opcionalmente con un motivo breve, como un feriado), distinta de un servicio cancelado: no existe un servicio, solo se avisa que ese día no habrá reunión.
- Una fecha marcada se muestra en el calendario y en todo lo que se comparte (enlaces, imágenes y PDF del ministerio y la lista mensual de dirección) con la leyenda «No hay culto», para que todos la tengan presente.
- Una fecha marcada no se ofrece al crear servicios ni entra en la secuencia de fechas de un lote ni de sus directores; se puede desmarcar.

### Personas y dirección del servicio

- Mantener un directorio de personas de la iglesia reutilizable para dirección y participaciones. Figurar en ese directorio no requiere una cuenta de acceso a la aplicación.
- Buscar y seleccionar personas existentes para evitar duplicados. Si una persona ya tiene una cuenta vinculada, reutilizar esa relación; no vincular cuentas automáticamente solo por coincidencia del nombre. Vincular o desvincular cuentas corresponde al superadministrador o a un gestor de cuentas (ver [alta de usuarios](#alta-de-usuarios)).
- Cada persona existe una sola vez aunque participe en varias iglesias; no se duplica por iglesia. Su información personal es general: si un administrador de una de sus iglesias la cambia, el cambio se ve en todas. Decisión explícita: “que si los puedan cambiar, pero que sea general. Solo info personal”.
- Lo que pertenece a cada iglesia (accesos, roles musicales, rotaciones, asignaciones habituales y participaciones) solo puede modificarse dentro de esa iglesia. Un administrador nunca cambia esos datos en otra iglesia a través de una persona compartida: “que su alcance no pase cosas que afecten otras iglesias.. como roles, etc”.
- Al ingresar una persona nueva, ofrecer guardar el nombre para próximas ocasiones, con esa opción activada por defecto; permitir desactivarla para usar el nombre solo en ese servicio. Un editor de servicios puede dar de alta personas nuevas desde este recorrido, sin cuenta de acceso; eso no le concede administrar miembros, accesos ni la configuración de la iglesia.
- Las personas se registran con su nombre completo (por ejemplo, «Juan Pérez Rodríguez»). Una persona no se crea dos veces en la plataforma: el mismo correo es la misma persona, y el mismo nombre completo también cuando a alguno de los dos le falta el correo; con dos correos distintos son personas distintas. Si ya está en otra iglesia, se ofrece agregarla a esta en vez de crear otra (solo se le muestra su nombre). No se usan teléfonos para desambiguar.

### Creación mensual en lote

- Dentro de la iglesia activa, seleccionar el mes y año y de uno a tres días de la semana, por ejemplo viernes, o jueves y domingo. Decisión explícita: se permite elegir más de un día en el mismo lote, con un máximo de tres. Cada día elegido define su propio nombre de servicio y su hora.
- Si se elige el mes actual, considerar solo las fechas de esos días desde hoy inclusive hasta el fin del mes; si se elige un mes futuro, considerar todas las fechas de esos días dentro del mes elegido. Con varios días, las fechas se ordenan en una sola secuencia cronológica. Esas son las fechas disponibles, no una obligación de crear servicios para todas ellas. No se puede elegir un mes anterior al actual. Una fecha que ya alcanzó su máximo de servicios no se reemplaza ni se modifica: el lote la muestra bloqueada junto con el servicio existente, sin campo de director, y la secuencia de directores la salta, de modo que los directores se asignan en orden solo a las fechas libres.
- Asignar manualmente un director a cada fecha en orden cronológico, aunque se mezclen días de la semana. La referencia de interacción aceptada es la alternativa 04: pasos de período, directores por fecha y revisión; en móvil cada fecha aparece sobre su campo. Buscar personas existentes y tratar nombres nuevos según el directorio descrito arriba, sin exigir cuentas de acceso.
- Los directores se eligen como una lista ordenada de una o más personas, que puede ser menor que el número de fechas. Por defecto, la lista se repite en el mismo orden hasta cubrir todas las fechas disponibles (por ejemplo, cuatro directores para cinco jueves: el quinto lo toma el primero); el usuario puede desactivar la repetición. No es una rotación estricta: la revisión muestra el director de cada fecha, permite cambiarlo por otra persona sin afectar las demás e **intercambiar** dos fechas entre sí mostrando ambas antes de confirmar; la fecha intermedia no se modifica. La lista continúa en el lote del mes siguiente desde quien quedó al final; esa continuidad se puede desactivar.
- No se puede continuar a la revisión sin al menos un director. En la revisión se pueden quitar fechas del lote (quedan sin programar), para cerrar con lo que ya está definido.
- Si la iglesia habilita dos servicios los domingos, el lote muestra ambas horas de cada domingo como entradas separadas, cada una con su director.
- Con la repetición desactivada, permitir lotes parciales: si hay cuatro fechas disponibles y se ingresan tres directores, pedir confirmación indicando que se crearán tres de cuatro servicios, en las primeras tres fechas consecutivas de esa secuencia (aunque correspondan a distintos días de la semana) y en el orden ingresado. Tras confirmar, crear solo esos tres servicios; no crear un servicio sin director para la cuarta fecha ni generar participaciones para ella. Las fechas restantes quedan sin programar para resolverlas después, por ejemplo ante incertidumbre de Navidad o fin de año.
- Completar las participaciones mediante las asignaciones habituales y la modalidad de rotación configurada; agregar después el setlist manualmente.
- No crear una recurrencia permanente de servicios. La secuencia de personas sí continúa entre lotes y meses según la rotación configurada; no se reinicia al crear otro lote.

### Participaciones habituales y turnos

- Configurar roles musicales por iglesia, inicialmente batería, guitarra, piano y voces, presentados en orden alfabético. Permitir crear o eliminar roles. Al eliminar un rol con asignaciones: las de servicios pasados se conservan solo como registro; si hay asignaciones en servicios futuros, se advierte antes de continuar y, si se procede, esas asignaciones quedan marcadas como pendientes con un marcador genérico en lugar de una persona, sin dejar datos inconsistentes.
- Configurar participaciones habituales y personas en rotación por iglesia y rol; no es una propiedad global de la persona. Cualquier rol puede tener asignaciones habituales o en rotación. Puede haber varias voces habituales. **Decidido:** cada rol indica si admite una sola persona por servicio; batería empieza así y cada iglesia puede cambiarlo.
- Al crear un servicio, individualmente o en lote, cargar las participaciones habituales y calcular a quién corresponde cada turno configurado.
- La rotación es opcional por iglesia y viene **desactivada**: un interruptor «Usa rotación de turnos» en la configuración de la iglesia la activa (con un ejemplo de cómo funciona). Con ella desactivada, los servicios nuevos y la vista previa solo llevan a los habituales; lo ya configurado en cada rol se conserva y se reanuda al activarla de nuevo, y los servicios ya creados no cambian. Una iglesia que ya tenía alguna rotación activa al introducirse este interruptor la conserva activada.
- Elegir la modalidad por rotación dentro de cada iglesia: **por día de la semana**, con secuencias independientes, o **entre todos los servicios**, con una secuencia compartida sin importar el día. No imponer una sola modalidad para todos los roles de la iglesia.
- En modalidad por día, un domingo no avanza los turnos de viernes. En modalidad compartida, el orden Luis → Pedro → Juan produce Luis el viernes, Pedro el domingo, Juan el siguiente viernes y Luis el siguiente domingo. La preferencia inicial expresada por la persona usuaria es por día; no es una regla universal.
- Iniciar cada rotación manualmente desde un servicio o fecha de referencia, eligiendo las personas y su orden y, en modalidad por día, el día al que pertenecen. Repetir el orden de manera cíclica entre lotes y meses hasta interrumpirlo manualmente o cambiar el orden. El efecto sobre servicios ya generados de un cambio posterior de orden sigue pendiente.
- Una persona puede tener varios roles en un mismo servicio (por ejemplo, dirigir y tocar guitarra, o tocar y cantar). Cada iglesia define en su configuración qué combinaciones no se permiten; por defecto solo se restringe **dirigir y tocar batería a la vez**, y la iglesia puede quitar esa limitación o agregar otras. Esto reemplaza la regla anterior de un solo rol por persona. Una persona puede alternar entre roles en otros servicios y participar en distintas iglesias; no es una restricción global de su identidad.
- Cantar mientras se toca piano/teclado o guitarra no requiere una segunda asignación a voces. En esos casos basta la asignación al instrumento: el sistema no necesita configurar ni registrar aparte ese canto habitual.
- Evitar que las participaciones habituales o las rotaciones asignen a la misma persona a una combinación de roles que la iglesia no permite en el mismo servicio. Si coinciden dos propuestas en esa situación, la resolución concreta sigue pendiente; no se inventa una prioridad entre roles.
- Permitir cambiar manualmente las asignaciones generadas ante ausencias o compromisos. La acción predeterminada es **reemplazar solo en este servicio**: cambia esa asignación sin reordenar los turnos siguientes.
- Ofrecer **intercambiar turnos** como alternativa explícita dentro del mismo rol, mostrando las dos fechas y personas afectadas antes de confirmar. Por ejemplo, Luis el viernes 6, Pedro el 13 y Juan el 20 puede quedar Pedro el 6, Luis el 13 y Juan el 20 tras confirmar el intercambio de Luis y Pedro. No ejecutar el intercambio como efecto oculto de un reemplazo.

### Predicación

Parte de la etapa 1, con la opción de desactivarla por iglesia. No es un rol musical: es una asignación aparte dentro del servicio y no concede permisos.

- Cada servicio puede tener una sección de predicación con predicador (una persona del directorio, sin exigir cuenta), tema, citas bíblicas y notas.
- Las **notas** son los puntos a considerar que el editor define al organizar una serie de temas (entre una y tres personas los acuerdan para delimitar el tema). No son el bosquejo del predicador: eso queda fuera de la aplicación. Admiten un formato mínimo: líneas con `- ` como viñetas, negritas y subrayado; no se admite un editor de texto enriquecido completo. Las citas se capturan en un campo aparte, una por línea, y se muestran como texto o etiquetas sin interpretarlas.
- La predicación se asigna con las mismas reglas que la dirección: lista ordenada de personas, repetición opcional hasta cubrir las fechas, cambio por fecha e intercambio entre dos fechas. Los turnos pueden repetirse varias veces seguidas; no se exige una rotación estricta.
- Un editor de servicios puede agregar y editar predicaciones sin importar qué rol musical tenga ni si es predicador. Ser predicador no concede permisos de edición.
- Una persona no puede dirigir la alabanza y predicar en el mismo servicio. Las combinaciones de roles musicales que define cada iglesia no aplican a la predicación.
- La predicación es opcional por iglesia: un interruptor «Usa predicación» en la configuración de la iglesia muestra u oculta la sección en el servicio y en el lote.
- Las notas de predicación son internas: en la aplicación las ven quienes administran o editan servicios y las personas con asignación de predicador que tengan cuenta; fuera de ella solo llegan por el enlace o el PDF de predicaciones (ver [Compartir servicios](#compartir-servicios)).

### Compartir servicios

Quien recibe lo compartido no necesita crear una cuenta: pastores, familiares y la congregación lo ven sin iniciar sesión. Hay tres enlaces, cada uno para una audiencia, y uno personalizado para excepciones.

- **Alabanza** (la congregación): los cantos de un servicio con su letra, el objetivo principal de lo que se comparte. Se titula «Alabanza» y la fecha o, en un servicio especial, su nombre («Alabanza Navidad»). Opcionalmente, y activada por la iglesia, puede mostrar de cada servicio solo el nombre del predicador y el tema, sin notas, citas ni otros datos. No incluye directores, equipos ni listas de personas, tonos ni BPM.
- **Predicaciones** (quienes predican): fechas, predicador, tema, citas y notas. Sin setlist, tonos ni BPM.
- **Ministerio** (pastores, líderes, directores y predicadores): un rol por fechas con el tema, quién dirige y quién predica. Un servicio especial toma su nombre como título.
- **Personalizado** (excepciones, por ejemplo un músico invitado sin cuenta): la lista de cantos y solo lo que se active: letra, tonos y BPM, predicación, notas y nombres. Es la última opción y todo empieza desactivado.
- **Reglas de los enlaces:** son de solo lectura, cubren un servicio o un rango de fechas y no son adivinables. Quien administra o edita servicios puede revocarlos. Cada servicio o rango tiene un solo enlace activo por tipo (y, en el personalizado, por combinación de opciones): volver a compartir entrega el mismo.
- **Alabanza en imagen**: una imagen compartible con la fecha y las canciones numeradas, cada una con su autor entre paréntesis. Hay canciones con el mismo título y distinto autor y distinto contenido, por lo que el autor forma parte de cómo se identifica y muestra una canción.
- **Alabanza en PDF**: un documento imprimible con las letras de un servicio, en su orden, con el orden propio de cada canción y en el tono del servicio; se elige «Solo letra» o «Con acordes». Los momentos aparecen como separadores. Se descarga con la impresión del navegador («Guardar como PDF»).
- **Lista mensual de dirección de alabanza**: un documento compartible (imagen o PDF) con el título «Rol alabanza» y el mes, una línea por fecha de servicio con su director, y un mensaje o versículo opcional al pie. Las fechas marcadas «No hay culto» aparecen como tales. Cubre el rango de fechas que se elija.
- **PDF de predicaciones**: un documento imprimible con las fechas, a quién le toca, el tema, las citas y los puntos a considerar, pensado para entregarlo en papel al pastor.
- **Vigencia de los enlaces:** se pueden revocar a mano en cualquier momento. Además, cada enlace está activo desde que se crea y se desactiva solo: el de un servicio, 7 días después de su fecha, para que quien dirige el siguiente revise qué se cantó y no lo repita; el de varias fechas, 15 días después del último servicio que incluye. Un enlace desactivado se puede volver a activar por otros 15 días, de solo lectura y referencia; es un caso poco común y no una renovación continua. La lista de enlaces muestra los desactivados solo durante 30 días; después dejan de aparecer, sin borrarse.  Cada documento (enlace, imagen o PDF) cubre un servicio o el rango de fechas que se elija, incluido un mes completo.

### Accesos acordados

La administración de una iglesia y la edición de **General** (la biblioteca compartida) son responsabilidades distintas. General la editan el superadministrador y los editores de biblioteca. Quien administra una iglesia o edita servicios edita solo lo de su iglesia: al cambiar un canto de General se crea la versión de su iglesia. Editar la biblioteca por sí solo no da administración alguna.

| Acceso | Alcance acordado |
| --- | --- |
| Superadministrador | Existe uno solo: la persona propietaria del proyecto. Tiene acceso total a la plataforma, a todas las iglesias y a la biblioteca musical compartida, y puede modificar todos los roles. Ningún otro nivel equivale a este acceso global. |
| Administrador de iglesia | Gestiona personas, servicios, asignaciones y configuración de su iglesia. Edita los cantos de su iglesia; no edita General. |
| Editor de biblioteca (editor general) | Crea y modifica canciones compartidas, sus letras y acordes. No administra iglesias ni usuarios salvo que tenga también el acceso correspondiente. |
| Editor de servicios | Crea y edita servicios, fechas, dirección, participantes y setlists, y ajusta tonos dentro de su iglesia. No administra miembros, accesos ni configuración de iglesia. Edita los cantos de su iglesia (canciones, letras y acordes); no edita General. |
| Integrante | Consulta la información interna que le corresponda, sin editar. |
| Gestor de cuentas | Capacidad global que solo el superadministrador otorga y retira a personas concretas. Crea cuentas, envía invitaciones y vincula o desvincula la cuenta de una persona. No concede por sí sola acceso a iglesias, roles por iglesia ni edición de la biblioteca, y no equivale al superadministrador. |

#### Alta de usuarios

- Solo el superadministrador y quienes tengan la capacidad de gestor de cuentas pueden crear cuentas de usuario e invitar a otras personas. La decisión inicial “solo yo invito y creo” se amplió para delegar esa tarea: “quiza haya alguien que me ayuden con esa parte”; el gestor “tambien crea e invita”.
- Solo el superadministrador otorga o retira la capacidad de gestor de cuentas.
- Vincular o desvincular la cuenta de una persona es tarea del superadministrador o de un gestor de cuentas, no del administrador de iglesia, porque esa cuenta la representa en todas sus iglesias.
- No ofrecer registro público ni permitir que un administrador de iglesia u otro acceso sin esa capacidad cree cuentas o envíe invitaciones.
- La aplicación gestiona usuarios y permisos; Clerk se mantiene como proveedor de autenticación. Iniciar sesión no concede membresías ni permisos por sí solo.
- Dar de alta una persona sin cuenta en el directorio es distinto de crear un usuario: esta decisión no elimina la gestión de personas del administrador de iglesia ni resuelve los permisos pendientes del editor de servicios.

Estado: el servidor ya aplica esta política (crear cuentas, invitar, vincular y desvincular solo el superadministrador y los gestores de cuentas; el administrador de iglesia solo gestiona membresías de su iglesia) y existe la pantalla correspondiente; ver [gestión de accesos](accesos.md). Sigue pendiente comprobar el envío real de invitaciones con Clerk y cerrar el registro público en su panel (modo Invite-only): no está comprobado que el registro público esté deshabilitado en la configuración actual.

El acceso público mediante enlace no requiere cuenta y se limita al setlist y las letras publicables. Estos accesos no adelantan letras o acordes a la primera etapa. La biblioteca sigue siendo una sola (General); cada iglesia tiene además su repertorio, «Mi iglesia» (ver más abajo). Queda pendiente definir quién otorga el acceso de editor de biblioteca (de forma provisional y restrictiva, solo el superadministrador; ver [accesos](accesos.md#decisiones-con-criterio-restrictivo)) y completar las capacidades no especificadas.

### Etapa 2 — letras

Incluir estructura de intro, estrofa/verso, coro, puente, outro y cierre; permitir variaciones y repeticiones sin perder el orden musical. Mantener una sola fuente ChordPro y derivar de ella distintas vistas.

### Etapa 3 — acordes

Preservar la relación entre letra y acordes, permitir transposición respetando modo mayor/menor y ofrecer herramientas de edición de acordes. El editor avanzado no es prioridad de la primera etapa.

### Requisitos transversales

- Biblioteca musical compartida (**General**) más el repertorio de cada iglesia (**Mi iglesia**). Un canto de Mi iglesia es una **referencia** a General, no una copia: recibe sus mejoras mientras la iglesia no lo edite; al editarlo se crea su versión, privada de esa iglesia. Poner un canto en un setlist o en una propuesta aceptada, o crearlo, lo agrega solo a Mi iglesia; también se agregan varios a la vez con la selección múltiple. La marca «Canto nuevo» es de cada iglesia: puede ser conocido para una y nuevo para otra. Quien edita General elige al crear si el canto es de General o solo de su iglesia, y el superadministrador puede pasarlo a General después. Hay un enlace público general, para todos, y uno por iglesia con los cantos de Mi iglesia menos los que ella oculte; cada administrador activa el suyo ([compartir](compartir.md)). Quien edita una iglesia puede proponer un canto suyo a General; el superadministrador lo acepta (como reemplazo del que ya está o como un canto más) o lo rechaza. Diseño: [biblioteca por iglesia](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md).
- Adaptaciones opcionales de iglesia y servicio heredan de la base. Los cambios heredados siguen vigentes incluso en contenido publicado; los overrides explícitos se conservan. No se exigen snapshots ni clones obligatorios.
- La edición editorial global es distinta de la administración local de iglesia.
- Un setlist público de servicio y sus letras podrán consultarse sin iniciar sesión. La vista pública no expondrá datos personales, listas de miembros, tonalidades internas, asignaciones privadas, BPM, acordes ni notas internas; la única excepción es el nombre y tema del predicador, si la iglesia lo activa (ver [Compartir servicios](#compartir-servicios)).
- La rotación futura de canciones por iglesia se basa en uso confirmado de la canción, no de una versión concreta. Es distinta del generador de turnos de personas. **Decidido:** el uso se toma de los servicios existentes, sin paso de confirmación: cuenta cualquier servicio **no cancelado** de la iglesia, **por fecha del servicio y no por hora** (en hora de Ciudad de México; una canción cantada el domingo cuenta como usada desde ese domingo, aunque el servicio sea más tarde). `GET /api/songs` devuelve por canción `lastUsed` (último servicio hasta hoy, inclusive) y `uses` (cuántos), solo de la iglesia activa, y admite `sort=title|uses` y `dir=asc|desc`; la lista de Canciones muestra título, autor y «hace N días/semanas/meses» y se ordena A–Z, más usadas o menos usadas (con «invertir orden»); no se muestra la programación futura ni «sin letra/sin acordes». **Regla estricta de repetición (opcional por iglesia, en Ajustes):** `songRepeat {unit: WEEKS|SERVICES, amount: 1–26}`. Por semanas, una canción no se puede elegir si se canta en otro servicio a menos de N semanas (antes o después, por fecha). Por cultos, no se puede elegir si se canta en alguno de los N cultos anteriores o siguientes (con 2: si se canta el viernes, el domingo y el viernes siguientes no la ofrecen y el domingo después sí). El selector del setlist la muestra deshabilitada («No disponible: usada el …») y la API responde `409 Song repeat rule` si se intenta agregar.
- Exportaciones TXT son futuras. La importación de TXT con acordes encima es opcional y no confirmada.
- **Lectura sin conexión, manual (decidido).** Nada se descarga solo, para no multiplicar peticiones entre todos los integrantes: cada persona descarga el servicio («Disponible sin conexión») o la biblioteca completa («Descargar biblioteca») cuando lo necesita. En el modo en vivo, cada persona puede agregar cantos de la biblioteca a su setlist solo en su dispositivo («Agregado por ti»); el setlist oficial no cambia y nada se envía. Detalle en [letras](letras.md#modo-en-vivo).
- **Tono preferido y nota personal (decidido).** Cada cuenta guarda, por canto, su tono preferido y una nota libre (por ejemplo, «capo 1»). Prioridad del tono mostrado: tu tono → tono del servicio → tono base; un tono de otro modo que el base no se aplica. La transposición se calcula en el teléfono, también sin red. No se guarda una cejilla: en el modo en vivo, cuando tocas en un tono distinto al que suena, la app calcula en qué traste va el capo (ver [diseño](design.md)).

## Fuera de las primeras etapas

No ampliar la primera entrega con confirmaciones de asistencia, servicios recurrentes automáticos, colaboración en tiempo real, edición sin conexión (la lectura sin conexión por descarga manual sí existe; ver [requisitos transversales](#requisitos-transversales)), IA, aplicación nativa, sincronización automática con plataformas musicales ni editor avanzado. Estos no son requisitos de la primera etapa.

## Criterios verificables para el futuro

- Un editor de servicios puede crear un servicio fechado dentro de la iglesia activa sin volver a indicar la iglesia; un integrante no puede crearlo.
- Se pueden crear servicios en lote con participaciones generadas y completar sus setlists manualmente después.
- Un lote mensual incluye solo las fechas de los días elegidos (hasta tres) desde hoy inclusive hasta el fin del mes actual, o todas las del mes futuro elegido, y asigna directores en el orden ingresado.
- Los turnos respetan la modalidad configurada por rotación: independiente por día o compartida entre servicios; las participaciones generadas pueden corregirse manualmente.
- Una persona puede ordenar canciones y otros momentos y asignar participantes con su rol musical, sin que dicho rol conceda permisos de edición.
- Existe un único superadministrador, correspondiente a la persona propietaria del proyecto, con acceso total a todas las iglesias y capacidad de modificar todos los roles.
- Solo el superadministrador o un gestor de cuentas puede crear usuarios, invitarlos y vincular o desvincular la cuenta de una persona; no hay registro público. Un administrador de iglesia, editor o integrante sin esa capacidad no puede realizar esas altas.
- Un gestor de cuentas sin otros accesos no puede ver ni modificar iglesias, roles por iglesia ni la biblioteca; solo el superadministrador le otorga o retira esa capacidad.
- Un administrador de iglesia que modifica un canto de General obtiene la versión de su iglesia; General y las demás iglesias no cambian. Un integrante no puede modificar nada.
- Un editor de biblioteca sin acceso administrativo no puede administrar iglesias ni usuarios; una persona con ambos accesos puede ejercer cada uno en su ámbito.
- Un editor de servicios puede preparar setlists, ajustar tonos de su iglesia y editar los cantos de su iglesia; un integrante no puede editar.
- Un enlace público permite consultar el setlist sin cuenta y no revela asignaciones privadas, BPM, acordes o notas internas.
- En etapas posteriores, una modificación heredada se refleja donde no exista override y un override explícito permanece intacto.
- En etapas posteriores, la vista de letras y la vista con acordes derivan de una misma fuente; la transposición conserva alineación.

Son criterios futuros; no se ha implementado ni probado la infraestructura.

## Decisiones de producto abiertas

- Precisar si un enlace reactivado se puede reactivar de nuevo. Precisar si se puede asignar predicador a una fecha sin servicio creado y si el lote también lo pide.
- La zona horaria, el recorrido por fecha y la separación entre personas y cuentas ya están acordados.
- Concretar resolución de coincidencias entre asignaciones habituales o rotaciones que propongan a una persona en una combinación de roles no permitida en el mismo servicio, sin duplicar su asignación. Las combinaciones permitidas por iglesia y el canto junto al instrumento ya están acordados. Precisar la elección de las franjas dominicales en las rotaciones (en el lote ya se muestran ambas), servicios creados fuera de orden, cancelaciones y efecto de cambiar el orden sobre servicios ya generados. El inicio manual, la continuidad cíclica y la distinción entre reemplazo de una fecha e intercambio explícito ya están acordados.
- Confirmar la propuesta de varios bloques de alabanza, cada uno con su setlist, dentro de un único servicio para ocasiones como bautizos. No confundir ese caso con dos cultos independientes ni adelantar la entrega de setlists.
- Completar capacidades no especificadas. ¿Quién otorga el acceso de editor de biblioteca?
- ¿Qué reglas tendrá la publicación y revocación del enlace público?
- ¿Qué alcance tendrá la importación de TXT con acordes encima?

## Relación con la propuesta técnica

La propuesta de arquitectura, stack y prueba de compatibilidad de despliegue está en el [documento técnico](propuesta-tecnica.md). Las convenciones esenciales de formato están en la [guía ChordPro](guia-chordpro.md).
