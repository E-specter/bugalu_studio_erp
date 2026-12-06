---
id: arq-frontend-islas
titulo: Frontend — Arquitectura de Islas (Astro)
estado: borrador
depende_de: [arq-stack, convenciones]
---

# Frontend — Arquitectura de Islas (Astro)

- HTML estático por defecto; JavaScript solo en las islas que requieren interactividad.
- Islas implementadas como componentes `.astro` con `<script>` que registra Web Components (`customElements.define`). Las directivas `client:*` no aplican: son para componentes de frameworks UI.
- HTML semántico (`<main>`, `<nav>`, `<section>`, `<form>`, `<button>`), accesibilidad (ARIA solo cuando el elemento nativo no basta) y manipulación del DOM mínima.
- CSS con tokens de diseño (variables CSS) centralizados (ver [tokens](../07-diseno/tokens.md)).

## Estructura

```
frontend/
├── astro.config.mjs · playwright.config.js · package.json
├── scripts/              # comprobar-tokens.mjs, comprobar-literales.mjs (npm run check)
├── pruebas/              # Playwright + axe; capturas/ y resultados/ ignorados por git
└── src/
    ├── pages/            # rutas (nombre reservado por Astro); [catalogo].astro solo en desarrollo
    ├── layouts/          # LayoutBase, LayoutPublico, LayoutApp
    ├── componentes/      # .astro estáticos, sin JS; internos/ (Icono, MensajeError) fuera del catálogo; TarjetaOpcion.astro (variante Técnico de RF-07, [tarjeta](../07-diseno/componentes/tarjeta-opcion.md))
    ├── islas/            # .astro que registran <bugalu-*>
    ├── servicios/        # api.js (cliente HTTP), sesion.js (Supabase Auth), aforo.js (aforo y certificado ITSE de sala, RF-03), prosa.js (limpieza en el navegador de `contenido_html`, RF-17), asesorias.js (API de RF-15), personal.js (API de RF-07: técnicos, funciones y asignaciones) y tecnicos-reserva.js (bloque TÉCNICOS del detalle de una reserva y elección de técnico al reservar, RF-07), tecnicos-publicos.js (API pública de técnicos: disponibles y ficha, RF-07) y foto-perfil.js (panel de foto de perfil de las islas Profesional y Tecnicos), cierre.js (cierre del proyecto, conformidad y encuesta de RF-13) y evaluaciones.js (opiniones de RF-13)
    ├── estilos/          # tokens.css, base.css
    └── assets/           # logotipo en SVG
```

## Islas identificadas

| Isla | Requerimiento |
|---|---|
| Calendario de sala: reserva y agenda (`<bugalu-calendario>`) | [RF-02](../03-requerimientos/RF-02.md), [RF-03](../03-requerimientos/RF-03.md), [RF-04](../03-requerimientos/RF-04.md) |
| Agenda de asesoría: calendario en modo `asesoria` (`<bugalu-calendario modo="asesoria">`, [calendario](../07-diseno/componentes/calendario.md#modos)) | [RF-15](../03-requerimientos/RF-15.md) |
| Directorio de profesionales y perfil público (`<bugalu-directorio vista="lista\|perfil">`, `islas/Directorio.astro`); con `vista="tecnico"`, la ficha pública de un técnico de sala en `/tecnicos/ficha/` | [RF-15](../03-requerimientos/RF-15.md), [RF-07](../03-requerimientos/RF-07.md) |
| Ficha y horarios del profesional (`<bugalu-profesional vista="ficha\|horarios">`, `islas/Profesional.astro`) | [RF-15](../03-requerimientos/RF-15.md) |
| Ficha de proyecto musical: lista, detalle, alta, propuesta y edición (`<bugalu-proyectos vista="lista\|detalle\|nuevo\|proponer\|editar">`, `islas/Proyectos.astro`, páginas `/app/proyectos/`) | [RF-08](../03-requerimientos/RF-08.md) |
| Profesionales, especialidades y precios del Administrador (`<bugalu-profesionales vista="lista\|especialidades">`, `islas/Profesionales.astro`) | [RF-15](../03-requerimientos/RF-15.md) |
| Registro de pago con captura (`<bugalu-pago>`, `islas/Pago.astro`, [spec](../07-diseno/pantallas/RF-05-registrar-pago.md); suma el resumen legal de pago) | [RF-05](../03-requerimientos/RF-05.md), [RF-11](../03-requerimientos/RF-11.md), [RF-17](../03-requerimientos/RF-17.md) |
| Pago de una cuota de proyecto: vista `tipo="proyecto"` de `<bugalu-pago>` en la página `pages/app/proyectos/pagar.astro` (`/app/proyectos/pagar?id=&cuota=`) | [RF-11](../03-requerimientos/RF-11.md) |
| Pagos por validar, ficha del pago, datos para pagar y cola de devoluciones del Administrador (`<bugalu-pagos vista="lista\|revisar\|datos\|devoluciones\|devolucion">`, `islas/Pagos.astro`, [spec](../07-diseno/pantallas/RF-05-pagos.md), [devoluciones](../07-diseno/pantallas/RF-18-devoluciones.md)) | [RF-05](../03-requerimientos/RF-05.md), [RF-18](../03-requerimientos/RF-18.md) |
| Mis créditos y pedir devolución; créditos de un cliente en su ficha (`<bugalu-creditos>`, `islas/Creditos.astro`, vistas `lista` y `ficha`, [spec](../07-diseno/pantallas/RF-18-creditos.md)) | [RF-18](../03-requerimientos/RF-18.md) |
| Contraseña: mostrar u ocultar y medidor de robustez (`<bugalu-contrasena>`) | [RF-01](../03-requerimientos/RF-01.md) |
| Acceso: iniciar sesión, registrarse, solicitar acceso interno, recuperar y restablecer (`<bugalu-acceso>`) | [RF-01](../03-requerimientos/RF-01.md) |
| Estado de la solicitud de acceso interno (`<bugalu-solicitud>`) | [RF-01](../03-requerimientos/RF-01.md) |
| Reserva por pasos (`<bugalu-reserva>`; paso `cuenta` y casilla de condiciones, [spec](../07-diseno/pantallas/RF-17-registro-y-aceptaciones.md)) | [RF-02](../03-requerimientos/RF-02.md), [RF-04](../03-requerimientos/RF-04.md), [RF-17](../03-requerimientos/RF-17.md) |
| Mis reservas, agenda y reprogramar con selector de horario y vista previa (`<bugalu-reservas>`, vista `reprogramar` en `islas/Reservas.astro`, [spec](../07-diseno/pantallas/RF-18-reprogramar.md)) | [RF-04](../03-requerimientos/RF-04.md), [RF-18](../03-requerimientos/RF-18.md) |
| Publicación de franjas, cierres y parámetros (`<bugalu-franjas>`; los parámetros sensibles pasan por `<bugalu-cambio-sensible>`) | [RF-03](../03-requerimientos/RF-03.md), [RF-20](../03-requerimientos/RF-20.md) |
| Tarifas, recargos, feriados e impuestos (`<bugalu-tarifas vista="…\|impuestos">`; los cambios sensibles pasan por `<bugalu-cambio-sensible>`) | [RF-02](../03-requerimientos/RF-02.md), [RF-20](../03-requerimientos/RF-20.md) |
| Vista previa y confirmación escrita de un cambio sensible (`<bugalu-cambio-sensible>`, `islas/CambioSensible.astro`, la montan `<bugalu-tarifas>` y `<bugalu-franjas>`, [spec](../07-diseno/pantallas/RF-20-cambios-sensibles.md)) | [RF-20](../03-requerimientos/RF-20.md) |
| Registro de cambios del Administrador (`<bugalu-registro-cambios>`, `islas/RegistroCambios.astro`, [spec](../07-diseno/pantallas/RF-20-registro-cambios.md)) | [RF-20](../03-requerimientos/RF-20.md) |
| Bandeja de solicitudes y usuarios del Administrador (`<bugalu-solicitudes>`; suma documentos repetidos y textos aceptados) | [RF-01](../03-requerimientos/RF-01.md), [RF-17](../03-requerimientos/RF-17.md) |
| Perfil propio, editable, con modalidad, documento, integrantes, domicilio y redes (`<bugalu-perfil>`) y privacidad con consentimientos e historial (`<bugalu-privacidad>`, `islas/Privacidad.astro`, ruta `/app/perfil/privacidad/`; separada de Perfil para no duplicar estados), [spec de RF-17](../07-diseno/pantallas/RF-17-perfil.md) | [RF-01](../03-requerimientos/RF-01.md), [RF-17](../03-requerimientos/RF-17.md) |
| Aceptación de textos pendientes tras registrarse o ingresar (`<bugalu-aceptacion>`, `islas/Aceptacion.astro`, `/acceso/textos?volver=`; `<bugalu-acceso>` pasa por ahí y `LayoutApp` avisa; piezas en `servicios/aceptaciones.js`, `resumen-legal.js` y `perfil-datos.js`) | [RF-17](../03-requerimientos/RF-17.md) |
| Texto legal público por versión (`<bugalu-texto-legal tipo="…">`, `islas/TextoLegal.astro`, páginas `/legal/` y `/legal/{slug}/?version=`; pinta `contenido_html` saneado por el backend y lo vuelve a limpiar en el navegador; sin JS, el contacto del estudio) y textos del Administrador (`<bugalu-textos-legales vista="lista\|publicar\|ver">`, `islas/TextosLegales.astro`, sobre `IslaGestion`; rutas `/app/textos`, `/app/textos/ver?tipo=&version=` (`pages/app/textos/ver.astro`) y `/app/textos/publicar?tipo=`; consumo en `servicios/textos-legales.js` y `servicios/prosa.js`). La [spec](../07-diseno/pantallas/RF-17-textos-legales.md) también amplía el filtro `?documento=repetido` de `<bugalu-solicitudes>` y su ficha de persona (U1 con modalidad, documento, domicilio, redes e integrantes; U3 textos aceptados con `aceptacionesDe(id)` y la pieza compartida `servicios/historial-aceptaciones.js`, que usa también `<bugalu-privacidad>`) | [RF-17](../03-requerimientos/RF-17.md) |
| Alta de una función (especialista) desde tarifas (página `/app/tarifas/especialista/nueva`; el alta solo fija los montos por defecto y los reales pasan por `<bugalu-cambio-sensible>`) | [RF-07](../03-requerimientos/RF-07.md), [RF-20](../03-requerimientos/RF-20.md) |
| Técnicos y sus funciones del Administrador (`<bugalu-tecnicos vista="lista\|funciones">`, `islas/Tecnicos.astro`, páginas `/app/usuarios/tecnicos` y `/app/usuarios/funciones`; `vista="funciones"` edita las funciones de una persona; `vista="ficha"` edita la ficha propia del técnico en `/app/ficha-tecnico`: presentación, trabajos y foto) | [RF-07](../03-requerimientos/RF-07.md) |
| Sesiones del técnico, sesiones sin técnico del Administrador y aviso de la agenda de sala (`<bugalu-asignaciones vista="mias\|pendientes\|aviso">`, `islas/Asignaciones.astro`, páginas `/app/agenda/mias` y `/app/agenda/sin-tecnico`) | [RF-07](../03-requerimientos/RF-07.md) |
| Aviso descartable (`<bugalu-aviso>`) | Transversal ([aviso](../07-diseno/componentes/aviso.md)) |
| Carga de entregables y capturas (`<bugalu-carga-archivos>`, `islas/CargaArchivos.astro`; primero la variante `captura`, dentro de `<bugalu-pago>`) | [RF-05](../03-requerimientos/RF-05.md), [RF-09](../03-requerimientos/RF-09.md) |
| Reproductor con forma de onda y comentarios por timestamp (`<bugalu-reproductor>`) | [RF-10](../03-requerimientos/RF-10.md) |
| Entregables del proyecto en la ficha: versiones por tema, subida de WAV y escucha (`<bugalu-entregables proyecto="{id}">`, `islas/Entregables.astro`, solo en proyectos `activo`; monta `<bugalu-carga-archivos variante="audio">`, [spec](../07-diseno/pantallas/RF-09-entregables.md)); desde RF-12 incluye también las descargas del máster y las multipistas ([spec](../07-diseno/pantallas/RF-12-descargas.md)) | [RF-09](../03-requerimientos/RF-09.md), [RF-12](../03-requerimientos/RF-12.md) |
| Posproducción y saldo del proyecto (`<bugalu-posproduccion proyecto="{id}">`, `islas/Posproduccion.astro`, montada en el panel S1 de la ficha por `<bugalu-proyectos vista="detalle">`, [spec](../07-diseno/pantallas/RF-11-posproduccion.md)) | [RF-11](../03-requerimientos/RF-11.md) |
| Revisión de una versión: escucha, observaciones por instante y rondas (`<bugalu-revision>`, `islas/Revision.astro`, página `pages/app/proyectos/version.astro`, ruta `/app/proyectos/version?id=`; monta `<bugalu-reproductor variante="revision">`, [spec](../07-diseno/pantallas/RF-10-revision.md)) | [RF-10](../03-requerimientos/RF-10.md), [RF-09](../03-requerimientos/RF-09.md) |
| Libro de Reclamaciones: formulario público con confirmación, constancia imprimible y transcripción del respaldo físico (`<bugalu-reclamacion>`, `islas/Reclamacion.astro`, [spec](../07-diseno/pantallas/RF-16-formulario.md)) | [RF-16](../03-requerimientos/RF-16.md) |
| Mis reclamos del cliente y bandeja de reclamaciones del Administrador (`<bugalu-reclamos>`, `islas/Reclamos.astro`) | [RF-16](../03-requerimientos/RF-16.md) |
| Agendar asesoría por pasos: profesional, duración, horario, cuenta, confirmar y listo (`<bugalu-agendar>`, `islas/Agendar.astro`, páginas `/asesorias/agendar/`, `horario/`, `cuenta/`, `confirmar/` y `listo/`) | [RF-15](../03-requerimientos/RF-15.md) |
| Mis asesorías, detalle, pago, reprogramar y agenda del profesional o del Administrador (`<bugalu-agenda>`, `islas/Agenda.astro`, páginas `/app/asesorias/{mias,detalle,pagar,reprogramar,agenda}`) | [RF-15](../03-requerimientos/RF-15.md) |
| Estado del calendario de Google del estudio: configuración, última sincronización, pendientes y error (`<bugalu-estado-calendario>`, `islas/EstadoCalendario.astro`, montada en `/app/agenda`; solo para el Administrador) | [RF-19](../03-requerimientos/RF-19.md) |
| Cotizaciones a medida: lista, ficha, borrador del profesional, edición del Administrador y pago de cuotas (`<bugalu-cotizaciones>`, `islas/Cotizaciones.astro`, páginas `/app/cotizaciones/{index,detalle,nueva,editar,pagar}`) | [RF-02](../03-requerimientos/RF-02.md) |
| Constancia de asistencia de una asesoría realizada, lista para imprimir o guardar en PDF (`<bugalu-constancia>`, `islas/Constancia.astro`, página `/app/asesorias/constancia?id=`) | [RF-15](../03-requerimientos/RF-15.md) |
| Reportes del mes del Administrador: cuatro secciones con sus métricas y tablas, mes por URL y descarga CSV (`<bugalu-reportes>`, `islas/Reportes.astro`, página `/app/reportes`; solo para el Administrador, [spec](../07-diseno/pantallas/RF-14-reportes.md)) | [RF-14](../03-requerimientos/RF-14.md) |
| Cierre del proyecto en la ficha: checklist técnico, conformidad del cliente, encuesta y acciones del Administrador (`<bugalu-cierre vista="cierre">`, `islas/Cierre.astro`, servicio `servicios/cierre.js`, montada por `<bugalu-proyectos vista="detalle">`) | [RF-13](../03-requerimientos/RF-13.md) |
| Opiniones de los clientes: filtros, promedios y publicación de testimonios del Administrador (`<bugalu-evaluaciones vista="evaluaciones">`, `islas/Evaluaciones.astro`, servicio `servicios/evaluaciones.js`, página `/app/evaluaciones`) | [RF-13](../03-requerimientos/RF-13.md) |

El contador de PAGOS de la navegación no es isla: lo pinta el script de `LayoutApp` que ya carga el perfil ([navegación lateral](../07-diseno/componentes/navegacion-lateral.md#variantes)).
