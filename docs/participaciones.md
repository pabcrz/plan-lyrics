# Participaciones: equipo por rol y asignaciones (API)

Misma regla de iglesia que [servicios y calendario](servicios-calendario.md#iglesia-activa): la iglesia sale siempre del acceso de la sesión y nunca del cliente (`400` si el cuerpo trae `churchId`). Todos los miembros leen; configuran y cambian asignaciones el administrador y quien edita servicios (`403` para el integrante, `401` sin sesión). Los ids de otra iglesia no existen: `404`, o `400` si van dentro del cuerpo como persona.

## Rutas

| Ruta | Quién | Notas |
| --- | --- | --- |
| `GET /api/role-participations` | Editor | Un elemento por rol: `{roleId, name, takeTurns, team:[{id,name}], preview:[{date, slot, people}]}`. La vista previa son los próximos seis servicios de los días habituales de la iglesia: no crea nada ni mueve los turnos. |
| `PUT /api/role-participations/:roleId` | Editor | `{takeTurns}`: `false`, todo el equipo entra en cada servicio; `true`, una persona por servicio, por turnos. Responde como el `GET` de ese rol. |
| `GET /api/services/:serviceId/assignments` | Cualquier miembro | `{service, assignments:[{id, roleId, roleName, source, pending, person, proposed}]}`. `pending` es `COMBINATION`, `ROLE_REMOVED`, `PERSON_REMOVED` o `null`; `proposed` es la persona que propuso el rol cuando quedó pendiente por combinación. |
| `POST /api/services/:serviceId/assignments` | Editor | Agrega una persona a un rol de este servicio: `{roleId, personId}`. `201`. |
| `PATCH /api/people/:personId` con `{availableDays}` | Editor | Días en que puede ir; cada uno debe ser un día de servicio de la iglesia, sin repetir (`400` si no). Marcar todos los días de servicio guarda lista vacía. `GET /api/people/:personId` los devuelve. |
| `PUT /api/assignments/:assignmentId` | Editor | **Reemplazar solo en este servicio**: `{personId}`. Sirve también para dar persona a un rol pendiente por combinación. No toca la rotación ni otros servicios. |
| `DELETE /api/assignments/:assignmentId` | Editor | `204`; quita la fila (incluido un marcador de rol eliminado). |
| `POST /api/assignments/swap` | Editor | **Intercambiar turnos**: `{first, second}` son dos asignaciones con persona del mismo rol en servicios distintos. Las dos personas cambian de lugar; nadie más se mueve. |
| `GET /api/role-turns?roleId=…&from=YYYY-MM-DD` | Cualquier miembro | Próximos turnos con persona de un rol (desde hoy por defecto, hasta 40), para elegir con quién intercambiar. |

Errores de cambio por servicio: `400 {"error":"Date in the past"}` (los servicios de fechas pasadas son registro; hoy sí se edita), `409 {"error":"Combination not allowed"}` (usa `combinationAllowed` con las asignaciones de esa persona en ese servicio y su rol de dirigir), `409 {"error":"Already assigned"}`, `409 {"error":"Role removed"}` (un marcador sin rol solo se puede quitar).

## Generación al crear servicios

`POST /api/services` y `POST /api/service-batches` llaman, dentro de su propia transacción y con el mismo bloqueo por iglesia, a `generateForServices` (`participation-generation.ts`). Para cada servicio, en orden de fecha (y franja):

1. Cada rol propone a **todo su equipo** o, si el rol se turna (`takeTurns`), a la persona que **sigue**. El orden de los turnos es alfabético; el cursor avanza una persona por servicio generado y se guarda, así que continúa entre lotes y meses. Cada servicio cuenta un turno, también cada franja de un domingo doble. Con una sola persona en el equipo, siempre es ella.

Un rol puede admitir **una sola persona por servicio** (`MusicalRole.onePerService`; batería empieza así, migración `20261214120000_role_one_per_service`). Su equipo siempre se turna, y agregar a una segunda persona a un servicio responde `409 Role full`; reemplazar a quien ya está sí se permite. Los servicios que ya tenían más de una se conservan.
2. Una propuesta que formaría una combinación no permitida con otra propuesta de la misma persona, o con dirigir ese servicio, **no se asigna a nadie**: queda una fila pendiente (`COMBINATION`, sin persona) en ese rol con la persona propuesta anotada. Si dos roles chocan, ambos quedan pendientes: no hay prioridad entre roles (decisión de producto pendiente). El director elegido al crear el servicio nunca se mueve. El turno se consume aunque quede pendiente.
3. Las personas dadas de baja del directorio no reciben participaciones.
4. **Días en que puede ir.** Cada persona tiene `ChurchPerson.availableDays` (días de la semana, `0` es domingo); vacío significa cualquier día. Al proponer, un rol toma solo a quienes pueden el día del servicio: si va todo el equipo, entran los que pueden; si se turnan, el turno pasa a la siguiente persona que pueda y el cursor sigue por todo el equipo. Si nadie del rol puede ese día, el rol queda sin persona (no se crea un marcador pendiente) y quien edita agrega a alguien. La vista previa del rol sigue los mismos días. Asignar a mano (`POST`/`PUT`) no consulta los días: sirve para un culto especial.

Cambiar el equipo o la opción del rol no cambia servicios ya creados.

## Eliminar un rol con asignaciones

`DELETE /api/roles/:roleId` (solo administrador): si hay asignaciones del rol en servicios de hoy en adelante responde `409 {"error":"Future assignments","services":N}` sin borrar nada. Con `?confirm=future-assignments` procede: esas asignaciones quedan como pendientes `ROLE_REMOVED` (sin rol ni persona, con el nombre del rol como registro) y las de servicios pasados se conservan intactas con el nombre del rol. La base de datos garantiza que una fila nunca tiene a la vez persona y marcador pendiente.

`DELETE /api/people/:personId` (administrador) y `DELETE /api/platform/people/:personId/churches/:churchId` (propietario) quitan a la persona del directorio de la iglesia. Sus asignaciones en servicios de hoy en adelante quedan como pendientes `PERSON_REMOVED` (sin persona, con el rol como registro); las de servicios pasados se conservan con su nombre. `GET /api/people/:personId` devuelve `upcomingAssignments`, los servicios próximos donde participa, para avisar antes de confirmar. Quien dirige o predica un servicio de hoy en adelante lo deja sin director o sin predicador (los campos pueden quedar vacíos); los pasados conservan su nombre. `upcomingAssignments` cuenta los servicios próximos donde la persona tiene un rol, dirige o predica.

## Modelo

El equipo de un rol son las personas que lo tienen en `ChurchPerson.roleIds`. `RolePlan.takeTurns` dice si se turnan, y `RotationSequence` con `weekday = -1` guarda a quién le toca. `Assignment` es servicio, rol o su nombre guardado, persona o marcador pendiente y origen (`HABITUAL` cuando va todo el equipo, `ROTATION` por turno, `MANUAL`). Las columnas de habituales y rotación por día de `RolePlan`, y `Church.usesRotation`, ya no se usan; la migración `20261213120000_role_take_turns` marca como «se turnan» los roles que estaban rotando.

## Decisiones tomadas y pendientes

- El director del servicio no se reasigna ni se compara por prioridad: ante un choque con dirigir queda pendiente el rol que lo causaría.
- Pendiente de producto: prioridad real entre dos propuestas en conflicto, servicios creados fuera de orden y cancelaciones.

## Interfaz web

- `/participaciones`: roles en orden alfabético con su resumen («Van todos», «Se turnan», «Siempre: …» o «Sin equipo») y «Agregar rol» para el administrador. `/participaciones/:roleId` muestra el equipo («Administrar equipo»), el interruptor «Una sola persona por servicio», la opción **Van todos / Se turnan** cuando hay dos o más personas y el rol admite varias, la vista previa «Próximos servicios» y «Eliminar rol». Cada cambio se guarda al momento; un integrante solo ve un aviso, porque la pantalla dice quién toca en las próximas fechas.
- Eliminar un rol con servicios futuros que lo usan muestra primero el aviso («N servicios próximos tienen asignaciones…») y solo tras confirmarlo las deja pendientes.
- En el detalle de un servicio, «Participaciones» lista cada rol con su persona o un marcador «Pendiente» con su explicación. Quien edita toca una fila: «Solo este servicio» (predeterminado, «Reemplazar solo aquí») o «Intercambiar turnos», que muestra ambas fechas y personas antes de «Confirmar intercambio». También puede quitar la participación, agregar otra o configurar el rol. Los servicios pasados se ven sin controles.

## Equipo por rol

Cada rol tiene su **equipo**: las personas con ese rol en `roleIds` de su vínculo con la iglesia. Quien administra lo arma desde la pantalla del rol («Administrar equipo»: agregar o quitar, sin entrar a la ficha de cada persona; usa `PUT /api/people/:id/roles` con `{add?, remove?}`: solo los roles que cambian, para no deshacer lo que otra persona guardó; `{roleIds}` reemplaza la lista entera y se conserva para aplicaciones instaladas con una versión anterior). El equipo es lo que se carga en los servicios nuevos, y solo el equipo aparece al cambiar un servicio. Dirigir y predicar son aparte (`canDirect`, `canPreach`).

## Grupos de personas

Cada persona pertenece, **por iglesia** y de forma independiente, a hasta tres grupos: **Grupo de alabanza** (`canPlay`), **Dirige alabanza** (`canDirect`) y **Predica** (`canPreach`, solo si la iglesia usa predicación). Una persona puede estar en uno, en varios o en ninguno (quedan como «personas en general»).

- **Roles musicales solo con grupo de alabanza.** `PUT /api/people/:id/roles` responde `409 Not in worship group` si la persona no está en el grupo (quitar todos los roles siempre se puede). Quien solo dirige o predica no recibe roles de batería, guitarra, etc.
- **Salir del grupo** (`PATCH /api/people/:id {canPlay: false}`) le quita los roles.
- `GET /api/people?role=play|direct|preach` filtra por grupo; la lista de Personas tiene los filtros Todas / Alabanza / Dirección / Predicación con su conteo, y cada fila muestra los roles musicales y las demás funciones.
- El equipo de un rol («Administrar equipo») solo ofrece a quienes están en el grupo de alabanza.
- **Alta con roles y «Gestionar».** En «Persona nueva», al activar «Grupo de alabanza» quien administra marca sus roles musicales en ese momento (el alta guarda la persona y luego `PUT /roles`). Con un filtro de grupo elegido, quien edita ve «Gestionar grupo de alabanza», «Gestionar directores» o «Gestionar predicadores»: una hoja para agregar y quitar personas del grupo y, en alabanza, quien administra edita los roles de cada integrante.
- Migración `20261126120000_church_person_can_play`: quien ya tenía roles musicales queda en el grupo; el resto se marca desde su ficha. Las personas nuevas empiezan sin ningún grupo.

