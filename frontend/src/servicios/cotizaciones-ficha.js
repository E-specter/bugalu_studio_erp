// Vista "detalle" de <bugalu-cotizaciones> (spec RF-02-cotizacion): una ficha, tres lecturas (cliente, profesional, Administrador).
// `this.c` es la cotizacion cargada; `this.accion` (null | aceptar | rechazar | enviar | emitir | anular) es el unico panel de accion abierto.
import { obtenerPerfil } from './api.js';
import { quitarError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import { soles, partidasPrecio } from './formatos.js';
import {
  obtenerCotizacion, enviarCotizacion, emitirCotizacion, anularCotizacion, aceptarCotizacion, rechazarCotizacion,
  ESTADOS, ESTADOS_CUOTA, estadoVisto, fechaTexto, plazo, horasTexto, cantidadTexto, precioUnitarioTexto, sesionAdicionalTexto,cuotaTexto, pie,
} from './cotizaciones.js';
import { TEXTOS } from './cotizaciones-lista.js';

const ROLES = ['administrador', 'profesional', 'cliente'];
const CONSECUENCIAS_ACEPTAR = 'Al aceptar, nace tu proyecto con este plan de pagos. Paga la primera cuota en el plazo que te indicamos; si no, la aceptación caduca y el proyecto se borra. Tus horas de sala se habilitan cuando validemos ese pago y vencen 12 meses después; no se devuelven en dinero.';
const SOLO = { enviar: 'Esto solo lo hace el autor del borrador.', emitir: 'Esto solo lo hace el Administrador.', anular: 'Esto solo lo hace el Administrador.', aceptar: 'Esto solo lo hace el dueño de la cotización.', rechazar: 'Esto solo lo hace el dueño de la cotización.' };
const REGISTRO_PAGO = (id, cuota) => `/app/cotizaciones/pagar?${new URLSearchParams({ id, cuota })}`;
// Avisos de resultado (?aviso= y acciones): [titulo, texto?] segun la cotizacion ya recargada.
const AVISOS = {
  'cotizacion-enviada': () => ['Enviada a revisión', 'Avisamos al Administrador por correo.'],
  'cotizacion-emitida': (c) => ['Cotización emitida', `Avisamos a ${c.cliente.nombre} por correo; tiene hasta el ${fechaTexto(c.fecha_vigencia)} para responder.`],
  'cotizacion-anulada': (c, previo) => ['Cotización anulada', previo === 'emitida' ? `Avisamos a ${c.cliente.nombre} por correo.` : ''],
  'cotizacion-aceptada': (c) => [`Aceptaste la cotización y nació tu proyecto ${c.proyecto?.folio ?? ''}`.trim(), 'Paga la primera cuota para habilitar tus horas de sala.'],
  'cotizacion-rechazada': () => ['Rechazaste la cotización', 'Avisamos al estudio.'],
  'cotizacion-creada': (c, _, rol) => [`Borrador ${c.folio} guardado`, rol === 'profesional' ? 'Envíalo a revisión cuando esté listo.' : ''],
  'cotizacion-guardada': () => ['Cambios guardados', ''],
  'pago-registrado': () => ['Pago registrado. Queda pendiente de validación', 'Te avisaremos por correo cuando el estudio lo revise.'],
  'pagado-con-credito': () => ['Pagaste la cuota con tu crédito', ''],
};

const el = (etiqueta, clase, texto) => Object.assign(document.createElement(etiqueta), { className: clase ?? '', textContent: texto ?? '' });
const celda = (etiqueta, texto, numerica = true) => {
  const td = el('td', numerica ? 'tabla-num' : '', texto);
  td.dataset.etiqueta = etiqueta;
  return td;
};
const fila = (...celdas) => { const tr = document.createElement('tr'); tr.append(...celdas); return tr; };
const cabeza = (...nodos) => { const th = document.createElement('th'); th.scope = 'row'; th.append(...nodos); return th; };

export const metodosFicha = {
  async detalle() {
    const id = new URLSearchParams(location.search).get('id') ?? '';
    if (!/^[\w-]{1,64}$/.test(id)) throw Object.assign(new Error('sin cotizacion'), { estado: 404 });
    const [perfil, c] = await Promise.all([obtenerPerfil(), obtenerCotizacion(id)]);
    if (!ROLES.includes(perfil.rol)) throw Object.assign(new Error('rol'), { estado: 403 });
    Object.assign(this, { id, c, rol: perfil.rol, accion: null, sinAcciones: false });
    const textos = TEXTOS[this.rol];
    this.cabecera({
      indice: textos.indice,
      titulo: `Cotización ${c.folio}`,
      descripcion: this.rol === 'cliente' ? c.titulo : `${c.titulo} · ${c.cliente.nombre}`,
      ruta: [['Inicio', '/app/'], textos.seccion, ['Cotizaciones', '/app/cotizaciones/'], [c.folio]],
    });
    this.mostrar('datos');
    this.pintar();
    this.avisoDeResultado();
    return `Cotización ${c.folio}, ${estadoVisto(c.estado, this.rol)[0].toLowerCase()}`;
  },

  avisoDeResultado() {
    const clave = this.claveAviso;
    this.claveAviso = null;
    if (!clave || !Object.hasOwn(AVISOS, clave)) return;
    const [titulo, texto] = AVISOS[clave](this.c, this.previo, this.rol);
    enfocarAviso(mostrarAviso(this, 'exito', texto ? titulo : `${titulo}.`, texto));
  },

  // --- Pintado: principal (avisos, accion abierta, paneles) y lateral (C1 y acciones) ---

  pintar() {
    const { c, rol } = this;
    const personal = rol !== 'cliente';
    const paneles = [];
    const estado = this.avisoDeEstado();
    if (estado) paneles.push(estado);
    if (this.accion) paneles.push(this.panelAccion(this.accion));
    else if (rol === 'cliente' && c.estado === 'emitida') paneles.push(this.panelC0());
    paneles.push(this.panelC2());
    if (personal && c.lineas.some((l) => l.detalle)) paneles.push(this.panelC3());
    paneles.push(this.panelC4());
    if (c.estado === 'aceptada' && c.lineas.some((l) => l.tipo === 'catalogo')) paneles.push(this.panelC5());
    if (c.nota) paneles.push(this.panelC6());
    this.querySelector('[data-principal]').replaceChildren(...paneles);
    this.querySelector('[data-lateral]').replaceChildren(this.panelC1(), ...(this.accion || this.sinAcciones ? [] : [this.accionesLateral()].filter(Boolean)));
  },

  avisoDeEstado() {
    const { c, rol } = this;
    const motivo = (m) => m && `Motivo: ${m}`;
    if (c.estado === 'en_revision' && rol === 'profesional') return this.avisoPagina('informacion', 'Enviada a revisión. El Administrador la revisa y la envía al cliente.');
    if (c.estado === 'rechazada') return this.avisoPagina('informacion', `${rol === 'cliente' ? 'Rechazaste' : 'El cliente rechazó'} esta cotización.`, motivo(c.motivo_rechazo));
    if (c.estado === 'vencida') return this.avisoPagina('informacion', `Esta cotización venció el ${fechaTexto(c.fecha_vigencia)} sin respuesta.`);
    if (c.estado === 'anulada') return this.avisoPagina('informacion', 'El estudio anuló esta cotización.', motivo(c.motivo_anulacion));
    if (c.estado === 'caducada') return this.avisoPagina('aviso', 'La aceptación caducó: la primera cuota no se pagó a tiempo. El proyecto se borró y el plan de pagos se anuló.');
    return null;
  },

  panelC1() {
    const { c, rol } = this;
    const nodo = this.pieza('c1');
    const d = (n) => nodo.querySelector(`[data-d="${n}"]`);
    const quitar = (n) => d(n).parentElement.remove();
    d('estado').append(this.etiquetaEstado(...estadoVisto(c.estado, rol)));
    if (rol === 'cliente') ['cliente', 'profesional', 'asesoria'].forEach(quitar);
    else {
      d('cliente').textContent = c.cliente.nombre;
      if (rol === 'administrador') d('profesional').textContent = c.profesional?.nombre ?? 'Sin asesoría';
      else quitar('profesional');
      if (c.id_asesoria) d('asesoria').append(Object.assign(el('a', 'proy-enlace', 'Ver la asesoría'), { href: `/app/asesorias/detalle?id=${encodeURIComponent(c.id_asesoria)}` }));
      else d('asesoria').textContent = 'Sin asesoría';
    }
    if (c.emitida_en) d('emitida').textContent = fechaTexto(c.emitida_en);
    else quitar('emitida');
    if (c.estado === 'emitida') d('vigencia').textContent = `Hasta el ${plazo(c.fecha_vigencia)}`;
    else if (['borrador', 'en_revision'].includes(c.estado)) d('vigencia').textContent = 'Al emitirla';
    else if (c.fecha_vigencia) d('vigencia').textContent = fechaTexto(c.fecha_vigencia);
    else quitar('vigencia');
    d('total').textContent = soles(c.total);
    if (!c.proyecto) quitar('proyecto');
    else if (rol === 'profesional') d('proyecto').textContent = `${c.proyecto.folio} · ${c.proyecto.nombre}`;
    else d('proyecto').append(Object.assign(el('a', 'proy-enlace', `${c.proyecto.folio} · ${c.proyecto.nombre}`), { href: `/app/proyectos/detalle?id=${encodeURIComponent(c.proyecto.id)}` }));
    return nodo;
  },

  // Acciones del rol bajo C1: un Primario por estado (spec, decision 3).
  accionesLateral() {
    const { c, rol } = this;
    const admin = rol === 'administrador';
    const editable = (rol === 'profesional' && c.estado === 'borrador') || (admin && ['borrador', 'en_revision'].includes(c.estado));
    const botones = [];
    const boton = (clase, texto, abrir) => { const b = this.pieza(clase); b.textContent = texto; b.dataset.abrir = abrir; return b; };
    if (editable) botones.push(Object.assign(this.pieza('enlace-sec'), { textContent: 'Editar cotización', href: `/app/cotizaciones/editar?id=${encodeURIComponent(c.id)}` }));
    if (rol === 'profesional' && c.estado === 'borrador') botones.push(boton('boton-pri', 'Enviar a revisión', 'enviar'));
    if (admin && ['borrador', 'en_revision'].includes(c.estado)) botones.push(boton('boton-pri', 'Emitir cotización', 'emitir'));
    if (admin && ['borrador', 'en_revision', 'emitida'].includes(c.estado)) botones.push(boton('boton-pel', 'Anular cotización', 'anular'));
    if (c.estado === 'aceptada' && c.proyecto && rol !== 'profesional') botones.push(Object.assign(this.pieza('enlace-sec'), { textContent: 'Ver proyecto', href: `/app/proyectos/detalle?id=${encodeURIComponent(c.proyecto.id)}` }));
    if (!botones.length) return null;
    const caja = el('div', 'cot-acciones');
    caja.append(...botones);
    return caja;
  },

  panelC0() {
    const nodo = this.pieza('c0');
    nodo.querySelector('[data-plazo]').textContent = `Tienes hasta el ${fechaTexto(this.c.fecha_vigencia)} para responder.`;
    nodo.querySelector('[data-consecuencias]').textContent = CONSECUENCIAS_ACEPTAR;
    return nodo;
  },

  tablaPartidas(titulo, filas, pieFilas = [], pieza = 'tabla-partidas') {
    const nodo = this.pieza(pieza);
    nodo.querySelector('caption').textContent = titulo;
    nodo.querySelector('tbody').append(...filas);
    nodo.querySelector('tfoot')?.append(...pieFilas.map(([etiqueta, importe, igv]) => {
      const th = cabeza(etiqueta);
      th.colSpan = pieza === 'tabla-partidas' ? 2 : 1;
      const tr = fila(th, celda('Importe', importe));
      tr.classList.toggle('tabla-igv', Boolean(igv));
      return tr;
    }));
    return nodo;
  },

  panelC2() {
    const { c } = this;
    const nodo = this.pieza('c2');
    const filas = c.lineas.map((l) => fila(cabeza(l.concepto, el('br'), el('span', 'cot-secundario', precioUnitarioTexto(l)), ...(sesionAdicionalTexto(l) ? [el('br'), el('span', 'cot-secundario', sesionAdicionalTexto(l))] : [])), celda('Cantidad', cantidadTexto(l)), celda('Importe', soles(l.monto))));
    nodo.querySelector('[data-tabla]').append(this.tablaPartidas('Líneas', filas, pie(c)));
    return nodo;
  },

  panelC3() {
    const nodo = this.pieza('c3');
    nodo.querySelector('[data-detalles]').append(...this.c.lineas.filter((l) => l.detalle).map((l) => {
      const d = this.pieza('detalles');
      d.querySelector('summary').textContent = `Desglose de ${l.concepto} · ${soles(l.monto)}`;
      const { filas } = partidasPrecio({ lineas: l.detalle, recargos: [], total: l.monto, anticipo: '0.00' }, 0);
      d.append(this.tablaPartidas(`Desglose de ${l.concepto}`, filas.map(([concepto, cantidad, importe]) => fila(cabeza(concepto), celda('Cantidad', cantidad), celda('Importe', importe)))));
      return d;
    }));
    return nodo;
  },

  panelC4() {
    const { c, rol } = this;
    const nodo = this.pieza('c4');
    const conEstado = rol === 'administrador' || (rol === 'cliente' && ['aceptada', 'caducada'].includes(c.estado));
    const filas = c.cuotas.map((q) => {
      const celdas = [cabeza(cuotaTexto(q)), celda('Importe', soles(q.monto))];
      if (conEstado) celdas.push(celda('Estado', '', false));
      const tr = fila(...celdas);
      if (conEstado) tr.lastChild.append(this.etiquetaEstado(...(ESTADOS_CUOTA[q.estado ?? 'pendiente'] ?? [q.estado, 'neutra'])));
      return tr;
    });
    nodo.querySelector('[data-tabla]').append(this.tablaPartidas('Plan de pagos', filas, [], conEstado ? 'tabla-plan' : 'tabla-plan-sin'));
    const pendiente = rol === 'cliente' && c.estado === 'aceptada' && c.cuotas.find((q) => q.hito === 'al_aceptar' && (q.estado ?? 'pendiente') === 'pendiente');
    if (pendiente) {
      const caja = nodo.querySelector('[data-pagar]');
      caja.hidden = false;
      caja.querySelector('[data-aviso-pago]').textContent = pendiente.vence ? `Paga antes del ${fechaTexto(pendiente.vence)}: si no, la aceptación caduca.` : 'Paga la primera cuota: si no, la aceptación caduca.';
      caja.querySelector('a').href = REGISTRO_PAGO(c.id, pendiente.id);
    } else nodo.querySelector('[data-pagar]').remove();
    return nodo;
  },

  panelC5() {
    const { c, rol } = this;
    const nodo = this.pieza('c5');
    const habilitada = Boolean(c.horas_habilitadas_en);
    const vencidas = habilitada && Date.parse(c.horas_vencen) < Date.now();
    nodo.querySelector('[data-estado-horas]').textContent = !habilitada
      ? (rol === 'cliente' ? 'Tus horas se habilitan cuando validemos el pago de tu primera cuota.' : 'Se habilitan al validar el pago de la primera cuota.')
      : vencidas ? `Tus horas vencieron el ${fechaTexto(c.horas_vencen)}. No se devuelven en dinero.`
      : `Habilitadas el ${fechaTexto(c.horas_habilitadas_en)}. Vencen el ${plazo(c.horas_vencen)}.`;
    nodo.querySelector('tbody').append(...c.lineas.filter((l) => l.tipo === 'catalogo').map((l) => {
      const f = this.pieza('fila-horas');
      f.querySelector('[data-linea]').textContent = l.concepto;
      f.querySelector('[data-cotizadas]').textContent = horasTexto(l.cantidad);
      f.querySelector('[data-usadas]').textContent = horasTexto(l.horas_usadas);
      f.querySelector('[data-quedan]').textContent = horasTexto(l.horas_restantes);
      const accion = f.querySelector('[data-accion]');
      if (rol === 'cliente' && habilitada && !vencidas && Number(l.horas_restantes) > 0) {
        const consulta = new URLSearchParams({ linea: l.id, ...(c.proyecto && { proy: c.proyecto.id }) });
        const a = Object.assign(this.pieza('enlace-sec'), { href: '/reservar?' + consulta });
        a.replaceChildren('Reservar', Object.assign(el('span', 'visualmente-oculto'), { textContent: ' con ' + l.concepto }));
        accion.append(a);
      } else accion.remove();
      return f;
    }));
    return nodo;
  },

  panelC6() {
    const nodo = this.pieza('c6');
    nodo.querySelector('[data-nota]').textContent = this.c.nota;
    return nodo;
  },

  // --- Un panel de accion a la vez ---

  panelAccion(nombre) {
    const { c } = this;
    const nodo = this.pieza(nombre);
    nodo.dataset.panelAccion = nombre;
    const texto = {
      aceptar: CONSECUENCIAS_ACEPTAR,
      rechazar: 'La cotización queda rechazada y ya no podrás aceptarla. Avisamos al estudio; tu motivo lo ayuda a mejorar su propuesta.',
      enviar: `El Administrador la revisa, puede ajustarla y la envía a ${c.cliente.nombre}. Desde ahora ya no podrás editarla.`,
      emitir: `Enviamos la cotización a ${c.cliente.nombre} por correo. Desde ahora no se edita y tiene ${c.vigencia_dias ?? 15} días para responder.`,
      anular: 'La cotización queda anulada y en solo lectura; el cliente ya no podrá aceptarla. Si ya estaba emitida, le avisamos por correo con este motivo.',
    }[nombre];
    nodo.querySelector('[data-consecuencias]').textContent = texto;
    if (nombre === 'aceptar') nodo.querySelector('[name="nombre_proyecto"]').value = c.titulo;
    return nodo;
  },

  abrir(nombre) {
    this.accion = nombre;
    limpiarAvisos(this);
    this.pintar();
    const titulo = this.querySelector(`[data-panel-accion="${nombre}"] .panel-titulo`);
    titulo.tabIndex = -1;
    titulo.focus();
  },

  volver() {
    const nombre = this.accion;
    this.accion = null;
    limpiarAvisos(this);
    this.pintar();
    this.querySelector(`[data-abrir="${nombre}"]`)?.focus();
  },

  // --- Acciones: envio con carga y errores sin sustituir la ficha (lo escrito se conserva) ---

  pedirEnviar(f) { this.ejecutar(f, 'enviar', 'Enviando…', () => enviarCotizacion(this.id), 'cotizacion-enviada'); },
  pedirEmitir(f) { this.ejecutar(f, 'emitir', 'Emitiendo…', () => emitirCotizacion(this.id), 'cotizacion-emitida'); },

  pedirAnular(f) {
    const motivo = f.querySelector('[name="motivo"]');
    const texto = motivo.value.trim();
    quitarError(motivo);
    const error = !texto ? 'Escribe el motivo, hasta 300 caracteres.' : texto.length > 300 ? 'El motivo admite hasta 300 caracteres.' : '';
    if (!this.validar(error ? [{ entrada: motivo, mensaje: error, texto: 'Motivo' }] : [])) return;
    this.ejecutar(f, 'anular', 'Anulando…', () => anularCotizacion(this.id, texto), 'cotizacion-anulada', motivo, 'Escribe el motivo, hasta 300 caracteres.');
  },

  pedirRechazar(f) {
    const motivo = f.querySelector('[name="motivo"]');
    const texto = motivo.value.trim();
    quitarError(motivo);
    if (!this.validar(texto.length > 300 ? [{ entrada: motivo, mensaje: 'El motivo admite hasta 300 caracteres.', texto: 'Motivo' }] : [])) return;
    this.ejecutar(f, 'rechazar', 'Rechazando…', () => rechazarCotizacion(this.id, texto ? { motivo: texto } : {}), 'cotizacion-rechazada', motivo, 'El motivo admite hasta 300 caracteres.');
  },

  pedirAceptar(f) {
    const nombre = f.querySelector('[name="nombre_proyecto"]');
    const texto = nombre.value.trim();
    const mensaje = 'El nombre admite hasta 120 caracteres. Si lo dejas vacío, usamos el título de la cotización.';
    quitarError(nombre);
    if (!this.validar(texto.length > 120 ? [{ entrada: nombre, mensaje, texto: 'Nombre del proyecto' }] : [])) return;
    this.ejecutar(f, 'aceptar', 'Aceptando…', () => aceptarCotizacion(this.id, texto ? { nombre_proyecto: texto } : undefined), 'cotizacion-aceptada', nombre, mensaje);
  },

  ejecutar(formulario, accion, carga, llamar, clave, campo, mensajeCampo) {
    this.ultimaAccion = accion;
    const previo = this.c.estado;
    this.accionar(formulario.querySelector('[type="submit"]'), carga, llamar, async () => {
      this.accion = null;
      this.claveAviso = clave;
      this.previo = previo;
      await this.cargar();
    }, (e) => this.errorAccion(e, campo, mensajeCampo));
  },

  // 409: otra persona ya cambio la cotizacion; 422 de un campo: su mensaje local. Devuelve true si lo trato.
  async errorAccion(e, campo, mensajeCampo) {
    if (e.estado === 409 && ['estado_no_valido', 'cotizacion_vencida'].includes(e.codigo)) {
      const previo = this.c.estado;
      this.accion = null;
      await this.cargar();
      const ahora = ESTADOS[this.c.estado]?.[0].toLowerCase() ?? this.c.estado;
      enfocarAviso(e.codigo === 'cotizacion_vencida'
        ? mostrarAviso(this, 'informacion', `Esta cotización venció el ${fechaTexto(this.c.fecha_vigencia)} y ya no se puede aceptar`, 'Si aún te interesa, escríbele al estudio.')
        : mostrarAviso(this, 'informacion', `Esta cotización ya no está ${ESTADOS[previo][0].toLowerCase()}: ahora está ${ahora}`, 'Quizá la cambió otra persona.'));
      return true;
    }
    if (e.estado === 422 && campo && ['motivo', 'nombre_proyecto'].includes(e.detalles?.campo)) {
      this.validar([{ entrada: campo, mensaje: mensajeCampo, texto: campo.name === 'motivo' ? 'Motivo' : 'Nombre del proyecto' }]);
      return true;
    }
    if (e.estado === 422) {
      enfocarAviso(mostrarAviso(this, 'error', 'Algo en la cotización no es válido', 'Recarga la ficha y vuelve a intentarlo.'));
      return true;
    }
    return false;
  },

  async accionar(boton, carga, llamar, alExito, alError) {
    let falla = null;
    await this.enviar(boton, carga, async () => {
      try {
        return await llamar();
      } catch (e) {
        falla = e;
        return null;
      }
    }, async (resultado) => {
      if (!falla) return alExito(resultado);
      if (await alError?.(falla)) return;
      await this.falloAccion(falla);
    });
  },

  // 403: el perfil cambio, la accion desaparece; 401: sesion; 404: ya no existe; el resto, aviso con su texto.
  async falloAccion(e) {
    if (e.estado === 403) {
      this.sinAcciones = true;
      this.accion = null;
      this.pintar();
      return enfocarAviso(mostrarAviso(this, 'error', SOLO[this.ultimaAccion] ?? 'No tienes permiso para esto.'));
    }
    if (e.estado === 404) return this.mostrar('no-encontrada');
    if (e.estado === 401) {
      return enfocarAviso(mostrarAviso(this, 'aviso', 'Tu sesión no es válida', 'No se guardó nada y lo que escribiste sigue aquí. Inicia sesión y vuelve a intentarlo.', { enlace: { texto: 'Ir al acceso', href: `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}` } }));
    }
    enfocarAviso(mostrarAviso(this, 'error', ...this.mensajeError(e)));
  },
};
