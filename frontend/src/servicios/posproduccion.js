// Contrato de RF-11 (cobrar posproduccion) y <bugalu-posproduccion proyecto rol cliente estado> (spec RF-11-posproduccion): panel S1 de la ficha del proyecto.
// Las piezas (paneles, tablas, botones) se clonan de los <template data-pieza="pos-..."> de islas/Posproduccion.astro; aqui solo se rellenan.
// Un solo panel de accion a la vez (`accion`): encargar -> revisar, anular, anular-cobro, cobrar.
import { pedir } from './api.js';
import { IslaGestion, hacerUnico } from './isla-gestion.js';
import { quitarError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import { obtenerProyecto, sello, plural } from './proyectos.js';
import { obtenerParametros } from './franjas.js';
import { obtenerImpuestos } from './catalogo.js';
import { soles, leerImporte, porcentaje, fechaDe, diaMesAnio } from './formatos.js';

const id = encodeURIComponent;
const proyecto = (idProyecto) => `/api/v1/proyectos/${id(idProyecto)}`;

export const obtenerSaldo = (idProyecto) => pedir(`${proyecto(idProyecto)}/saldo`);
export const obtenerEncargo = (idProyecto) => pedir(`${proyecto(idProyecto)}/posproduccion`);
export const listarRondasExtra = (idProyecto) => pedir(`${proyecto(idProyecto)}/rondas-extra`);
// `cuerpo`: {lineas: [{id_tema, tipo, monto}], nota?}.
export const encargarPosproduccion = (idProyecto, cuerpo) => pedir(`${proyecto(idProyecto)}/posproduccion`, { method: 'POST', cuerpo });
export const anularEncargo = (idEncargo, motivo) => pedir(`/api/v1/posproduccion/${id(idEncargo)}/anular`, { method: 'POST', cuerpo: { motivo } });
// `cuerpo`: {tipo, cantidad, precio_unitario?}.
export const cobrarRondasExtra = (idProyecto, cuerpo) => pedir(`${proyecto(idProyecto)}/rondas-extra`, { method: 'POST', cuerpo });
export const anularRondaExtra = (idRonda, motivo) => pedir(`/api/v1/rondas-extra/${id(idRonda)}/anular`, { method: 'POST', cuerpo: { motivo } });

const ORIGENES = { posproduccion: 'Posproducción', cotizacion: 'Cotización', ronda_extra: 'Ronda extra', reserva: 'Reserva' };
const ESTADOS_CUOTA = { pendiente: ['Pendiente', 'aviso'], en_validacion: ['En validación', 'aviso'], pagada: ['Pagada', 'exito'], anulada: ['Anulada', 'neutra'] };
const ESTADOS_RONDA = { por_pagar: ['Por pagar', 'aviso'], habilitada: ['Habilitada', 'exito'], anulada: ['Anulada', 'neutra'] };
const TIPOS = { mezcla: 'Mezcla', master: 'Máster' };
const TIPOS_MINUS = { mezcla: 'mezcla', master: 'máster' };
const AYUDA = {
  cliente: 'Lo que cuesta tu proyecto y lo que falta pagar. La descarga de los WAV se habilita con todo pagado.',
  administrador: 'Cuotas del encargo, de la cotización, de las rondas extra y de las reservas vinculadas.',
};
const ERROR_MONTO = 'Escribe un monto de 0,01 a 99 999,99, con hasta dos decimales.';
const ERROR_MOTIVO = 'Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.';
const SOLO_ADMIN = 'Esto solo lo cambia el Administrador.';
const TOPE_RONDAS = 10;

const el = (etiqueta, clase, texto) => Object.assign(document.createElement(etiqueta), { className: clase ?? '', textContent: texto ?? '' });
const centimos = (monto) => Math.round(Number(monto ?? 0) * 100);
const decimal = (c) => (c / 100).toFixed(2);
// Importe valido de un cobro: de 0,01 a 99 999,99; devuelve "150.00" o null.
const importeValido = (texto) => {
  const v = leerImporte(texto);
  return v !== null && Number(v) >= 0.01 && Number(v) <= 99999.99 ? v : null;
};
const celda = (etiqueta, ...nodos) => {
  const td = document.createElement('td');
  if (etiqueta) td.dataset.etiqueta = etiqueta;
  td.append(...nodos, ' '); // el espacio separa el texto de celdas contiguas al leer la fila
  return td;
};
const filaDe = (...celdas) => {
  const f = document.createElement('tr');
  f.append(...celdas);
  return f;
};

// Desglose de IGV de la vista previa (RF-11, precision 4; formula de RF-20 CA-02): redondeo al centimo, mitad hacia arriba.
export function desglose(suma, { porcentaje: p, incluido }) {
  const total = centimos(suma);
  if (incluido) {
    const base = Math.round(total / (1 + Number(p) / 100));
    return { base, monto: total - base, total };
  }
  const monto = Math.round((total * Number(p)) / 100);
  return { base: total, monto, total: total + monto };
}

// Filas del pie con el IGV: [etiqueta, importe, esImpuesto]. `primera`: rotulo de la suma de lineas cuando el IGV se suma aparte.
const filasImpuesto = ({ base, monto, total }, imp, primera = 'Subtotal') => {
  const igv = [`${imp.incluido ? 'Incluye' : 'Más'} IGV (${porcentaje(imp.porcentaje)})`, soles(decimal(monto)), true];
  return imp.incluido ? [['Total', soles(decimal(total))], igv] : [[primera, soles(decimal(base))], igv, ['Total', soles(decimal(total))]];
};

export class IslaPosproduccion extends IslaGestion {
  // Mover el nodo (la ficha repinta sus paneles) no debe repetir la carga ni los oyentes.
  connectedCallback() {
    if (this.listo) return;
    this.listo = true;
    super.connectedCallback();
  }

  iniciar() {
    this.textosEstado = { 'no-autenticado': ['Tu sesión no es válida', 'Inicia sesión para ver los cobros de este proyecto.'], 'sin-permiso': ['No tienes acceso a los cobros de este proyecto.'] };
    this.noEncontrada = ['No encontramos los cobros de este proyecto'];
    this.sinPermiso = false;
    this.addEventListener('click', (e) => this.clic(e));
    this.addEventListener('change', (e) => this.cambio(e.target));
  }

  pieza(nombre) {
    return this.querySelector(`template[data-pieza="pos-${nombre}"]`).content.firstElementChild.cloneNode(true);
  }

  // Los estados llevan su propio atributo: los <template data-estado> de la ficha (que contiene a esta isla) no se confunden con estos.
  mostrar(estado) {
    this.querySelector('[data-salida]').replaceChildren(this.querySelector(`template[data-estado-pos="${estado}"]`).content.cloneNode(true));
    const [titulo, texto] = (estado === 'no-encontrada' ? this.noEncontrada : this.textosEstado[estado]) ?? [];
    const aviso = this.querySelector('[data-salida] .aviso');
    if (aviso && titulo) {
      aviso.querySelector('.aviso-titulo').textContent = texto ? `${titulo}.` : titulo;
      const parrafo = aviso.querySelector('.aviso-texto');
      if (texto) parrafo.textContent = texto;
      else parrafo?.remove();
    }
    if (estado === 'no-autenticado') this.querySelector('.aviso-accion').href = `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}`;
  }

  // Tras repintar el foco va a la ayuda (datos) o al aviso del estado.
  enfocar() {
    const nodo = this.querySelector('[data-salida] [data-ayuda], [data-salida] .aviso');
    if (!nodo) return;
    nodo.tabIndex = -1;
    nodo.focus();
  }

  fallo(error) {
    if (error.estado === 404) this.mostrar('no-encontrada');
    else super.fallo(error);
  }

  get admin() { return this.rol === 'administrador' && !this.sinPermiso; }
  get cliente() { return this.rol === 'cliente'; }
  get activo() { return this.estadoProyecto === 'activo'; }
  get cuotas() { return this.saldo?.cuotas ?? []; }
  get conCotizacion() { return this.cuotas.some((c) => c.origen === 'cotizacion'); }

  // --- Carga ---

  async posproduccion() {
    this.idProyecto = this.getAttribute('proyecto');
    this.rol = this.getAttribute('rol');
    this.estadoProyecto = this.getAttribute('estado');
    this.nombreCliente = this.getAttribute('cliente') || 'el cliente';
    [this.saldo, this.encargo, this.rondas] = await Promise.all([
      obtenerSaldo(this.idProyecto), obtenerEncargo(this.idProyecto), this.rol === 'administrador' ? listarRondasExtra(this.idProyecto) : null,
    ]);
    this.accion = null;
    this.mostrar('datos');
    this.pintar();
    return 'Cobros cargados.';
  }

  // --- Pintado ---

  pintar() {
    this.querySelector('[data-ayuda]').textContent = this.cliente ? AYUDA.cliente : AYUDA.administrador;
    const nodos = [];
    if (this.cuotas.length) nodos.push(...this.metrica(), this.seccionCuotas());
    else if (!this.admin) nodos.push(el('p', 'gestion-vacio-titulo', 'Aún no hay cobros en este proyecto.'));
    if (this.encargo && this.encargo.estado !== 'anulado') nodos.push(this.seccionEncargo());
    else if (this.admin) nodos.push(this.seccionSinEncargo());
    if (this.admin) nodos.push(this.seccionRondas());
    this.querySelector('[data-cuerpo]').replaceChildren(...nodos.filter(Boolean));
  }

  metrica() {
    const nodo = this.pieza('metrica');
    const porPagar = this.cuotas.filter((c) => c.estado === 'pendiente' || c.estado === 'en_validacion').length;
    nodo.querySelector('.metrica-valor').textContent = soles(this.saldo.pendiente);
    const meta = nodo.querySelector('.metrica-meta span');
    if (this.saldo.saldado) {
      meta.textContent = 'Todo pagado.';
      return [nodo, this.pieza('saldado')];
    }
    if (porPagar) meta.textContent = `${plural(porPagar, 'cuota', 'cuotas')} por pagar`;
    else nodo.querySelector('.metrica-meta').remove();
    return [nodo];
  }

  seccion(titulo, ...contenido) {
    const nodo = this.pieza('seccion');
    nodo.querySelector('.pos-titulo').textContent = titulo;
    nodo.querySelector('[data-cuerpo-seccion]').append(...contenido.filter(Boolean));
    return nodo;
  }

  etiqueta(texto, variante) {
    return sello(this.pieza('etiqueta'), texto, variante);
  }

  boton(variante, texto, atributos = {}) {
    const b = this.pieza(variante === 'peligro' ? 'boton-peligro' : 'boton-sec');
    b.textContent = texto;
    Object.entries(atributos).forEach(([k, v]) => b.setAttribute(k, v));
    return b;
  }

  // --- S1: cuotas ---

  seccionCuotas() {
    const tabla = this.pieza('tabla-cuotas');
    if (!this.cliente) tabla.querySelector('thead th:last-child').remove();
    tabla.querySelector('tbody').append(...this.cuotas.map((c) => this.filaCuota(c)));
    return this.seccion('CUOTAS', tabla);
  }

  filaCuota(c) {
    const cuota = el('span', 'pos-cuota');
    cuota.append(el('span', 'pos-origen', ORIGENES[c.origen] ?? c.origen), el('span', 'pos-concepto', c.concepto));
    const ultimo = (c.pagos ?? []).at(-1);
    if (c.estado === 'pendiente' && ultimo?.estado === 'rechazado') {
      const cuando = ultimo.registrado_en ? ` el ${diaMesAnio(fechaDe(ultimo.registrado_en))}` : '';
      cuota.append(el('span', 'pos-rechazo', `Pago rechazado${cuando}${ultimo.motivo_rechazo ? `: ${ultimo.motivo_rechazo}` : '.'}`));
    }
    const cabecera = Object.assign(document.createElement('th'), { scope: 'row' });
    cabecera.append(cuota, ' ');
    const estado = c.estado === 'pendiente' && c.exigible === false
      ? document.createTextNode('Se paga al aprobar el último máster')
      : this.etiqueta(...(ESTADOS_CUOTA[c.estado] ?? [c.estado, 'neutra']));
    const celdas = [cabecera, celda('Importe', soles(c.monto)), celda('Pagado', soles(c.pagado ?? '0.00')), celda('Estado', estado)];
    celdas[1].className = celdas[2].className = 'tabla-num';
    if (this.cliente) {
      const accion = [];
      if (c.estado === 'pendiente' && c.pagable !== false) {
        const enlace = this.pieza('enlace-sec');
        enlace.href = `/app/proyectos/pagar?id=${id(this.idProyecto)}&cuota=${id(c.id)}`;
        enlace.replaceChildren('Pagar', Object.assign(el('span', 'visualmente-oculto'), { textContent: ` ${c.concepto}, ${soles(c.monto)}` }));
        accion.push(enlace);
      }
      celdas.push(celda('', ...accion));
    }
    return filaDe(...celdas);
  }

  // --- S1: encargo ---

  seccionEncargo() {
    const { encargo } = this;
    const tabla = this.pieza('tabla-encargo');
    const temas = [];
    for (const l of encargo.lineas) {
      let tema = temas.find((t) => t.id === l.id_tema);
      if (!tema) temas.push((tema = { id: l.id_tema, nombre: l.tema }));
      tema[l.tipo] = l.monto;
    }
    tabla.querySelector('tbody').append(...temas.map((t) => {
      const cabecera = Object.assign(document.createElement('th'), { scope: 'row', textContent: t.nombre });
      const importe = (m) => (m == null ? '—' : Number(m) === 0 ? 'Cortesía' : soles(m));
      const mezcla = celda('Mezcla', importe(t.mezcla));
      const master = celda('Máster', importe(t.master));
      mezcla.className = master.className = 'tabla-num';
      return filaDe(cabecera, mezcla, master);
    }));
    const pie = tabla.querySelector('tfoot');
    const imp = encargo.impuesto;
    const filas = imp
      ? filasImpuesto({ base: centimos(imp.base), monto: centimos(imp.monto), total: centimos(encargo.total) }, imp)
      : [['Total', soles(encargo.total)]];
    pie.append(...filas.map(([etiqueta, importe, igv]) => {
      const cabecera = Object.assign(document.createElement('th'), { scope: 'row', colSpan: 2, textContent: etiqueta });
      const valor = celda('', importe);
      valor.className = 'tabla-num';
      const f = filaDe(cabecera, valor);
      if (igv) f.className = 'tabla-igv';
      return f;
    }));
    const contenido = [tabla];
    if (encargo.nota) {
      const nota = el('p', 'pos-nota');
      nota.append(el('span', 'pos-rotulo', 'Nota'), ' ', el('span', 'pos-nota-texto', encargo.nota));
      contenido.push(nota);
    }
    if (this.admin && this.activo) contenido.push(this.accion === 'anular' ? this.panelAnular(this.encargo.id, 'encargo') : this.botonAnularEncargo()); // RF-13: en cierre o cerrado no se anula
    return this.seccion('ENCARGO DE POSPRODUCCIÓN', ...contenido);
  }

  // Un pago aprobado o en validacion de las cuotas del encargo impide anularlo (CA-04).
  get encargoConPagos() {
    return this.cuotas.filter((c) => c.origen === 'posproduccion').some((c) => c.estado === 'en_validacion' || c.estado === 'pagada' || (c.pagos ?? []).some((p) => p.estado === 'pendiente_validacion' || p.estado === 'aprobado'));
  }

  botonAnularEncargo() {
    const caja = el('div', 'pos-accion');
    if (this.encargoConPagos) {
      const boton = this.boton('peligro', 'Anular encargo', { 'aria-disabled': 'true', 'aria-describedby': 'pos-sin-anular' });
      caja.append(boton, Object.assign(el('p', 'gestion-ayuda', 'Tiene pagos aprobados o en validación: no se puede anular.'), { id: 'pos-sin-anular' }));
    } else caja.append(this.boton('peligro', 'Anular encargo', { 'data-pos-abrir': 'anular' }));
    return caja;
  }

  seccionSinEncargo() {
    if (this.conCotizacion) return el('p', '', 'Este proyecto se cobra con el plan de cuotas de su cotización.');
    const caja = el('div', 'pos-accion');
    caja.append(el('p', '', 'Sin posproducción encargada.'));
    if (!this.activo) return caja;
    if (this.accion === 'encargar' || this.accion === 'revisar') caja.append(this.accion === 'encargar' ? this.panelEncargar() : this.panelRevisar());
    else caja.append(this.boton('sec', 'Encargar posproducción', { 'data-pos-abrir': 'encargar' }));
    return caja;
  }

  // --- S1: rondas extra (Administrador) ---

  seccionRondas() {
    const lista = el('ul', 'pos-rondas');
    lista.append(...(this.rondas ?? []).map((r) => this.itemRonda(r)));
    const contenido = [];
    if (!lista.children.length) contenido.push(el('p', 'gestion-ayuda', 'Aún no cobraste rondas extra.'));
    else contenido.push(lista);
    if (this.activo) {
      if (this.accion === 'cobrar') contenido.push(this.panelCobrar());
      else contenido.push(this.boton('sec', 'Cobrar rondas extra', { 'data-pos-abrir': 'cobrar' }));
    }
    return this.seccion('RONDAS EXTRA', ...contenido);
  }

  itemRonda(r) {
    const item = el('li', 'pos-ronda');
    const tipo = TIPOS_MINUS[r.tipo] ?? r.tipo;
    const datos = el('p', 'pos-ronda-datos');
    datos.append(el('span', 'pos-ronda-linea', `${r.cantidad} de ${tipo} · ${soles(r.precio_unitario)} c/u`), ' ', el('span', 'pos-ronda-total', `Total ${soles(r.total)}`), ' ', this.etiqueta(...(ESTADOS_RONDA[r.estado] ?? [r.estado, 'neutra'])), ' ', el('span', 'pos-secundario', diaMesAnio(fechaDe(r.creado_en))));
    item.append(datos);
    if (r.estado === 'por_pagar' && this.activo) {
      if (this.accion === 'anular-cobro' && this.cobro === r.id) item.append(this.panelAnular(r.id, 'cobro', r));
      else item.append(this.boton('peligro', 'Anular cobro', { 'data-pos-abrir': 'anular-cobro', 'data-id': r.id, 'aria-label': `Anular cobro de ${plural(r.cantidad, 'ronda', 'rondas')} de ${tipo}` }));
    }
    return item;
  }

  // --- Eventos ---

  clic(e) {
    const b = e.target.closest('button, a');
    if (!b || !this.contains(b)) return;
    if (b.getAttribute('aria-disabled') === 'true') return e.preventDefault();
    if (b.matches('[data-pos-abrir]')) this.abrir(b.dataset.posAbrir, b.dataset.id);
    else if (b.matches('[data-pos-volver]')) this.volver();
    else if (b.matches('[data-pos-corregir]')) this.corregir();
  }

  cambio(entrada) {
    if (entrada.matches('[data-pos-casilla]')) {
      const campo = this.querySelector(`#${entrada.getAttribute('aria-controls')}`);
      const cortesia = this.querySelector(`[data-pos-cortesia][aria-controls="${campo?.id}"]`);
      if (campo) campo.disabled = !entrada.checked || cortesia.checked;
      if (cortesia) cortesia.disabled = !entrada.checked;
    } else if (entrada.matches('[data-pos-cortesia]')) this.cortesia(entrada);
    else if (entrada.matches('[name="tipo"]')) this.opcionesCantidad();
    this.sumar();
  }

  // Cortesia: el monto queda en 0,00 y deshabilitado; al desmarcar vuelve lo que habia.
  cortesia(casilla) {
    const campo = this.querySelector(`#${casilla.getAttribute('aria-controls')}`);
    if (casilla.checked) {
      campo.dataset.previo = campo.value;
      campo.value = '0.00';
    } else if (campo.dataset.previo !== undefined) campo.value = campo.dataset.previo;
    campo.disabled = casilla.checked;
    quitarError(campo);
  }

  // Abre un panel de accion en el lugar del boton; el foco va a su titulo.
  async abrir(nombre, idCobro) {
    limpiarAvisos(this);
    this.opener = { nombre, id: idCobro };
    this.cobro = idCobro;
    if (nombre === 'encargar' || nombre === 'cobrar') {
      const boton = this.querySelector(`[data-pos-abrir="${nombre}"]`);
      boton.setAttribute('aria-busy', 'true');
      try {
        await (nombre === 'encargar' ? this.preparar() : this.prepararCobro());
      } catch (error) {
        boton.removeAttribute('aria-busy');
        return this.falloAccion(error);
      }
    }
    this.accion = nombre;
    this.pintar();
    const titulo = this.querySelector('[data-panel-accion] .panel-titulo');
    titulo.tabIndex = -1;
    titulo.focus();
  }

  volver() {
    const { nombre, id: idCobro } = this.opener ?? {};
    this.accion = null;
    this.borrador = null;
    limpiarAvisos(this);
    this.pintar();
    this.querySelector(`[data-pos-abrir="${nombre}"]${idCobro ? `[data-id="${idCobro}"]` : ''}`)?.focus();
  }

  // De REVISAR a ENCARGAR conservando lo marcado.
  corregir() {
    this.accion = 'encargar';
    limpiarAvisos(this);
    this.pintar();
    const titulo = this.querySelector('[data-panel-accion] .panel-titulo');
    titulo.tabIndex = -1;
    titulo.focus();
  }

  alEnviar(formulario) {
    const accion = { 'pos-encargar': 'revisarEncargo', 'pos-revisar': 'encargar', 'pos-anular': 'anular', 'pos-cobrar': 'cobrar' }[formulario.dataset.formulario];
    if (accion) this[accion](formulario);
  }

  // --- ENCARGAR ---

  async preparar() {
    const [p, parametros, impuestos] = await Promise.all([obtenerProyecto(this.idProyecto), obtenerParametros().catch(() => null), obtenerImpuestos().catch(() => null)]);
    this.temas = p.temas ?? [];
    this.sugeridos = parametros && { mezcla: parametros.precio_sugerido_mezcla, master: parametros.precio_sugerido_master };
    this.impuestos = impuestos;
  }

  panelEncargar() {
    const nodo = this.pieza('encargar');
    nodo.dataset.panelAccion = 'encargar';
    const temas = nodo.querySelector('[data-temas]');
    if (!this.temas.length) {
      temas.replaceChildren(el('p', 'gestion-ayuda', 'Este proyecto no tiene temas. Agrégalos antes de encargar.'));
      nodo.querySelector('[data-envio]').disabled = true;
    }
    if (!this.sugeridos) nodo.querySelector('[data-aviso-precios]').append(this.aviso('informacion', 'No pudimos cargar los precios sugeridos. Escribe los montos.'));
    this.temas.forEach((tema, i) => temas.append(this.filaTema(tema, i)));
    nodo.querySelector('[data-aviso-precios]').after(this.enlacePrecios());
    nodo.querySelector('[name="nota"]').value = this.borrador?.nota ?? '';
    // El resumen se calcula con el panel ya en el DOM.
    queueMicrotask(() => this.sumar());
    return nodo;
  }

  enlacePrecios() {
    const enlace = this.pieza('enlace-sec');
    Object.assign(enlace, { href: '/app/franjas/parametros#P5', textContent: 'Cambiar precios sugeridos' });
    return enlace;
  }

  aviso(variante, titulo, texto) {
    const nodo = document.createElement('div');
    mostrarAviso(this, variante, titulo, texto, { destino: nodo });
    nodo.firstElementChild.removeAttribute('role');
    return nodo.firstElementChild;
  }

  // Un <fieldset> por tema con dos celdas (mezcla y master): casilla + monto. Desmarcada, el monto queda disabled y conserva su valor.
  filaTema(tema, i) {
    const grupo = el('fieldset', 'pos-tema gestion-grupo');
    grupo.dataset.posTema = tema.id;
    grupo.append(el('legend', '', tema.nombre));
    const previo = this.borrador?.filas?.[tema.id];
    for (const tipo of ['mezcla', 'master']) {
      const sufijo = `${i}-${tipo}`;
      const caja = this.pieza('casilla');
      const casilla = caja.querySelector('input');
      const monto = this.pieza('monto');
      const entrada = monto.querySelector('input');
      hacerUnico(monto, sufijo);
      caja.querySelector('.casilla-etiqueta').textContent = TIPOS[tipo];
      Object.assign(casilla.dataset, { posCasilla: '', tema: tema.id, tipo });
      casilla.checked = previo?.[tipo]?.marcada ?? true;
      casilla.setAttribute('aria-controls', entrada.id);
      monto.querySelector('label').textContent = `Monto de ${TIPOS_MINUS[tipo]} (S/)`;
      entrada.value = previo?.[tipo]?.monto ?? mostrarMontoCampo(this.sugeridos?.[tipo]);
      entrada.disabled = !casilla.checked;
      const cortesia = this.pieza('casilla');
      const marca = cortesia.querySelector('input');
      delete marca.dataset.posCasilla;
      Object.assign(marca.dataset, { posCortesia: '' });
      marca.setAttribute('aria-controls', entrada.id);
      cortesia.querySelector('.casilla-etiqueta').textContent = 'Cortesía, sin cobro';
      marca.disabled = !casilla.checked;
      if (previo?.[tipo]?.cortesia) {
        marca.checked = true;
        entrada.dataset.previo = previo[tipo].monto;
        entrada.value = '0.00';
        entrada.disabled = true;
      }
      const celdaTipo = el('div', 'pos-celda');
      celdaTipo.append(caja, monto, cortesia);
      grupo.append(celdaTipo);
    }
    return grupo;
  }

  // Lo marcado y escrito en ENCARGAR: {filas: {tema: {tipo: {marcada, monto}}}, lineas, errores}.
  leerEncargo(formulario) {
    const filas = {};
    const lineas = [];
    const errores = [];
    formulario.querySelectorAll('[data-pos-tema]').forEach((grupo) => {
      const idTema = grupo.dataset.posTema;
      const nombre = grupo.querySelector('legend').textContent;
      filas[idTema] = {};
      grupo.querySelectorAll('[data-pos-casilla]').forEach((casilla) => {
        const entrada = this.querySelector(`#${casilla.getAttribute('aria-controls')}`);
        quitarError(entrada);
        const cortesia = this.querySelector(`[data-pos-cortesia][aria-controls="${entrada.id}"]`).checked;
        filas[idTema][casilla.dataset.tipo] = { marcada: casilla.checked, monto: cortesia ? entrada.dataset.previo : entrada.value, cortesia };
        if (!casilla.checked) return;
        const monto = cortesia ? '0.00' : importeValido(entrada.value);
        if (monto === null) errores.push({ entrada, mensaje: ERROR_MONTO, texto: `Monto de ${TIPOS_MINUS[casilla.dataset.tipo]} de ${nombre}` });
        else lineas.push({ id_tema: idTema, tema: nombre, tipo: casilla.dataset.tipo, monto });
      });
    });
    return { filas, lineas, errores };
  }

  revisarEncargo(formulario) {
    const nota = formulario.querySelector('[name="nota"]');
    quitarError(nota);
    const { filas, lineas, errores } = this.leerEncargo(formulario);
    if (nota.value.length > 300) errores.push({ entrada: nota, mensaje: 'La nota admite hasta 300 caracteres.', texto: 'Nota' });
    if (!lineas.length && !errores.length) {
      limpiarAvisos(this);
      return enfocarAviso(mostrarAviso(this, 'error', 'Marca al menos una mezcla o un máster.'));
    }
    if (lineas.some((l) => Number(l.monto) === 0) && !nota.value.trim()) errores.push({ entrada: nota, mensaje: 'Explica la cortesía en la nota.', texto: 'Nota' });
    if (!this.validar(errores)) return;
    this.borrador = { filas, lineas, nota: nota.value.trim() };
    this.accion = 'revisar';
    limpiarAvisos(this);
    this.pintar();
    const titulo = this.querySelector('[data-panel-accion] .panel-titulo');
    titulo.tabIndex = -1;
    titulo.focus();
  }

  panelRevisar() {
    const nodo = this.pieza('revisar');
    nodo.dataset.panelAccion = 'revisar';
    const { lineas } = this.borrador;
    const imp = this.impuestos;
    const suma = decimal(lineas.reduce((s, l) => s + centimos(l.monto), 0));
    const tabla = nodo.querySelector('tbody');
    tabla.append(...lineas.map((l) => {
      const cabecera = Object.assign(document.createElement('th'), { scope: 'row', textContent: l.tema });
      const monto = celda('Monto', Number(l.monto) === 0 ? 'Cortesía' : soles(l.monto));
      monto.className = 'tabla-num';
      return filaDe(cabecera, celda('Tipo', TIPOS[l.tipo]), monto);
    }));
    const filas = imp ? filasImpuesto(desglose(suma, imp), imp, 'Suma') : [['Suma', soles(suma)]];
    nodo.querySelector('tfoot').append(...filas.map(([etiqueta, importe, igv]) => {
      const cabecera = Object.assign(document.createElement('th'), { scope: 'row', colSpan: 2, textContent: etiqueta });
      const valor = celda('', importe);
      valor.className = 'tabla-num';
      const f = filaDe(cabecera, valor);
      if (igv) f.className = 'tabla-igv';
      return f;
    }));
    const sinCobro = centimos(suma) === 0;
    nodo.querySelector('[data-igv]').hidden = sinCobro;
    nodo.querySelector('[data-igv]').textContent = !imp ? 'El desglose de IGV se calcula al encargar.'
      : imp.incluido ? `Incluye IGV (${porcentaje(imp.porcentaje)}). El desglose se guarda al encargar y no cambia aunque cambie el IGV.`
      : `Más IGV (${porcentaje(imp.porcentaje)}): el total con IGV se calcula al encargar y no cambia aunque cambie el IGV.`;
    nodo.querySelector('[data-cuotas]').textContent = sinCobro ? 'Sin cobro: no se crean cuotas.' : `Se cobra en dos cuotas: 50 % ahora y 50 % cuando ${this.nombreCliente} apruebe el último máster. Las dos se pueden pagar desde hoy. Avisamos a ${this.nombreCliente} por correo.`;
    return nodo;
  }

  encargar(formulario) {
    const { lineas, nota } = this.borrador;
    const cuerpo = { lineas: lineas.map(({ id_tema, tipo, monto }) => ({ id_tema, tipo, monto })), ...(nota && { nota }) };
    this.accionar(formulario.querySelector('[data-envio]'), 'Encargando…', () => encargarPosproduccion(this.idProyecto, cuerpo), async (r) => {
      this.borrador = null;
      await this.cargar();
      enfocarAviso(mostrarAviso(this, 'exito', Number(r.total) > 0 ? `Posproducción encargada: ${soles(r.total)} en dos cuotas` : 'Posproducción encargada como cortesía, sin cobro.', `Avisamos a ${this.nombreCliente} por correo.`));
    }, async (e) => {
      if (e.estado === 409 && e.codigo === 'ya_encargado') return this.recargarCon('Este proyecto ya tiene una posproducción encargada; quizá la encargó otro administrador.');
      if (e.estado === 409 && e.codigo === 'con_cotizacion') return this.recargarCon('Este proyecto nació de una cotización y se cobra con su plan de cuotas. No necesita encargo.');
      if (e.estado === 422) {
        this.corregir();
        if (e.codigo === 'nota_requerida') return this.validar([{ entrada: this.querySelector('[name="nota"]'), mensaje: 'Explica la cortesía en la nota.', texto: 'Nota' }]) || true;
        enfocarAviso(mostrarAviso(this, 'error', 'Revisa los montos', 'El servidor no aceptó el encargo. Corrígelo y vuelve a revisarlo.'));
        return true;
      }
      return false;
    });
  }

  // Suma de los temas (ENCARGAR) o total de rondas (COBRAR): en un <output> vivo, al salir del campo.
  sumar() {
    const salida = this.querySelector('[data-pos-suma]');
    if (!salida) return;
    if (salida.dataset.posSuma === 'encargo') {
      let total = 0;
      let n = 0;
      this.querySelectorAll('[data-pos-casilla]:checked').forEach((c) => {
        const v = this.querySelector(`[data-pos-cortesia][aria-controls="${c.getAttribute('aria-controls')}"]`).checked ? '0.00' : importeValido(this.querySelector(`#${c.getAttribute('aria-controls')}`).value);
        if (v !== null) {
          total += centimos(v);
          n += 1;
        }
      });
      salida.textContent = `Suma de los temas: ${soles(decimal(total))} · ${plural(n, 'línea', 'líneas')}`;
      // Con alguna cortesia la nota es obligatoria.
      const nota = this.querySelector('[name="nota"]');
      const exige = this.querySelector('[data-pos-cortesia]:checked:not(:disabled)') !== null;
      nota.required = exige;
      const etiqueta = nota.closest('.campo');
      etiqueta.querySelector('.campo-etiqueta').childNodes[1]?.remove();
      if (exige) etiqueta.querySelector('.campo-etiqueta').append(Object.assign(document.createElement('span'), { textContent: ' (obligatorio)' }));
      etiqueta.querySelector('.campo-ayuda').textContent = `${exige ? 'Explica la cortesía.' : 'Opcional.'} Hasta 300 caracteres.`;
    } else {
      const precio = importeValido(this.querySelector('[name="precio"]').value);
      const cantidad = Number(this.querySelector('[name="cantidad"]').value) || 0;
      salida.textContent = `Total: ${precio === null ? '—' : soles(decimal(cantidad * centimos(precio)))}`;
    }
  }

  // --- ANULAR (encargo o cobro) ---

  panelAnular(idRecurso, que, ronda) {
    const nodo = this.pieza('anular');
    nodo.dataset.panelAccion = que === 'cobro' ? 'anular-cobro' : 'anular';
    nodo.querySelector('form').dataset.recurso = idRecurso;
    nodo.querySelector('form').dataset.que = que;
    const titulo = que === 'cobro' ? 'ANULAR COBRO' : 'ANULAR ENCARGO';
    nodo.querySelector('.panel-titulo').textContent = titulo;
    nodo.querySelector('[data-envio]').textContent = que === 'cobro' ? 'Anular cobro' : 'Anular encargo';
    nodo.querySelector('[data-consecuencias]').textContent = que === 'cobro'
      ? 'La cuota queda anulada y las rondas no se suman.'
      : `Sus dos cuotas quedan anuladas y podrás encargar de nuevo. Enviamos el motivo a ${this.nombreCliente}.`;
    hacerUnico(nodo.querySelector('form'), que === 'cobro' ? `c-${ronda.id}` : 'e');
    return nodo;
  }

  anular(formulario) {
    const motivo = formulario.querySelector('[name="motivo"]');
    quitarError(motivo);
    const texto = motivo.value.trim();
    if (!this.validar(texto && texto.length <= 300 ? [] : [{ entrada: motivo, mensaje: ERROR_MOTIVO, texto: 'Motivo' }])) return;
    const cobro = formulario.dataset.que === 'cobro';
    this.accionar(formulario.querySelector('[data-envio]'), 'Anulando…', () => (cobro ? anularRondaExtra : anularEncargo)(formulario.dataset.recurso, texto), async () => {
      await this.cargar();
      enfocarAviso(mostrarAviso(this, 'exito', cobro ? 'Cobro de rondas extra anulado.' : 'Encargo anulado. Sus cuotas ya no se cobran y puedes encargar de nuevo.'));
    }, async (e) => {
      if (e.estado === 409 && e.codigo === 'tiene_pagos') {
        await this.cargar();
        enfocarAviso(mostrarAviso(this, 'error', 'No se puede anular: ya tiene un pago aprobado o en validación. Rechaza el pago en validación o sigue las devoluciones.'));
        return true;
      }
      if (e.estado === 422) {
        this.validar([{ entrada: motivo, mensaje: ERROR_MOTIVO, texto: 'Motivo' }]);
        return true;
      }
      return false;
    });
  }

  // --- COBRAR RONDAS EXTRA ---

  async prepararCobro() {
    const [p, parametros] = await Promise.all([obtenerProyecto(this.idProyecto), obtenerParametros().catch(() => null)]);
    this.pactadas = { mezcla: p.rondas?.mezcla?.pactadas ?? 0, master: p.rondas?.master?.pactadas ?? 0 };
    this.precioRonda = parametros?.precio_ronda_extra;
  }

  // Margen de un tipo hasta el tope de 10, y su motivo si no se puede cobrar.
  margen(tipo) {
    return Math.min(3, TOPE_RONDAS - this.pactadas[tipo]);
  }

  bloqueo(tipo) {
    if ((this.rondas ?? []).some((r) => r.tipo === tipo && r.estado === 'por_pagar')) return `Ya hay un cobro de ${TIPOS_MINUS[tipo]} por pagar.`;
    return this.margen(tipo) < 1 ? `Ya tiene 10 rondas de ${TIPOS_MINUS[tipo]}, el máximo.` : '';
  }

  panelCobrar() {
    const nodo = this.pieza('cobrar');
    nodo.dataset.panelAccion = 'cobrar';
    const grupo = nodo.querySelector('[data-tipos]');
    let marcado = false;
    for (const tipo of ['mezcla', 'master']) {
      const radio = this.pieza('radio');
      const entrada = radio.querySelector('input');
      const motivo = this.bloqueo(tipo);
      Object.assign(entrada, { value: tipo, id: `pos-tipo-${tipo}`, disabled: Boolean(motivo), checked: !motivo && !marcado });
      marcado ||= !motivo;
      radio.querySelector('.casilla-etiqueta').textContent = TIPOS[tipo];
      const detalle = radio.querySelector('.casilla-detalle');
      if (motivo) detalle.textContent = motivo;
      else detalle.remove();
      grupo.append(radio);
    }
    if (!marcado) nodo.querySelector('[data-envio]').disabled = true;
    if (this.precioRonda === undefined) nodo.querySelector('[data-aviso-precios]').append(this.aviso('informacion', 'No pudimos cargar el precio sugerido. Escribe el monto.'));
    nodo.querySelector('[name="precio"]').value = mostrarMontoCampo(this.precioRonda);
    nodo.querySelector('[data-consecuencias]').textContent = `Creamos una cuota para ${this.nombreCliente}. Las rondas se suman cuando valides su pago.`;
    queueMicrotask(() => {
      this.opcionesCantidad();
      this.sumar();
    });
    return nodo;
  }

  // CANTIDAD: 1 a 3, solo hasta lo que deja el tope de 10 del tipo elegido.
  opcionesCantidad() {
    const tipo = this.querySelector('[name="tipo"]:checked')?.value;
    const select = this.querySelector('[name="cantidad"]');
    if (!select) return;
    const previa = select.value;
    const max = tipo ? Math.max(this.margen(tipo), 1) : 3;
    select.replaceChildren(...Array.from({ length: max }, (_, i) => new Option(String(i + 1), String(i + 1))));
    if (previa && Number(previa) <= max) select.value = previa;
  }

  cobrar(formulario) {
    const tipo = formulario.querySelector('[name="tipo"]:checked');
    const cantidad = formulario.querySelector('[name="cantidad"]');
    const precio = formulario.querySelector('[name="precio"]');
    [precio, cantidad].forEach(quitarError);
    const errores = [];
    if (!tipo) errores.push({ entrada: formulario.querySelector('[name="tipo"]'), mensaje: 'Elige mezcla o máster.', texto: 'Tipo' });
    const unitario = importeValido(precio.value);
    if (unitario === null) errores.push({ entrada: precio, mensaje: ERROR_MONTO, texto: 'Precio por ronda' });
    if (!this.validar(errores)) return;
    const n = Number(cantidad.value);
    this.accionar(formulario.querySelector('[data-envio]'), 'Cobrando…', () => cobrarRondasExtra(this.idProyecto, { tipo: tipo.value, cantidad: n, precio_unitario: unitario }), async (r) => {
      await this.cargar();
      enfocarAviso(mostrarAviso(this, 'exito', `Cobro creado: ${plural(n, 'ronda extra', 'rondas extra')} de ${TIPOS_MINUS[tipo.value]} por ${soles(r.total)}`, `Avisamos a ${this.nombreCliente}; las rondas se suman al validar su pago.`));
    }, async (e) => {
      if (e.estado === 409 && e.codigo === 'ronda_extra_pendiente') {
        await this.cargar();
        enfocarAviso(mostrarAviso(this, 'error', `Ya hay rondas extra de ${TIPOS_MINUS[tipo.value]} por pagar. Espera a que se pague o anula ese cobro.`));
        return true;
      }
      if (e.estado === 422) {
        this.validar([{ entrada: cantidad, mensaje: `Con ${n} más pasaría de 10 rondas de ${TIPOS_MINUS[tipo.value]}, el máximo. Elige menos.`, texto: 'Cantidad' }]);
        return true;
      }
      return false;
    });
  }

  // --- Acciones: envio con carga y errores sin sustituir el bloque (lo escrito se conserva) ---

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
      if (falla.estado === 409 && falla.codigo === 'estado_no_valido') return this.dispatchEvent(new CustomEvent('bugalu-proyecto-estado', { bubbles: true }));
      if (await alError?.(falla)) return;
      await this.falloAccion(falla);
    });
  }

  async recargarCon(titulo) {
    await this.cargar();
    enfocarAviso(mostrarAviso(this, 'informacion', titulo));
    return true;
  }

  // 403: el perfil cambio y la accion desaparece; 401: sesion; 404: ya no existe; el resto, aviso con su texto.
  async falloAccion(e) {
    if (e.estado === 403) {
      this.sinPermiso = true;
      this.accion = null;
      this.pintar();
      return enfocarAviso(mostrarAviso(this, 'error', SOLO_ADMIN));
    }
    if (e.estado === 404) return this.fallo(e);
    if (e.estado === 401) {
      return enfocarAviso(mostrarAviso(this, 'aviso', 'Tu sesión no es válida', 'No se guardó nada y lo que escribiste sigue aquí. Inicia sesión y vuelve a intentarlo.', { enlace: { texto: 'Ir al acceso', href: `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}` } }));
    }
    enfocarAviso(mostrarAviso(this, 'error', ...this.mensajeError(e)));
  }
}

// Importe del contrato ("150.00") al campo (150.00, con punto: es <input type="number">).
function mostrarMontoCampo(monto) {
  const v = leerImporte(monto);
  return v ?? '';
}
