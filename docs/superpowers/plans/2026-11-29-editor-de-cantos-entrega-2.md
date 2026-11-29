# Editor de cantos, entrega 2: orden del canto, duplicar y vistas

**Spec:** `docs/superpowers/specs/2026-11-26-editor-de-cantos-design.md` · **Base:** `develop` (con la PR #100).

## Decisiones

- Cada sección guarda una referencia estable (`ref`); el orden se guarda en la letra como lista de (`ref`, veces). La entrega 3 usará esas referencias para el orden por servicio.
- En el API, el orden viaja como `order: [{ section: índice, times: 1..8 }]` (hasta 120 entradas). Una letra sin orden se lee como cada sección una vez, con su «se canta».
- Un cliente anterior que no envía `order` conserva el guardado solo si el número de secciones no cambia.
- La vista pública sigue el orden, juntando entradas seguidas de la misma sección; sus campos no cambian.
- En el editor, el orden se arma en un panel propio; las tarjetas ya no se mueven ni tienen «se canta».
- Migración aditiva y compatible con el código anterior.

## Restricciones

Textos en español de México; solo letras inventadas en pruebas; control de versión y `chordPro` explícito como hoy.

## Tareas

- [x] **1. API.** Migración (`LyricsSection.ref`, `SongLyrics.arrangement`), `orderOf`, cuerpo con `ref` y `order`, lectura con `ref` y `order`, vista pública y cancionero. Pruebas: reglas e integración (orden, referencias estables, cliente anterior, vista pública).
- [x] **2. Editor.** Panel «Orden del canto», «Duplicar sección», pegado con secciones únicas. Pruebas de componente.
- [x] **3. Visor.** «Comprimida / Extendida» y «Ver acordes» (apagado si los únicos roles propios son «Voces»), recordados en el dispositivo. Pruebas de componente.
- [x] **4. Cierre.** `pnpm test:db`, typecheck, lint, build y documentación. La migración se aplica antes de fusionar.
