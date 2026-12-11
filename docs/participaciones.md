# Participaciones habituales, rotación y asignaciones (API)

Misma regla de iglesia que [servicios y calendario](servicios-calendario.md#iglesia-activa): la iglesia sale siempre del acceso de la sesión y nunca del cliente (`400` si el cuerpo trae `churchId`). Todos los miembros leen; configuran y cambian asignaciones el administrador y quien edita servicios (`403` para el integrante, `401` sin sesión). Los ids de otra iglesia no existen: `404`, o `400` si van dentro del cuerpo como persona.

## Rutas

| Ruta | Quién | Notas |
| --- | --- | --- |
| `GET /api/role-participations` | Editor | Un elemento por rol: `{roleId, name, habitual:[{id,name}], rotation:{enabled, mode, startsOn, sequences:[{weekday, people}]}, preview:[{date, slot, rotation, habitual}]}`. `weekday` es 0–6 o `null` (la secuencia compartida). La vista previa son los próximos seis servicios de los días habituales de la iglesia: no crea nada ni mueve la rotación. |
| `PUT /api/role-participations/:roleId` | Editor | Reemplaza la configuración del rol: `{habitualIds, rotation:{enabled, mode:"BY_DAY"\|"SHARED", startsOn, sequences:[{weekday, personIds}]}}`. Responde como el `GET` de ese rol. `400` si una persona no es de la iglesia o fue dada de baja, si hay repetidos, o si alguien es habitual y rota en el mismo rol. |
| `GET /api/services/:serviceId/assignments` | Cualquier miembro | `{service, assignments:[{id, roleId, roleName, source, pending, person, proposed}]}`. `pending` es `COMBINATION`, `ROLE_REMOVED` o `null`; `proposed` es la persona que propuso el rol cuando quedó pendiente por combinación. |
| `POST /api/services/:serviceId/assignments` | Editor | Agrega una persona a un rol de este servicio: `{roleId, personId}`. `201`. |
| `PUT /api/assignments/:assignmentId` | Editor | **Reemplazar solo en este servicio**: `{personId}`. Sirve también para dar persona a un rol pendiente por combinación. No toca la rotación ni otros servicios. |
| `DELETE /api/assignments/:assignmentId` | Editor | `204`; quita la fila (incluido un marcador de rol eliminado). |
| `POST /api/assignments/swap` | Editor | **Intercambiar turnos**: `{first, second}` son dos asignaciones con persona del mismo rol en servicios distintos. Las dos personas cambian de lugar; nadie más se mueve. |
| `GET /api/role-turns?roleId=…&from=YYYY-MM-DD` | Cualquier miembro | Próximos turnos con persona de un rol (desde hoy por defecto, hasta 40), para elegir con quién intercambiar. |

Errores de cambio por servicio: `400 {"error":"Date in the past"}` (los servicios de fechas pasadas son registro; hoy sí se edita), `409 {"error":"Combination not allowed"}` (usa `combinationAllowed` con las asignaciones de esa persona en ese servicio y su rol de dirigir), `409 {"error":"Already assigned"}`, `409 {"error":"Role removed"}` (un marcador sin rol solo se puede quitar).

## Generación al crear servicios

`POST /api/services` y `POST /api/service-batches` llaman, dentro de su propia transacción y con el mismo bloqueo por iglesia, a `generateForServices` (`participation-generation.ts`). Para cada servicio, en orden de fecha (y franja):

1. Cada rol propone a sus **habituales** (todos) y, si la rotación está activa y la fecha es igual o posterior a `startsOn`, a la persona que **sigue** en su secuencia. La secuencia es la del día de la semana (modalidad `BY_DAY`) o la única compartida (`SHARED`); el cursor (`nextPersonId`) avanza una persona por servicio generado y se guarda, así que continúa entre lotes y meses. Cada servicio cuenta un turno, también cada franja de un domingo doble.
2. Una propuesta que formaría una combinación no permitida con otra propuesta de la misma persona, o con dirigir ese servicio, **no se asigna a nadie**: queda una fila pendiente (`COMBINATION`, sin persona) en ese rol con la persona propuesta anotada. Si dos roles chocan, ambos quedan pendientes: no hay prioridad entre roles (decisión de producto pendiente). El director elegido al crear el servicio nunca se mueve. El turno de rotación se consume aunque quede pendiente.
3. Las personas dadas de baja del directorio no reciben turnos ni habituales.

Guardar la configuración (`PUT`) no cambia servicios ya creados. La rotación **reinicia en su primera persona** al activarse o al cambiar su fecha de inicio; en otro caso cada secuencia conserva su cursor mientras esa persona siga en la lista (si se quita, vuelve a la primera). El efecto de un cambio de orden sobre servicios ya generados sigue pendiente de producto.

## Eliminar un rol con asignaciones

`DELETE /api/roles/:roleId` (solo administrador): si hay asignaciones del rol en servicios de hoy en adelante responde `409 {"error":"Future assignments","services":N}` sin borrar nada. Con `?confirm=future-assignments` procede: esas asignaciones quedan como pendientes `ROLE_REMOVED` (sin rol ni persona, con el nombre del rol como registro) y las de servicios pasados se conservan intactas con el nombre del rol. La base de datos garantiza que una fila nunca tiene a la vez persona y marcador pendiente.

## Modelo

`RolePlan` (por rol: `habitualIds`, `rotationOn`, `mode`, `startsOn`), `RotationSequence` (por rol y día, o `-1` compartida: `memberIds` ordenados y `nextPersonId`) y `Assignment` (servicio, rol o su nombre guardado, persona o marcador pendiente, origen `HABITUAL`/`ROTATION`/`MANUAL`). Los ids de personas de `RolePlan` y `RotationSequence` no son claves foráneas (como `BatchDirectors`): una persona dada de baja se filtra al leer y al generar.

## Decisiones tomadas y pendientes

- Varias personas habituales en cualquier rol (el producto solo lo exige para voces); la interfaz no limita.
- El director del servicio no se reasigna ni se compara por prioridad: ante un choque con dirigir queda pendiente el rol que lo causaría.
- Pendiente de producto: prioridad real entre dos propuestas en conflicto, servicios creados fuera de orden, cancelaciones y qué hacer con servicios ya generados al cambiar el orden.

## Interfaz web

- `/participaciones` (botón «Participaciones y rotación» en Ajustes, solo para quien edita servicios): roles en orden alfabético con su resumen (habitual, rotación por día o entre todos, «Sin configurar») y «Agregar rol» para el administrador. `/participaciones/:roleId` sigue el diseño aprobado: habituales (varios), interruptor «Rotar turnos» (solo si la iglesia usa rotación; si no, la pantalla del rol lo reemplaza por un aviso con enlace a Ajustes y conserva lo guardado), modalidad «Por día»/«Entre todos» con una tarjeta por día de servicio de la iglesia (o una sola), fecha «Primer turno desde», orden con subir/bajar, vista previa «Próximos servicios» y «Eliminar rol». El selector de personas no ofrece a quien ya está en la otra lista del mismo rol. Cada cambio se guarda al momento; un integrante solo ve un aviso, porque la pantalla dice quién toca en las próximas fechas.
- Eliminar un rol con servicios futuros que lo usan muestra primero el aviso («N servicios próximos tienen asignaciones…») y solo tras confirmarlo las deja pendientes.
- En el detalle de un servicio, «Participaciones» lista cada rol con su persona o un marcador «Pendiente» con su explicación. Quien edita toca una fila: «Solo este servicio» (predeterminado, «Reemplazar solo aquí») o «Intercambiar turnos», que muestra ambas fechas y personas antes de «Confirmar intercambio». También puede quitar la participación, agregar otra o abrir la rotación del rol con la fecha del servicio como inicio. Los servicios pasados se ven sin controles.
- Fuera de alcance, anotado: el filtro por rol y los roles de cada fila en el directorio de personas.

## Rotación opcional por iglesia

`Church.usesRotation` (apagado por omisión; migración `20261123120000_church_uses_rotation`, que lo deja encendido en las iglesias que ya tenían algún rol rotando). Se lee en `GET /api/active-church` y se cambia con `PUT /api/active-church` (`usesRotation`, opcional: si falta, se conserva). Apagado, la API no aplica ninguna rotación al crear servicios ni en la vista previa de los roles y no mueve los cursores; la configuración guardada de cada rol se conserva y vuelve a aplicarse al encenderlo. En Ajustes, el interruptor «Usa rotación de turnos» explica la rotación con un ejemplo.

## Equipo por rol

Cada rol tiene su **equipo**: las personas con ese rol en `roleIds` de su vínculo con la iglesia. Quien administra lo arma desde la pantalla del rol («Administrar equipo»: agregar o quitar, sin entrar a la ficha de cada persona; usa `PUT /api/people/:id/roles`). Solo el equipo aparece al elegir habituales, rotación o cambios de un servicio. No se puede quitar del equipo a quien sigue como habitual o en la rotación del rol. Dirigir y predicar son aparte (`canDirect`, `canPreach`).

## Grupos de personas

Cada persona pertenece, **por iglesia** y de forma independiente, a hasta tres grupos: **Grupo de alabanza** (`canPlay`), **Dirige alabanza** (`canDirect`) y **Predica** (`canPreach`, solo si la iglesia usa predicación). Una persona puede estar en uno, en varios o en ninguno (quedan como «personas en general»).

- **Roles musicales solo con grupo de alabanza.** `PUT /api/people/:id/roles` responde `409 Not in worship group` si la persona no está en el grupo (quitar todos los roles siempre se puede). Quien solo dirige o predica no recibe roles de batería, guitarra, etc.
- **Salir del grupo** (`PATCH /api/people/:id {canPlay: false}`) le quita los roles; se rechaza con `409 In use` mientras siga como habitual o en la rotación de alguno de ellos.
- `GET /api/people?role=play|direct|preach` filtra por grupo; la lista de Personas tiene los filtros Todas / Alabanza / Dirección / Predicación con su conteo, y cada fila muestra los roles musicales y las demás funciones.
- El equipo de un rol («Administrar equipo») solo ofrece a quienes están en el grupo de alabanza.
- **Alta con roles y «Gestionar».** En «Persona nueva», al activar «Grupo de alabanza» quien administra marca sus roles musicales en ese momento (el alta guarda la persona y luego `PUT /roles`). Con un filtro de grupo elegido, quien edita ve «Gestionar grupo de alabanza», «Gestionar directores» o «Gestionar predicadores»: una hoja para agregar y quitar personas del grupo y, en alabanza, quien administra edita los roles de cada integrante. Sacar a alguien de alabanza mientras es habitual o está en una rotación se rechaza (`409 In use`).
- Migración `20261126120000_church_person_can_play`: quien ya tenía roles musicales queda en el grupo; el resto se marca desde su ficha. Las personas nuevas empiezan sin ningún grupo.

