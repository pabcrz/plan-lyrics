# Pendientes

Lista única de lo que se pidió o se encontró y todavía no se hace. Estar aquí no autoriza a hacerlo ni cambia el alcance: eso lo decide la persona usuaria y vive en [producto](producto.md).

**Cómo se usa:** cuando algo queda para después, agrégalo con su fecha. Cuando se integre a `develop`, quítalo; el historial de Git lo conserva. Si se descarta, quítalo y explica el motivo en el commit.

Última revisión: 2026-12-29.

## Terminado, sin publicar

- **Metrónomo en la pantalla del canto** (pedido el 2026-12-18).
- **Predicación y roles guardan solo lo que cambió**, para no pisar lo que guardó otra persona (auditoría del 2026-12-29).
- **Propuestas de cantos de una iglesia a General**, con aviso y pantalla de revisión (pedido el 2026-12-13 y el 2026-12-18).

## Pedido

- **Pasar a General lo que se va armando en cada servicio.** Ya se puede proponer canto por canto; falta definir qué se propone desde el servicio.
- **Vincular los arreglos duplicados que ya existen**, revisándolos uno por uno con la persona usuaria. Es la rebanada 5 de la [biblioteca por iglesia](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md).

## Detalles por decidir

- En escritorio, «Nueva predicación» ocupa todo el ancho; en Canciones y Personas el botón va arriba a la derecha (2026-12-12).
- En la pantalla del canto, con «Tono y vista» abierto, el tono base aparece tres veces (2026-12-12).
- Quien toca en un tono distinto del que suena no ve «Guardar este tono» y la pantalla no explica por qué (2026-12-22).
- El [plan de producto](producto.md) todavía describe turnos por día de la semana, el interruptor «Usa rotación de turnos» y una fecha de referencia. La aplicación usa el equipo de cada rol con una sola secuencia. Falta confirmar que el plan se actualice así (2026-12-29).
- Al reemplazar un canto de General con un título y autor que ya tiene otro, se acepta sin avisar del repetido; al editar sí se avisa (2026-12-29).
- Si la versión que reemplaza un canto de General ya no tiene una sección, los setlists de otras iglesias con orden propio pierden esa parte sin aviso. Al quitar una sección editando General pasa lo mismo (2026-12-30).
- Si el original deja de estar en General mientras alguien propone un arreglo, la pantalla pide reintentar en lugar de explicar que falta el original (2026-12-30).
- La iglesia ve en el canto si su propuesta a General sigue en revisión o no se aceptó, pero no recibe una notificación con la decisión (2026-12-29).

## Mantenimiento

- **Columnas viejas:** `Church.usesRotation` y `habitualIds`, `rotationOn`, `mode` y `startsOn` de `RolePlan`, con el enum `RotationMode`. El código ya no las usa; se borran con una migración cuando producción tenga esa versión.
- **Dependencias con avisos de seguridad sin corrección directa:** los que quedan vienen de Prisma, `jsdom` y `typescript-eslint`; revisarlos cuando esos paquetes se actualicen.
- **`pg` 9:** no actualizar hasta que Prisma deje de cargar relaciones en paralelo dentro de una transacción. El código propio ya hace esas consultas una por una.
- **Límite de peticiones por minuto:** se cuenta en cada instancia de Vercel, no en total. Prioridad baja.
- **Aviso de más al crear la versión de una iglesia:** el último aviso enviado guarda el id del canto anterior, así que un servicio ya publicado puede ofrecer avisar que «cambió la lista». Al reemplazar en General ya se evita; falta en `churchVersion` (2026-12-29).

## Publicación

- **Producción está atrás de `develop`:** faltan la propuesta que llega al borrador y los arreglos de «Escuchar». Antes de fusionar a `main` van el respaldo de Neon y la migración `20261224120000_proposal_to_draft`; ver [despliegue](despliegue.md).
- Revisar si todavía existe la rama de Neon `respaldo-antes-release-pr230-2026-12-22` y borrarla si ya no hace falta.

## Sin probar en uso real

- Proponer un canto a General y aceptarlo con cuentas reales, con la notificación en el teléfono.
- En un teléfono: ritmo del metrónomo al oído, enlaces que abren YouTube Music y notificaciones.
- En producción: crear un enlace para compartir, enviar una invitación y guardar cambios.
- Cuenta de integrante sin permiso de edición, en una pantalla de 375 px.
- Publicar un servicio con un canto «por registrar».
