// Piezas comunes y vista "lista" de <bugalu-cotizaciones> (spec RF-02-cotizaciones): Administrador (todas, con filtros), profesional (las de sus asesorias) y cliente (las suyas desde `emitida`).
import { obtenerPerfil } from './api.js';
import { listarUsuarios } from './administracion.js';
import { mostrarAviso, llenarAviso } from './formulario.js';
import { nombreCliente, plural, sello } from './proyectos.js';
import { soles } from './formatos.js';
import { listarCotizaciones, estadoVisto, plazo, fechaTexto } from './cotizaciones.js';

const ROLES = ['administrador', 'profesional', 'cliente'];
export const TEXTOS = {
  administrador: { indice: '[A20] PRODUCCIÓN / COTIZACIONES', titulo: 'Cotizaciones', seccion: ['Proyectos', '/app/proyectos/'], descripcion: 'Las cotizaciones a medida del estudio. Revisa los borradores de los profesionales, emítelas y sigue la respuesta de cada cliente.' },
  profesional: { indice: '[E4] ASESORÍAS / COTIZACIONES', titulo: 'Mis cotizaciones', seccion: ['Asesorías', '/app/asesorias/agenda'], descripcion: 'Las cotizaciones que armaste tras tus asesorías. El Administrador las revisa y las envía al cliente.' },
  cliente: { indice: '[P7] PRODUCCIÓN / MIS COTIZACIONES', titulo: 'Mis cotizaciones', seccion: ['Proyectos', '/app/proyectos/'], descripcion: 'Las propuestas de precio que te hizo el estudio. Al aceptar una, nace tu proyecto y sus horas de sala.' },
};
const VACIO = {
  administrador: ['Aún no hay cotizaciones', 'Crea una para un cliente o espera los borradores de los profesionales: te avisaremos por correo.', 'Nueva cotización', '/app/cotizaciones/nueva'],
  profesional: ['Aún no tienes cotizaciones', 'Créala desde una asesoría realizada. El Administrador la revisará antes de enviarla al cliente.', 'Ver mis asesorías', '/app/asesorias/agenda?ver=historial', true],
  cliente: ['Aún no tienes cotizaciones', 'Tras una asesoría, el estudio puede enviarte una cotización con el precio de tu proyecto y su plan de pagos. Te avisaremos por correo.'],
};
// Orden por rol: lo que pide una decision primero (spec, Recorrido).
const ORDEN = {
  administrador: ['en_revision', 'borrador', 'emitida', 'aceptada', 'rechazada', 'vencida', 'anulada', 'caducada'],
  profesional: ['borrador', 'en_revision', 'emitida', 'aceptada', 'rechazada', 'vencida', 'anulada', 'caducada'],
  cliente: ['emitida', 'aceptada', 'rechazada', 'vencida', 'anulada', 'caducada'],
};
const PLURAL_ESTADO = { en_revision: 'en revisión', borrador: 'en borrador', emitida: 'emitidas', aceptada: 'aceptadas', rechazada: 'rechazadas', vencida: 'vencidas', anulada: 'anuladas', caducada: 'caducadas' };
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

// Enlace de la lista con los filtros dados; sin ninguno, la ruta pelada.
const enlace = ({ estado = '', cliente = '' }) => {
  const q = new URLSearchParams(Object.entries({ estado, cliente }).filter(([, v]) => v)).toString();
  return location.pathname + (q ? `?${q}` : '');
};

export function ordenar(lista, rol) {
  const orden = ORDEN[rol];
  const rango = (c) => { const i = orden.indexOf(c.estado); return i < 0 ? orden.length : i; };
  const emitida = (c) => (c.emitida_en ? Date.parse(c.emitida_en) : -Infinity);
  return [...lista].sort((a, b) => rango(a) - rango(b) || (a.estado === 'emitida' ? Date.parse(a.fecha_vigencia) - Date.parse(b.fecha_vigencia) : emitida(b) - emitida(a)));
}

export const metodosLista = {
  // Una pieza suelta de un <template data-pieza>; los avisos estaticos de la pagina salen de aqui.
  etiquetaEstado(texto, variante) {
    return sello(this.pieza('etiqueta'), texto, variante);
  },
  // Aviso de la pagina (no de resultado): titulo tal cual y, opcional, una segunda linea.
  avisoPagina(variante, titulo, texto) {
    const nodo = this.pieza(`aviso-${variante}`);
    nodo.querySelector('.aviso-titulo').textContent = titulo;
    if (texto) nodo.querySelector('.aviso-texto').textContent = texto;
    else nodo.querySelector('.aviso-texto').remove();
    nodo.removeAttribute('role');
    return nodo;
  },
  // Ruta, indice, titulo y descripcion del encabezado de la pagina segun el rol y la vista.
  cabecera({ indice, titulo, descripcion, ruta }) {
    const h1 = document.querySelector('h1');
    if (titulo) h1.textContent = titulo;
    document.querySelector('.encabezado-indice').textContent = indice;
    this.encabezado(descripcion);
    const lista = document.querySelector('.encabezado-ruta');
    if (lista && ruta) {
      lista.replaceChildren(...ruta.map(([etiqueta, href], i) => {
        const li = document.createElement('li');
        if (i === ruta.length - 1) li.append(Object.assign(document.createElement('span'), { textContent: etiqueta, ariaCurrent: 'page' }));
        else li.append(Object.assign(document.createElement('a'), { textContent: etiqueta, href }));
        return li;
      }));
    }
  },
  // Aviso Informacion con su accion (Primario, o Secundario si es "Quitar filtros" o "Ver mis asesorías").
  vacio(titulo, texto, accion) {
    const nodo = this.pieza('vacio');
    llenarAviso(nodo.querySelector('.aviso'), titulo, texto);
    const boton = nodo.querySelector('a.boton');
    if (!accion) boton.remove();
    else {
      boton.textContent = accion.etiqueta;
      boton.href = accion.href;
      if (accion.secundario) boton.className = boton.className.replace('boton-primario', 'boton-secundario');
    }
    return nodo;
  },

  async lista() {
    const q = new URLSearchParams(location.search);
    const { rol } = await obtenerPerfil();
    if (!ROLES.includes(rol)) throw Object.assign(new Error('rol'), { estado: 403 });
    this.rol = rol;
    const admin = rol === 'administrador';
    const cliente = rol === 'cliente';
    const textos = TEXTOS[rol];
    this.cabecera({ indice: textos.indice, titulo: textos.titulo, descripcion: textos.descripcion, ruta: [['Inicio', '/app/'], textos.seccion, ['Cotizaciones']] });
    const accion = document.querySelector('[data-accion]');
    if (accion) accion.hidden = true;

    // Filtros de la URL: solo los que el rol usa; un valor ajeno se descarta.
    let estado = !cliente && ORDEN[rol].includes(q.get('estado')) ? q.get('estado') : '';
    let id_cliente = admin && UUID.test(q.get('cliente') ?? '') ? q.get('cliente') : '';
    const pedidos = { estado, id_cliente };
    const adelantada = listarCotizaciones(pedidos);
    adelantada.catch(() => {});
    let clientes = null;
    if (admin) {
      try {
        clientes = await listarUsuarios('cliente');
      } catch (e) {
        if (e.estado === 401 || e.estado === 403) throw e;
      }
      if (clientes && !clientes.some((x) => x.id === id_cliente)) id_cliente = '';
    }
    const limpiarUrl = () => { if (location.pathname + location.search !== enlace({ estado, cliente: id_cliente })) history.replaceState(null, '', enlace({ estado, cliente: id_cliente })); };
    limpiarUrl();

    let datos;
    let filtroInvalido = false;
    try {
      datos = await (pedidos.id_cliente === id_cliente ? adelantada : listarCotizaciones({ estado, id_cliente }));
    } catch (e) {
      if (e.estado !== 422 || !(estado || id_cliente)) throw e;
      [estado, id_cliente, filtroInvalido] = ['', '', true];
      limpiarUrl();
      datos = await listarCotizaciones();
    }
    const cotizaciones = ordenar(datos, rol);
    const hayFiltros = Boolean(estado || id_cliente);

    this.mostrar('datos');
    const controles = this.querySelector('[data-controles]');
    const resultado = this.querySelector('[data-resultado]');
    if (filtroInvalido) mostrarAviso(this, 'error', 'Ese filtro no es válido', 'Lo quitamos para mostrarte todas las cotizaciones.');

    if (!cotizaciones.length && !hayFiltros) {
      controles.remove();
      const [titulo, texto, etiqueta, href, secundario] = VACIO[rol];
      resultado.append(this.vacio(titulo, texto, etiqueta && { etiqueta, href, secundario }));
      return plural(0, 'cotización', 'cotizaciones');
    }
    if (cliente) controles.remove();
    else this.controles(controles, { admin, estado, id_cliente, clientes, quitar: hayFiltros && cotizaciones.length > 0 });

    if (!cotizaciones.length) {
      const de = id_cliente && `de ${nombreCliente(clientes?.find((x) => x.id === id_cliente)) || 'ese cliente'}`;
      resultado.append(this.vacio(`No hay cotizaciones ${[estado && PLURAL_ESTADO[estado], de].filter(Boolean).join(' ')}.`, '', { etiqueta: 'Quitar filtros', href: enlace({}), secundario: true }));
      return plural(0, 'cotización', 'cotizaciones');
    }
    resultado.append(this.tabla(cotizaciones, rol));
    if (admin && accion) accion.hidden = false;
    const enRevision = cotizaciones.filter((c) => c.estado === 'en_revision').length;
    return `${plural(cotizaciones.length, 'cotización', 'cotizaciones')}${admin && enRevision ? ` · ${enRevision} en revisión` : ''}`;
  },

  controles(controles, { admin, estado, id_cliente, clientes, quitar }) {
    const formulario = this.querySelector('[data-formulario="filtros"]');
    const [selEstado, selCliente] = formulario.querySelectorAll('select');
    selEstado.value = estado;
    if (!admin) formulario.querySelector('[data-campo-cliente]').remove();
    else if (!clientes) {
      selCliente.disabled = true;
      mostrarAviso(this, 'error', 'No pudimos cargar los clientes para filtrar', 'La lista sigue disponible.', { boton: { texto: 'Reintentar', atributo: 'data-reintentar' }, destino: controles.querySelector('[data-aviso-filtros]') });
    } else {
      selCliente.append(...clientes.map((c) => new Option(nombreCliente(c), c.id)));
      selCliente.value = id_cliente;
    }
    if (quitar) formulario.append(Object.assign(this.pieza('enlace-sec'), { textContent: 'Quitar filtros', href: enlace({}) }));
  },

  tabla(cotizaciones, rol) {
    const nodo = this.pieza(`panel-${rol}`);
    const ver = rol === 'cliente' ? 'Ver' : 'Revisar';
    nodo.querySelector('tbody').append(...cotizaciones.map((c) => {
      const fila = this.pieza('fila');
      fila.querySelector('[data-folio]').append(sello(this.pieza('folio'), c.folio, 'invertida'));
      fila.querySelector('[data-titulo]').textContent = c.titulo;
      const celda = (n) => fila.querySelector(`[data-c="${n}"]`);
      celda('cliente').textContent = c.cliente?.nombre ?? '';
      if (c.profesional) celda('profesional').textContent = c.profesional.nombre;
      else celda('profesional').replaceChildren(Object.assign(document.createElement('span'), { className: 'cot-secundario', textContent: 'Sin asesoría' }));
      celda('total').textContent = soles(c.total);
      celda('vigencia').textContent = c.estado === 'emitida' ? plazo(c.fecha_vigencia) : ['borrador', 'en_revision'].includes(c.estado) ? 'Al emitirla' : c.fecha_vigencia ? fechaTexto(c.fecha_vigencia) : '—';
      celda('estado').append(this.etiquetaEstado(...estadoVisto(c.estado, rol)));
      const revisar = fila.querySelector('[data-revisar]');
      revisar.firstChild.textContent = ver;
      revisar.href = `/app/cotizaciones/detalle?id=${encodeURIComponent(c.id)}`;
      revisar.querySelector('.visualmente-oculto').textContent = ` ${c.folio}`;
      // Columnas que el rol no usa.
      if (rol !== 'administrador') celda('profesional').remove();
      if (rol === 'cliente') celda('cliente').remove();
      if (rol === 'profesional') celda('vigencia').remove();
      return fila;
    }));
    return nodo;
  },

  // El boton "Filtrar" navega: cambiar un selector no filtra solo (WCAG 3.2.2).
  filtrar(formulario) {
    const [estado, cliente] = formulario.querySelectorAll('select');
    location.assign(enlace({ estado: estado.value, cliente: cliente?.value ?? '' }));
  },
};

