# Pendientes

Lista única de lo que se pidió o se encontró y todavía no se hace. Estar aquí no autoriza a hacerlo ni cambia el alcance: eso lo decide la persona usuaria y vive en [producto](producto.md).

**Cómo se usa:** cuando algo queda para después, agrégalo con su fecha. Cuando se integre a `develop`, quítalo; el historial de Git lo conserva. Si se descarta, quítalo y explica el motivo en el commit.

Última revisión: 2026-12-29.

## Terminado, sin publicar

- **Metrónomo en la pantalla del canto** (pedido el 2026-12-18).
- **Predicación y roles guardan solo lo que cambió**, para no pisar lo que guardó otra persona (auditoría del 2026-12-29).

## Pedido

- **Propuestas de cantos de una iglesia a General.** La iglesia envía la solicitud, llega un aviso a quien administra la plataforma y esa persona la acepta (como reemplazo o como otra versión) o la rechaza. Solo existe la tabla `SongProposal`, sin rutas ni pantallas. Pedido el 2026-12-13 y el 2026-12-18.
- **Pasar a General lo que se va armando en cada servicio.** Depende de lo anterior.
- **Vincular los arreglos duplicados que ya existen**, revisándolos uno por uno con la persona usuaria. Es la rebanada 5 de la [biblioteca por iglesia](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md).

## Detalles por decidir

- En escritorio, «Nueva predicación» ocupa todo el ancho; en Canciones y Personas el botón va arriba a la derecha (2026-12-12).
- En la pantalla del canto, con «Tono y vista» abierto, el tono base aparece tres veces (2026-12-12).
- Quien toca en un tono distinto del que suena no ve «Guardar este tono» y la pantalla no explica por qué (2026-12-22).

## Mantenimiento

- **Dependencias con avisos de seguridad:** subir `pnpm` a 12.10.0 y `hono` a 4.13.26. Los demás avisos dependen de Prisma.
- **Turnos:** quitar el modo «por día» y la fecha de inicio de `participation-rules.ts`; solo los usan las pruebas.
- **Columnas viejas:** `Church.usesRotation` y `habitualIds`, `rotationOn`, `mode` y `startsOn` de `RolePlan`. Primero se quitan los usos, se publica y después se borran con una migración.
- **Nombres sin uso:** `NewLinkBody`, `statusText`, `sameRestriction` y `beatMs`.
- **`Field` pone la ayuda en un `<p>`** y la de «Notas internas» es una lista: React avisa en desarrollo.
- **Consultas simultáneas dentro de una transacción:** `pg` 9 dejará de admitirlas; revisar antes de actualizar.
- **Límite de peticiones por minuto:** se cuenta en cada instancia de Vercel, no en total. Prioridad baja.

## Publicación

- **Producción está atrás de `develop`:** faltan la propuesta que llega al borrador y los arreglos de «Escuchar». Antes de fusionar a `main` van el respaldo de Neon y la migración `20261224120000_proposal_to_draft`; ver [despliegue](despliegue.md).
- Revisar si todavía existe la rama de Neon `respaldo-antes-release-pr230-2026-12-22` y borrarla si ya no hace falta.

## Sin probar en uso real

- En un teléfono: ritmo del metrónomo al oído, enlaces que abren YouTube Music y notificaciones.
- En producción: crear un enlace para compartir, enviar una invitación y guardar cambios.
- Cuenta de integrante sin permiso de edición, en una pantalla de 375 px.
- Publicar un servicio con un canto «por registrar».
