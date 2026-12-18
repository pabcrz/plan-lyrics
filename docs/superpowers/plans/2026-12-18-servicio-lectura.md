# Servicio en lectura, compartir y metrónomo: plan de implementación

> **Para quien implemente:** usa superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans. Los pasos usan casillas `- [ ]`.

**Meta:** que el servicio se lea primero y se edite a propósito, que compartirlo sea inmediato y que haya un metrónomo temporal por canción (servicio y modo en vivo).

**Arquitectura:** todo es front-end (`apps/web`); no hay cambios de API ni de datos. La lectura es un estado local de `ServicePage`; compartir reutiliza las pantallas existentes preseleccionando el servicio por `?servicio=`; el metrónomo es un motor Web Audio puro (`metronome.ts`) con un hook y un panel presentacional que usan el servicio y el modo en vivo.

**Tecnología:** React, react-router, Vitest + Testing Library (`cd apps/web && pnpm vitest run <archivo>`).

**Spec:** [2026-12-18-servicio-lectura-design.md](../specs/2026-12-18-servicio-lectura-design.md)

## Restricciones globales

- Textos de interfaz en español de México, con «tú»; sin voseo.
- Solo cambia la vista de quien tiene `canEdit`; quien no edita ve lo mismo que hoy.
- Sin cambios de API, modelo de datos ni permisos. El BPM movido es temporal y nunca se envía al servidor.
- BPM válido: entero de 20 a 300 (igual que `readBpm` en `songs/SongForm.tsx`).
- Controles táctiles de 44 px; respetar `prefers-reduced-motion`.
- Commits convencionales en español, uno por tarea, **sin** «Co-Authored-By» ni atribución de IA (regla de la persona usuaria). Tres PR a `develop` (merge commit), cada una desde `develop` ya actualizado tras fusionar la anterior: `feat/servicio-lectura`, `feat/servicio-compartir`, `feat/metronomo`. Push y PR solo cuando la persona lo autorice.
- Datos de prueba ficticios; ninguna letra ni título de la biblioteca real.

## Enfoque de revisión (casos que ninguna tarea cubría por sí sola)

1. Un servicio **cancelado** o **de otra iglesia**: en lectura no debe aparecer «Compartir» (el servidor lo rechazaría). Test en Tarea 4.
2. Un servicio **pasado**: «Compartir enlace» no se ofrece (la API responde `Scope in the past`); «Exportar imagen» sí. Test en Tarea 4.
3. Canción **sin BPM**: botón de metrónomo deshabilitado, nunca suena. Test en Tarea 6.
4. **Cambiar de canto** o **desmontar** con el metrónomo sonando: se detiene y el BPM vuelve al de la biblioteca. Tests en Tareas 5 y 7.
5. Escribir un BPM **fuera de rango o no numérico**: no se aplica y se conserva el último válido. Test en Tarea 5.

---

## PR 1 · `feat/servicio-lectura`

### Tarea 1: modo lectura con interruptor «Editar»

**Archivos:** modificar `apps/web/src/setlist/ServicePage.tsx`; probar en `apps/web/src/setlist/ServicePage.test.tsx`.

**Interfaces:** produce `SetlistSection({ setlist, editable })` (nuevo prop `editable: boolean`, ya combinado con el modo). Nada que consumir.

- [ ] **Paso 1: pruebas que fallan** (tres, usando los helpers existentes del archivo, con `canEdit: true`):
  - `lectura oculta lo de edición`: no hay «Agregar canto o momento», «Editar servicio», «Propuesta del director», «Reordenar», ni los textos «Participaciones» y «Predicación»; sí está el botón «Editar» y el título, el director y las canciones.
  - `«Editar» muestra la edición y «Listo» vuelve a lectura`: tras pulsar «Editar» aparecen «Agregar canto o momento» y «Editar servicio» y el botón dice «Listo»; al pulsarlo desaparecen.
  - `quien no edita no cambia`: con `canEdit: false` no existe el botón «Editar» ni «Listo» y la pantalla se ve igual que antes (las pruebas existentes de integrante siguen verdes).
- [ ] **Paso 2: ejecutar y ver el fallo:** `cd apps/web && pnpm vitest run src/setlist/ServicePage.test.tsx` → FAIL en las tres nuevas.
- [ ] **Paso 3: implementar en `Screen`:** estado `const [edit, setEdit] = useState(false)`; `const editable = Boolean(setlist?.canEdit) && edit` (se reinicia al cambiar de servicio porque `Screen` ya se remonta por `serviceId`; si no, usar `key={serviceId}`). Con `canEdit && !edit` (lectura de editor): ocultar `ServiceNotice`, «Editar servicio», «Propuesta del director», `ServiceParticipations` y `PreachingSection`; **mantener** `PendingProposal`. `Heading` recibe `onAssign` solo si `editable`. `SetlistSection` usa `editable` donde hoy usa `canEdit` (asas, «Reordenar», «Agregar canto o momento», `InternalNotice`, `EditSheet canEdit`, «Agregar canto» del momento). Botón de cabecera «Editar» (`Icon edit`) si `setlist.canEdit && !edit`, y «Listo» si `edit`. Para quien no edita, ningún cambio.
- [ ] **Paso 4: ejecutar y ver que pasa:** mismo comando → PASS (todo el archivo).
- [ ] **Paso 5: commit:** `feat(servicio): vista de lectura con interruptor Editar`

### Tarea 2: enlaces abribles en la lectura

**Archivos:** modificar `apps/web/src/setlist/ServicePage.tsx` (función `songRow`); probar en `ServicePage.test.tsx`.

- [ ] **Paso 1: prueba que falla** `en lectura los enlaces de la canción se abren`: una canción con `links: ['https://youtu.be/abc']` muestra un `<a>` «Abrir en YouTube» con `href` igual al enlace, `target="_blank"` y `rel="noopener noreferrer"`; en modo edición ese `<a>` no está (sigue el texto de origen).
- [ ] **Paso 2: ejecutar y ver el fallo.**
- [ ] **Paso 3: implementar** en `songRow`: cuando `!editable`, debajo del botón de la fila, un `<div>` hermano con un `<a>` por cada elemento de `entryLinks(entry)` (reutilizar `entryLinks`; no anidar un `<a>` dentro del `<button>`). Mismo estilo que `LinksField` en `songs/SongForm.tsx` (ícono `link` + origen).
- [ ] **Paso 4: ejecutar:** PASS.
- [ ] **Paso 5: documentar y commit.** Añadir en `docs/servicios-calendario.md` una sección breve «Vista de lectura del servicio» (qué se oculta, «Editar»/«Listo», propuesta pendiente visible) y commit: `feat(servicio): enlaces de canciones abribles en la lectura`.

---

## PR 2 · `feat/servicio-compartir`

### Tarea 3: «Enlace del ministerio» con servicio preseleccionado

**Archivos:** modificar `apps/web/src/share/NewLinkPage.tsx`; probar en `apps/web/src/share/SharePage.test.tsx`.

- [ ] **Paso 1: pruebas que fallan:** abriendo `/compartir/enlace?servicio=s1`, queda elegido «Un servicio» con ese servicio y el POST lleva `scope: { kind: 'service', serviceId: 's1' }`; al terminar («Listo» de «Enlace creado») vuelve a `/servicios/s1` y no a `/compartir`; sin `?servicio=` todo sigue igual.
- [ ] **Paso 2: ejecutar y ver el fallo:** `pnpm vitest run src/share/SharePage.test.tsx`.
- [ ] **Paso 3: implementar:** leer `useSearchParams()[0].get('servicio')`; valor inicial de `kind` = `'service'` y de `serviceId` = ese id cuando exista; `back` del `PageHeader` y `onDone` de `CreatedSheet` apuntan a `/servicios/<id>` en ese caso.
- [ ] **Paso 4: ejecutar:** PASS.
- [ ] **Paso 5: commit:** `feat(compartir): crear enlace de un servicio desde su pantalla`

### Tarea 4: botones «Compartir enlace» y «Exportar imagen» en el servicio

**Archivos:** modificar `ServicePage.tsx`, `apps/web/src/share/DocumentPage.tsx` (`SetlistPick`), `ServicePage.test.tsx`, `DocumentPage.test.tsx`.

**Interfaces:** consume la ruta `/compartir/enlace?servicio=<id>` (Tarea 3); produce `/compartir/documento/imagen?servicio=<id>`.

- [ ] **Paso 1: pruebas que fallan:**
  - ServicePage: con `canEdit`, en lectura hay enlaces «Compartir enlace» (`href` `/compartir/enlace?servicio=<id>`) y «Exportar imagen» (`/compartir/documento/imagen?servicio=<id>`). No aparecen para quien no edita. Servicio **cancelado** o de **otra iglesia**: ninguno. Servicio **pasado**: solo «Exportar imagen».
  - DocumentPage: `/compartir/documento/imagen?servicio=s2` abre con ese servicio elegido (en lugar del próximo).
- [ ] **Paso 2: ejecutar y ver el fallo.**
- [ ] **Paso 3: implementar:** en la cabecera, junto a «Editar», dos `Link` con `Icon share`/`image`. En `SetlistPick`, el estado inicial de `pick` sale de `?servicio=`.
- [ ] **Paso 4: ejecutar:** ambos archivos PASS.
- [ ] **Paso 5: documentar y commit.** Actualizar `docs/compartir.md` (entrada «Desde el servicio» en «Interfaz web»). Commit: `feat(servicio): compartir enlace y exportar imagen desde el servicio`.

---

## PR 3 · `feat/metronomo`

### Tarea 5: motor del metrónomo

**Archivos:** crear `apps/web/src/setlist/metronome.ts` y `metronome.test.ts`.

**Interfaces — produce:**
```ts
export const BPM_MIN = 20, BPM_MAX = 300
export function clampBpm(value: number): number            // redondea y limita a 20–300
export function readTempo(text: string): number | null     // entero de 20 a 300; si no, null
export const beatMs = (bpm: number): number                // 60000 / bpm
export function createMetronome(options?: { audio?: () => AudioContext }): { start(bpm: number, onBeat?: () => void): void; setBpm(bpm: number): void; stop(): void; readonly running: boolean }
```

- [ ] **Paso 1: pruebas que fallan:** `clampBpm(10)=20`, `clampBpm(500)=300`, `clampBpm(72.4)=72`; `readTempo('72')=72`, `readTempo('19')=null`, `readTempo('301')=null`, `readTempo('7a')=null`, `readTempo('')=null`; `beatMs(60)=1000`, `beatMs(120)=500`. Con un `AudioContext` falso y temporizadores falsos: `start(120)` programa un clic y `onBeat` suena ~cada 500 ms; `setBpm(60)` cambia el intervalo sin reiniciar; `stop()` deja de programar y `running` es `false`; `start` dos veces no duplica pulsos.
- [ ] **Paso 2: ejecutar y ver el fallo:** `pnpm vitest run src/setlist/metronome.test.ts`.
- [ ] **Paso 3: implementar** con programación por adelantado (`setTimeout` de ~25 ms que agenda osciladores de 30 ms en `audio.currentTime` hasta ~100 ms adelante). El `AudioContext` se crea (o reanuda) dentro de `start`, que se llama desde un toque. Comentario `shortcut:` si no hay acento ni compás.
- [ ] **Paso 4: ejecutar:** PASS.
- [ ] **Paso 5: commit:** `feat(metronomo): motor de tempo con Web Audio`

### Tarea 6: hook, panel y metrónomo en la fila del servicio

**Archivos:** crear `apps/web/src/setlist/MetronomePanel.tsx` y `MetronomePanel.test.tsx`; modificar `ServicePage.tsx`.

**Interfaces — consume** Tarea 5. **Produce:**
```ts
export function useMetronome(songBpm: number | null | undefined): { bpm: number | null; setBpm(value: number): void; running: boolean; toggle(): void; stop(): void }
export function MetronomePanel(props: { metronome: ReturnType<typeof useMetronome>; label: string }): JSX.Element
```
`bpm` inicia en `songBpm`; se reinicia y se detiene si `songBpm` cambia o el componente se desmonta. No hay efecto de red.

- [ ] **Paso 1: pruebas que fallan** (motor simulado con `vi.mock('./metronome')`):
  - el panel muestra el BPM inicial; «Iniciar» llama `start(72)` y pasa a «Detener»; «+» y «−» cambian de 1 en 1 con `setBpm`; escribir `80` lo aplica; `19`, `301` o `abc` se rechazan y se conserva el valor previo.
  - desmontar con sonido llama `stop()`.
  - en `ServicePage`: una canción con `bpm: 72` muestra el botón «Metrónomo de <título>» que abre el panel; una **sin BPM** lo muestra deshabilitado («Sin BPM»); mover el BPM no dispara ninguna petición (`fetch` no se llama).
- [ ] **Paso 2: ejecutar y ver el fallo.**
- [ ] **Paso 3: implementar** el hook sobre `createMetronome` y el panel con controles de 44 px, etiquetas en español, destello por pulso (desactivado con `prefers-reduced-motion`; el estado también se anuncia con `role="status"`). En `songRow`, un botón hermano del botón de la fila (ícono `music`) que muestra/oculta el panel dentro del `<li>`; el panel tiene `key={entry.id}` para reiniciarse.
- [ ] **Paso 4: ejecutar:** PASS.
- [ ] **Paso 5: commit:** `feat(metronomo): metrónomo por canción en el servicio`

### Tarea 7: metrónomo en el modo en vivo

**Archivos:** modificar `apps/web/src/setlist/LivePage.tsx`; probar en `apps/web/src/setlist/LivePage.test.tsx`.

**Interfaces:** consume `useMetronome` y `MetronomePanel` (Tarea 6).

- [ ] **Paso 1: pruebas que fallan:** en la barra «Controles en vivo» hay «Metrónomo» (deshabilitado con «Sin BPM» si la canción actual no tiene BPM); al abrirlo se ve el panel con el BPM de la canción; pulsar «Iniciar» suena y **no** empieza solo al abrir; al pasar a otra canción se detiene y el BPM vuelve al de la nueva; en modo lectura (letra sin barras) mientras suena queda visible el botón «Detener metrónomo» y al pulsarlo se detiene; no hay peticiones por mover el BPM.
- [ ] **Paso 2: ejecutar y ver el fallo:** `pnpm vitest run src/setlist/LivePage.test.tsx`.
- [ ] **Paso 3: implementar** en `Songs`: `const metronome = useMetronome(current?.song?.bpm)` con `key`/efecto atado a `currentId` para detenerlo al cambiar; botón en el `nav`; panel como hoja compacta sobre la barra; botón flotante «Detener metrónomo» solo si `reading && metronome.running`. El toque sobre el panel o el botón no debe activar `tapLyrics` (ya ignora `button, input, [role="dialog"]`).
- [ ] **Paso 4: ejecutar:** PASS, y la suite completa `pnpm vitest run` sin regresiones.
- [ ] **Paso 5: documentar y commit.** Añadir «Metrónomo» a `docs/servicios-calendario.md` (temporal, 20 a 300, a mano, se detiene al cambiar de canto) y, si el tema existe, una línea en `apps/web/src/guide/topics.tsx`. Verificar a 390 px y en escritorio con la app corriendo. Commit: `feat(metronomo): metrónomo en el modo en vivo`

---

## Autorrevisión

- **Cobertura de la spec:** lectura (T1), enlaces (T2), compartir (T3–T4), metrónomo servicio (T5–T6) y en vivo (T7), docs (T2, T4, T7). Fuera de alcance respetado: sin API, sin guardar BPM, sin compás ni acento.
- **Ajuste a la spec:** «Compartir enlace» no se ofrece en servicios pasados, cancelados o de otra iglesia; la API los rechazaría. Anotado en el enfoque de revisión.
- **Consistencia de tipos:** `useMetronome`/`MetronomePanel` definidos en T6 y usados igual en T7; `readTempo`, `clampBpm` y `createMetronome` definidos en T5 y usados en T6.
