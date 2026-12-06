// Vista "detalle" de <bugalu-proyectos> (spec RF-08-ficha): la ficha del proyecto para el Administrador, el ingeniero asignado y el cliente.
// `this.p` es el proyecto cargado; `this.accion` (null | rechazar | rondas | vincular) es el unico panel de accion abierto.
// Las piezas (paneles, tablas, botones) se clonan de los <template data-pieza> de Proyectos.astro; aqui solo se rellenan.
import { obtenerPerfil } from './api.js';
import { cliente } from './entregables.js';
import { fechaCorta } from './cierre.js';
import { IslaGestion } from './isla-gestion.js';
import { ponerError, quitarError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import {
  obtenerProyecto, aceptarProyecto, rechazarProyecto, actualizarProyecto, marcarAvance, guardarNotas, vincularReserva, desvincularReserva, listarReservasVinculables,
  ESTADOS, TIPO_CIERRE, AVANCES, ESTADOS_RESERVA, nombreCliente, fechaTexto, vencida, horarioReserva, duracionTexto, celda, sello,
} from './proyectos.js';

const SOLO_ADMIN = 'Esto solo lo cambia el Administrador.';
const INDICES = { administrador: '[A19] PRODUCCIÓN / PROYECTOS', personal: '[R4] PRODUCCIÓN / MIS PROYECTOS', cliente: '[P6] PRODUCCIÓN / MIS PROYECTOS' };
const OPCIONES = { pendiente: 'Pendiente', en_curso: 'En curso', hecha: 'Hecha' };
const TONOS_GUARDADO = { guardando: ['pendiente', 'GUARDANDO'], guardado: ['correcto', 'GUARDADO'], error: ['problema', 'ERROR AL GUARDAR'] };

const el = (etiqueta, clase, texto) => Object.assign(document.createElement(etiqueta), { className: clase ?? '', textContent: texto ?? '' });
const th = (texto, scope = 'col') => Object.assign(document.createElement('th'), { scope, textContent: texto });
const td = (etiqueta, ...nodos) => {
  const c = document.createElement('td');
  if (etiqueta) c.dataset.etiqueta = etiqueta;
  c.append(...nodos, ' '); // el espacio separa el texto de celdas contiguas al leer la fila
  return c;
};
const fila = (...celdas) => {
  const f = document.createElement('tr');
  f.append(...celdas);
  return f;
};
const poner = (raiz, selector, texto) => {
  raiz.querySelector(selector).textContent = texto;
};

export const metodosFicha = {
  // --- Carga ---

  // La clave ?aviso= se guarda y se quita de la URL; el texto sale de una lista cerrada cuando ya hay proyecto (ver avisoClave).
  avisoDeUrl() {
    const url = new URL(location.href);
    const clave = url.searchParams.get('aviso');
    if (clave === null) return;
    url.searchParams.delete('aviso');
    history.replaceState(null, '', url);
    this.claveAviso = clave;
  },

  avisoClave(clave, p) {
    const cliente = p.cliente?.nombre ?? '';
    const avisos = {
      'proyecto-propuesto': ['Propuesta enviada', 'El estudio la revisará y te avisaremos por correo.'],
      'proyecto-creado': [`Proyecto ${p.folio} creado`, `Avisamos a ${cliente}${p.ingeniero ? ` y a ${p.ingeniero.nombre}` : ''} por correo.`],
      'proyecto-aceptado': ['Proyecto aceptado: ya está activo con las fases de la plantilla', `Avisamos a ${cliente} por correo.`],
      'proyecto-rechazado': ['Propuesta rechazada', `Enviamos el motivo a ${cliente} por correo.`],
      'pago-registrado': ['Pago registrado. Queda pendiente de validación', 'Te avisaremos por correo cuando el estudio lo revise.'],
      'pagado-con-credito': ['Pagaste la cuota con tu crédito.'],
      'datos-guardados': ['Cambios guardados.'],
      'fases-guardadas': ['Cambios guardados.'],
      'temas-guardados': ['Cambios guardados.'],
    };
    return Object.hasOwn(avisos, clave) ? avisos[clave] : null;
  },

  async detalle() {
    this.id = new URLSearchParams(location.search).get('id') ?? '';
    if (!/^[\w-]{1,64}$/.test(this.id)) throw Object.assign(new Error('sin id'), { estado: 404 });
    const [perfil, p] = await Promise.all([obtenerPerfil(), obtenerProyecto(this.id)]);
    this.rol = perfil.rol;
    this.p = p;
    this.accion = null;
    this.sinPermiso = false;
    this.s1 = null; // idem para S1 (posproduccion y saldo)
    this.k = null; // idem para K (cierre, checklist, conformidad y encuesta)
    this.e1 = null; // el panel E1 se conserva entre repintados (una subida en curso no se pierde) y se rehace al recargar
    this.cola = Promise.resolve();
    this.pendientes = 0;
    this.mostrar('datos');
    this.pintar();
    const clave = this.claveAviso;
    this.claveAviso = null;
    const aviso = clave && this.avisoClave(clave, p);
    if (aviso) {
      const [titulo, texto] = aviso;
      const nodo = mostrarAviso(this, 'exito', titulo, texto, clave === 'proyecto-aceptado' && !p.ingeniero ? { enlace: { texto: 'Asignar ingeniero', href: this.urlEditar('datos') } } : undefined);
      this.secundario(nodo.querySelector('a.boton'));
      enfocarAviso(nodo);
    }
    if (location.hash === '#saldo') this.querySelector('#saldo')?.scrollIntoView();
    return 'Ficha del proyecto cargada.';
  },

  // Roles de la ficha. `sinPermiso`: un 403 al actuar quita las acciones aunque el perfil dijera otra cosa.
  get admin() { return this.rol === 'administrador' && !this.sinPermiso; },
  get personal() { return (this.rol === 'administrador' || this.rol === 'personal') && !this.sinPermiso; },
  get cliente() { return this.rol === 'cliente'; },
  get editable() { return this.p.estado === 'activo' && this.rol !== 'cliente' && !this.sinPermiso; },
  // RF-13: en cierre o cerrado se ocultan las acciones de trabajo (el motivo se dice una vez, en K1).
  get enCierre() { return this.p.estado === 'en_cierre' || this.p.estado === 'cerrado'; },
  // K (RF-13): el Administrador, el ingeniero y el cliente en proyectos activos o posteriores.
  get verCierre() { return this.p.estado === 'activo' || this.enCierre; },

  urlEditar(parte) {
    return `/app/proyectos/editar?id=${encodeURIComponent(this.id)}&parte=${parte}`;
  },

  secundario(boton) {
    if (boton) boton.className = boton.className.replace('boton-primario', 'boton-secundario');
  },

  // --- Pintado ---

  pintar() {
    const { p } = this;
    document.querySelector('h1').textContent = `PROYECTO ${p.folio}`;
    document.querySelector('.encabezado-indice').textContent = INDICES[this.rol] ?? INDICES.personal;
    this.encabezado(this.cliente ? `${p.nombre} · ${p.genero}` : `${p.nombre} · ${nombreCliente(p.cliente)} · ${p.genero}`, p.folio);
    this.pintarLateral();
    this.pintarPrincipal();
  },

  pintarLateral() {
    const { p } = this;
    const nodo = this.pieza('f1');
    nodo.dataset.panel = 'f1';
    sello(nodo.querySelector('[data-estado-proy] .etiqueta'), ...ESTADOS[p.estado]);
    // Cerrado: debajo del estado, como se cerro (texto, nunca solo la etiqueta) y la fila CIERRE con su fecha.
    const cierre = p.estado === 'cerrado' ? p.cierre : null;
    if (cierre) {
      nodo.querySelector('[data-estado-proy]').append(el('div', 'proy-secundario', TIPO_CIERRE[cierre.tipo] ?? ''));
      poner(nodo, '[data-cierre]', `Cerrado el ${fechaCorta(cierre.cerrado_en)}`);
    } else nodo.querySelector('[data-fila-cierre]').remove();
    if (this.cliente) nodo.querySelector('[data-fila-cliente]').remove();
    else poner(nodo, '[data-cliente]', nombreCliente(p.cliente));
    if (p.ingeniero) poner(nodo, '[data-ingeniero]', p.ingeniero.nombre);
    else nodo.querySelector('[data-ingeniero]').replaceChildren(el('span', 'proy-secundario', 'Sin asignar'));
    poner(nodo, '[data-entrega]', p.fecha_entrega ? fechaTexto(p.fecha_entrega) : 'Sin fecha');
    if (!(p.estado === 'activo' && vencida(p.fecha_entrega))) nodo.querySelector('[data-atraso]').remove();
    poner(nodo, '[data-genero]', p.genero);
    this.barra(nodo.querySelector('.barra-progreso'), { valor: p.avance.hechas, maximo: p.avance.total, texto: `${p.avance.hechas} de ${p.avance.total} tareas hechas`, etiqueta: `Avance de ${p.folio}` });
    const enlaces = nodo.querySelector('[data-enlaces]');
    const enlace = (texto, parte) => {
      const a = this.pieza('enlace-sec');
      a.textContent = texto;
      a.href = this.urlEditar(parte);
      enlaces.append(a);
    };
    if (this.admin && p.estado !== 'rechazado') {
      enlace('Editar datos', 'datos');
      if (p.estado === 'activo') enlace('Editar fases', 'fases');
      if (!this.enCierre) enlace('Editar temas', 'temas');
    } else if (this.cliente && p.estado === 'propuesto') enlace('Editar propuesta', 'datos');
    if (!enlaces.children.length) enlaces.remove();
    const lateral = this.querySelector('[data-lateral]');
    lateral.replaceChildren(nodo);
  },

  // Barra Avance clonada: valor, maximo (nunca 0: <progress max=0> no es valido), lectura opcional y texto.
  barra(barra, { valor, maximo, texto, etiqueta, canal, nivel }) {
    const pista = barra.querySelector('progress');
    pista.max = Math.max(maximo, 1);
    pista.value = valor;
    pista.setAttribute('aria-label', etiqueta);
    const lectura = barra.querySelector('.barra-progreso-lectura');
    if (canal) {
      lectura.hidden = false;
      poner(lectura, '[data-canal]', canal);
      poner(lectura, '[data-nivel]', nivel);
    } else lectura.remove();
    const pie = barra.querySelector('.barra-progreso-texto');
    pie.hidden = false;
    pie.textContent = texto;
    return barra;
  },

  pintarPrincipal() {
    const { p } = this;
    const principal = this.querySelector('[data-principal]');
    const notas = this.querySelector('[name="notas"]');
    const escritas = notas?.value;
    const paneles = [];
    // F0 / aviso
    if (p.estado === 'propuesto' && this.admin) paneles.push(this.accion === 'rechazar' ? this.panelRechazar() : this.panelF0());
    else if (p.estado === 'propuesto' && this.cliente) paneles.push(this.aviso('informacion', 'Tu propuesta está en revisión', 'Puedes editarla hasta que el estudio la acepte.'));
    else if (p.estado === 'rechazado') {
      const nodo = this.aviso('informacion', 'El estudio no aceptó esta propuesta', p.motivo_rechazo ? `Motivo: ${p.motivo_rechazo}` : '');
      paneles.push(nodo);
    }
    // K (RF-13): en cierre o cerrado sube al primer lugar (es la decision abierta); en activo va tras E1 y S1.
    if (this.enCierre) paneles.push(this.panelK());
    if (this.verCierre) paneles.push(this.panelE1());
    if (this.verSaldo) paneles.push(this.panelS1());
    if (p.estado === 'activo') paneles.push(this.panelK());
    paneles.push(this.panelF2(), this.panelF3());
    if (p.estado === 'activo') {
      paneles.push(...this.panelF4());
      paneles.push(...this.panelF5());
    }
    if (this.personal) paneles.push(this.panelN1(escritas));
    principal.replaceChildren(...paneles);
  },

  // E1: el mismo nodo en cada repintado de la ficha, para no perder una subida en curso.
  panelE1() {
    if (!this.e1) {
      this.e1 = this.pieza('e1');
      this.e1.dataset.panel = 'e1';
      const isla = this.e1.querySelector('bugalu-entregables');
      isla.setAttribute('proyecto', this.id);
      isla.setAttribute('rol', this.rol);
      isla.setAttribute('cliente', cliente(this.p.cliente));
      isla.setAttribute('estado', this.p.estado);
    }
    return this.e1;
  },

  // S1 (RF-11): para el cliente y el Administrador, salvo propuesta o rechazo; el ingeniero no lo ve ni lo pide.
  get verSaldo() { return (this.rol === 'administrador' || this.rol === 'cliente') && this.p.estado !== 'propuesto' && this.p.estado !== 'rechazado'; },

  panelS1() {
    if (!this.s1) {
      this.s1 = this.pieza('s1');
      this.s1.dataset.panel = 's1';
      this.s1.id = 'saldo';
      const isla = this.s1.querySelector('bugalu-posproduccion');
      isla.setAttribute('proyecto', this.id);
      isla.setAttribute('rol', this.rol);
      isla.setAttribute('estado', this.p.estado);
      isla.setAttribute('cliente', cliente(this.p.cliente));
    }
    return this.s1;
  },

  // K (RF-13): la isla pide su Cierre y su evaluacion; el mismo nodo en cada repintado de la ficha, para no perder lo que el usuario escribe.
  panelK() {
    if (!this.k) {
      this.k = this.pieza('k');
      this.k.dataset.panel = 'k';
      this.k.setAttribute('proyecto', this.id);
      this.k.setAttribute('rol', this.rol);
      this.k.setAttribute('estado', this.p.estado);
      this.k.setAttribute('cliente', cliente(this.p.cliente));
    }
    return this.k;
  },

  // K cambio el estado del proyecto (pedir, retirar, reabrir, conformidad) o choco con el: se recarga la ficha y se avisa.
  async cierreCambio({ aviso, estadoNoValido }) {
    await this.cargar();
    const [variante, titulo, texto] = estadoNoValido ? estadoNoValido(ESTADOS[this.p.estado]?.[0].toLowerCase() ?? this.p.estado) : aviso;
    enfocarAviso(mostrarAviso(this, variante, titulo, texto));
  },

  // S1 avisa de que una accion chocó con el estado del proyecto: se recarga la ficha con su estado actual.
  async proyectoEstado() {
    await this.cargar();
    enfocarAviso(mostrarAviso(this, 'informacion', `Esto solo se hace en proyectos activos. Este está ${ESTADOS[this.p.estado]?.[0].toLowerCase() ?? 'cerrado'}.`));
  },

  async proyectoCambio() {
    await this.cargar();
    enfocarAviso(mostrarAviso(this, 'informacion', 'Solo se suben entregables a proyectos activos', `Este está ${ESTADOS[this.p.estado]?.[0].toLowerCase() ?? 'cerrado'}.`));
  },

  aviso(variante, titulo, texto) {
    const nodo = document.createElement('div');
    mostrarAviso(this, variante, titulo, texto, { destino: nodo });
    nodo.firstElementChild.removeAttribute('role');
    return nodo.firstElementChild;
  },

  // --- F0 y rechazo ---

  panelF0() {
    const nodo = this.pieza('f0');
    nodo.dataset.panel = 'f0';
    poner(nodo, '[data-nota]', this.p.nota || 'Sin nota.');
    return nodo;
  },

  panelRechazar() {
    const nodo = this.pieza('rechazar');
    nodo.dataset.panelAccion = 'rechazar';
    nodo.querySelector('[data-consecuencias]').textContent = `El proyecto queda rechazado y en solo lectura. Enviamos este motivo a ${this.p.cliente.nombre} por correo.`;
    return nodo;
  },

  aceptar(boton) {
    this.accionar(boton, 'Aceptando…', () => aceptarProyecto(this.id), async () => {
      this.claveAviso = 'proyecto-aceptado';
      await this.cargar();
    }, (e) => this.estadoInvalido(e));
  },

  // 409 estado_no_valido al decidir una propuesta: otro administrador ya la reviso.
  async estadoInvalido(e) {
    if (e.estado !== 409 || e.codigo !== 'estado_no_valido') return false;
    this.accion = null;
    await this.cargar();
    enfocarAviso(mostrarAviso(this, 'informacion', `Esta propuesta ya no está pendiente: está ${this.p.estado}`, 'Quizá la revisó otro administrador.'));
    return true;
  },

  rechazar(formulario) {
    const motivo = formulario.querySelector('[name="motivo"]');
    quitarError(motivo);
    const texto = motivo.value.trim();
    if (!this.validar(texto && texto.length <= 300 ? [] : [{ entrada: motivo, mensaje: 'Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.', texto: 'Motivo' }])) return;
    this.accionar(formulario.querySelector('[data-envio]'), 'Rechazando…', () => rechazarProyecto(this.id, texto), async () => {
      this.accion = null;
      this.claveAviso = 'proyecto-rechazado';
      await this.cargar();
    }, (e) => {
      if (e.estado !== 422) return this.estadoInvalido(e);
      this.validar([{ entrada: motivo, mensaje: 'Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.', texto: 'Motivo' }]);
      return true;
    });
  },

  // --- Un panel de accion a la vez ---

  async abrir(nombre) {
    this.accion = nombre;
    this.opener = nombre;
    limpiarAvisos(this);
    this.pintarPrincipal();
    const titulo = this.querySelector(`[data-panel-accion="${nombre}"] .panel-titulo`);
    titulo.tabIndex = -1;
    titulo.focus();
    if (nombre === 'vincular') await this.cargarVinculables();
  },

  volver() {
    const nombre = this.accion;
    this.accion = null;
    limpiarAvisos(this);
    this.pintarPrincipal();
    this.querySelector(`[data-abrir="${nombre}"]`)?.focus();
  },

  // --- F2: matriz tema x fase ---

  fasesVistas() {
    const elegida = new URLSearchParams(location.search).get('fase');
    return this.p.fases.some((f) => f.id === elegida) ? elegida : '';
  },

  panelF2() {
    const { p } = this;
    const nodo = this.pieza('f2');
    nodo.dataset.panel = 'f2';
    const tabla = nodo.querySelector('.tabla');
    if (this.personal) tabla.className = tabla.className.replace('tabla-directorio', 'tabla-compacta');
    const cuerpo = tabla.querySelector('tbody');
    const cabecera = tabla.querySelector('thead tr');
    const conFases = p.fases.length > 0;
    const filtro = conFases ? this.fasesVistas() : '';
    const fases = filtro ? p.fases.filter((f) => f.id === filtro) : p.fases;
    const editable = this.editable && conFases;
    if (!editable) nodo.querySelector('[data-guardado]').remove();
    // Filtro de fase: una columna en vez de todas.
    const filtros = nodo.querySelector('[data-filtros-fase]');
    if (conFases) {
      filtros.replaceChildren(...[{ id: '', nombre: 'Todas las fases' }, ...p.fases].map((f) => {
        const a = this.pieza(f.id === filtro ? 'filtro-si' : 'filtro-no');
        const url = new URL(location.href);
        if (f.id) url.searchParams.set('fase', f.id);
        else url.searchParams.delete('fase');
        a.href = url.pathname + url.search;
        a.querySelector(':scope > span:last-child').textContent = f.nombre;
        return a;
      }));
    } else filtros.remove();
    cabecera.append(...(conFases ? fases.map((f) => th(f.nombre)) : [th('Duración')]));
    cuerpo.append(...p.temas.map((t) => {
      const duracion = t.duracion ? `≈ ${duracionTexto(t.duracion)}` : '';
      const celdas = conFases
        ? fases.map((f) => td(f.nombre, this.celdaMatriz(t, f, editable)))
        : [td('Duración', document.createTextNode(duracion || '—'))];
      const tema = el('span', 'proy-proyecto');
      tema.append(el('span', 'proy-nombre', t.nombre), ' ');
      if (conFases && duracion) tema.append(el('span', 'proy-secundario', duracion));
      return fila(this.conTema(tema), ...celdas);
    }));
    return nodo;
  },

  conTema(tema) {
    const cabecera = th('', 'row');
    cabecera.append(tema, ' ');
    return cabecera;
  },

  celdaMatriz(tema, fase, editable) {
    const estado = celda(tema, fase.id);
    if (!editable) return sello(this.pieza('etiqueta'), ...AVANCES[estado]);
    const campo = this.pieza('celda');
    campo.querySelector('.campo-cabecera').remove();
    const sel = campo.querySelector('select');
    sel.removeAttribute('id');
    sel.removeAttribute('name');
    sel.setAttribute('aria-label', `${tema.nombre}, ${fase.nombre}`);
    sel.dataset.celda = '';
    sel.dataset.tema = tema.id;
    sel.dataset.fase = fase.id;
    sel.value = estado;
    return campo;
  },

  indicador(clave) {
    const nodo = this.querySelector('[data-guardado]');
    if (!nodo) return;
    const [tono, texto] = TONOS_GUARDADO[clave];
    nodo.className = nodo.className.replace(/indicador-(correcto|pendiente|problema|neutro)/, `indicador-${tono}`);
    nodo.querySelector('.indicador-texto').textContent = texto;
    nodo.hidden = false;
  },

  // Texto bajo la celda: "Guardando…" o el error; sin texto, se quita.
  textoCelda(sel, texto) {
    const celdaTd = sel.closest('td');
    let p = celdaTd.querySelector('[data-celda-estado]');
    if (!texto) return p?.remove();
    if (!p) {
      p = el('p', 'proy-celda-estado');
      p.dataset.celdaEstado = '';
      celdaTd.append(p);
    }
    p.textContent = texto;
  },

  // Cada cambio se manda en orden: la cola evita que uno lento pise a uno posterior.
  cambiarCelda(sel) {
    const [idTema, idFase, estado] = [sel.dataset.tema, sel.dataset.fase, sel.value];
    this.pendientes += 1;
    this.textoCelda(sel, 'Guardando…');
    this.indicador('guardando');
    this.cola = this.cola.then(() => this.guardarCelda(sel, idTema, idFase, estado));
  },

  async guardarCelda(sel, idTema, idFase, estado) {
    try {
      this.p = await marcarAvance(this.id, idTema, { id_fase: idFase, estado });
      this.pendientes -= 1;
      this.textoCelda(sel, '');
      if (this.pendientes) return;
      this.indicador('guardado');
      this.querySelector('[data-anuncio]').textContent = `${sel.getAttribute('aria-label')}: ${OPCIONES[estado]}. Guardado.`;
      this.querySelector('[data-panel="f3"]').replaceWith(this.panelF3());
      this.pintarLateral();
    } catch (e) {
      this.pendientes -= 1;
      await this.falloCelda(sel, idTema, idFase, e);
    }
  },

  async falloCelda(sel, idTema, idFase, e) {
    const recargar = async (titulo, texto) => {
      this.pendientes = 0;
      await this.cargar();
      enfocarAviso(mostrarAviso(this, 'informacion', titulo, texto));
    };
    if (e.estado === 409 && e.codigo === 'estado_no_valido') {
      this.p = await obtenerProyecto(this.id).catch(() => this.p);
      return recargar(`El avance solo se marca en proyectos activos. Este está ${this.p.estado}.`);
    }
    if (e.estado === 422 || e.estado === 404) return recargar('Ese tema o esa fase cambió mientras trabajabas. Recargamos la ficha.');
    if (e.estado === 403) return this.falloAccion(e);
    // 503, red, respuesta que no es JSON: la celda vuelve a lo ultimo guardado.
    const tema = this.p.temas.find((t) => t.id === idTema);
    if (tema) sel.value = celda(tema, idFase);
    this.textoCelda(sel, 'No se guardó. Inténtalo de nuevo.');
    this.indicador('error');
  },

  // --- F3: fases derivadas ---

  panelF3() {
    const { p } = this;
    const nodo = this.pieza('f3');
    nodo.dataset.panel = 'f3';
    const ayuda = nodo.querySelector('[data-ayuda-f3]');
    if (!p.fases.length) {
      nodo.querySelector('.tabla').remove();
      ayuda.textContent = 'Las fases se definen cuando el estudio acepte el proyecto.';
      return nodo;
    }
    const total = p.temas.length;
    nodo.querySelector('tbody').append(...[...p.fases].sort((a, b) => a.orden - b.orden).map((f) => {
      const hechos = p.temas.filter((t) => celda(t, f.id) === 'hecha').length;
      const limite = f.fecha_limite ? (f.estado !== 'hecha' && vencida(f.fecha_limite) ? el('span', 'proy-atraso', `Venció el ${fechaTexto(f.fecha_limite)}`) : document.createTextNode(fechaTexto(f.fecha_limite))) : document.createTextNode('—');
      return fila(
        td('N.º', document.createTextNode(String(f.orden))),
        this.conTema(el('span', 'proy-nombre', f.nombre)),
        td('Fecha límite', limite),
        td('Temas hechos', document.createTextNode(`${hechos} de ${total} temas`)),
        td('Estado', sello(this.pieza('etiqueta'), ...AVANCES[f.estado])),
      );
    }));
    return nodo;
  },

  // --- F4: rondas ---

  panelF4() {
    const { p } = this;
    const nodo = this.pieza('f4');
    nodo.dataset.panel = 'f4';
    const barras = nodo.querySelector('[data-barras]');
    for (const [clave, canal] of [['mezcla', 'MEZCLA'], ['master', 'MÁSTER']]) {
      const { pactadas, consumidas } = p.rondas[clave];
      const barra = this.barra(this.pieza('barra'), { valor: consumidas, maximo: pactadas, canal, nivel: `${consumidas} / ${pactadas}`, texto: `Quedan ${pactadas - consumidas}`, etiqueta: canal === 'MEZCLA' ? 'Mezcla' : 'Máster' });
      barras.append(barra);
    }
    const abrir = nodo.querySelector('[data-abrir="rondas"]');
    if (!this.admin) abrir.remove();
    else abrir.hidden = this.accion === 'rondas';
    const salida = [nodo];
    if (this.accion === 'rondas') salida.push(this.panelRondas());
    return salida;
  },

  panelRondas() {
    const nodo = this.pieza('rondas');
    nodo.dataset.panelAccion = 'rondas';
    for (const clave of ['mezcla', 'master']) {
      const entrada = nodo.querySelector(`[name="${clave}"]`);
      entrada.value = this.p.rondas[clave].pactadas;
      entrada.min = this.p.rondas[clave].consumidas;
    }
    return nodo;
  },

  // Local primero; el PATCH sin confirmacion lo aplica, el 428 abre la revision de RF-20 con la misma peticion.
  rondas(formulario) {
    const { p } = this;
    const campos = [['mezcla', 'Rondas de mezcla'], ['master', 'Rondas de máster']].map(([clave, texto]) => ({ clave, texto, entrada: formulario.querySelector(`[name="${clave}"]`) }));
    campos.forEach((c) => quitarError(c.entrada));
    const errores = [];
    const valores = {};
    for (const { clave, texto, entrada } of campos) {
      const crudo = entrada.value.trim();
      const n = Number(crudo);
      const consumidas = p.rondas[clave].consumidas;
      let mensaje = null;
      if (!/^-?\d+$/.test(crudo)) mensaje = 'Escribe un número de 0 a 10.';
      else if (n > 10) mensaje = 'El máximo es 10 rondas.';
      else if (n < consumidas) mensaje = `No puede ser menor que las ya consumidas (${consumidas}).`;
      else if (n < 0) mensaje = 'Escribe un número de 0 a 10.';
      if (mensaje) errores.push({ entrada, mensaje, texto });
      valores[clave] = n;
    }
    if (!this.validar(errores)) return;
    if (campos.every(({ clave }) => valores[clave] === p.rondas[clave].pactadas)) return enfocarAviso(mostrarAviso(this, 'informacion', 'Ya tiene esas rondas. No hay nada que cambiar.'));
    const cambios = { rondas: { mezcla: valores.mezcla, master: valores.master } };
    const exito = async () => {
      this.accion = null;
      await this.cargar();
      const f4 = this.querySelector('[data-panel="f4"] [data-aviso-f4]');
      enfocarAviso(mostrarAviso(this, 'exito', `Rondas actualizadas: ${valores.mezcla} de mezcla y ${valores.master} de máster.`, '', { enlace: { texto: 'Ver en el registro de cambios', href: '/app/cambios?recurso=proyecto' }, destino: f4 }));
      this.secundario(f4.querySelector('a.boton'));
    };
    this.ctx = { formulario, peticion: { recurso: 'proyecto', id_recurso: this.id, cambios }, rotulo: `${p.folio} · ${p.nombre}`, exito };
    this.accionar(formulario.querySelector('[data-envio]'), 'Revisando…', () => actualizarProyecto(this.id, cambios), exito, (e) => {
      if (e.estado === 428 && e.codigo === 'confirmacion_requerida') return this.revisar(this.ctx) || true;
      if (e.estado === 422 && e.codigo === 'rondas_insuficientes') {
        const c = campos.find(({ clave }) => valores[clave] < p.rondas[clave].consumidas) ?? campos[0];
        this.validar([{ entrada: c.entrada, mensaje: `No puede ser menor que las ya consumidas (${p.rondas[c.clave].consumidas}).`, texto: c.texto }]);
        return true;
      }
      return false;
    });
  },

  // La revision de cambios sensibles rotula el recurso con el folio ("P-2026-00012 · Disco de salsa").
  abrirRevision(previa, ctx, boton) {
    if (ctx.rotulo) previa.nombre_recurso = ctx.rotulo;
    return IslaGestion.prototype.abrirRevision.call(this, previa, ctx, boton);
  },

  // --- F5: reservas de sala ---

  panelF5() {
    const { p } = this;
    const nodo = this.pieza('f5');
    nodo.dataset.panel = 'f5';
    const tabla = nodo.querySelector('.tabla');
    const admin = this.admin;
    if (!admin) tabla.querySelector('thead th:last-child').remove();
    if (!p.reservas.length) {
      tabla.remove();
      nodo.querySelector('[data-sin-reservas]').hidden = false;
    } else {
      nodo.querySelector('[data-sin-reservas]').remove();
      tabla.querySelector('tbody').append(...p.reservas.map((r) => {
        const [texto, variante] = ESTADOS_RESERVA[r.estado] ?? [r.estado, 'neutra'];
        const enlace = Object.assign(el('a', 'proy-enlace', r.folio), { href: `/app/reservas/detalle?id=${encodeURIComponent(r.id)}` });
        const celdas = [this.conTema(enlace), td('Fecha', document.createTextNode(horarioReserva(r))), td('Estado', sello(this.pieza('etiqueta'), texto, variante))];
        if (admin) {
          const boton = this.pieza('boton-sec');
          boton.textContent = `Desvincular ${r.folio}`;
          boton.dataset.desvincular = r.id;
          boton.dataset.folio = r.folio;
          boton.dataset.envio = '';
          celdas.push(td('', boton));
        }
        return fila(...celdas);
      }));
    }
    const acciones = nodo.querySelector('[data-acciones-f5]');
    if (admin && this.accion !== 'vincular') {
      const abrir = this.pieza('boton-sec');
      abrir.textContent = 'Vincular reserva';
      abrir.dataset.abrir = 'vincular';
      acciones.append(abrir);
    }
    if (this.cliente) {
      const reservar = this.pieza('enlace-sec');
      reservar.textContent = 'Reservar sala para este proyecto';
      reservar.href = `/reservar?proy=${encodeURIComponent(this.id)}`;
      acciones.append(reservar);
    }
    if (!acciones.children.length) acciones.remove();
    const salida = [nodo];
    if (this.accion === 'vincular') {
      const panel = this.pieza('vincular');
      panel.dataset.panelAccion = 'vincular';
      salida.push(panel);
    }
    return salida;
  },

  async cargarVinculables() {
    const campo = this.querySelector('[data-campo-reserva]');
    const panel = this.querySelector('[data-panel-accion="vincular"]');
    try {
      const lista = [...(await listarReservasVinculables(this.p.cliente.id))].sort((a, b) => a.inicio.localeCompare(b.inicio));
      if (!lista.length) {
        campo.replaceChildren(el('p', 'gestion-ayuda', 'Este cliente no tiene reservas sin proyecto para vincular.'));
        panel.querySelector('[data-envio]').remove();
        return;
      }
      campo.replaceChildren(this.pieza('campo-reserva'));
      const select = campo.querySelector('select');
      select.append(...lista.map((r) => new Option(`${r.folio} · ${horarioReserva(r)} · ${(ESTADOS_RESERVA[r.estado] ?? [r.estado])[0]}`, r.id)));
      this.vinculables = lista;
      panel.querySelector('[data-envio]').disabled = false;
    } catch (e) {
      campo.replaceChildren();
      mostrarAviso(this, 'error', ...this.mensajeError(e), { destino: panel.querySelector('[data-aviso-panel]') });
    }
  },

  vincular(formulario) {
    const select = formulario.querySelector('select');
    if (!select) return;
    const reserva = this.vinculables.find((r) => r.id === select.value);
    this.accionar(formulario.querySelector('[data-envio]'), 'Vinculando…', () => vincularReserva(this.id, select.value), async () => {
      this.accion = null;
      await this.cargar();
      enfocarAviso(mostrarAviso(this, 'exito', `Reserva ${reserva.folio} vinculada al proyecto.`));
    }, (e) => {
      if (e.estado !== 409 || e.codigo !== 'reserva_no_vinculable') return false;
      mostrarAviso(this, 'error', 'Esa reserva no se puede vincular: es de otro cliente, está cancelada o ya pertenece a otro proyecto. Elige otra.', '', { destino: formulario.querySelector('[data-aviso-panel]') });
      return true;
    });
  },

  desvincular(boton) {
    const folio = boton.dataset.folio;
    this.accionar(boton, 'Desvinculando…', () => desvincularReserva(this.id, boton.dataset.desvincular), async () => {
      await this.cargar();
      enfocarAviso(mostrarAviso(this, 'exito', `Reserva ${folio} desvinculada. Su precio y sus pagos no cambian.`));
    }, async (e) => {
      if (e.estado !== 409 || e.codigo !== 'estado_no_valido') return false;
      await this.proyectoEstado();
      return true;
    });
  },

  // --- N1: notas tecnicas ---

  panelN1(escritas) {
    const nodo = this.pieza('n1');
    const notas = nodo.querySelector('[name="notas"]');
    notas.value = escritas ?? this.p.notas ?? '';
    return nodo;
  },

  guardarNotas(formulario) {
    const notas = formulario.querySelector('[name="notas"]');
    quitarError(notas);
    if (!this.validar(notas.value.length > 5000 ? [{ entrada: notas, mensaje: 'Las notas admiten hasta 5000 caracteres.', texto: 'Notas' }] : [])) return;
    const estado = formulario.querySelector('[data-notas-estado]');
    estado.textContent = '';
    this.accionar(formulario.querySelector('[data-envio]'), 'Guardando…', () => guardarNotas(this.id, notas.value), () => {
      estado.textContent = 'Notas guardadas.';
    }, (e) => e.estado === 422 && !this.validar([{ entrada: notas, mensaje: 'Las notas admiten hasta 5000 caracteres.', texto: 'Notas' }]));
  },

  // --- Acciones: envio con carga y errores sin sustituir la ficha (lo escrito se conserva) ---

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
      this.sinPermiso = true;
      this.accion = null;
      this.pintar();
      return enfocarAviso(mostrarAviso(this, 'error', SOLO_ADMIN));
    }
    if (e.estado === 404) return this.mostrar('no-encontrada');
    if (e.estado === 401) {
      return enfocarAviso(mostrarAviso(this, 'aviso', 'Tu sesión no es válida', 'No se guardó nada y lo que escribiste sigue aquí. Inicia sesión y vuelve a intentarlo.', { enlace: { texto: 'Ir al acceso', href: `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}` } }));
    }
    enfocarAviso(mostrarAviso(this, 'error', ...this.mensajeError(e)));
  },
};
