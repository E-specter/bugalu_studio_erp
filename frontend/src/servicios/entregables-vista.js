// <bugalu-entregables proyecto="{id}" rol cliente> (spec RF-09-entregables): panel E1 de la ficha del proyecto. Muestra los temas con su mezcla, su master
// y sus multipistas, descarga el WAV original (solo personal) y sube entregables con <bugalu-carga-archivos variante="audio">.
// Las piezas (tarjetas, botones, paneles) se clonan de los <template data-pieza> de islas/Entregables.astro; aqui solo se rellenan.
import { obtenerPerfil } from './api.js';
import { IslaGestion } from './isla-gestion.js';
import { quitarError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import { sello, plural } from './proyectos.js';
import {
  obtenerEntregables, urlOriginal, reintentarEscucha, obtenerDescargas, crearEnlace, abrirEnlace, enlaceVigente, lineaEnlace, textoContador,
  TIPOS, ESTADOS_VERSION, ESCUCHAS, metadato, identificador, fechaRelativa, fechaAbsoluta,
} from './entregables.js';
import { soles } from './formatos.js';

const el = (etiqueta, clase, texto) => Object.assign(document.createElement(etiqueta), { className: clase ?? '', textContent: texto ?? '' });
const MOTIVO_DESCARGA = 'La descarga se habilita al completar el pago.';
const MOTIVO_ERROR = 'No pudimos comprobar tus descargas. Usa «Reintentar».';
const MOTIVO_APROBAR = 'Se descarga cuando apruebes este máster.';
const AYUDA_D1 = 'El máster aprobado de cada tema y la última versión de cada multipista. Cada enlace vale 7 días; puedes generar otro mientras conservemos los archivos (12 meses).';
const ESCUCHA_GENERICA = 'No pudimos preparar la escucha. Ya avisamos al estudio.';
const AYUDA = {
  cliente: 'Escucha cada versión y déjanos tus observaciones. La descarga de los WAV se habilita al completar el pago.',
  clienteSaldado: 'Escucha cada versión y déjanos tus observaciones. Con todo pagado, descarga el máster aprobado y las multipistas.',
  personal: 'La mezcla y el máster pasan por la revisión del cliente. Las multipistas se entregan sin revisión.',
};
const ESTADO_TEXTO = (v) => ESTADOS_VERSION[v.estado][0].toUpperCase();

export class IslaEntregables extends IslaGestion {
  // Mover el nodo (la ficha repinta sus paneles) no debe repetir la carga ni los oyentes; una subida en curso sigue viva.
  connectedCallback() {
    if (this.listo) return;
    this.listo = true;
    super.connectedCallback();
  }

  iniciar() {
    this.textosEstado = { 'no-autenticado': ['Tu sesión no es válida', 'Inicia sesión para ver los entregables.'], 'sin-permiso': ['No tienes acceso a los entregables de este proyecto'] };
    this.noEncontrada = ['No encontramos los entregables de este proyecto'];
    this.mensajeError = (e) => (e.estado === 0 ? ['Sin conexión', 'Revisa tu red y vuelve a intentarlo.'] : e.estado === 503 ? ['Los entregables no responden', 'Inténtalo de nuevo en unos minutos.'] : ['Algo salió mal', 'Inténtalo de nuevo.']);
    this.abiertos = new Set();
    this.addEventListener('toggle', (e) => {
      const d = e.target;
      if (d.matches?.('details.ent-tema')) d.open ? this.abiertos.add(d.dataset.tema) : this.abiertos.delete(d.dataset.tema);
    }, true);
    this.addEventListener('click', (e) => this.clic(e));
    this.addEventListener('change', (e) => this.cambio(e.target));
    this.addEventListener('cambio', (e) => e.target.matches('bugalu-carga-archivos') && this.alCambioCarga());
    this.addEventListener('terminada', (e) => this.terminada(e.detail));
    this.addEventListener('cancelada', (e) => this.cancelada(e.detail));
    this.addEventListener('sesion', (e) => this.sesion(e.detail.estado));
    this.addEventListener('estado-no-valido', () => this.dispatchEvent(new CustomEvent('bugalu-proyecto-cambio', { bubbles: true, detail: { motivo: 'estado' } })));
    this.addEventListener('tema-borrado', () => this.refrescar(true));
    // Un faltante de K1 enlaza a su tema: se abre el <details> y el foco va a su titulo.
    addEventListener('hashchange', () => this.irATema());
  }

  pieza(nombre) {
    return this.querySelector(`template[data-pieza="${nombre}"]`).content.firstElementChild.cloneNode(true);
  }

  get personal() { return this.rol !== 'cliente'; }
  // RF-13: en cierre o cerrado E1 sigue (las descargas) pero no se sube nada.
  get activo() { return (this.getAttribute('estado') ?? 'activo') === 'activo'; }
  get admin() { return this.rol === 'administrador'; }
  get carga() { return this.querySelector('bugalu-carga-archivos')?.audio; }

  // --- Carga ---

  async entregables() {
    this.idProyecto = this.getAttribute('proyecto');
    this.rol = this.getAttribute('rol') ?? (await obtenerPerfil()).rol;
    this.nombreCliente = this.getAttribute('cliente') || 'el cliente';
    this.temas = await obtenerEntregables(this.idProyecto);
    await this.cargarDescargas();
    this.mostrar('datos');
    this.pintar();
    this.irATema();
    if (location.hash === '#descargas') (this.querySelector('#ent-d1-titulo') ?? this.querySelector('[data-descargas] .aviso'))?.focus();
    return 'Entregables cargados.';
  }

  irATema() {
    if (!/^#tema-[\w-]+$/.test(location.hash)) return;
    const d = this.querySelector(`details[id="${location.hash.slice(1)}"]`);
    if (!d) return;
    d.open = true;
    d.querySelector('summary').focus();
  }

  fallo(error) {
    if (error.estado === 404) this.mostrar('no-encontrada');
    else super.fallo(error);
  }

  // RF-12: saldo y enlaces vigentes. Si falla no rompe E1: el cliente ve su aviso y los botones deshabilitados; el Administrador, nada. El ingeniero no lo pide.
  async cargarDescargas() {
    this.descargas = null;
    this.errorDescargas = null;
    this.mapa = new Map();
    if (this.rol === 'personal' || !this.temas.some((t) => this.tieneVersiones(t))) return;
    try {
      this.descargas = await obtenerDescargas(this.idProyecto);
      this.mapa = new Map(this.descargas.versiones.map((x) => [x.version.id, x]));
    } catch (e) {
      this.descargas = null;
      this.errorDescargas = e;
    }
  }

  descargable(v) {
    return v.descargable ?? this.mapa.has(v.id);
  }

  // Tras repintar: el titulo de la base no existe aqui; el foco va a la ayuda (datos) o al aviso.
  enfocar() {
    const nodo = this.querySelector('[data-salida] [data-ayuda], [data-salida] .aviso');
    if (!nodo) return;
    nodo.tabIndex = -1;
    nodo.focus();
  }

  async refrescar(conAviso = false) {
    try {
      this.temas = await obtenerEntregables(this.idProyecto);
    } catch (e) {
      if (e.estado === 401 || e.estado === 403) return this.sesion(e.estado);
      return enfocarAviso(mostrarAviso(this, 'error', ...this.mensajeError(e)));
    }
    await this.cargarDescargas();
    this.pintarTemas();
    this.llenarTemasSelect();
    if (conAviso) this.vivo('Recargamos la lista de temas.');
  }

  vivo(texto) {
    const region = this.querySelector('[data-vivo]');
    region.textContent = '';
    setTimeout(() => (region.textContent = texto), 50);
  }

  // --- Pintado ---

  pintar() {
    const zona = this.querySelector('[data-zona-subir]');
    if (this.personal && this.temas.length && this.activo) {
      const b = this.pieza('boton-sec');
      b.textContent = 'Subir entregable';
      b.setAttribute('data-abrir-subida', '');
      zona.append(b);
    }
    this.pintarTemas();
  }

  tieneVersiones(t) {
    return t.mezcla.length || t.master.length || t.multipistas.some((m) => m.versiones.length);
  }

  // Aviso suelto dentro de E1 (sin rol vivo: lo anuncia la region de E1 o el foco). `extra`: enlace secundario al saldo, boton Reintentar.
  avisoLocal(variante, titulo, texto, { enlace, boton } = {}) {
    const lugar = document.createElement('div');
    const aviso = mostrarAviso(this, variante, titulo, texto, { destino: lugar, boton });
    aviso.removeAttribute('role');
    aviso.tabIndex = -1;
    if (enlace) {
      const a = this.pieza('enlace-sec');
      a.textContent = enlace.texto;
      a.href = enlace.href;
      const cuerpo = Object.assign(document.createElement('div'), { className: 'ent-accion' });
      cuerpo.append(a);
      aviso.querySelector('.aviso-cuerpo').append(cuerpo);
    }
    return lugar.firstElementChild;
  }

  // Ayuda de E1 y bloque de descargas: aviso de saldo, D1 (cliente) o linea de estado (Administrador). Spec RF-12-descargas.
  pintarDescargas() {
    const d = this.descargas;
    this.querySelector('[data-ayuda]').textContent = this.personal ? AYUDA.personal : d?.saldado ? AYUDA.clienteSaldado : AYUDA.cliente;
    const zona = this.querySelector('[data-descargas]');
    zona.replaceChildren();
    if (this.rol === 'personal') return;
    if (this.admin) {
      if (!d) return;
      const pendiente = `Falta pagar ${soles(d.pendiente)}.`;
      if (d.saldado) zona.append(sello(this.pieza('etiqueta'), 'DESCARGA HABILITADA', 'exito'));
      else zona.append(this.avisoLocal('aviso', 'DESCARGA BLOQUEADA', pendiente));
      return;
    }
    if (this.errorDescargas) {
      const texto = this.mensajeError(this.errorDescargas)[1];
      zona.append(this.avisoLocal('error', 'No pudimos comprobar tus descargas', texto, { boton: { texto: 'Reintentar', atributo: 'data-reintentar-descargas' } }));
    } else if (d && !d.saldado) {
      zona.append(this.avisoLocal('informacion', 'La descarga se habilita al completar el pago', `Falta pagar ${soles(d.pendiente)}.`, { enlace: { texto: 'Ver posproducción y saldo', href: '#saldo' } }));
    } else if (d) {
      const filas = [];
      for (const t of this.temas) {
        const candidatas = [[t.master[0], 'Máster'], ...t.multipistas.map((m) => [m.versiones[0], `Multipista ${m.pista}`])];
        for (const [v, rotulo] of candidatas) if (v && this.descargable(v)) filas.push(this.fila(v, `${t.tema.nombre} · ${rotulo} ${identificador(v)}`));
      }
      if (!filas.length) return;
      const nodo = this.pieza('descargas');
      nodo.querySelector('[data-ayuda-d1]').textContent = AYUDA_D1;
      nodo.querySelector('ul').append(...filas);
      zona.append(nodo);
    }
  }

  fila(v, subtitulo) {
    const nodo = this.pieza('fila-descarga');
    nodo.dataset.version = v.id;
    const nombre = nodo.querySelector('.archivo-nombre');
    nombre.textContent = nombre.title = v.nombre_archivo;
    nombre.after(el('p', 'ent-descarga-sub', subtitulo));
    nodo.querySelector('.archivo-metadato').textContent = metadato(v);
    nodo.querySelector('.archivo-cuerpo').append(this.linea(v.id));
    nodo.querySelector('[data-descargar-cliente]').setAttribute('aria-label', `Descargar WAV ${v.nombre_archivo}`);
    return nodo;
  }

  // Linea del enlace de una version; `data-linea-enlace` deja actualizarla en la fila de D1 y en la tarjeta a la vez.
  linea(idVersion) {
    const p = el('p', 'ent-descarga-linea', lineaEnlace(this.mapa.get(idVersion)?.enlace));
    p.dataset.lineaEnlace = idVersion;
    return p;
  }

  pintarTemas() {
    this.pintarDescargas();
    const contenedor = this.querySelector('[data-temas]');
    const algunaEscucha = this.temas.some((t) => [...t.mezcla, ...t.master].some((v) => v.escucha?.estado === 'pendiente'));
    const zona = this.querySelector('[data-zona-comprobar]');
    zona.hidden = !algunaEscucha;
    if (!this.temas.some((t) => this.tieneVersiones(t))) {
      const vacio = el('div', 'ent-vacio');
      vacio.append(el('p', 'gestion-vacio-titulo', 'Aún no hay entregables'), el('p', 'gestion-ayuda', this.personal ? 'Sube la primera mezcla de un tema con «Subir entregable».' : 'El ingeniero subirá aquí la primera mezcla de cada tema. Te avisaremos por correo.'));
      return contenedor.replaceChildren(vacio);
    }
    contenedor.replaceChildren(...this.temas.map((t) => this.tema(t)));
  }

  tema(t) {
    const nodo = this.pieza('tema');
    nodo.dataset.tema = t.tema.id;
    nodo.id = `tema-${t.tema.id}`; // ancla de los faltantes de K1
    nodo.open = this.abiertos.has(t.tema.id) || this.temas.length === 1 || location.hash === `#${nodo.id}`;
    nodo.querySelector('[data-nombre]').textContent = t.tema.nombre;
    const parte = (rotulo, lista) => (lista.length ? `${rotulo} ${identificador(lista[0])} · ${ESTADO_TEXTO(lista[0])}` : `${rotulo}: sin versiones`);
    const pistas = t.multipistas.filter((m) => m.versiones.length).length;
    nodo.querySelector('[data-resumen]').textContent = `${parte('Mezcla', t.mezcla)} · ${parte('Máster', t.master)} · ${pistas ? plural(pistas, 'pista', 'pistas') : 'sin multipistas'}`;
    const secciones = nodo.querySelector('[data-secciones]');
    secciones.append(this.seccion('Mezcla', 'mezcla', 'mezcla', t, t.mezcla), this.seccion('Máster', 'master', 'máster', t, t.master), this.seccionMulti(t));
    return nodo;
  }

  seccion(titulo, tipo, etiqueta, t, versiones) {
    const nodo = this.pieza('seccion');
    nodo.querySelector('h4').textContent = titulo;
    const lista = nodo.querySelector('[data-lista]');
    if (!versiones.length) lista.append(el('p', 'gestion-ayuda', `Sin versiones de ${etiqueta}.`));
    else lista.append(...this.conAnteriores(t, tipo, versiones));
    return nodo;
  }

  seccionMulti(t) {
    const nodo = this.pieza('seccion');
    nodo.querySelector('h4').textContent = 'Multipistas';
    const lista = nodo.querySelector('[data-lista]');
    const pistas = t.multipistas.filter((m) => m.versiones.length);
    if (!pistas.length) {
      lista.append(el('p', 'gestion-ayuda', 'Sin versiones de multipistas.'));
      return nodo;
    }
    const ul = el('ul', 'ent-lista');
    ul.append(...pistas.map((m) => {
      const li = document.createElement('li');
      li.className = 'ent-pista';
      li.append(el('p', 'ent-pista-nombre', m.pista), ...this.conAnteriores(t, 'multipista', m.versiones));
      return li;
    }));
    lista.append(ul);
    return nodo;
  }

  // La mas nueva a la vista y, si hay mas, las anteriores en un <details>.
  conAnteriores(t, tipo, versiones) {
    const [actual, ...resto] = versiones;
    const salida = [this.tarjeta(actual, t, tipo, true)];
    if (resto.length) {
      const d = this.pieza('anteriores');
      d.querySelector('[data-n]').textContent = String(resto.length);
      d.querySelector('[data-lista]').append(...resto.map((v) => this.tarjeta(v, t, tipo, false)));
      salida.push(d);
    }
    return salida;
  }

  tarjeta(v, t, tipo, actual) {
    const conEscucha = tipo !== 'multipista';
    const nodo = this.pieza(conEscucha ? 'tarjeta' : 'tarjeta-sin');
    nodo.dataset.version = v.id;
    nodo.querySelector('[data-numero]').textContent = identificador(v);
    nodo.querySelector('[data-archivo]').textContent = v.nombre_archivo;
    nodo.querySelector('[data-metadato]').textContent = metadato(v);
    const autor = nodo.querySelector('[data-autor]');
    const hora = Object.assign(document.createElement('time'), { dateTime: v.creada_en, title: fechaAbsoluta(v.creada_en), textContent: fechaRelativa(v.creada_en) });
    autor.replaceChildren('Subida ', hora, ` por ${v.subida_por?.nombre ?? 'el estudio'}`);
    if (this.personal && v.nombre_original) {
      const o = nodo.querySelector('[data-original]');
      o.hidden = false;
      o.textContent = `Archivo original: ${v.nombre_original}`;
    }
    sello(nodo.querySelector('[data-estado] .etiqueta'), ...ESTADOS_VERSION[v.estado]);
    if (!actual) {
      nodo.className = nodo.className.replace('tarjeta-version-actual', 'tarjeta-version-historial');
      nodo.removeAttribute('aria-current');
      nodo.querySelector('[data-actual]').remove();
    }
    const acciones = nodo.querySelector('[data-acciones]');
    if (conEscucha) {
      this.escucha(nodo, v);
      const a = this.pieza('enlace-sec');
      a.textContent = 'Abrir revisión';
      a.href = `/app/proyectos/version?id=${encodeURIComponent(v.id)}`;
      a.setAttribute('aria-label', `Abrir revisión de ${t.tema.nombre}, ${TIPOS[tipo]} ${identificador(v)}`);
      acciones.append(a);
    }
    if (this.admin && actual && tipo !== 'mezcla' && this.mapa.has(v.id)) this.contador(nodo, v);
    if (this.personal) {
      const d = this.pieza('boton-sec');
      d.textContent = 'Descargar WAV';
      d.setAttribute('data-descargar', '');
      d.setAttribute('aria-label', `Descargar WAV ${v.nombre_archivo}`);
      acciones.append(d);
    } else if (actual && tipo !== 'mezcla') this.descargaCliente(nodo, v, tipo);
    return nodo;
  }

  // Cliente, master o multipista Actual: "Descargar WAV" habilitado con su linea de enlace o deshabilitado con su motivo (mezcla e Historial no llevan boton).
  descargaCliente(nodo, v, tipo) {
    const b = this.pieza('boton-sec');
    b.textContent = 'Descargar WAV';
    b.setAttribute('aria-label', `Descargar WAV ${v.nombre_archivo}`);
    const motivo = nodo.querySelector('[data-motivo]');
    motivo.id = `motivo-${v.id}`;
    motivo.hidden = false;
    if (this.descargas?.saldado && this.descargable(v)) {
      b.setAttribute('data-descargar-cliente', '');
      motivo.textContent = lineaEnlace(this.mapa.get(v.id)?.enlace);
      motivo.dataset.lineaEnlace = v.id;
    } else {
      b.setAttribute('aria-disabled', 'true');
      b.setAttribute('data-bloqueada', '');
      motivo.textContent = tipo === 'master' && v.estado !== 'aprobada' ? MOTIVO_APROBAR : this.errorDescargas ? MOTIVO_ERROR : MOTIVO_DESCARGA;
    }
    b.setAttribute('aria-describedby', motivo.id);
    nodo.querySelector('[data-acciones]').append(b);
  }

  // Administrador: cuantas veces el cliente abrio un enlace de esta version.
  contador(nodo, v) {
    const x = this.mapa.get(v.id);
    if (!x && v.descargas_total === undefined) return;
    nodo.querySelector('[data-autor]').after(el('p', 'tv-secundario', textoContador(x?.version ?? v, x?.enlace)));
  }

  escucha(nodo, v) {
    const e = v.escucha ?? { estado: 'pendiente', error: null };
    const [texto, tono] = ESCUCHAS[e.estado];
    const ind = nodo.querySelector('[data-escucha]');
    ind.className = ind.className.replace(/indicador-(correcto|pendiente|problema|neutro)/, `indicador-${tono}`);
    ind.querySelector('.indicador-texto').textContent = texto.toUpperCase();
    const nota = nodo.querySelector('[data-nota]');
    if (e.estado === 'pendiente') {
      nota.hidden = false;
      nota.textContent = 'Suele estar lista en un par de minutos.';
    } else if (e.estado === 'error') {
      nota.hidden = false;
      nota.textContent = this.admin && e.error ? e.error : ESCUCHA_GENERICA;
      if (this.personal) {
        const r = this.pieza('boton-sec');
        r.textContent = 'Reintentar escucha';
        r.setAttribute('data-reintentar-escucha', '');
        nodo.querySelector('[data-acciones]').append(r);
      }
    }
  }

  // --- Acciones de la tarjeta ---

  async descargar(boton) {
    const tarjeta = boton.closest('[data-version]');
    const error = tarjeta.querySelector('[data-error]');
    error.hidden = true;
    const original = boton.innerHTML;
    const etiqueta = boton.getAttribute('aria-label');
    boton.disabled = true;
    boton.setAttribute('aria-busy', 'true');
    boton.setAttribute('aria-label', `Preparando descarga… ${etiqueta.replace('Descargar WAV ', '')}`);
    boton.textContent = 'Preparando descarga…';
    try {
      const { url } = await urlOriginal(tarjeta.dataset.version);
      // La URL firmada lleva Content-Disposition: attachment: un iframe oculto descarga sin navegar (no dispara beforeunload de la cola; sin blob: son hasta 2 GB).
      this.marcoDescarga ??= this.appendChild(Object.assign(document.createElement('iframe'), { hidden: true }));
      this.marcoDescarga.src = url;
    } catch (e) {
      if (e.estado === 401 || e.estado === 403) return this.sesion(e.estado);
      error.hidden = false;
      error.textContent = 'No pudimos preparar la descarga. Inténtalo de nuevo.';
    }
    boton.innerHTML = original;
    boton.disabled = false;
    boton.removeAttribute('aria-busy');
    boton.setAttribute('aria-label', etiqueta);
    boton.focus();
  }

  // RF-12: reutiliza el enlace vigente o crea uno, lo abre y descarga por el iframe oculto (sin navegar).
  async descargarCliente(boton, generar = false) {
    const raiz = boton.closest('[data-version]');
    const idVersion = raiz.dataset.version;
    const error = raiz.querySelector('[data-error]');
    const etiqueta = boton.getAttribute('aria-label');
    const nombre = etiqueta.replace('Descargar WAV ', '');
    const original = boton.innerHTML;
    raiz.querySelectorAll('[data-generar]').forEach((g) => g.remove());
    error.hidden = true;
    boton.disabled = true;
    boton.setAttribute('aria-busy', 'true');
    boton.setAttribute('aria-label', `Preparando descarga… ${nombre}`);
    boton.textContent = 'Preparando descarga…';
    let destino = boton;
    try {
      let enlace = generar ? null : enlaceVigente(this.mapa.get(idVersion)?.enlace);
      enlace ??= await crearEnlace(idVersion);
      const { url } = await abrirEnlace(enlace.id);
      this.marcoDescarga ??= this.appendChild(Object.assign(document.createElement('iframe'), { hidden: true }));
      this.marcoDescarga.src = url;
      this.mapa.set(idVersion, { ...this.mapa.get(idVersion), enlace });
      this.querySelectorAll(`[data-linea-enlace="${CSS.escape(idVersion)}"]`).forEach((l) => (l.textContent = lineaEnlace(enlace)));
      this.vivo(`Descarga de ${nombre} iniciada.`);
    } catch (e) {
      destino = await this.falloDescarga(e, { boton, error, nombre, idVersion });
    }
    if (!boton.isConnected) return destino?.focus();
    boton.innerHTML = original;
    boton.disabled = false;
    boton.removeAttribute('aria-busy');
    boton.setAttribute('aria-label', etiqueta);
    (destino ?? boton).focus();
  }

  // Devuelve el elemento que recibe el foco (el boton, o "Generar otro enlace" con el 410).
  async falloDescarga(e, { boton, error, nombre, idVersion }) {
    const decir = (texto) => ((error.textContent = texto), (error.hidden = false), boton);
    if (e.estado === 401) {
      this.sesion(401);
      // Tras iniciar sesion vuelve a la ficha y al bloque de descargas.
      const acceso = this.querySelector('[data-salida] .aviso-accion');
      if (acceso) acceso.href = `/acceso/interno?${new URLSearchParams({ volver: `${location.pathname}${location.search}#descargas` })}`;
      return;
    }
    if (e.estado === 403) {
      decir('Solo el cliente del proyecto descarga desde aquí.');
      boton.remove();
      error.tabIndex = -1;
      return error;
    }
    if (e.estado === 410) {
      this.mapa.set(idVersion, { ...this.mapa.get(idVersion), enlace: null });
      this.querySelectorAll(`[data-linea-enlace="${CSS.escape(idVersion)}"]`).forEach((l) => (l.textContent = lineaEnlace(null)));
      decir(`El enlace de ${nombre} venció.`);
      const g = this.pieza('boton-sec');
      g.textContent = 'Generar otro enlace';
      g.setAttribute('data-generar', '');
      g.setAttribute('aria-label', `Generar otro enlace para ${nombre}`);
      error.after(g);
      return g;
    }
    const recarga = { saldo_pendiente: null, no_descargable: 'Esta versión ya no se descarga: quizá llegó un máster nuevo. Actualizamos la lista.' };
    if (e.estado === 404 || (e.estado === 409 && e.codigo in recarga)) {
      await this.refrescar();
      if (e.codigo === 'saldo_pendiente') this.querySelector('[data-descargas] .aviso')?.focus();
      else enfocarAviso(mostrarAviso(this, 'informacion', e.estado === 404 ? 'No encontramos ese archivo. Actualizamos la lista.' : recarga.no_descargable));
      return null;
    }
    return decir(e.estado === 0 ? 'Sin conexión. Revisa tu red y vuelve a intentarlo.' : e.estado === 503 ? 'El almacenamiento no responde. Inténtalo en unos minutos.' : 'Algo salió mal. Inténtalo de nuevo.');
  }

  async reintentarEscucha(boton) {
    const id = boton.closest('[data-version]').dataset.version;
    boton.disabled = true;
    try {
      await reintentarEscucha(id);
    } catch (e) {
      boton.disabled = false;
      if (e.estado === 401 || e.estado === 403) return this.sesion(e.estado);
      if (e.codigo === 'estado_no_valido') return this.refrescar();
      return enfocarAviso(mostrarAviso(this, 'error', 'No pudimos reintentar la escucha', 'Inténtalo de nuevo.'));
    }
    await this.refrescar();
    this.vivo('Escucha en preparación.');
    (this.querySelector('[data-comprobar]') ?? this.querySelector('[data-ayuda]')).focus();
  }

  async reintentarDescargas() {
    await this.refrescar();
    (this.querySelector('[data-descargas] .aviso, #ent-d1-titulo') ?? this.querySelector('[data-ayuda]')).focus();
  }

  async comprobar() {
    await this.refrescar();
    this.vivo('Escucha comprobada.');
    (this.querySelector('[data-comprobar]:not([hidden])') ?? this.querySelector('[data-ayuda]')).focus();
  }

  sesion(estado) {
    if (estado === 401) return (this.mostrar('no-autenticado'), this.enfocar());
    // 403 al subir: el rol cambió; la acción de subir desaparece.
    this.rol = 'cliente';
    this.cerrarSubida();
    this.querySelector('[data-abrir-subida]')?.remove();
    enfocarAviso(mostrarAviso(this, 'error', 'Solo el Administrador y el ingeniero asignado suben entregables.'));
  }

  // --- Subir ---

  abrirSubida(boton) {
    limpiarAvisos(this);
    this.abridor = boton;
    boton.hidden = true;
    const panel = this.pieza('panel-subir');
    this.querySelector('[data-panel-subir]').replaceChildren(panel);
    this.llenarTemasSelect();
    this.cambio(panel.querySelector('[name="tipo"]:checked'));
    const titulo = panel.querySelector('.panel-titulo');
    titulo.tabIndex = -1;
    titulo.focus();
  }

  llenarTemasSelect() {
    const sel = this.querySelector('[name="tema"]');
    if (!sel) return;
    const actual = sel.value || this.temaElegido;
    sel.replaceChildren(el('option', '', 'Elige un tema'), ...this.temas.map((t) => Object.assign(document.createElement('option'), { value: t.tema.id, textContent: t.tema.nombre })));
    sel.firstElementChild.value = '';
    sel.value = this.temas.some((t) => t.tema.id === actual) ? actual : this.temas.length === 1 ? this.temas[0].tema.id : '';
    this.sugerir();
  }

  cerrarSubida() {
    if (this.carga?.ocupada) this.carga.cancelar();
    this.querySelector('[data-panel-subir]')?.replaceChildren();
    if (this.abridor) this.abridor.hidden = false;
  }

  volver() {
    this.cerrarSubida();
    this.abridor?.focus();
  }

  // Pistas del tema elegido como sugerencias; el tipo decide si se admiten varios WAV.
  sugerir() {
    const carga = this.carga;
    if (!carga) return;
    const id = this.querySelector('[name="tema"]').value;
    this.temaElegido = id;
    carga.sugerencias = this.temas.find((t) => t.tema.id === id)?.multipistas.map((m) => m.pista) ?? [];
    carga.pintar();
  }

  cambio(destino) {
    if (!destino?.matches) return;
    if (destino.matches('[name="tema"]')) this.sugerir();
    else if (destino.matches('[name="tipo"]')) {
      this.carga.modo(this.querySelector('[name="tipo"]:checked').value === 'multipista');
      this.sugerir();
    }
  }

  // Bloqueo del formulario y textos de sus botones segun la cola.
  alCambioCarga() {
    const f = this.querySelector('[data-formulario="subir"]');
    if (!f) return;
    const ocupada = this.carga.ocupada;
    const reservando = this.carga.items.some((i) => i.estado === 'reservando');
    f.querySelectorAll('[name="tema"], [name="tipo"]').forEach((c) => (c.disabled = ocupada));
    const envio = f.querySelector('[data-envio]');
    envio.disabled = ocupada;
    envio.textContent = ocupada ? (reservando ? 'Preparando…' : 'Subiendo…') : 'Subir entregable';
    if (ocupada) envio.setAttribute('aria-busy', 'true');
    else envio.removeAttribute('aria-busy');
    f.querySelector('[data-volver-subida]').textContent = ocupada ? 'Cancelar subida' : 'Volver a la ficha';
  }

  alEnviar(formulario) {
    if (formulario.dataset.formulario !== 'subir' || this.carga.ocupada) return;
    const tema = formulario.querySelector('[name="tema"]');
    quitarError(tema);
    const errores = tema.value ? [] : [{ entrada: tema, mensaje: 'Elige el tema.', texto: 'Tema' }];
    errores.push(...this.carga.validar());
    if (!this.validar(errores)) return;
    const tipo = formulario.querySelector('[name="tipo"]:checked').value;
    this.envio = { tema: tema.value, tipo };
    this.abiertos.add(tema.value);
    this.querySelector('[data-aviso-panel]').replaceChildren();
    this.carga.comenzar({ id_tema: tema.value, tipo });
  }

  async terminada({ versiones }) {
    if (!versiones.length) return this.alCambioCarga();
    const { tipo } = this.envio;
    this.cerrarSubida();
    await this.refrescar();
    const nombre = versiones[0].nombre_archivo;
    const quien = this.nombreCliente;
    const texto = tipo === 'multipista'
      ? `Subiste ${versiones.length === 1 ? nombre : `${versiones.length} multipistas`}. Avisaremos a ${quien} de las multipistas nuevas.`
      : `Subiste ${nombre}. Preparamos la escucha y avisaremos a ${quien} cuando esté lista.`;
    enfocarAviso(mostrarAviso(this, 'exito', texto));
  }

  cancelada({ parcial }) {
    this.alCambioCarga();
    const lugar = this.querySelector('[data-aviso-panel]');
    if (lugar) mostrarAviso(this, 'informacion', 'Subida cancelada. Lo subido se borrará solo.', '', { destino: lugar });
    this.vivo('Subida cancelada. Lo subido se borrará solo.');
    if (parcial) this.refrescar();
  }

  clic(e) {
    const b = e.target.closest('button, a');
    if (!b || !this.contains(b)) return;
    if (b.matches('[data-abrir-subida]')) this.abrirSubida(b);
    else if (b.matches('[data-volver-subida]')) this.volver();
    else if (b.matches('[data-descargar]')) this.descargar(b);
    else if (b.matches('[data-descargar-cliente]')) this.descargarCliente(b);
    else if (b.matches('[data-generar]')) this.descargarCliente(b.closest('[data-version]').querySelector('[data-descargar-cliente]'), true);
    else if (b.matches('[data-reintentar-descargas]')) this.reintentarDescargas();
    else if (b.matches('[data-bloqueada]')) e.preventDefault();
    else if (b.matches('[data-reintentar-escucha]')) this.reintentarEscucha(b);
    else if (b.matches('[data-comprobar]')) this.comprobar();
  }
}
