// Los destinos con `solo` (roles separados por espacio) nacen ocultos y el script los muestra según el rol del perfil (la API es la barrera real: 403).
// Etiquetas de 9 caracteres como máximo (navegación táctil). Orden de navegacion-lateral.md#variantes; la barra táctil admite cinco: del sexto en adelante del Administrador (Usuarios, Franjas, Asesorías, Tarifas, Cambios, Textos y Reclamos) van al menú de la cabecera.
export const destinos = [
  { etiqueta: 'Inicio', href: '/app/', icono: 'house' as const },
  { etiqueta: 'Reservas', descripcion: 'Reserva sesiones de estudio y paga tus horas.', href: '/app/reservas/', icono: 'calendar-check' as const, solo: 'cliente' },
  { etiqueta: 'Proyectos', descripcion: 'Sigue tus proyectos, entregables y versiones.', href: '/app/proyectos/', icono: 'audio-waveform' as const, solo: 'cliente' }, // RF-08 (icono audio-waveform: el set no trae `music`)
  { etiqueta: 'Asesorías', descripcion: 'Tus asesorías con los profesionales del estudio.', href: '/app/asesorias/mias', icono: 'messages-square' as const, solo: 'cliente' },
  { etiqueta: 'Agenda', descripcion: 'Reservas y asesorías de la semana.', href: '/app/agenda/', icono: 'calendar' as const, solo: 'personal administrador', vivo: 'agenda' },
  { etiqueta: 'Proyectos', descripcion: 'Todos los proyectos del estudio.', href: '/app/proyectos/', icono: 'audio-waveform' as const, solo: 'administrador' },
  { etiqueta: 'Sesiones', descripcion: 'Las sesiones que tienes asignadas.', href: '/app/agenda/mias', icono: 'headphones' as const, solo: 'personal' }, // RF-07: MIS SESIONES (9 caracteres como máximo en la barra táctil)
  { etiqueta: 'Proyectos', descripcion: 'Los proyectos en los que trabajas.', href: '/app/proyectos/', icono: 'audio-waveform' as const, solo: 'personal' },
  { etiqueta: 'Ficha', descripcion: 'Tu ficha de técnico.', href: '/app/ficha-tecnico/', icono: 'id-card' as const, solo: 'personal' }, // RF-07 B: FICHA del técnico
  { etiqueta: 'Ficha', descripcion: 'Tu ficha pública de profesional.', href: '/app/ficha/', icono: 'id-card' as const, solo: 'profesional' },
  { etiqueta: 'Horarios', descripcion: 'Tu disponibilidad para dar asesorías.', href: '/app/horarios/', icono: 'calendar-cog' as const, solo: 'profesional' },
  { etiqueta: 'Asesorías', descripcion: 'Tus asesorías agendadas.', href: '/app/asesorias/agenda', icono: 'messages-square' as const, solo: 'profesional' },
  { etiqueta: 'Pagos', descripcion: 'Pagos por validar.', href: '/app/pagos/', icono: 'receipt' as const, solo: 'administrador', vivo: 'pagos' },
  { etiqueta: 'Accesos', descripcion: 'Solicitudes de acceso por revisar.', href: '/app/solicitudes/', icono: 'user-plus' as const, solo: 'administrador' },
  { etiqueta: 'Usuarios', descripcion: 'Clientes, personal y profesionales.', href: '/app/usuarios/', icono: 'users' as const, solo: 'administrador' },
  { etiqueta: 'Franjas', descripcion: 'Horarios abiertos de las salas.', href: '/app/franjas/', icono: 'calendar-cog' as const, solo: 'administrador' },
  { etiqueta: 'Parámetros', descripcion: 'Precios sugeridos y reglas de reserva.', href: '/app/franjas/parametros', icono: 'sliders-horizontal' as const, solo: 'administrador' }, // RF-11 (d): precios sugeridos y reglas de reserva
  { etiqueta: 'Asesorías', descripcion: 'Asesorías de todos los profesionales.', href: '/app/asesorias/', icono: 'messages-square' as const, solo: 'administrador' },
  { etiqueta: 'Tarifas', descripcion: 'Precios de salas y servicios.', href: '/app/tarifas/', icono: 'tag' as const, solo: 'administrador' },
  { etiqueta: 'Cambios', descripcion: 'Registro de cambios sensibles.', href: '/app/cambios/', icono: 'history' as const, solo: 'administrador' },
  { etiqueta: 'Textos', descripcion: 'Textos legales y sus versiones.', href: '/app/textos/', icono: 'file-text' as const, solo: 'administrador' },
  { etiqueta: 'Reclamos', descripcion: 'Libro de reclamaciones.', href: '/app/reclamos/', icono: 'book-open' as const, solo: 'administrador' },
  { etiqueta: 'Reportes', descripcion: 'Uso mensual del estudio.', href: '/app/reportes/', icono: 'chart-column' as const, solo: 'administrador' }, // RF-14 A: uso mensual, va al menú móvil
  { etiqueta: 'Opiniones', descripcion: 'Evaluaciones y testimonios de los clientes.', href: '/app/evaluaciones/', icono: 'message-square-quote' as const, solo: 'administrador' }, // RF-13: evaluaciones y testimonios, va al menú móvil
];
