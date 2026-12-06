# Plan & Lyrics · Guía de uso del logo

## Idea

Un solo trazo dibuja el **calendario** del plan y, sin levantar el lápiz, se vuelve una **nota**. Dentro del calendario van las iniciales **«pl»**, en minúsculas y también de un solo trazo, como firmadas a mano. El plan y la música salen de la misma línea: todo en un solo lugar.

## Versiones

| Archivo | Uso |
|---|---|
| `svg/plan-lyrics-symbol.svg` | Principal, en tinta sobre fondos claros |
| `svg/plan-lyrics-symbol-reversed.svg` | En blanco sobre tinta o fondos oscuros |
| `svg/plan-lyrics-symbol-black.svg` / `-white.svg` | Una tinta: sellos, grabado, impresión en un color |
| `svg/plan-lyrics-symbol-small.svg` | Menos de 48 px: trazo más grueso, sin letras y con aros simples |
| `svg/plan-lyrics-symbol-app-icon.svg` | Ícono de app: símbolo blanco sobre cuadro tinta |
| `svg/plan-lyrics-symbol-square.svg` | Avatar o perfil en redes |
| `web/` | Favicon (con modo oscuro), íconos de app, manifest y etiquetas `<head>` |
| `png/` | Las versiones anteriores en PNG de 512 y 1024 px |

## Color

| Nombre | HEX | RGB | CMYK aprox. |
|---|---|---|---|
| Tinta | `#17263A` | 23, 38, 58 | 60, 35, 0, 77 |
| Blanco | `#FFFFFF` | 255, 255, 255 | 0, 0, 0, 0 |

- El símbolo va siempre a una tinta: tinta sobre claro o blanco sobre tinta.
- Los valores CMYK son de referencia: valídalos con una prueba de impresión.

## Área de protección y tamaño mínimo

- Deja libre alrededor del símbolo, como mínimo, la altura de la «l».
- Versión principal: 48 px o más (o 12 mm en impresión). Por debajo, las letras se pierden.
- Entre 16 y 47 px, usa `plan-lyrics-symbol-small.svg`. El favicon ya la usa.

## Fondos aprobados

Blanco, tonos claros neutros, tinta `#17263A` y fotografía oscura con suficiente contraste.

## Usos prohibidos

- Estirar, inclinar, rotar o reflejar el símbolo.
- Separar la nota del calendario o cortar el trazo.
- Cambiar el grosor del trazo, rellenar el calendario o agregar degradados y sombras.
- Cambiar las letras «pl» por otras, escribirlas con otra fuente o pasarlas a mayúsculas.
- Poner el logo sobre fondos saturados o con mucho ruido visual.

## Letras

La «pl» no es una fuente: está dibujada a mano como un trazo continuo (la «p» con cola se une a la «l» con lazo), con el mismo grosor del calendario y la nota. No la reescribas con tipografía. Para textos junto al logo, usa Figtree.

## Pendientes

- El trazo del calendario y la nota está guardado como línea (`stroke`), no como contorno. Se ve igual en navegadores y apps, pero para imprenta o bordado conviene convertirlo a contornos en un editor vectorial (Figma, Illustrator o Inkscape).
- Integrar `web/` en `apps/web/public` y cambiar el `theme_color` del manifest de `#006c98` a `#17263A`.
- Búsqueda de marca en el IMPI y búsqueda inversa de imágenes antes del lanzamiento.
- El kit del logo anterior quedó en `_descartado/pl-trazo/` por si quieres consultarlo; se puede borrar.
