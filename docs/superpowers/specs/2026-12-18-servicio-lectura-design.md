# Rediseño de la vista de servicio: lectura, compartir y metrónomo

Fecha: 2026-12-18 · Estado: pendiente de aprobación

## Intención

Quien administra o edita ve hoy, al abrir un servicio, toda la superficie de edición (asas, «Agregar canto», avisos, participaciones, predicación). Para las personas que se integran, y para cuando solo se quiere consultar, es demasiada información. Se busca que el servicio se **lea** primero y se **edite** a propósito, que compartirlo sea inmediato y que quien toca la batería pueda escuchar el tempo antes de empezar.

## Alcance

Tres piezas independientes, cada una en su propia PR a `develop`, en este orden:

1. **Vista de lectura** del servicio, con interruptor «Editar».
2. **Compartir desde el servicio:** crear enlace y exportar imagen de ese servicio.
3. **Metrónomo** por canción, en el servicio y en el modo en vivo.

### Fuera de alcance

- Guardar el BPM movido (es temporal; no toca la biblioteca ni el servicio).
- Compás, acento en el primer tiempo, subdivisiones y «tap tempo».
- Cambios en la API, el modelo de datos o los permisos.
- Cambiar lo que ven los integrantes sin permiso de edición (su vista ya es de lectura).

### Anti-objetivos

- Que editar se vuelva más difícil de encontrar o más lento para quien lo hace a diario.
- Que el metrónomo suene sin que alguien lo active, o siga sonando al cambiar de canto o salir.

## Enfoque elegido

**Mismo componente con interruptor «Editar»** (decisión de la persona usuaria). Descartado: una ruta aparte `/servicios/:id/editar`, que obliga a partir `ServicePage.tsx` (437 líneas) y revisar rutas, avisos y pruebas para el mismo resultado visible. Costo aceptado: el botón «atrás» no distingue lectura de edición.

## Pieza 1: vista de lectura

- Solo cambia para quien tiene `canEdit`. Quien no edita ve lo mismo que hoy.
- Lectura muestra: estado, título, fecha y hora, quién dirige y quién predica, tema, setlist y los enlaces de cada canto como **enlaces abribles** (hoy son texto con el nombre de la plataforma).
- Lectura oculta: asas y «Reordenar», «Agregar canto o momento», «Asignar director», avisos al equipo (`ServiceNotice`), participaciones, predicación y la nota «Lo interno no se publica».
- **Se conserva visible** el aviso de propuesta pendiente (`PendingProposal`): es algo accionable que no debe esconderse.
- Un botón «Editar» (solo con `canEdit`) activa el modo actual, sin cambiar de ruta; en edición el mismo botón pasa a «Listo» y vuelve a lectura. El modo no se recuerda: cada visita arranca en lectura.
- Tocar una canción en lectura abre la hoja en modo «Ver».

## Pieza 2: compartir desde el servicio

- En la cabecera, junto a «Editar»: **Compartir enlace** y **Exportar imagen**, solo para quien edita (igual que `/compartir`).
- **Compartir enlace:** crea un enlace de ese servicio con `POST /api/share-links` (`scope: service`) y abre la hoja «Enlace creado» ya existente (copiar o compartir). La versión del enlace (alabanza, completo, congregantes) y sus bloques se eligen en la propia hoja de creación, que se reutiliza con el servicio ya fijado.
- **Exportar imagen:** reutiliza `documents.ts` y la pantalla de «Setlist en imagen» con el servicio preseleccionado; descargar o compartir con el menú del sistema.
- No se crean rutas ni endpoints nuevos.

## Pieza 3: metrónomo

- **Sonido:** Web Audio API, sin dependencias, con un clic corto y programación por adelantado (`setTimeout` corto más `AudioContext.currentTime`) para que el pulso no se desfase. El contexto se crea al primer toque (requisito de iOS).
- **Control:** play/pausa, − y + (de 1 en 1; mantener pulsado acelera) y el número editable. Rango de 20 a 300, igual que el BPM de la biblioteca. Un destello visible marca cada pulso.
- **BPM inicial:** el de la canción. Mover el valor es **temporal**: al cambiar de canto, cerrar el panel o salir, se detiene y vuelve al de la biblioteca.
- **En el servicio (ensayo):** en la fila de cada canción con BPM, un botón de play que abre el panel.
- **En modo en vivo (objetivo principal):** un botón de metrónomo en la barra de controles inferior abre un panel compacto sobre ella. Se activa solo a mano, nunca solo. Mientras suena, un indicador pequeño queda visible también en modo lectura, para poder detenerlo sin salir de él.
- **Canción sin BPM:** el botón aparece deshabilitado con «Sin BPM» (mi decisión: no se inventa un tempo).
- El BPM sigue siendo interno: la vista pública no cambia.

## Restricciones

- Funciona sin conexión (todo es local) y respeta la pantalla encendida del modo en vivo.
- Accesibilidad: controles de 44 px, etiquetas en español, el destello no es la única señal (el estado se anuncia) y se respeta `prefers-reduced-motion`.
- Textos de interfaz en español de México, con tú.
- Actualizar la [guía de usuarios nuevos](../../../docs/README.md) y los docs de [compartir](../../compartir.md) y [servicios](../../servicios-calendario.md) donde cambie lo descrito.

## Verificación

- Pruebas de componente: lectura oculta lo de edición y «Editar» lo devuelve; un integrante no cambia; el enlace crea con `scope: service`; el metrónomo se detiene al cambiar de canto y no guarda el BPM movido.
- La lógica del tempo (límites 20 a 300, intervalo = 60 000 / BPM) en una función pura probada.
- Verificación visual a 390 px y en escritorio.

## Queda a criterio de quien construye

Íconos, tamaño del destello, sonido exacto del clic, y cómo reutilizar la hoja de creación de enlace sin duplicarla.
