import type { ReactNode } from 'react'
import { Icon, type IconName } from '../ui'
import liveControls from './live-controls.png'
import liveButton from './live-button.png'
import batchList from './batch-directors.png'
import setlistOrder from './setlist-order.png'
import lyricsEditor from './lyrics-editor.png'

/** El mismo ícono que muestra la pantalla, dentro del texto del paso. */
const Glyph = ({ name }: { name: IconName }) => <Icon name={name} width={17} height={17} className="mx-0.5 inline align-[-3px] text-accent" />

export type Step = { text: ReactNode; shot?: { src: string; alt: string } }
/** `needs`: permiso de la iglesia sin el que la parte no se ofrece. */
export type Topic = { id: string; title: string; hint: string; needs?: 'canEdit' | 'canConfigure'; link?: { to: string; label: string }; parts: Array<{ title: string; steps: Step[] }> }

export const TOPICS: Topic[] = [
  {
    id: 'lo-basico', title: 'Lo básico', hint: 'Tus servicios, las letras y el modo en vivo',
    parts: [
      { title: 'Ver tus servicios', steps: [
        { text: <>En <b>Inicio</b> <Glyph name="home" /> el siguiente servicio aparece primero y después los demás.</> },
        { text: 'Cada fecha muestra quién dirige y el equipo, desde que se programa.' },
        { text: 'Toca un servicio para abrirlo. El setlist se ve cuando se publica.' },
        { text: <>Toca el nombre del mes <Glyph name="calendar" /> para ver el calendario.</> },
      ] },
      { title: 'Ver la letra de un canto', steps: [
        { text: 'Abre el servicio.' },
        { text: 'Toca un canto de la lista.' },
        { text: <>Toca <b><Glyph name="music" /> Ver letra</b>.</> },
      ] },
      { title: 'Escuchar los cantos', steps: [
        { text: <>En el servicio, toca <b>Escuchar</b>, junto a <b>Modo en vivo</b>.</> },
        { text: <>Elige <b>YouTube</b> o <b>YouTube Music</b>: se abren todos los cantos, en el orden del servicio.</> },
        { text: 'Para escuchar uno solo, toca el canto: su enlace está junto a la letra.' },
      ] },
      { title: 'Usar el modo en vivo', steps: [
        { text: <>En el servicio, toca <b>Modo en vivo</b>, arriba de la lista de cantos.</>, shot: { src: liveButton, alt: 'Botones «Modo en vivo» y «Escuchar» arriba de la lista de cantos' } },
        { text: <>Cambia de canto con las flechas <Glyph name="right" />. Con <b>Ajustes</b> cambias cómo se ve la letra.</>, shot: { src: liveControls, alt: 'Controles del modo en vivo: flechas, nombre del canto y botón «Ajustes»' } },
      ] },
      { title: 'Recibir avisos', steps: [
        { text: <>En <b>Inicio</b>, toca <b>Activar avisos</b>, o la campanita <Glyph name="bell" /> de arriba. Se activan una vez en cada teléfono.</> },
        { text: 'En iPhone, primero agrega la app a tu pantalla de inicio.' },
      ] },
    ],
  },
  {
    id: 'servicios', title: 'Crear y editar un servicio', hint: 'Uno solo o todo el mes', needs: 'canEdit', link: { to: '/servicios/nuevo', label: 'Ir a crear un servicio' },
    parts: [
      { title: 'Crear un servicio', steps: [
        { text: <>En <b>Inicio</b>, toca <Glyph name="plus" /> y elige <b>Servicio individual</b>.</> },
        { text: <>Elige la fecha y quién va en <b>Dirección</b>.</> },
        { text: <>Toca <b>Crear servicio</b>.</> },
      ] },
      { title: 'Crear todo un mes', steps: [
        { text: <>Toca <Glyph name="plus" /> y elige <b>Lote mensual</b>.</> },
        { text: <>Elige el mes y los días de la semana, y toca <b>Continuar con directores</b>.</> },
        { text: 'Agrega a los directores en el orden en que van. Las flechas cambian el orden.', shot: { src: batchList, alt: 'Lista de directores en orden, con botones para subir, quitar y agregar' } },
        { text: <>Revisa cómo quedan las fechas y toca <b>Confirmar y crear</b>.</> },
      ] },
      { title: 'Cambiar un servicio', steps: [
        { text: <>Abre el servicio y toca el lápiz <Glyph name="edit" /> de la tarjeta.</> },
        { text: <>Cambia lo que necesites y toca <b>Guardar cambios</b>. Ahí mismo está <b>Eliminar servicio</b>.</> },
        { text: <>Más abajo, en <b>Participaciones</b>, toca <b>Editar</b> para ajustar quién toca o canta.</> },
      ] },
    ],
  },
  {
    id: 'canciones', title: 'Setlist y canciones', hint: 'Biblioteca, letra, acordes y tono', needs: 'canEdit', link: { to: '/canciones', label: 'Ir a Canciones' },
    parts: [
      { title: 'Armar el setlist', steps: [
        { text: <>Abre el servicio y toca <b><Glyph name="plus" /> Agregar canto o momento</b>.</> },
        { text: 'Busca el canto y tócalo.' },
        { text: <>Para cambiar el orden, toca <b>Editar</b> junto a <b>Setlist</b>, arrastra con <Glyph name="grip" /> y toca <b>Listo</b>.</>, shot: { src: setlistOrder, alt: 'Setlist en modo de reordenar, con un asa en cada canto' } },
        { text: <>Con <b>Editar</b> abierto, toca un canto para cambiar su <b>Tono</b> o usar <b>Quitar del setlist</b>.</> },
      ] },
      { title: 'Agregar una canción a la biblioteca', steps: [
        { text: <>En <b>Canciones</b> <Glyph name="music" />, toca <Glyph name="plus" />.</> },
        { text: 'Escribe el título y, si quieres, el autor, y guarda.' },
      ] },
      { title: 'Escribir la letra y los acordes', steps: [
        { text: <>Abre la canción y toca <b>Escribir letra</b>, o <b>Pegar canto completo</b> si ya la tienes copiada.</> },
        { text: 'Escribe por secciones. Los acordes van en la línea de arriba de la letra.', shot: { src: lyricsEditor, alt: 'Editor de una canción con una sección de letra y sus acordes arriba' } },
        { text: <>Revisa cómo queda en <b>Así se verá</b> (pestaña Vista previa en el teléfono) y toca <b>Guardar</b>.</> },
        { text: <>Con <b>Publicable</b> activado, la letra se ve en los enlaces para la congregación.</> },
      ] },
    ],
  },
  {
    id: 'compartir', title: 'Compartir', hint: 'Enlaces, imágenes y PDF', needs: 'canEdit', link: { to: '/compartir', label: 'Ir a Compartir' },
    parts: [
      { title: 'Con tu equipo', steps: [
        { text: <>Toca <b>Más</b> <Glyph name="more" /> y luego <b><Glyph name="link" /> Compartir</b>.</> },
        { text: <>Elige <b>Ministerio</b> para mandar el rol de quién dirige y predica, o <b>Predicaciones</b> para quienes predican. No necesitan cuenta.</> },
        { text: 'El enlace de un servicio sigue activo una semana más; el de varias fechas, 15 días después de la última. Puedes revocarlo cuando quieras.' },
        { text: <>También puedes crear <b>Alabanza en imagen</b>, <b>Alabanza en PDF</b> o la <b>Lista mensual de dirección</b>.</> },
      ] },
      { title: 'Con la congregación', steps: [
        { text: <>Abre el servicio, toca <b>Compartir</b> y luego <b>Compartir alabanza</b>.</> },
        { text: 'Muestra los cantos con sus letras publicadas, sin equipos ni directores. Siempre es el mismo enlace para ese servicio.' },
        { text: <>Para compartir todos los cantos de tu iglesia, usa <b>Copiar enlace</b> en <b>Compartir</b>; en <b>Elegir cantos</b> ocultas los que no quieras mostrar.</> },
      ] },
    ],
  },
  {
    id: 'personas', title: 'Personas', hint: 'Agregar e invitar a tu equipo', needs: 'canConfigure', link: { to: '/personas', label: 'Ir a Personas' },
    parts: [
      { title: 'Agregar una persona', steps: [
        { text: <>En <b>Personas</b> <Glyph name="users" />, toca <Glyph name="plus" />.</> },
        { text: 'Escribe su nombre y marca sus roles.' },
        { text: <>Si va a usar la app, activa <b>Invitar a la app</b>, escribe su correo, elige su rol y toca <b>Agregar e invitar</b>.</> },
      ] },
      { title: 'Cambiar a una persona', steps: [
        { text: 'Toca su nombre para abrir la ficha.' },
        { text: 'Ahí cambias sus datos, sus grupos y sus roles musicales.' },
        { text: <>En <b>Acceso a la app</b> puedes invitar a quien todavía no entra.</> },
      ] },
    ],
  },
  {
    id: 'administracion', title: 'Administración', hint: 'Accesos, ajustes y participaciones', needs: 'canConfigure', link: { to: '/ajustes', label: 'Ir a Ajustes' },
    parts: [
      { title: 'Quién puede hacer qué', steps: [
        { text: <>Toca <b>Más</b> <Glyph name="more" />, <b><Glyph name="settings" /> Ajustes</b> y luego <b>Accesos de la iglesia</b>.</> },
        { text: <><b>Integrante</b> solo consulta, <b>Editor de servicios</b> arma servicios y canciones, y <b>Administrador</b> además maneja personas y ajustes.</> },
      ] },
      { title: 'Ajustes de la iglesia', steps: [
        { text: <>En <b>Ajustes</b> defines los días y horas de servicio, si usan predicación y cada cuánto puede repetirse un canto.</> },
        { text: <>Toca <b>Guardar cambios</b>. Los servicios ya creados no cambian.</> },
      ] },
      { title: 'Participaciones', steps: [
        { text: <>Toca <b>Más</b> <Glyph name="more" /> y luego <b><Glyph name="users" /> Participaciones</b>.</> },
        { text: <>Abre un rol y toca <b>Administrar equipo</b> para poner quién lo ocupa.</> },
        { text: <>En <b>En cada servicio</b> elige si van todos o se turnan.</> },
      ] },
    ],
  },
]
