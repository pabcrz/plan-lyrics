# Publicar servicios y avisar a quienes participan

## Intención

El rol del mes (quién dirige cada fecha) ya se comparte como imagen. Lo que quita tiempo es lo que sigue: acordar la lista de cantos por WhatsApp, corregirla, registrar referencias y reenviarla. Se quiere armar el setlist y el equipo en la aplicación, publicar, y que a quienes participan les llegue el aviso.

## El recorrido

1. El director propone los cantos con su enlace ([ya existe](../../compartir.md#propuesta-de-setlist-del-director)): solo puede elegir los que cumplen las reglas de repetición y anticipación.
2. Quien edita acepta la propuesta y ajusta el setlist. Las referencias vienen de la biblioteca.
3. Revisa los roles, que ya vienen llenos.
4. **Publicar y avisar.**

## Metas, no metas y antimetas

- **Metas:** preparar un servicio sin que músicos y directores vean lo que está a medias; publicarlo y avisar con un botón; avisar los cambios posteriores solo a quien afectan.
- **No metas:** publicar o avisar el mes completo, porque cada lista está lista en un momento distinto; cambios a los enlaces de predicación; confirmar asistencia o aceptar y rechazar asignaciones (excluido en [producto](../../producto.md)); correo; WhatsApp automático; recordatorios programados.
- **Antimetas:** que alguien reciba un aviso por cada asignación de un lote mensual, o que corregir un borrador mande avisos.

## Restricciones

- Las asignaciones ya se generan solas con habituales y rotación ([participaciones](../../participaciones.md)). No cambian.
- La aplicación ya es instalable y tiene service worker (`apps/web/public/sw.js`).
- El aviso push solo llega a una persona con cuenta vinculada que lo haya activado. En iPhone, además, la aplicación debe estar en la pantalla de inicio.

## Opciones consideradas

| Opción | A cambio | Decisión |
| --- | --- | --- |
| Borrador oculto, y «Publicar y avisar» | Vuelve un estado que se había quitado por simplificar | **Elegida:** nadie ve cosas a medias |
| Borrador visible con etiqueta | Los músicos podrían confiar en algo que todavía cambia | Descartada |
| Todo publicado y un botón aparte de «Avisar» | Más simple, pero no permite preparar en privado | Descartada |

## Entrega 1: borrador y publicar

- Los servicios nuevos, individuales o de lote, nacen en **borrador**.
- Un borrador lo ven solo administradores y quienes editan servicios. Para los demás no existe: inicio, calendario, agenda, detalle, participaciones, turnos, predicación, setlist y enlaces de alabanza o de congregantes. La regla se aplica en el servidor.
- Los enlaces de predicación sí muestran los borradores: los temas se comparten mucho antes de que exista la lista.
- Quien edita ve la etiqueta «Borrador» y el botón **Publicar** en el servicio.
- Publicar no se deshace; para retirar un servicio se usa «Eliminar servicio», como hoy.
- Al actualizar, los servicios futuros sin cantos quedan en borrador, para poder publicarlos cuando tengan lista. Los pasados y los que ya tienen cantos quedan publicados.

## Entrega 2: avisos push

- Cada persona toca **Activar avisos** una vez por dispositivo y puede desactivarlos.
- El botón pasa a ser **Publicar y avisar**. Cada persona que participa en ese servicio recibe un solo mensaje: «Viernes 18: tocas Batería. Ya está la lista».
- Al tocar el aviso se abre el servicio.
- Si cambian el setlist o las asignaciones de un servicio ya publicado, aparece **Avisar cambios**. Un cambio de lista avisa a todo el equipo; un cambio de asignación, solo a quien entró, salió o cambió de rol. Nunca se envía solo.
- Al publicar, quien edita ve quiénes no recibieron el aviso, con un botón para compartirles el texto por WhatsApp (enlace normal, sin API de pago).
- Si un envío falla, el servicio queda publicado de todos modos y esa persona aparece en la lista de quienes no lo recibieron.

## Decisiones

- Reciben aviso quienes dirigen, tocan o cantan en el servicio, según las etiquetas de su perfil.
- Los predicadores no necesitan la aplicación: usan su enlace de predicación.
- El enlace para proponer cantos funciona con un borrador.

## Lo que queda a quien construye

- Cómo guardar las suscripciones y qué se avisó por última vez (para calcular los cambios).
- La librería de Web Push y sus llaves VAPID como variables de entorno en pruebas y producción.
- Los manejadores `push` y `notificationclick` del service worker.

## Cómo se comprueba

- Un integrante no ve un borrador por ninguna ruta; un editor sí; al publicar aparece para ambos.
- Publicar manda un mensaje por persona, aunque tenga dos roles.
- Cambiar una asignación avisa solo a las personas afectadas; cambiar la lista, a todo el equipo.
- Prueba manual del aviso en un Android y un iPhone reales.
