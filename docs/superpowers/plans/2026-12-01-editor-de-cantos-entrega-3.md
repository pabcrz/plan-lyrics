# Editor de cantos, entrega 3: orden por servicio, arreglo nuevo y modo en vivo

**Spec:** `docs/superpowers/specs/2026-11-26-editor-de-cantos-design.md` · **Base:** `develop` (con la PR #101).

## Decisiones

- El orden propio se guarda en `SetlistEntry.arrangement` como lista de (`ref`, veces). `null` es el orden de la biblioteca.
- Se cambia con el mismo `PATCH` de la entrada (`order`, de 1 a 120 entradas, o `null`). El API descarta las referencias que la letra ya no tiene; si no queda ninguna, guarda `null`.
- Al leer, si ninguna referencia propia existe, se usa el orden de la biblioteca.
- «Duplicar como arreglo nuevo» es `POST /api/songs/:songId/duplicate` con título y autor. La copia queda sin publicar.
- El modo en vivo vive en `/servicios/:serviceId/en-vivo`, sin menú, y lee las mismas consultas que ya se guardan para usar sin conexión.
- «Mi orden» se guarda en `localStorage` junto con el orden oficial que había al moverlo, y se borra con la caché al cerrar sesión.
- Migración aditiva y compatible con el código anterior.

## Restricciones

Textos en español de México; solo letras inventadas en pruebas; la biblioteca nunca cambia desde un servicio.

## Tareas

- [ ] **1. Orden por servicio, API.** Migración, `order` en la entrada (lectura, alta y cambio), vista compartida. Pruebas de integración.
- [ ] **2. Orden por servicio, web.** Panel de orden en la hoja de la entrada, aviso «Orden propio», «Deshacer» conserva el orden y el visor lo sigue. Pruebas de componente.
- [ ] **3. Arreglo nuevo.** Ruta del API y hoja en el visor. Pruebas de integración y de componente.
- [ ] **4. Modo en vivo y «Mi orden».** Pantalla, pantalla encendida, canto en el que ibas, orden personal sin conexión. Pruebas de componente.
- [ ] **5. Cierre.** `pnpm test:db`, typecheck, lint, build y documentación. La migración se aplica antes de fusionar.
