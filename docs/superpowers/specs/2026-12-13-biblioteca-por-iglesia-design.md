# Biblioteca General y repertorio por iglesia

Fecha: 2026-12-13. Estado: diseño en revisión, sin implementar.

## Para qué

Hoy hay una sola biblioteca y quien administra o edita servicios en cualquier iglesia la modifica para todas. Cada iglesia canta un repertorio distinto y a veces con otra letra o acordes. Queremos una base común que se nutra entre todas, sin que una iglesia cambie lo que ven las demás.

## Cómo funciona

- **General:** la base común.
- **Mi iglesia:** el repertorio de cada iglesia. Se llena solo al poner un canto en un setlist, o a mano con «Agregar a Mi iglesia».
- Un canto agregado es una **referencia** a General: las mejoras de General llegan solas.
- Al **editarlo**, la iglesia obtiene su **copia** y deja de recibir esas mejoras.
- Una iglesia puede **crear cantos propios**. Cada canto nuevo genera una **solicitud** para agregarlo a General.
- Una iglesia puede **solicitar** que su versión editada reemplace a la de General.
- Cada iglesia marca sus cantos como **«Nuevo»**, aunque ya existan en General.

## Objetivos

- Buscar filtrando entre «Mi iglesia» y «General».
- Que una iglesia edite sin afectar a las demás.
- Que el superadministrador apruebe todo lo que entra a General desde una iglesia y pueda editar General y los cantos de cualquier iglesia.

## Fuera de alcance

- Subir archivos ChordPro desde la app.
- Comparar o fusionar versiones, o avisar a una iglesia que General cambió después de su copia.
- Historial de versiones.
- Tipos de sección y sufijos de acordes por iglesia: siguen siendo comunes.

## Permisos

| Quién | General | Cantos de su iglesia | Solicitudes |
| --- | --- | --- | --- |
| Superadministrador | edita | edita los de cualquier iglesia | aprueba o rechaza |
| Editor de biblioteca | edita | según su rol en la iglesia | no aprueba |
| Administrador y editor de servicios | solo lee | edita | envía |
| Integrante | solo lee | solo lee | — |

Cambio respecto a hoy: administradores y editores de servicios dejan de editar General. Un canto propio o una copia solo los ve su iglesia (y el superadministrador), y los enlaces públicos de sus servicios.

## Enfoques

1. **Copia al editar (elegido).** La iglesia referencia el canto de General; al editar se crea un canto suyo ligado al original y sus referencias pasan a la copia. Setlists, enlaces y vista sin conexión siguen apuntando a un solo `songId`.
2. **Capa encima.** Un solo canto y diferencias guardadas por iglesia. No hay que reapuntar nada, pero cada lectura de letra tendría que saber la iglesia; un olvido muestra la versión equivocada.

## Reglas

**Qué crea la copia:** cambiar título, autor, BPM, enlaces, tonalidad base, letra, acordes u orden. La marca «Nuevo», la visibilidad para la congregación y el tono o la nota de un servicio no la crean.

**Al crear la copia**, en una sola transacción, en la iglesia que edita:

- Los setlists (pasados y futuros) y las propuestas de enlace apuntan a la copia, así que el historial de uso y las reglas de repetición se conservan.
- El tono y la nota personales de sus integrantes se **copian** (una persona puede estar en dos iglesias).
- Un cambio pendiente enviado sin conexión con el `songId` de General se aplica a la copia.

**Datos por iglesia:** «Nuevo» pasa del canto al vínculo iglesia–canto. «Visible para la congregación» también lo hará, pero en la entrega de la lista pública (ver abajo); mientras tanto sigue en el canto y es global.

**Duplicados:** título y autor son únicos dentro de General y dentro de cada iglesia. Una copia puede conservar los de su original.

**Solicitudes:**

- El superadministrador ve la lista, abre la versión de la iglesia y aprueba o rechaza.
- Canto nuevo aprobado: ese mismo canto pasa a General y la iglesia queda referenciándolo.
- Edición aprobada: la letra de General se reemplaza, la iglesia vuelve a referenciar General y su copia se elimina. Las demás iglesias que referencian reciben el cambio; las que tienen copia no.
- Rechazada: el canto sigue en la iglesia sin cambios.
- Si la iglesia vuelve a editar antes de la resolución, se revisa la versión actual; aprobar una versión que ya cambió se rechaza, como hoy al guardar una letra.

En código se llaman «solicitudes», porque «propuesta» ya nombra los enlaces para sugerir cantos.

**Buscador:** la pantalla Canciones abre en «Mi iglesia», con filtro para «General». Al agregar a un setlist se busca en ambas, con «Mi iglesia» primero. Un canto de General que la iglesia ya copió no se muestra dos veces. «Quitar de Mi iglesia» solo aplica a referencias y no toca setlists.

**Selección múltiple:** en la pantalla Canciones se pueden marcar varios cantos, también después de buscar o filtrar, y aplicar de una vez «Agregar a Mi iglesia». En la entrega de la lista pública se suman «Visible para la congregación» y «Ocultar para la congregación»; cambiar la visibilidad de un canto de General que la iglesia aún no tiene lo agrega a Mi iglesia. La usan quienes pueden editar los cantos de su iglesia.

**Lista pública para la congregación:** debe mostrar solo los cantos de Mi iglesia marcados como visibles (decisión del superadministrador). Hoy `/cantos` es una sola lista para toda la plataforma, sin saber de qué iglesia es quien la abre, así que esto exige una dirección pública propia por iglesia. Va en una entrega aparte; hasta entonces `/cantos` queda como hoy. Al llegar esa entrega, la lista de cada iglesia se reduce a los cantos que ya usó y se completa con la selección múltiple.

**Lo que no cambia:** la descarga sin conexión y los enlaces para proponer cantos siguen mostrando todo lo que la iglesia puede ver.

## Datos existentes

- Todos los cantos actuales quedan en General.
- Cada iglesia empieza con los cantos que aparecen en sus setlists.
- La marca «Nuevo» actual se copia a esos vínculos. La columna anterior no se borra en la entrega 1 para poder volver atrás.

## Entregas

1. **Mi iglesia y filtro:** vínculo iglesia–canto, llenado inicial y automático, filtro, marca «Nuevo» por iglesia y selección múltiple para agregar a Mi iglesia.
2. **Edición propia:** copia al editar, cantos propios, permisos nuevos, selector de iglesia para el superadministrador.
3. **Solicitudes:** envío, revisión y aprobación.
4. **Lista pública por iglesia:** dirección pública de cada iglesia, «visible» por iglesia y las acciones de visibilidad en la selección múltiple.

Cada entrega se publica sola. La 1 no cambia quién edita. El orden de la 4 es libre.

## Riesgos

- Toda lectura de cantos debe filtrar por iglesia (lista, letra, descarga, enlaces): es control de acceso y lleva pruebas de aislamiento.
- La copia reapunta datos existentes y la migración modifica la base: requieren pruebas con datos y respaldo previo.

## Documentos por actualizar

[producto.md](../../producto.md) (hoy dice que no se clonan canciones por iglesia), [letras.md](../../letras.md) y [accesos.md](../../accesos.md).

## Queda para quien implemente

Esquema exacto de las tablas, rutas de la API y disposición de las pantallas, siguiendo los componentes actuales.
