# Gestión de accesos (API e interfaz)

Implementa los [accesos acordados](producto.md#accesos-acordados) y el [alta de usuarios](producto.md#alta-de-usuarios). La autorización se decide siempre en servidor, leyendo la base de datos en cada petición (no los claims del token): un cambio o una baja surten efecto de inmediato, aunque el token ya esté emitido. Respuestas `Cache-Control: no-store`.

## Qué se implementó

### Cuentas (superadministrador y gestor de cuentas)

| Ruta | Quién | Qué hace |
| --- | --- | --- |
| `GET /api/access` | cualquier sesión | Tus propias capacidades `{ owner, accountManager }`. Solo sirve para decidir qué ofrecer. |
| `GET /api/accounts` | superadmin, gestor | Cuentas (`id`, `email`, capacidades, persona vinculada) y personas sin cuenta, **solo por nombre** (sin teléfono ni iglesias). |
| `POST /api/accounts` `{ email }` | superadmin, gestor | Crea la cuenta en el proveedor, envía la invitación y crea el usuario local **sin iglesia, rol ni capacidad**. Si el correo ya tiene una cuenta responde `409 {"error":"Email registered"}` antes de llamar al proveedor: no se reenvía la invitación ni se duplica nada. |
| `PUT /api/accounts/:userId/person` `{ personId }` | superadmin, gestor | Vincula la cuenta a una persona. `409` si la persona o la cuenta ya están vinculadas. No crea membresías. |
| `DELETE /api/accounts/:userId/person` | superadmin, gestor | Desvincula. Solo quita el vínculo: membresías y capacidades no cambian. |
| `PUT /api/users/:userId/account-manager` `{ enabled }` | solo superadmin | Otorga o retira la capacidad de gestor (ruta previa). |
| `PUT /api/accounts/:userId/library-editor` `{ enabled }` | solo superadmin | Otorga o retira el acceso de editor de biblioteca. |

Quien no tiene la capacidad recibe `404` genérico (no se revela que la ruta existe). Un gestor nunca ve ni toca la cuenta del superadministrador (`404`).

### Todas las personas (solo superadministrador)

Pantalla `/todas-las-personas` (botón «Todas las personas» junto a «Gestionar cuentas» en Ajustes): el directorio de toda la plataforma, con las iglesias de cada persona. Permite crear personas sin iglesia, editar su nombre, teléfono y correo (datos generales, iguales en todas sus iglesias) y asignarlas o quitarlas de cada iglesia, con sus grupos (alabanza, dirección, predicación) y, en alabanza, los roles de esa iglesia. Los administradores de iglesia no ven nada de esto.

API, todo solo para el superadministrador (cualquier otra persona recibe el 404 genérico): `GET /api/platform/people`, `GET /api/platform/churches`, `POST /api/platform/people`, `PATCH /api/platform/people/:personId`, `PUT` y `DELETE /api/platform/people/:personId/churches/:churchId`. Ese `PUT` cambia solo lo que viene (`canPlay`, `canDirect`, `canPreach`, y los roles con `add` y `remove`, o la lista entera con `roleIds`). Eliminar a la persona de toda la plataforma: `GET /api/platform/people/:personId/impact` (cuántos servicios y asignaciones tiene) y `DELETE /api/platform/people/:personId`; sus servicios quedan sin director o predicador y sus asignaciones sin persona (con el aviso «persona eliminada»), pasados incluidos, y se le quita de las listas de habituales y rotaciones. Con cuenta de acceso se rechaza (`409 Has account`). La web lo pide en «Todas las personas» con una confirmación que muestra ese conteo. Quitar a alguien de una sola iglesia sigue siendo «Quitar de {iglesia}» en su ficha, que conserva los servicios pasados. El nombre es único en toda la plataforma, salvo que los dos tengan correo y sea distinto; el mismo correo también cuenta como la misma persona (`409 Name exists`). Lo mismo rige en `POST /api/people` de una iglesia: si la persona está en otra, responde `409` con solo su nombre (`elsewhere`) y se agrega con `reuse: true`. Asignar de nuevo a una iglesia de la que se quitó a la persona reactiva el enlace. Sacarla del grupo de alabanza mientras es habitual o está en una rotación se rechaza (`409 In use`). Pruebas: `apps/api/test/platform-people.integration.ts`.

**Personas duplicadas que ya existen.** `pnpm --filter @plan-lyrics/api db:merge-people` las fusiona en una sola (la que tiene cuenta, si no la más antigua): sus iglesias, servicios, asignaciones y rotaciones pasan a ella, y el teléfono o correo que le falte lo toma de las otras. Sin `--aplicar` solo simula, imprimiendo cada grupo (nombres y correos) para revisarlo. Los grupos con más de una cuenta, o con correos distintos que no permiten asegurar que son la misma persona, se listan como omitidos y no se tocan. Toda la fusión corre en una transacción. Pruebas: `apps/api/test/merge-people.integration.ts`.

### Puerto `IdentityProvider`

`apps/api/src/identity-provider.ts` define `inviteByEmail(email) → { subject }`. La implementación de Clerk usa la Backend API con `CLERK_SECRET_KEY`: busca el usuario por correo (o lo crea sin contraseña) y crea la invitación con `notify`. Es idempotente ante reintentos. Los tests inyectan un doble; la clave nunca se lee ni se registra y los errores del proveedor no se reenvían (`502 Identity provider unavailable`). Sin `CLERK_SECRET_KEY` las rutas de invitación responden `503` y la API avisa al arrancar. No hay registro público: el modo **Invite-only** de Clerk sigue siendo un paso manual (ver [autenticación](autenticacion-api.md)).

### Membresías de la iglesia (administrador)

| Ruta | Qué hace |
| --- | --- |
| `GET /api/members` | Miembros de **la iglesia de la sesión** (rol, persona si pertenece a su directorio) y personas de su directorio con cuenta y sin membresía (candidatas). |
| `POST /api/members` `{ personId, role }` | Da acceso a una persona de su directorio que ya tiene cuenta vinculada. |
| `POST /api/people/:personId/invite` `{ role, email? }` | **Invitar desde la persona** (administrador de la iglesia): si la persona no tiene cuenta, crea la cuenta en el proveedor (que envía la invitación), la vincula a la persona y le da el rol en esta iglesia; si ya tiene cuenta, solo le da el rol. Usa `email` o, si falta, el correo de contacto de la persona (y lo guarda ahí si no tenía). `400 Email required`, `409 Email registered` (ese correo ya tiene una cuenta: no se invita dos veces), `409 Member exists`, `404` si la persona no es del directorio de la iglesia, `502` si el proveedor falla (no queda nada a medias) y `429` pasadas 20 invitaciones por hora por administrador. |
| `PATCH /api/members/:userId` `{ role }` | Cambia el rol (`ADMIN`, `EDITOR`, `MEMBER`). |
| `DELETE /api/members/:userId` | Quita la membresía. La cuenta y la persona no se borran. |

Reglas: la iglesia sale de la sesión (el cuerpo con `churchId` da `400`; los ids de otra iglesia no existen: `404`); solo el administrador de esa iglesia, o el superadministrador con iglesia activa, gestiona (`403` para editor de servicios e integrante; `404` si no tiene iglesia); estas rutas (salvo la invitación desde la persona) **no** crean cuentas, no invitan ni vinculan, y ninguna otorga biblioteca; una iglesia nunca queda sin administrador (`409 Last administrator`, comprobado bajo bloqueo de la iglesia, también ante cambios simultáneos); la membresía del superadministrador no se cambia desde una iglesia (`409 Protected account`); y nada de esto modifica datos de la persona, de modo que una persona compartida con otra iglesia no abre acceso a ella.

### Interfaz (390 px, español)

- **Personas** (ficha y alta): sección «Acceso a la app» con «Invitar a la app» (correo de contacto y rol) o «Dar acceso»; al agregar una persona, el interruptor «Invitar a la app» lo hace en un paso.
- **Accesos** (`/accesos`, desde Ajustes, para administradores): miembros, cambio de rol, quitar con confirmación y agregar entre las candidatas.
- **Cuentas** (`/cuentas`, desde Ajustes o, sin iglesia, desde la pantalla «Sin iglesia asignada»): invitar por correo, vincular o desvincular persona y, solo para el superadministrador, gestor de cuentas y editor de biblioteca.

## Decisiones con criterio restrictivo

- **Editor de biblioteca: solo lo otorga el superadministrador.** El producto deja abierta la decisión; se eligió la lectura más restrictiva. El administrador de iglesia no lo otorga ni lo ve en su pantalla. Cambiarlo es ampliar `PUT /api/accounts/:userId/library-editor` y su prueba.
- **Varias iglesias por cuenta.** La iglesia activa es una de las membresías de la sesión: sin cabecera, con una sola membresía es esa y con varias responde `409 Active church required`; la web manda `X-Church-Id` con la iglesia elegida en el dispositivo y la API solo la acepta si la cuenta pertenece a ella (si no, `404`). `GET /api/me/churches` lista las iglesias de la cuenta con su rol. `POST /api/members` ya acepta cuentas de otra iglesia.
- **Superadministrador y varias iglesias.** `POST /api/churches` (solo superadministrador, sin límite) acepta `{name, addMe?}`: por defecto el superadministrador queda como administrador; con `addMe: false` la iglesia queda aparte. `GET /api/me/churches` le devuelve además las demás con `role: null`. Con `X-Church-Id` de una iglesia a la que no pertenece entra en **modo soporte**: la API lo trata como administrador de esa iglesia (`support: true` en `GET /api/active-church`) y la web lo avisa con una franja fija «Modo soporte» con «Salir». Un no superadministrador con esa cabecera recibe `404`.
- **El administrador invita desde la ficha de la persona** (`POST /api/people/:personId/invite`): crea la cuenta, la vincula y da el rol en una sola acción, siempre sobre una persona de su directorio y con un rol de la iglesia (nunca biblioteca ni gestor de cuentas). Vincular una cuenta ya existente a otra persona sigue siendo del superadministrador o del gestor.
- **El gestor ve personas sin cuenta solo por nombre**, necesarias para vincular; no ve iglesias, teléfonos ni membresías.
- **Desvincular no revoca accesos**: quien desvincula no decide por la iglesia. Un administrador ve la membresía como «Cuenta sin persona vinculada».
- **Iniciar sesión no concede nada**: una cuenta invitada no ve iglesias, miembros ni cuentas hasta que un administrador le dé acceso.
- Las capacidades del superadministrador no se pueden quitar por ninguna ruta; no hay ruta para borrar usuarios.

## Pendientes y no verificado

- **Clerk real no se ha probado.** Los tests de integración usan un doble del puerto y las pruebas unitarias del adaptador usan un doble del cliente. No se ha comprobado con la Backend API real: que `createUser` sin contraseña más `createInvitation` con `ignoreExisting` envíe el correo en modo Invite-only, ni que la persona invitada pueda completar el alta cuando su usuario ya existe. Si ese flujo no funciona, el siguiente paso es invitar sin crear el usuario y crear el usuario local al aceptar (webhook `user.created`).
- Sin límite de ritmo en las invitaciones y sin registro de auditoría de cambios de acceso.
- Decisión de producto abierta: quién otorga el editor de biblioteca y qué capacidades faltan por especificar.
- La interfaz se probó con pruebas de componentes y un doble de `fetch`; no se revisó visualmente a 390 px ni contra la API real.
