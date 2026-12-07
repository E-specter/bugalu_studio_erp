---
id: fund-movimiento
titulo: Fundamento — Movimiento
estado: borrador
depende_de: [diseno-tokens, diseno-brief]
---

# Movimiento

El diseño V2 (kit 09 «Mecánico, no orgánico», aprobado el 2026-12-07, [resumen](../figma-v2/resumen-cambios.md), fila 21) confirma este fundamento y le suma la escala de la landing. El origen es **decisión del brief** (verificado en TAREA-201b: Figma no tiene prototipos), derivada de los principios de la guía: "Rigor sonoro" (`86:66`, medición precisa, sin ornamentos) y "Strokes dinámicos" (`88:491`, movimiento ondulado en elementos de acción). Valores en [tokens](../tokens.md#movimiento-y-efectos).

## Principios

1. **Mecánico, no orgánico.** El movimiento imita equipo de estudio: teclas que bajan, vúmetros que suben, cabezales que avanzan. Nada rebota ni flota.
2. **Funcional.** Solo se anima lo que informa: cambio de estado, progreso, posición de reproducción, aparición de un panel. Nada se anima por decoración en el panel interno.
3. **Breve.** En el ERP ninguna transición supera `movimiento-duracion-base` (200 ms, techo del panel interno). Solo la landing usa `movimiento-duracion-amplia` (320 ms) y `movimiento-duracion-escena` (520 ms, máximo absoluto).
4. **Continuo.** Todo nace de su disparador y vuelve por el mismo camino; nada aparece de la nada.

## Catálogo

| Evento | Propiedad | Duración | Curva |
|---|---|---|---|
| Hover de control | `background-color`, `color`, `border-color`, `box-shadow` (aparece la sombra plana) | `movimiento-duracion-rapida` | `movimiento-curva-estandar` |
| Foco | Anillo de foco | Al instante, sin transición | — |
| Pulsación (tecla) | `transform`, `box-shadow` ([forma](forma-elevacion.md#interacción-física)) | `movimiento-duracion-rapida` | `movimiento-curva-estandar` |
| Apertura de menú o panel, cambio de paso | `opacity`, `transform` (≤ `espacio-2`) | `movimiento-duracion-base` | `movimiento-curva-estandar` |
| Progreso de carga y avance | `inline-size` de la barra | Continuo, según el dato real | Lineal |
| Cabezal de reproducción | Posición sincronizada con el audio | Continuo | Lineal |
| Señal de sincronización activa | `opacity` 1 → `efecto-opacidad-capa` en bucle | `movimiento-duracion-bucle` | Lineal |

### Solo en la landing

| Evento | Propiedad | Duración | Curva |
|---|---|---|---|
| Entrada del titular del hero, una vez al cargar | `opacity` 0 → 1 y `transform: translateY(espacio-6-5 → 0)` (`espacio-4` en móvil) | `movimiento-duracion-escena` | `movimiento-curva-estandar` |
| Revelado de un bloque al entrar en pantalla, una vez | `opacity` 0 → 1 y `transform: translateY(espacio-6-5 → 0)` | `movimiento-duracion-amplia` | `movimiento-curva-estandar` |
| Escalonado de piezas hermanas (antetítulo, titular, apoyo, botones; las tres piezas de la Ficha) | El revelado, con retardo `movimiento-escalonado` × posición; máximo 6 piezas | `movimiento-duracion-amplia` | `movimiento-curva-estandar` |

Solo CSS: `@keyframes` para la entrada y `animation-timeline: view()` para el revelado, dentro de `@supports (animation-timeline: view())`; sin soporte, el contenido está visible desde el principio. Sin librerías de animación, Lottie, GIF ni video decorativo (kit 09). Parallax, morphing, vúmetro y onda animada quedan para después de la demo.

## Reglas

1. Solo se animan `opacity`, `transform`, colores y `box-shadow`; nunca dimensiones de diseño (provoca saltos de retícula).
2. **`prefers-reduced-motion: reduce`:** se anulan desplazamientos, parpadeos y bucles; quedan los cambios de color instantáneos y el progreso (que es dato, no decoración). En la landing el contenido aparece ya visible, sin entrada ni revelado. Regla global en `base.css`.
3. Nada parpadea más de 3 veces por segundo (WCAG 2.3.1).
4. Los efectos de imagen (glitch, separación RGB, `88:197`–`88:217`) son **estáticos**: se aplican al asset, no se animan en la interfaz.
5. Un cambio de estado que el usuario debe notar (pago validado, versión publicada) se anuncia con texto y región `aria-live`, no solo con movimiento.
6. **Nunca se oculta contenido esperando una animación:** el estado inicial oculto (`opacity: 0`) solo se aplica dentro de la animación, para que sin CSS de animación, sin soporte o con movimiento reducido todo se lea.
