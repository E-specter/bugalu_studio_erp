// Vista "lista" de <bugalu-proyectos> (spec RF-08-proyectos): Administrador (todos, con filtros), ingeniero (sus asignados) y cliente (los suyos).
import { obtenerPerfil } from './api.js';
import { listarUsuarios } from './administracion.js';
import { mostrarAviso, llenarAviso } from './formulario.js';
import { listarProyectos, ordenarProyectos, nombreCliente, fechaTexto, vencida, plural, sello, ESTADOS, TIPO_CIERRE } from './proyectos.js';
import { fechaCorta } from './cierre.js';

const NOMBRES = { '': 'Todos', propuesto: 'Propuestos', activo: 'Activos', en_cierre: 'En cierre', cerrado: 'Cerrados', rechazado: 'Rechazados' };
const PLURAL_ESTADO = { propuesto: 'propuestos', activo: 'activos', en_cierre: 'en cierre', cerrado: 'cerrados', rechazado: 'rechazados' };
const TEXTOS = {
  administrador: { indice: '[A19] PRODUCCIÓN / PROYECTOS', titulo: 'PROYECTOS', descripcion: 'Todos los proyectos del estudio. Revisa las propuestas de los clientes y sigue el avance de cada tema.' },
  personal: { indice: '[R4] PRODUCCIÓN / MIS PROYECTOS', titulo: 'MIS PROYECTOS', descripcion: 'Los proyectos que tienes asignados. Marca el avance de cada tema por fase y deja tus notas técnicas.' },
  cliente: { indice: '[P6] PRODUCCIÓN / MIS PROYECTOS', titulo: 'MIS PROYECTOS', descripcion: 'Tus proyectos con el estudio: sus temas, en qué fase va cada uno y la fecha de entrega.' },
};
const VACIO = {
  administrador: ['Aún no hay proyectos', 'Abre el primero para un cliente o espera sus propuestas: te avisaremos por correo.', 'Nuevo proyecto', '/app/proyectos/nuevo'],
  personal: ['No tienes proyectos asignados', 'Cuando el Administrador te asigne uno, aparecerá aquí y te avisaremos por correo.'],
  cliente: ['Aún no tienes proyectos', 'Propón tu proyecto con sus temas y el estudio lo revisará. También puede abrirlo el estudio por ti.', 'Proponer proyecto', '/app/proyectos/proponer'],
};

// Enlace de la lista con los filtros dados; sin ninguno, la ruta pelada.
const enlace = ({ estado = '', cliente = '', ingeniero = '' }) => {
  const q = new URLSearchParams(Object.entries({ estado, cliente, ingeniero }).filter(([, v]) => v)).toString();
  return location.pathname + (q ? `?${q}` : '');
};

export const metodosLista = {
  // Un cliente sin proyectos ve el estado vacio; con alguno, la accion va en el encabezado.
  accionEncabezado(texto, href) {
    const boton = document.querySelector('[data-accion]');
    if (!boton) return;
    boton.hidden = !texto;
    if (texto) Object.assign(boton, { textContent: texto, href });
  },

  async lista() {
    const q = new URLSearchParams(location.search);
    const { rol } = await obtenerPerfil();
    const cliente = rol === 'cliente';
    const admin = rol === 'administrador';
    const textos = TEXTOS[rol] ?? TEXTOS.personal;
    document.querySelector('h1').textContent = textos.titulo;
    document.querySelector('.encabezado-indice').textContent = textos.indice;
    this.encabezado(textos.descripcion);
    this.accionEncabezado(null);
    // RF-02: el cliente y el Administrador llegan a las cotizaciones desde aqui; el ingeniero no las ve.
    document.querySelector('[data-cotizaciones]')?.toggleAttribute('hidden', !(cliente || admin));

    // Filtros de la URL: solo los que el rol usa. Los de cliente e ingeniero con forma de id (o `ninguno`) se piden ya, a la vez que las listas
    // que los validan; si resultan no estar en ellas, se vuelve a pedir sin el filtro.
    const forma = (v) => v === 'ninguno' || /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v ?? '');
    const estados = cliente ? [] : admin ? ['propuesto', 'activo', 'en_cierre', 'cerrado', 'rechazado'] : ['activo', 'en_cierre', 'cerrado', 'rechazado'];
    let estado = estados.includes(q.get('estado')) ? q.get('estado') : '';
    let id_cliente = admin && forma(q.get('cliente')) ? q.get('cliente') : '';
    let id_ingeniero = admin && forma(q.get('ingeniero')) ? q.get('ingeniero') : '';
    const pedidos = { estado, id_cliente, id_ingeniero };
    const adelantada = listarProyectos(pedidos);
    adelantada.catch(() => {});
    let clientes = null;
    let ingenieros = null;
    if (admin) {
      try {
        const [c, p, a] = await Promise.all([listarUsuarios('cliente'), listarUsuarios('personal'), listarUsuarios('administrador')]);
        clientes = c;
        ingenieros = [...p, ...a];
      } catch (e) {
        if (e.estado === 401 || e.estado === 403) throw e;
      }
      if (clientes && !clientes.some((x) => x.id === id_cliente)) id_cliente = '';
      if (ingenieros && id_ingeniero !== 'ninguno' && !ingenieros.some((x) => x.id === id_ingeniero)) id_ingeniero = '';
    }
    const limpiarUrl = () => {
      if (location.pathname + location.search !== enlace({ estado, cliente: id_cliente, ingeniero: id_ingeniero })) history.replaceState(null, '', enlace({ estado, cliente: id_cliente, ingeniero: id_ingeniero }));
    };
    limpiarUrl();

    let datos;
    let filtroInvalido = false;
    const igual = pedidos.id_cliente === id_cliente && pedidos.id_ingeniero === id_ingeniero;
    try {
      datos = await (igual ? adelantada : listarProyectos({ estado, id_cliente, id_ingeniero }));
    } catch (e) {
      if (e.estado !== 422 || !(estado || id_cliente || id_ingeniero)) throw e;
      [estado, id_cliente, id_ingeniero] = ['', '', ''];
      filtroInvalido = true;
      limpiarUrl();
      datos = await listarProyectos();
    }
    const proyectos = ordenarProyectos(datos);
    const hayFiltros = Boolean(estado || id_cliente || id_ingeniero);

    this.mostrar('datos');
    const controles = this.querySelector('[data-controles]');
    const resultado = this.querySelector('[data-resultado]');
    if (filtroInvalido) mostrarAviso(this, 'error', 'Ese filtro no es válido', 'Lo quitamos para mostrarte todos los proyectos.');

    if (!proyectos.length && !hayFiltros) {
      // Vacio sin filtros: nada que controlar.
      controles.remove();
      const [titulo, texto, etiqueta, href] = VACIO[rol] ?? VACIO.personal;
      resultado.append(this.vacio(titulo, texto, etiqueta && { etiqueta, href }));
      return plural(0, 'proyecto', 'proyectos');
    }
    if (cliente) controles.remove();
    else this.controles(controles, { admin, estados, estado, id_cliente, id_ingeniero, clientes, ingenieros, quitar: hayFiltros && proyectos.length > 0 });

    if (!proyectos.length) {
      const nombreDe = (lista, id) => lista?.find((x) => x.id === id);
      const partes = [
        estado && PLURAL_ESTADO[estado],
        id_cliente && `de ${nombreCliente(nombreDe(clientes, id_cliente)) || 'ese cliente'}`,
        id_ingeniero && (id_ingeniero === 'ninguno' ? 'sin ingeniero' : `con ${nombreDe(ingenieros, id_ingeniero)?.nombre ?? 'ese ingeniero'}`),
      ].filter(Boolean);
      resultado.append(this.vacio(`No hay proyectos ${partes.join(' ')}.`, '', { etiqueta: 'Quitar filtros', href: enlace({}), secundario: true }));
      return plural(0, 'proyecto', 'proyectos');
    }

    resultado.append(cliente ? this.tarjetas(proyectos) : this.tabla(proyectos, admin));
    if (cliente) this.accionEncabezado('Proponer proyecto', '/app/proyectos/proponer');
    else if (admin) this.accionEncabezado('Nuevo proyecto', '/app/proyectos/nuevo');
    const propuestos = proyectos.filter((p) => p.estado === 'propuesto').length;
    return `${plural(proyectos.length, 'proyecto', 'proyectos')}${admin && propuestos ? ` · ${plural(propuestos, 'propuesto', 'propuestos')}` : ''}`;
  },

  // Aviso Informacion con su accion (Primario, o Secundario si es "Quitar filtros").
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

  controles(controles, { admin, estados, estado, id_cliente, id_ingeniero, clientes, ingenieros, quitar }) {
    this.querySelector('[data-filtros]').replaceChildren(...['', ...estados].map((valor) => {
      const nodo = this.pieza(valor === estado ? 'filtro-si' : 'filtro-no');
      nodo.href = enlace({ estado: valor, cliente: id_cliente, ingeniero: id_ingeniero });
      nodo.querySelector(':scope > span:last-child').textContent = NOMBRES[valor];
      return nodo;
    }));
    const formulario = this.querySelector('[data-formulario="filtros"]');
    if (!admin) return formulario.remove();
    const [selCliente, selIngeniero] = formulario.querySelectorAll('select');
    if (!clientes) {
      selCliente.disabled = selIngeniero.disabled = true;
      mostrarAviso(this, 'error', 'No pudimos cargar los clientes y el personal para filtrar', 'La lista sigue disponible.', { boton: { texto: 'Reintentar', atributo: 'data-reintentar' }, destino: controles.querySelector('[data-aviso-filtros]') });
    } else {
      selCliente.append(...clientes.map((c) => new Option(nombreCliente(c), c.id)));
      selIngeniero.append(...ingenieros.map((i) => new Option(i.nombre, i.id)));
      selCliente.value = id_cliente;
      selIngeniero.value = id_ingeniero;
    }
    formulario.dataset.estado = estado;
    if (quitar) {
      const boton = this.pieza('quitar');
      boton.href = enlace({});
      formulario.append(boton);
    }
  },

  tabla(proyectos, admin) {
    const nodo = this.pieza(admin ? 'panel-tabla-admin' : 'panel-tabla-personal');
    nodo.querySelector('tbody').append(...proyectos.map((p) => {
      const fila = this.pieza('fila');
      fila.querySelector('[data-folio] .etiqueta > span:last-child').textContent = p.folio;
      fila.querySelector('[data-nombre]').textContent = p.nombre;
      fila.querySelector('[data-genero]').textContent = p.genero;
      fila.querySelector('[data-cliente]').textContent = p.cliente.nombre_artistico || p.cliente.nombre;
      const nombre = fila.querySelector('[data-cliente-nombre]');
      if (p.cliente.nombre_artistico) nombre.textContent = p.cliente.nombre;
      else nombre.remove();
      const ingeniero = fila.querySelector('[data-ingeniero]');
      if (!admin) ingeniero.remove();
      else if (p.ingeniero) ingeniero.textContent = p.ingeniero.nombre;
      else ingeniero.replaceChildren(Object.assign(document.createElement('div'), { className: 'proy-secundario', textContent: 'Sin asignar' }));
      this.entrega(fila, p);
      this.avance(fila.querySelector('.barra-progreso'), p);
      const etiqueta = sello(fila.querySelector('.etiqueta-neutra'), ...ESTADOS[p.estado]);
      this.marcaCierre(etiqueta.parentElement, p);
      const revisar = fila.querySelector('[data-revisar]');
      revisar.href = `/app/proyectos/detalle?id=${encodeURIComponent(p.id)}`;
      revisar.querySelector('.visualmente-oculto').textContent = ` ${p.folio}`;
      return fila;
    }));
    return nodo;
  },

  // Un proyecto cerrado dice debajo de su estado como se cerro (Conforme o Sin respuesta), en texto y en color secundario.
  marcaCierre(celda, p) {
    if (p.estado === 'cerrado' && p.cierre) celda.append(Object.assign(document.createElement('span'), { className: 'proy-secundario', textContent: TIPO_CIERRE[p.cierre.tipo] ?? '' }));
  },

  // Fecha de entrega y, si esta vencida en un proyecto activo, "Atrasado" (texto, nunca solo color).
  entrega(nodo, p, prefijo = '') {
    nodo.querySelector('[data-entrega]').textContent = p.fecha_entrega ? `${prefijo}${fechaTexto(p.fecha_entrega)}` : 'Sin fecha';
    if (!(p.estado === 'activo' && vencida(p.fecha_entrega))) nodo.querySelector('[data-atraso]').remove();
  },

  avance(barra, p) {
    barra.querySelector('.barra-progreso-lectura').remove();
    const pista = barra.querySelector('progress');
    pista.max = Math.max(p.avance.total, 1);
    pista.value = p.avance.hechas;
    pista.setAttribute('aria-label', `Avance de ${p.folio}`);
    const texto = barra.querySelector('.barra-progreso-texto');
    texto.hidden = false;
    texto.textContent = `${p.avance.hechas} de ${p.avance.total} tareas hechas`;
  },

  tarjetas(proyectos) {
    const nodo = this.pieza('panel-tarjetas');
    nodo.querySelector('ul').append(...proyectos.map((p) => {
      const item = this.pieza('tarjeta');
      item.querySelector('[data-codigo]').textContent = p.folio;
      sello(item.querySelector('.etiqueta-neutra'), ...ESTADOS[p.estado]);
      const enlaceTitulo = item.querySelector('a');
      enlaceTitulo.textContent = p.nombre;
      enlaceTitulo.href = `/app/proyectos/detalle?id=${encodeURIComponent(p.id)}`;
      item.querySelector('[data-artista]').textContent = p.genero;
      item.querySelector('[data-responsable]').textContent = p.ingeniero?.nombre ?? 'Por asignar';
      item.querySelector('[data-hito]').textContent = p.estado === 'cerrado' && p.cierre ? `Cerrado el ${fechaCorta(p.cierre.cerrado_en)}` : p.fecha_entrega ? `Entrega ${fechaTexto(p.fecha_entrega)}` : 'Sin fecha de entrega';
      if (!(p.estado === 'activo' && vencida(p.fecha_entrega))) item.querySelector('[data-atraso]').remove();
      this.avance(item.querySelector('.barra-progreso'), p);
      return item;
    }));
    return nodo;
  },

  // El boton "Filtrar" navega: cambiar un selector no filtra solo (WCAG 3.2.2).
  filtrar(formulario) {
    const [cliente, ingeniero] = formulario.querySelectorAll('select');
    location.assign(enlace({ estado: formulario.dataset.estado, cliente: cliente.value, ingeniero: ingeniero.value }));
  },
};
