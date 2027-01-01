# Pendientes

Lista única de lo que se pidió o se encontró y todavía no se hace. Estar aquí no autoriza a hacerlo ni cambia el alcance: eso lo decide la persona usuaria y vive en [producto](producto.md).

**Cómo se usa:** cuando algo queda para después, agrégalo con su fecha. Cuando se integre a `develop`, quítalo; el historial de Git lo conserva. Si se descarta, quítalo y explica el motivo en el commit.

Última revisión: 2026-12-31.

## Pedido

- **Pasar a General lo que se va armando en cada servicio.** Ya se puede proponer canto por canto; falta definir qué se propone desde el servicio.
- **Vincular los arreglos duplicados que ya existen**, revisándolos uno por uno con la persona usuaria. Es la rebanada 5 de la [biblioteca por iglesia](superpowers/specs/2026-12-13-biblioteca-por-iglesia-design.md).

## Detalles por decidir

- Si General pierde una sección, los setlists de otras iglesias con orden propio dejan de mostrar esa parte sin aviso para ellas. Al aceptar una propuesta se avisa a quien revisa; al quitar una sección editando General, no (2026-12-30).

## Mantenimiento

- **Guía:** la captura `live-controls.png` muestra la barra anterior del modo en vivo, sin título arriba ni el nuevo botón «Ajustes»; tomarla de nuevo (2026-12-31).
- **Columnas viejas:** `Church.usesRotation` y `habitualIds`, `rotationOn`, `mode` y `startsOn` de `RolePlan`, con el enum `RotationMode`. El código ya no las usa; producción ya tiene esa versión (#259, 2026-12-30), así que falta la migración que las borre.
- **Dependencias con avisos de seguridad sin corrección directa:** los que quedan vienen de Prisma, `jsdom` y `typescript-eslint`; revisarlos cuando esos paquetes se actualicen.
- **`pg` 9:** no actualizar hasta que Prisma deje de cargar relaciones en paralelo dentro de una transacción. El código propio ya hace esas consultas una por una.
- **Guía:** la captura `setlist-order.png` muestra la edición anterior del setlist, con línea de tiempo y texto de ayuda; tomarla de nuevo (2026-12-31).
- **Límite de peticiones por minuto:** se cuenta en cada instancia de Vercel, no en total. Prioridad baja.
- **Prueba inestable en la web:** falló 1 de 960 en una corrida y pasó en las siete siguientes; no se capturó cuál (2026-12-30).

## Publicación

- Revisar si todavía existe la rama de Neon `respaldo-antes-release-pr230-2026-12-22` y borrarla si ya no hace falta.

## Sin probar en uso real

- En un teléfono, modo en vivo: que la barra de arriba con el título se quede fija al hacer scroll (2026-12-31).
- En producción y en un teléfono: editar un servicio por sección (lápiz, setlist, participaciones y predicación) con una cuenta real (2026-12-30).
- Proponer un canto a General y aceptarlo con cuentas reales, con la notificación en el teléfono.
- Guardar una predicación y unos roles con una cuenta real, para confirmar que solo viaja lo que cambió.
- En un teléfono: ritmo del metrónomo al oído, enlaces que abren YouTube Music y notificaciones.
- En producción: crear un enlace para compartir, enviar una invitación y guardar cambios.
- Cuenta de integrante sin permiso de edición, en una pantalla de 375 px.
- Publicar un servicio con un canto «por registrar».
