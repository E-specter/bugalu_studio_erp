// <bugalu-revision> (spec RF-10-revision): reproductor, observaciones, rondas y cierre de una version para el cliente, el ingeniero y el Administrador.
// Las piezas (paneles, comentarios, botones) se clonan de los <template data-pieza> de islas/Revision.astro; aqui solo se rellenan.
import { obtenerPerfil } from './api.js';
import { IslaGestion, hacerUnico } from './isla-gestion.js';
import { quitarError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import { obtenerProyecto, sello, nombreCliente, plural } from './proyectos.js';
import { obtenerSaldo } from './posproduccion.js';
import {
  obtenerVersion, urlEscucha, listarObservaciones, crearObservacion, editarObservacion, borrarObservacion, pedirCambios, aprobarVersion, marcarAtendida,
  TIPOS, TIPOS_MINUS, CATEGORIAS, ESTADOS_VERSION, WHATSAPP, identificador, tiempo, leerTiempo, fechaAbsoluta,
} from './entregables.js';

const INDICES = { administrador: '[A19] PRODUCCIÓN / REVISIÓN', personal: '[R4] PRODUCCIÓN / REVISIÓN', cliente: '[P6] PRODUCCIÓN / REVISIÓN' };
const MAX_OBS = 100;
const el = (etiqueta, clase, texto) => Object.assign(document.createElement(etiqueta), { className: clase ?? '', textContent: texto ?? '' });
const poner = (raiz, selector, texto) => {
  raiz.querySelector(selector).textContent = texto;
};
// Un aviso estatico del estado de la pagina: el rol vivo lo da la region estable, no el aviso.
const sinRol = (aviso) => {
  aviso.removeAttribute('role');
  return aviso;
};
const secundario = (boton) => boton && (boton.className = boton.className.replace('boton-primario', 'boton-secundario'));

export class IslaRevision extends IslaGestion {
  iniciar() {
    this.textosEstado = { 'no-autenticado': ['Tu sesión no es válida', 'Inicia sesión para ver esta versión.'], 'sin-permiso': ['No tienes acceso a esta versión'] };
    this.noEncontrada = ['No encontramos esta versión.'];
    this.addEventListener('click', (e) => this.clic(e));
    this.addEventListener('change', (e) => e.target.matches('[data-atendida]') && this.atender(e.target));
    this.addEventListener('input', (e) => e.target.closest('[data-formulario="observacion"]') && e.target.matches('[name="instante"]') && (this.instanteManual = true));
    this.addEventListener('bugalu-tiempo', (e) => this.sigueInstante(e.detail.segundos));
    this.addEventListener('bugalu-marca', (e) => this.irA(e.detail.id));
  }

  pieza(nombre) {
    return this.querySelector(`template[data-pieza="${nombre}"]`).content.firstElementChild.cloneNode(true);
  }

  fallo(error) {
    if (error.estado === 404) this.mostrar('no-encontrada');
    else super.fallo(error);
  }

  vivo(texto) {
    const region = this.querySelector('[data-vivo]');
    region.textContent = '';
    setTimeout(() => (region.textContent = texto), 50); // vaciar y rellenar: repite el anuncio de un texto igual
  }

  // Roles. Los errores 403 al actuar los resuelve la API.
  get cliente() { return this.rol === 'cliente'; }
  get tipo() { return TIPOS_MINUS[this.v.tipo]; }
  get numero() { return identificador(this.v); }
  get duracion() { return this.v.duracion_ms / 1000; }
  get borradores() { return this.obs.filter((o) => o.estado === 'borrador'); }
  get ronda() { return this.p.rondas?.[this.v.tipo] ?? { pactadas: 0, consumidas: 0 }; }
  get enRevision() { return this.v.estado === 'en_revision'; }
  get observando() { return this.cliente && this.enRevision; }

  // --- Carga ---

  async revision() {
    this.idVersion = new URLSearchParams(location.search).get('id') ?? '';
    if (!/^[\w-]{1,64}$/.test(this.idVersion)) throw Object.assign(new Error('sin id'), { estado: 404 });
    const [perfil, v] = await Promise.all([obtenerPerfil(), obtenerVersion(this.idVersion)]);
    this.rol = perfil.rol;
    this.v = v;
    const multipista = v.tipo === 'multipista';
    const [p, obs] = await Promise.all([obtenerProyecto(v.id_proyecto), multipista ? [] : listarObservaciones(v.id)]);
    this.p = p;
    this.obs = obs;
    this.cuotaRonda = await this.buscarCuotaRonda(v);
    this.sonido = null;
    this.fallaSonido = false;
    if (!multipista && v.escucha?.estado === 'lista') {
      try {
        this.sonido = await urlEscucha(v.id);
      } catch (e) {
        if (e.codigo === 'escucha_no_lista') this.v = { ...v, escucha: { estado: 'pendiente', error: null } };
        else if ([401, 403, 404].includes(e.estado)) throw e;
        else this.fallaSonido = true;
      }
    }
    this.editando = this.borrando = this.confirmando = null;
    this.instanteManual = false;
    this.rep = null;
    this.mostrar('datos');
    this.pintar();
    return 'Revisión cargada.';
  }

  // RF-11: con las rondas agotadas, el cliente ve si ya tiene por pagar una ronda extra de este tipo. Sin cuota o con fallo (403, red): el texto de siempre.
  async buscarCuotaRonda(v) {
    const { pactadas, consumidas } = this.p.rondas?.[v.tipo] ?? { pactadas: 0, consumidas: 0 };
    if (!this.cliente || v.estado !== 'en_revision' || consumidas < pactadas) return null;
    try {
      const { cuotas } = await obtenerSaldo(v.id_proyecto);
      return (cuotas ?? []).find((c) => c.origen === 'ronda_extra' && (c.estado === 'pendiente' || c.estado === 'en_validacion') && (!c.tipo || c.tipo === v.tipo)) ?? null;
    } catch {
      return null;
    }
  }

  // --- Pintado ---

  pintar() {
    const { p, v } = this;
    const tema = p.temas?.find((t) => t.id === v.id_tema)?.nombre ?? '';
    document.querySelector('h1').textContent = `${TIPOS[v.tipo].toUpperCase()} ${this.numero}`;
    document.querySelector('.encabezado-indice').textContent = INDICES[this.rol] ?? INDICES.personal;
    const enlace = document.querySelector('.encabezado-ruta li:nth-child(3) a');
    if (enlace) {
      enlace.textContent = p.folio;
      enlace.href = `/app/proyectos/detalle?id=${encodeURIComponent(p.id)}`;
    }
    this.encabezado(`${tema} · ${p.nombre}`, `${TIPOS[v.tipo]} ${this.numero}`);
    this.querySelector('[data-r1]').replaceChildren(this.panelR1());
    if (v.tipo === 'multipista') return this.querySelectorAll('[data-r2], [data-r3], [data-r4]').forEach((n) => n.remove());
    this.cargarReproductor();
    this.pintarObs();
  }

  panelR1() {
    const { v } = this;
    const nodo = this.pieza('r1');
    sello(nodo.querySelector('[data-estado-v] .etiqueta'), ...ESTADOS_VERSION[v.estado]);
    const aviso = nodo.querySelector('[data-aviso-estado]');
    const info = (titulo, texto, enlace) => aviso.replaceChildren(sinRol(this.avisoNodo('informacion', titulo, texto, enlace)));
    const verEntregables = { texto: 'Ver entregables del proyecto', href: `/app/proyectos/detalle?id=${encodeURIComponent(this.p.id)}` };
    if (v.tipo === 'multipista') {
      nodo.querySelector('bugalu-reproductor').remove();
      info('Las multipistas no tienen revisión.', '', verEntregables);
      return nodo;
    }
    if (v.estado === 'reemplazada') info('Hay una versión más nueva. Esta se puede escuchar, pero ya no admite observaciones.', '', verEntregables);
    else if (v.estado === 'cambios_pedidos' && this.cliente) {
      const ronda = Math.max(0, ...this.obs.map((o) => o.ronda ?? 0));
      info(`Enviaste cambios${ronda ? ` en la ronda ${ronda}` : ''}. El estudio prepara la siguiente versión.`);
    } else if (v.estado === 'aprobada') {
      aviso.replaceChildren(sinRol(this.avisoNodo('exito', 'Versión aprobada', `Ya no admite observaciones.${this.cliente ? ' La descarga se habilita al completar el pago.' : ''}`)));
    }
    // Escucha: sin URL no hay reproductor.
    const escucha = v.escucha ?? { estado: 'pendiente' };
    const lugar = nodo.querySelector('[data-aviso-escucha]');
    if (this.fallaSonido) {
      nodo.querySelector('bugalu-reproductor').remove();
      const a = sinRol(this.avisoNodo('error', 'No se pudo cargar la versión.', 'Revisa tu red y vuelve a intentarlo.'));
      a.querySelector('.aviso-cuerpo').append(this.botonAviso('Reintentar', 'data-reintentar'));
      lugar.replaceChildren(a);
    } else if (!this.sonido) {
      nodo.querySelector('bugalu-reproductor').remove();
      if (escucha.estado === 'error') {
        const texto = this.rol === 'administrador' && escucha.error ? `La escucha falló: ${escucha.error}` : 'No pudimos preparar la escucha de esta versión. Ya avisamos al estudio.';
        lugar.replaceChildren(sinRol(this.avisoNodo('error', texto)));
      } else {
        const a = sinRol(this.avisoNodo('informacion', 'Estamos preparando la escucha de esta versión. Suele estar lista en un par de minutos.'));
        a.querySelector('.aviso-cuerpo').append(this.botonAviso('Comprobar de nuevo', 'data-reintentar'));
        lugar.replaceChildren(a);
      }
    }
    return nodo;
  }

  // Aviso suelto (sin pasar por [data-avisos]): clon de la plantilla del sistema.
  avisoNodo(variante, titulo, texto, enlace) {
    const destino = document.createElement('div');
    mostrarAviso(this, variante, titulo, texto, { destino, ...(enlace && { enlace }) });
    secundario(destino.querySelector('a.boton'));
    return destino.firstElementChild;
  }

  botonAviso(texto, atributo) {
    const b = this.pieza('boton-sec');
    b.textContent = texto;
    b.setAttribute(atributo, '');
    const caja = el('div', 'rev-accion');
    caja.append(b);
    return caja;
  }

  cargarReproductor() {
    const rep = this.querySelector('bugalu-reproductor');
    this.rep = rep;
    if (!rep || !this.sonido) return;
    rep.setAttribute('variante', this.observando || this.obs.length ? 'revision' : 'escucha');
    rep.cargar({
      archivo: this.v.nombre_archivo, duracion: this.duracion, picos: this.v.picos, url: this.sonido.url, expira_en: this.sonido.expira_en,
      renovar: () => urlEscucha(this.v.id), marcas: this.marcas(),
    });
  }

  marcas() {
    return this.obs.map((o) => ({ id: o.id, segundos: o.marca_tiempo_ms / 1000, etiqueta: `Observación en ${tiempo(o.marca_tiempo_ms / 1000)}: ${CATEGORIAS[o.categoria]}` }));
  }

  // Repinta lo que depende de las observaciones: lista, formulario nuevo, cierre y marcas de la onda.
  pintarObs() {
    this.querySelector('[data-r2]').replaceChildren(this.panelR2());
    const r3 = this.querySelector('[data-r3]');
    if (this.observando) {
      if (!r3.firstElementChild) r3.replaceChildren(this.panelR3());
      this.contador();
    } else r3.replaceChildren();
    this.pintarR4();
    this.rep?.poner(this.marcas());
  }

  // --- R2: observaciones ---

  panelR2() {
    const nodo = this.pieza('r2');
    nodo.dataset.panelR2 = '';
    const lista = nodo.querySelector('[data-lista]');
    const resumen = nodo.querySelector('[data-resumen]');
    const visibles = this.cliente ? this.obs : this.obs.filter((o) => o.estado === 'enviada');
    if (!visibles.length) {
      resumen.remove();
      const texto = this.cliente
        ? (this.enRevision ? ['Aún no dejaste observaciones', 'Pausa donde quieras un cambio y escríbelo en «Nueva observación».'] : ['Sin observaciones', 'No dejaste observaciones en esta versión.'])
        : ['Sin observaciones enviadas', 'El cliente aún no envió cambios de esta versión.'];
      lista.append(el('p', 'gestion-vacio-titulo', texto[0]), el('p', 'gestion-ayuda', texto[1]));
      return nodo;
    }
    if (this.cliente) {
      const b = this.borradores.length;
      resumen.textContent = `${plural(b, 'borrador', 'borradores')} · ${plural(visibles.length - b, 'enviada', 'enviadas')}`;
      lista.append(this.listaObs(visibles));
    } else {
      resumen.remove();
      const rondas = [...new Set(visibles.map((o) => o.ronda))].sort((a, b) => a - b);
      lista.append(...rondas.map((r) => {
        const grupo = visibles.filter((o) => o.ronda === r);
        const caja = el('div', 'rev-ronda');
        const h = el('h3', 'rev-ronda-titulo', `Ronda ${r}`);
        const enviada = grupo[0].enviada_en ? ` · Enviada el ${fechaAbsoluta(grupo[0].enviada_en)}` : '';
        caja.append(h, el('p', 'gestion-ayuda', `${grupo.filter((o) => o.atendida).length} de ${grupo.length} atendidas${enviada}`), this.listaObs(grupo));
        return caja;
      }));
    }
    return nodo;
  }

  listaObs(obs) {
    const ol = el('ol', 'rev-lista');
    ol.append(...obs.map((o) => {
      const li = document.createElement('li');
      li.append(o.id === this.editando ? this.edicion(o) : this.comentario(o));
      return li;
    }));
    return ol;
  }

  comentario(o) {
    const nodo = this.pieza('comentario');
    const atendida = o.estado === 'enviada' && o.atendida;
    const estado = o.estado === 'borrador' ? ['Borrador', 'neutra'] : atendida ? ['Atendida', 'exito'] : ['Enviada', 'aviso'];
    nodo.dataset.obs = o.id;
    nodo.classList.add(atendida ? 'comentario-atendida' : `comentario-${o.estado}`);
    if (o.estado === 'enviada') nodo.classList.remove('comentario-borrador'); // la pieza viene como borrador
    if (this.cliente && o.estado === 'enviada' && o.ronda) {
      const ronda = nodo.querySelector('[data-ronda]');
      ronda.hidden = false;
      ronda.textContent = `Ronda ${o.ronda}`;
    }
    poner(nodo, '[data-autor]', nombreCliente(this.p.cliente));
    const palabras = (this.p.cliente?.nombre ?? '').trim().split(/\s+/).filter(Boolean);
    poner(nodo, '.avatar-iniciales', (palabras.length > 1 ? palabras[0][0] + palabras.at(-1)[0] : palabras[0]?.[0] ?? '').toUpperCase());
    poner(nodo, '[data-rol]', 'Cliente');
    sello(nodo.querySelector('[data-estado] .etiqueta'), ...estado);
    sello(nodo.querySelector('[data-categoria] .etiqueta'), CATEGORIAS[o.categoria], 'neutra');
    const s = o.marca_tiempo_ms / 1000;
    const instante = nodo.querySelector('[data-instante]');
    instante.textContent = tiempo(s);
    instante.setAttribute('aria-label', `Ir a ${tiempo(s)}`); // el nombre accesible contiene el texto visible (WCAG 2.5.3)
    poner(nodo, '[data-mensaje]', o.texto);
    if (o.id === this.activo) nodo.setAttribute('aria-current', 'true');
    const extra = nodo.querySelector('[data-extra]');
    if (this.cliente && o.estado === 'borrador') {
      if (o.id === this.borrando) extra.append(...this.confirmacionBorrado());
      else extra.append(this.accion('boton-sec', 'Editar', 'data-editar', o), this.accion('boton-pel', 'Borrar', 'data-borrar', o));
    } else if (!this.cliente && o.estado === 'enviada') {
      const c = this.pieza('casilla');
      const entrada = c.querySelector('input');
      entrada.checked = o.atendida;
      entrada.dataset.atendida = '';
      entrada.setAttribute('aria-label', `Atendida, observación de ${tiempo(s)}`);
      extra.append(c);
    }
    return nodo;
  }

  accion(pieza, texto, atributo, o) {
    const b = this.pieza(pieza);
    b.textContent = texto;
    b.setAttribute(atributo, '');
    b.setAttribute('aria-label', `${texto} la observación de ${tiempo(o.marca_tiempo_ms / 1000)}`);
    return b;
  }

  confirmacionBorrado() {
    const cancelar = this.pieza('boton-sec');
    cancelar.textContent = 'Cancelar';
    cancelar.setAttribute('data-cancelar-borrado', '');
    const borrar = this.pieza('boton-pel');
    borrar.textContent = 'Borrar observación';
    borrar.setAttribute('data-confirmar-borrado', '');
    borrar.setAttribute('data-envio', '');
    return [el('p', 'rev-pregunta', '¿Borrar esta observación? No se puede deshacer.'), cancelar, borrar];
  }

  // Edicion en linea en lugar del comentario (una a la vez).
  edicion(o) {
    const nodo = this.pieza('editar');
    nodo.dataset.obs = o.id;
    nodo.dataset.id = o.id;
    hacerUnico(nodo, o.id);
    nodo.querySelector('[name="instante"]').value = tiempo(o.marca_tiempo_ms / 1000);
    nodo.querySelector('[name="categoria"]').value = o.categoria;
    nodo.querySelector('[name="texto"]').value = o.texto;
    return nodo;
  }

  editar(id) {
    this.editando = id;
    this.borrando = null;
    this.pintarObs();
    this.querySelector(`[data-obs="${id}"] [name="texto"]`)?.focus();
  }

  cancelarEdicion() {
    const id = this.editando;
    this.editando = null;
    this.pintarObs();
    this.querySelector(`[data-obs="${id}"] [data-editar]`)?.focus();
  }

  pedirBorrar(id) {
    this.borrando = id;
    this.editando = null;
    this.pintarObs();
    this.querySelector(`[data-obs="${id}"] [data-cancelar-borrado]`)?.focus();
  }

  borrar(id, boton) {
    const anterior = this.obs.findIndex((o) => o.id === id);
    this.enviar(boton, 'Borrando…', () => borrarObservacion(id), () => {
      this.obs = this.obs.filter((o) => o.id !== id);
      this.borrando = null;
      this.pintarObs();
      this.vivo('Observación borrada.');
      const siguiente = this.obs[anterior] && this.querySelector(`[data-obs="${this.obs[anterior].id}"]`);
      const destino = siguiente ?? this.querySelector('[data-panel-r2] .panel-titulo');
      destino.tabIndex = -1;
      destino.focus();
    });
  }

  irA(id) {
    const o = this.obs.find((x) => x.id === id);
    if (!o) return;
    this.activo = id;
    this.rep?.ir(o.marca_tiempo_ms / 1000);
    this.rep?.activa(id);
    this.querySelectorAll('[data-obs]').forEach((n) => (n.dataset.obs === id ? n.setAttribute('aria-current', 'true') : n.removeAttribute('aria-current')));
  }

  // El INSTANTE de R3 sigue al reproductor mientras no se edite a mano.
  sigueInstante(segundos) {
    const campo = this.querySelector('[data-formulario="observacion"] [name="instante"]');
    if (campo && !this.instanteManual) campo.value = tiempo(segundos);
  }

  // --- Atendida (personal) ---

  async atender(entrada) {
    const id = entrada.closest('[data-obs]').dataset.obs;
    const o = this.obs.find((x) => x.id === id);
    const marca = entrada.checked;
    const s = tiempo(o.marca_tiempo_ms / 1000);
    entrada.disabled = true;
    try {
      const nueva = await marcarAtendida(id, marca);
      Object.assign(o, nueva);
      this.pintarObs();
      this.vivo(`Observación de ${s} marcada como ${marca ? 'atendida' : 'pendiente'}.`);
    } catch (e) {
      if (e.estado === 401 || e.estado === 403) return this.sustituir(e.estado === 401 ? 'no-autenticado' : 'sin-permiso');
      entrada.disabled = false;
      entrada.checked = !marca;
      entrada.closest('[data-extra]').append(el('p', 'tv-error rev-error', 'No se guardó. Inténtalo de nuevo.'));
      this.vivo('No se guardó. Inténtalo de nuevo.');
      return;
    }
    this.querySelector(`[data-obs="${id}"] [data-atendida]`)?.focus();
  }

  // --- R3: nueva observacion y edicion ---

  panelR3() {
    const nodo = this.pieza('r3');
    nodo.querySelector('[name="instante"]').value = tiempo(this.rep?.segundos ?? 0);
    return nodo;
  }

  contador() {
    const c = this.querySelector('[data-total-obs]');
    if (c) c.textContent = `${this.obs.length} de ${MAX_OBS} observaciones`;
  }

  // Valores y errores de un formulario de observacion (R3 o edicion).
  leer(formulario) {
    const [instante, categoria, texto] = ['instante', 'categoria', 'texto'].map((n) => formulario.querySelector(`[name="${n}"]`));
    [instante, categoria, texto].forEach(quitarError);
    const errores = [];
    const s = leerTiempo(instante.value);
    if (s === null || s > this.duracion) errores.push({ entrada: instante, mensaje: `El instante debe estar entre 0:00 y ${tiempo(this.duracion)}.`, texto: 'Instante' });
    if (!categoria.value) errores.push({ entrada: categoria, mensaje: 'Elige una categoría.', texto: 'Categoría' });
    const t = texto.value.trim();
    if (!t || t.length > 1000) errores.push({ entrada: texto, mensaje: 'Escribe la observación, hasta 1000 caracteres.', texto: 'Observación' });
    return { errores, texto, valores: { marca_tiempo_ms: Math.round((s ?? 0) * 1000), categoria: categoria.value, texto: t }, segundos: s };
  }

  alEnviar(formulario) {
    const tipo = formulario.dataset.formulario;
    if (tipo === 'observacion') this.guardar(formulario);
    else if (tipo === 'edicion') this.guardarEdicion(formulario);
  }

  guardar(formulario) {
    const { errores, valores, texto, segundos } = this.leer(formulario);
    if (!this.validar(errores)) return;
    this.contexto = { formulario, texto: valores.texto };
    const boton = formulario.querySelector('[data-envio]');
    this.enviar(boton, 'Guardando…', () => crearObservacion(this.v.id, valores), (o) => {
      this.obs = [...this.obs, o].sort((a, b) => a.marca_tiempo_ms - b.marca_tiempo_ms);
      this.instanteManual = false;
      texto.value = '';
      formulario.querySelector('[name="categoria"]').value = '';
      this.pintarObs();
      this.querySelector('[data-r3-estado]').textContent = `Observación guardada en ${tiempo(segundos)}. Se enviará cuando pulses «Enviar cambios».`;
      this.querySelector('[data-formulario="observacion"] [name="texto"]').focus();
    });
  }

  guardarEdicion(formulario) {
    const { errores, valores } = this.leer(formulario);
    if (!this.validar(errores)) return;
    const id = formulario.dataset.id;
    this.contexto = { formulario, texto: valores.texto };
    this.enviar(formulario.querySelector('[data-envio]'), 'Guardando…', () => editarObservacion(id, valores), (o) => {
      this.obs = this.obs.map((x) => (x.id === id ? o : x)).sort((a, b) => a.marca_tiempo_ms - b.marca_tiempo_ms);
      this.editando = null;
      this.pintarObs();
      this.vivo('Cambios guardados.');
      this.querySelector(`[data-obs="${id}"] [data-editar]`)?.focus();
    });
  }

  // 409 y 422 de los envios (observacion, edicion, cierre). Devuelve true si ya lo trato.
  errorEnvio(error) {
    const c = error.codigo;
    if (error.estado === 404) return this.fallo(error), true;
    if (error.estado === 422 && this.contexto?.formulario) {
      const { errores } = this.leer(this.contexto.formulario);
      if (errores.length) this.validar(errores);
      else enfocarAviso(mostrarAviso(this, 'error', 'Revisa la observación', 'El servidor no la aceptó. Corrige el instante, la categoría o el texto.'));
      return true;
    }
    if (c === 'estado_no_valido') return this.estadoNoValido(this.contexto?.texto), true;
    if (c === 'demasiadas_observaciones') {
      enfocarAviso(mostrarAviso(this, 'error', 'Llegaste al máximo de 100 observaciones en esta versión', 'Envía los cambios o edita las que tienes.'));
      return true;
    }
    if (c === 'rondas_agotadas') return this.cargar(), true;
    if (c === 'sin_observaciones') {
      enfocarAviso(mostrarAviso(this, 'error', 'Deja al menos una observación antes de enviar cambios'));
      return true;
    }
    return false;
  }

  async estadoNoValido(texto) {
    await this.cargar();
    const proyecto = { en_cierre: 'en cierre', cerrado: 'cerrado' }[this.p?.estado];
    const estado = (ESTADOS_VERSION[this.v?.estado]?.[0] ?? 'cerrada').toLowerCase();
    enfocarAviso(mostrarAviso(this, 'informacion', proyecto ? `Este proyecto está ${proyecto}: ya no admite observaciones` : `Esta versión ya no admite observaciones: está ${estado}`, texto ? `Lo que escribiste: ${texto}` : ''));
  }

  // --- R4: rondas y cierre ---

  pintarR4() {
    const r4 = this.querySelector('[data-r4]');
    if (this.v.tipo === 'multipista') return;
    r4.replaceChildren(this.observando ? (this.confirmando ? this.panelConfirmar() : this.panelR4()) : this.panelRondas());
  }

  barraRondas() {
    const { pactadas, consumidas } = this.ronda;
    const b = this.pieza('barra');
    const pista = b.querySelector('progress');
    pista.max = Math.max(pactadas, 1);
    pista.value = consumidas;
    pista.setAttribute('aria-label', `Rondas de ${this.tipo} usadas`);
    b.querySelector('.barra-progreso-lectura').remove();
    const pie = b.querySelector('.barra-progreso-texto');
    pie.hidden = false;
    pie.textContent = `Rondas de ${this.tipo}: ${consumidas} de ${pactadas} usadas`;
    return b;
  }

  panelRondas() {
    const nodo = this.pieza('r4-rondas');
    nodo.querySelector('[data-barra]').append(this.barraRondas());
    return nodo;
  }

  panelR4() {
    const nodo = this.pieza('r4');
    const { pactadas, consumidas } = this.ronda;
    nodo.querySelector('[data-barra]').append(this.barraRondas());
    poner(nodo, '[data-cierre]', `Deja todas las observaciones que quieras. Al enviarlas gastas 1 ronda de ${this.tipo} y el ingeniero prepara la siguiente versión. Si te gusta como está, apruébala.`);
    const enviar = nodo.querySelector('[data-enviar-cambios]');
    if (consumidas >= pactadas) {
      const aviso = nodo.querySelector('[data-agotadas]');
      aviso.hidden = false;
      const cuota = this.cuotaRonda;
      const boton = aviso.querySelector('[data-whatsapp]');
      if (!cuota) poner(aviso, '[data-agotadas-texto]', `Agotaste tus rondas de ${this.tipo}. Escríbenos para sumar más.`);
      else if (cuota.estado === 'en_validacion') {
        poner(aviso, '[data-agotadas-texto]', `Agotaste tus rondas de ${this.tipo}. Ya registraste el pago de «${cuota.concepto}»: las rondas se suman cuando lo validemos.`);
        boton.remove();
      } else {
        poner(aviso, '[data-agotadas-texto]', `Agotaste tus rondas de ${this.tipo}. Tienes por pagar «${cuota.concepto}»: las rondas se suman cuando validemos tu pago.`);
        boton.removeAttribute('data-whatsapp');
        boton.removeAttribute('target');
        boton.removeAttribute('rel');
        boton.href = `/app/proyectos/pagar?id=${encodeURIComponent(this.p.id)}&cuota=${encodeURIComponent(cuota.id)}`;
        boton.replaceChildren('Pagar rondas extra');
      }
      enviar.remove();
      nodo.querySelector('[data-motivo]').remove();
    } else {
      nodo.querySelector('[data-agotadas]').remove();
      if (!this.borradores.length) {
        enviar.setAttribute('aria-disabled', 'true');
        enviar.setAttribute('aria-describedby', 'rev-motivo-sin-borradores');
        nodo.querySelector('[data-motivo]').id = 'rev-motivo-sin-borradores';
      } else nodo.querySelector('[data-motivo]').remove();
    }
    nodo.querySelector('[data-whatsapp]')?.setAttribute('href', WHATSAPP);
    return nodo;
  }

  abrirConfirmacion(cual, boton) {
    if (boton.getAttribute('aria-disabled') === 'true') return;
    this.confirmando = cual;
    this.abridor = cual === 'enviar' ? '[data-enviar-cambios]' : '[data-aprobar]';
    limpiarAvisos(this);
    this.pintarR4();
    const titulo = this.querySelector('[data-r4] .panel-titulo');
    titulo.tabIndex = -1;
    titulo.focus();
  }

  cerrarConfirmacion() {
    this.confirmando = null;
    this.pintarR4();
    this.querySelector(this.abridor)?.focus();
  }

  // Mezcla es femenino y máster masculino.
  get articulo() { return this.tipo === 'mezcla' ? 'la' : 'el'; }

  panelConfirmar() {
    const nodo = this.pieza('confirmar');
    const n = this.borradores.length;
    const enviar = this.confirmando === 'enviar';
    const { pactadas, consumidas } = this.ronda;
    nodo.querySelector('.panel-titulo').textContent = enviar ? 'ENVIAR CAMBIOS' : 'APROBAR VERSIÓN';
    poner(nodo, '[data-consecuencias]', enviar
      ? `Vas a enviar ${plural(n, 'observación', 'observaciones')} ${this.articulo === 'la' ? 'de la' : 'del'} ${this.tipo} ${this.numero}. Esto consume 1 ronda de ${this.tipo}: usarás ${consumidas + 1} de ${pactadas}. Después no podrás editarlas ni agregar otras a esta versión.`
      : `Apruebas ${this.articulo} ${this.tipo} ${this.numero} tal como está. No consume rondas y ya no podrás dejar observaciones en esta versión.${n ? ` Se descartarán tus ${plural(n, 'observación', 'observaciones')} sin enviar.` : ''}`);
    const confirmar = nodo.querySelector('[data-confirmar]');
    confirmar.textContent = enviar ? 'Enviar cambios y usar 1 ronda' : 'Aprobar versión';
    return nodo;
  }

  confirmar(boton) {
    const enviar = this.confirmando === 'enviar';
    const n = this.borradores.length;
    this.contexto = null;
    this.enviar(boton, enviar ? 'Enviando…' : 'Aprobando…', () => (enviar ? pedirCambios(this.v.id) : aprobarVersion(this.v.id)), async (r) => {
      const titulo = enviar
        ? `Enviaste ${plural(n, 'observación', 'observaciones')} en la ronda ${r.rondas?.consumidas ?? this.ronda.consumidas + 1} de ${this.tipo}. Avisamos al estudio por correo.`
        : `Aprobaste ${this.articulo} ${this.tipo} ${this.numero}. Avisamos al estudio por correo.${n ? ` Descartamos ${plural(n, 'observación', 'observaciones')} sin enviar.` : ''}`;
      await this.cargar();
      if (!this.querySelector('[data-salida] .panel')) return;
      enfocarAviso(mostrarAviso(this, 'exito', titulo));
    });
  }

  clic(e) {
    const b = e.target.closest('button, a');
    if (!b || !this.contains(b)) return;
    const id = b.closest('[data-obs]')?.dataset.obs;
    if (b.matches('[data-instante]')) this.irA(id);
    else if (b.matches('[data-editar]')) this.editar(id);
    else if (b.matches('[data-cancelar-edicion]')) this.cancelarEdicion();
    else if (b.matches('[data-borrar]')) this.pedirBorrar(id);
    else if (b.matches('[data-cancelar-borrado]')) {
      this.borrando = null;
      this.pintarObs();
      this.querySelector(`[data-obs="${id}"] [data-borrar]`)?.focus();
    } else if (b.matches('[data-confirmar-borrado]')) this.borrar(id, b);
    else if (b.matches('[data-enviar-cambios]')) this.abrirConfirmacion('enviar', b);
    else if (b.matches('[data-aprobar]')) this.abrirConfirmacion('aprobar', b);
    else if (b.matches('[data-volver]')) this.cerrarConfirmacion();
    else if (b.matches('[data-confirmar]')) this.confirmar(b);
  }
}
