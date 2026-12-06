// Contrato de RF-13 (cierre, checklist tecnico, conformidad y encuesta) y <bugalu-cierre proyecto rol estado cliente> (spec RF-13-cierre): bloques K1 a K4 de la ficha.
// Las piezas se clonan de los <template data-pieza="k-..."> de islas/Cierre.astro; aqui solo se rellenan. Un solo panel de accion a la vez (`accion`): pedir, reabrir, checklist, observacion.
import { pedir } from './api.js';
import { IslaGestion } from './isla-gestion.js';
import { quitarError, ponerError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import { sello, fechaTexto } from './proyectos.js';
import { identificador, tiempo, WHATSAPP } from './entregables.js';
import { fechaDe, horaDe, diaMesAnio, hoyLima, sumarDias, instante } from './formatos.js';
import { obtenerParametros } from './franjas.js';
import { listarTextosLegales } from './textos-legales.js';
import { vigenteDe, enlacesDe } from './aceptaciones.js';
import { resumenLegal, errorResumen, avisoResumen } from './resumen-legal.js';

const id = encodeURIComponent;
const proyecto = (idProyecto) => `/api/v1/proyectos/${id(idProyecto)}`;

export const obtenerCierre = (idProyecto) => pedir(`${proyecto(idProyecto)}/cierre`);
export const pedirCierre = (idProyecto) => pedir(`${proyecto(idProyecto)}/cierre`, { method: 'POST' });
export const retirarPedido = (idProyecto) => pedir(`${proyecto(idProyecto)}/cierre`, { method: 'DELETE' });
// `cuerpo`: {conforme: true} o {conforme: false, observacion}.
export const responderConformidad = (idProyecto, cuerpo) => pedir(`${proyecto(idProyecto)}/conformidad`, { method: 'POST', cuerpo });
export const reabrirProyecto = (idProyecto, motivo) => pedir(`${proyecto(idProyecto)}/reabrir`, { method: 'POST', cuerpo: { motivo } });
// `cuerpo`: {formato, sonoridad, limpieza, nombres, lufs?, pico_real?, observacion?}.
export const firmarChecklist = (idVersion, cuerpo) => pedir(`/api/v1/versiones/${id(idVersion)}/checklist`, { method: 'PUT', cuerpo });
// 404 = aun no evalua.
export const obtenerEvaluacion = (idProyecto) => pedir(`${proyecto(idProyecto)}/evaluacion`);
export const enviarEvaluacion = (idProyecto, cuerpo) => pedir(`${proyecto(idProyecto)}/evaluacion`, { method: 'POST', cuerpo });
export const retirarTestimonio = (idEvaluacion) => pedir(`/api/v1/evaluaciones/${id(idEvaluacion)}/testimonio`, { method: 'DELETE' });

// --- Formatos compartidos con /app/evaluaciones ---

export const fechaCorta = (iso) => diaMesAnio(fechaDe(iso));
const fechaHora = (iso) => `${fechaCorta(iso)}, ${horaDe(iso)}`;
// Un decimal y coma: 4,3.
export const decimal = (n) => Number(n).toFixed(1).replace('.', ',');
// Vigente: autorizado y sin retirar. Retirado: tiene fecha de retiro. Publicado solo con autorizacion vigente.
export function estadoTestimonio(t) {
  if (t.retirado_en) return ['Retirado', 'neutra'];
  if (!t.autorizado) return ['Sin autorización', 'neutra'];
  return t.publicado ? ['Publicado', 'exito'] : ['Autorizado', 'aviso'];
}
export const testimonioVigente = (t) => Boolean(t.autorizado && !t.retirado_en);

const medida = (v, unidad) => (v == null ? '—' : `${Number(v).toFixed(1).replace('.', ',').replace('-', '−')} ${unidad}`);
const referenciaWav = (w) =>
  w ? `${(w.frecuencia_hz / 1000).toFixed(1).replace('.', ',').replace(/,0$/, '')} kHz · ${w.bits} bits · ${w.canales === 1 ? 'Mono' : 'Estéreo'} · ${tiempo(w.duracion_ms / 1000)}` : '';
// "faltan 3 d 4 h" (>= 1 dia), "faltan 3 h 20 min" o "faltan 20 min". Una fecha sin hora vence al terminar ese dia.
function faltan(v) {
  const fin = /^\d{4}-\d\d-\d\d$/.test(v) ? Date.parse(instante(v, '23:59')) : Date.parse(v);
  const min = Math.max(0, Math.floor((fin - Date.now()) / 6e4));
  const [d, h] = [Math.floor(min / 1440), Math.floor((min % 1440) / 60)];
  return d ? `faltan ${d} d ${h} h` : h ? `faltan ${h} h ${min % 60} min` : `faltan ${min} min`;
}
// "−14,5", "-14.5" o "−14" -> -14.5; null si no es un numero.
function leerMedida(texto) {
  const t = texto.trim().replace('−', '-').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

const ESCALAS = [['general', 'Nota general', 'la nota general'], ['calidad', 'Calidad del sonido', 'la calidad del sonido'], ['atencion', 'Atención', 'la atención'], ['plazos', 'Cumplimiento de plazos', 'el cumplimiento de plazos']];
const TEXTO_CONFORMIDAD = 'Recibí los entregables de este proyecto y estoy conforme con el servicio. Mi conformidad no limita mis derechos como consumidor ni mis descargas.';
const ETIQUETA_TESTIMONIO = 'Autorizo publicar mi comentario con mi nombre artístico.';
const SOLO_ADMIN = 'Esto solo lo cambia el Administrador.';
const ERROR_GRUPO = 'Marca las cuatro comprobaciones. Si alguna falla, corrige el máster antes de firmar.';
const ESTADO_PROY = { activo: ['Activo', 'activa'], en_cierre: ['En cierre', 'aviso'], cerrado: ['Cerrado', 'neutra'] };
const EVENTOS = {
  pedido: (e) => `Cierre pedido por ${e.autor?.nombre ?? 'el Administrador'}`,
  retirado: (e) => `Pedido retirado por ${e.autor?.nombre ?? 'el Administrador'}`,
  conformidad: (_, cliente) => `${cliente} dio su conformidad`,
  observacion: (_, cliente) => `${cliente} hizo una observación`,
  sin_respuesta: () => 'Cerrado sin respuesta',
  reabierto: (e) => `Reabierto por ${e.autor?.nombre ?? 'el Administrador'}${e.motivo ? `: ${e.motivo}` : ''}`,
};

const el = (etiqueta, clase, texto) => Object.assign(document.createElement(etiqueta), { className: clase ?? '', textContent: texto ?? '' });

export class IslaCierre extends IslaGestion {
  // Mover el nodo (la ficha repinta sus paneles) no debe repetir la carga ni los oyentes.
  connectedCallback() {
    if (this.listo) return;
    this.listo = true;
    super.connectedCallback();
  }

  iniciar() {
    this.textosEstado = { 'no-autenticado': ['Tu sesión no es válida', 'Inicia sesión para ver el cierre de este proyecto.'], 'sin-permiso': ['No tienes acceso al cierre de este proyecto'] };
    this.noEncontrada = ['No encontramos el cierre de este proyecto'];
    this.sinPermiso = false;
    this.addEventListener('click', (e) => this.clic(e));
    this.addEventListener('input', (e) => this.entrada(e.target));
    this.addEventListener('change', (e) => e.target.closest('[data-grupo]') && this.quitarErrorGrupo(e.target.closest('[data-grupo]')));
  }

  pieza(nombre) {
    return this.querySelector(`template[data-pieza="k-${nombre}"]`).content.firstElementChild.cloneNode(true);
  }

  mostrar(estado) {
    this.querySelector('[data-salida]').replaceChildren(this.querySelector(`template[data-estado-cierre="${estado}"]`).content.cloneNode(true));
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

  enfocar() {
    const nodo = this.querySelector('[data-salida] .panel-titulo, [data-salida] .aviso');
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
  get personal() { return !this.cliente; }
  get nombreCliente() { return this.getAttribute('cliente') || 'el cliente'; }
  get historial() { return this.c.historial ?? []; }
  // Primer cierre del historial (conformidad o sin respuesta): fija el plazo de 30 dias de la encuesta.
  get primerCierre() { return [...this.historial].filter((h) => h.evento === 'conformidad' || h.evento === 'sin_respuesta').sort((a, b) => Date.parse(a.en) - Date.parse(b.en))[0]; }
  get ultimoCierre() { return [...this.historial].filter((h) => h.evento === 'conformidad' || h.evento === 'sin_respuesta').sort((a, b) => Date.parse(b.en) - Date.parse(a.en))[0]; }
  get finPlazo() { return this.primerCierre && sumarDias(fechaDe(this.primerCierre.en), 30); }

  // --- Carga ---

  async cierre() {
    this.idProyecto = this.getAttribute('proyecto');
    this.rol = this.getAttribute('rol');
    this.accion = null;
    this.ev = null;
    this.errorEv = null;
    const evaluacion = this.rol === 'personal' ? Promise.resolve(null) : obtenerEvaluacion(this.idProyecto).catch((e) => {
      if (e.estado === 404) return null;
      if (e.estado === 401 || e.estado === 403) throw e;
      this.errorEv = e;
      return null;
    });
    [this.c, this.ev] = await Promise.all([obtenerCierre(this.idProyecto), evaluacion]);
    if (this.cliente && this.puedeEvaluar) await this.cargarTextos();
    this.mostrar('datos');
    this.pintar();
    const destino = { '#cierre': 'k1', '#checklist': 'k2', '#evaluacion': 'k4' }[location.hash];
    const titulo = destino && this.querySelector(`[data-bloque="${destino}"] .panel-titulo`);
    if (titulo) {
      titulo.tabIndex = -1;
      titulo.focus();
    }
    return 'Cierre cargado.';
  }

  // La politica vigente trae el resumen del contexto `testimonio`; sin el, la encuesta se ofrece sin la casilla.
  async cargarTextos() {
    try {
      const lista = await listarTextosLegales();
      this.politica = Array.isArray(lista) ? vigenteDe(lista, 'politica_privacidad') : null;
    } catch {
      this.politica = null;
    }
  }

  get puedeEvaluar() {
    return !this.ev && !this.errorEv && !this.plazoTerminado && (this.c.estado === 'en_cierre' || (this.finPlazo && hoyLima() <= this.finPlazo));
  }

  // --- Pintado ---

  pintar() {
    const nodos = [];
    if (this.personal) nodos.push(...this.k1(), ...this.k2());
    else nodos.push(...this.k3());
    if (this.rol !== 'personal') nodos.push(...this.k4());
    this.hidden = !nodos.length;
    this.querySelector('[data-cuerpo]').replaceChildren(...nodos);
  }

  // Panel de un bloque: `bloque` para localizarlo, `id` para el ancla de la spec.
  bloque(nombre, bloque, idAncla) {
    const nodo = this.pieza(nombre);
    nodo.dataset.bloque = bloque;
    if (idAncla) nodo.id = idAncla;
    return nodo;
  }

  aviso(variante, titulo, texto, opciones = {}) {
    const lugar = document.createElement('div');
    const nodo = mostrarAviso(this, variante, titulo, texto, { destino: lugar, ...opciones });
    nodo.removeAttribute('role');
    return nodo;
  }

  etiqueta(texto, variante) {
    return sello(this.pieza('etiqueta'), texto, variante);
  }

  boton(variante, texto, atributos = {}) {
    const b = this.pieza(variante === 'primario' ? 'boton' : 'boton-sec');
    b.textContent = texto;
    Object.entries(atributos).forEach(([k, v]) => b.setAttribute(k, v));
    return b;
  }

  bloqueo() {
    const e = this.c.estado;
    const donde = e === 'en_cierre' ? 'En cierre' : 'En un proyecto cerrado';
    const base = `${donde} no se suben entregables ni se cambian avance, fases, temas, encargos o rondas extra.`;
    const salida = e === 'en_cierre' ? 'retira el pedido' : 'reábrelo';
    const ing = e === 'en_cierre' ? 'retire el pedido' : 'lo reabra';
    return this.admin ? `${base} Para seguir trabajando, ${salida}.` : `${base} Si hace falta trabajar más, pídele al Administrador que ${ing}.`;
  }

  // --- K1: cierre ---

  k1() {
    const { c } = this;
    const e = c.estado;
    const destacado = this.admin && e !== 'activo';
    const nodo = this.bloque(destacado ? 'k1-d' : 'k1', 'k1', 'cierre');
    const caja = el('div', 'cie-bloque');
    const [rotulo, tono] = ESTADO_PROY[e] ?? [e, 'neutra'];
    const etiquetas = el('div', 'cie-etiquetas');
    const cuerpo = [];
    if (e === 'activo') {
      if (!this.admin) {
        etiquetas.append(this.etiqueta(rotulo, tono));
        cuerpo.push(el('p', '', 'El proyecto está en trabajo. El Administrador pedirá el cierre cuando esté listo.'));
      } else if (c.listo) {
        etiquetas.append(this.etiqueta('Listo para cerrar', 'exito'));
        cuerpo.push(el('p', '', 'No falta nada.'));
      } else cuerpo.push(this.faltantes());
      const obs = c.conformidad;
      if (this.admin && obs && obs.conforme === false) {
        const aviso = this.aviso('informacion', `Observación de ${this.nombreCliente}, ${fechaCorta(obs.respondido_en)}:`, obs.observacion);
        aviso.querySelector('.aviso-texto').classList.add('cie-nota');
        cuerpo.push(aviso);
      }
      if (this.admin) {
        const pide = this.boton('primario', 'Pedir cierre', { 'data-k-abrir': 'pedir' });
        if (!c.listo) {
          pide.setAttribute('aria-disabled', 'true');
          pide.setAttribute('aria-describedby', 'k-pedir-motivo');
          cuerpo.push(pide, Object.assign(el('p', 'gestion-ayuda', 'Completa lo que falta para pedir el cierre.'), { id: 'k-pedir-motivo' }));
        } else if (this.accion !== 'pedir') cuerpo.push(pide);
      }
    } else if (e === 'en_cierre') {
      etiquetas.append(this.etiqueta(rotulo, tono));
      const pedido = [...this.historial].reverse().find((h) => h.evento === 'pedido');
      cuerpo.push(
        el('p', '', `Pedido el ${fechaCorta(c.pedido_en ?? pedido?.en)}${pedido?.autor ? ` por ${pedido.autor.nombre}` : ''}. Esperamos la respuesta de ${this.nombreCliente}.`),
        el('p', '', `Si no responde, se cerrará solo el ${fechaTexto(c.vence_en)} (${faltan(c.vence_en)}).`),
        this.aviso('informacion', this.bloqueo()),
      );
      if (this.admin) cuerpo.push(this.boton('secundario', 'Retirar pedido', { 'data-k-retirar': '', 'data-envio': '' }));
    } else {
      const cierre = this.ultimoCierre;
      etiquetas.append(this.etiqueta(rotulo, tono), this.etiqueta(cierre?.evento === 'sin_respuesta' ? 'Sin respuesta' : 'Conforme', 'neutra'));
      cuerpo.push(el('p', '', cierre ? `Cerrado el ${fechaCorta(cierre.en)}.` : 'Cerrado.'), this.aviso('informacion', this.bloqueo()));
      if (this.admin && this.accion !== 'reabrir') cuerpo.push(this.boton('secundario', 'Reabrir proyecto', { 'data-k-abrir': 'reabrir' }));
    }
    if (etiquetas.children.length) caja.append(etiquetas);
    caja.append(...cuerpo);
    if (this.admin && this.historial.length) caja.append(this.listaHistorial());
    nodo.querySelector('.panel-cuerpo').replaceChildren(caja);
    const salida = [nodo];
    if (this.accion === 'pedir' || this.accion === 'reabrir') salida.push(this.panelAccion(this.accion));
    return salida;
  }

  faltantes() {
    const lista = el('ul', 'cie-faltantes');
    lista.append(...(this.c.faltantes ?? []).map((f) => {
      const li = this.pieza('faltante');
      const texto = f.codigo === 'saldo_pendiente' ? 'Falta pagar el saldo' : f.codigo === 'master_sin_aprobar' ? `${f.tema}: falta el máster aprobado` : `${f.tema}: falta el checklist técnico`;
      const a = li.querySelector('a');
      a.textContent = texto;
      a.href = f.codigo === 'saldo_pendiente' ? '#saldo' : f.codigo === 'master_sin_aprobar' ? `#tema-${f.id_tema}` : `#checklist-${f.id_tema}`;
      a.setAttribute('aria-label', `${texto}: ir a resolverlo`);
      return li;
    }));
    return lista;
  }

  listaHistorial() {
    const nodo = this.pieza('historial');
    nodo.querySelector('[data-n]').textContent = this.historial.length;
    nodo.querySelector('[data-eventos]').append(...[...this.historial].sort((a, b) => Date.parse(b.en) - Date.parse(a.en)).map((h) => {
      const li = this.pieza('evento');
      li.querySelector('[data-mensaje]').textContent = (EVENTOS[h.evento] ?? (() => h.evento))(h, this.nombreCliente);
      Object.assign(li.querySelector('time'), { dateTime: h.en, textContent: fechaHora(h.en) });
      return li;
    }));
    return nodo;
  }

  // --- K2: checklist tecnico ---

  k2() {
    const { c } = this;
    const nodo = this.bloque('k2', 'k2', 'checklist');
    const tabla = nodo.querySelector('.tabla');
    const temas = c.temas ?? [];
    if (!temas.length) {
      tabla.replaceWith(el('p', 'gestion-ayuda', 'Este proyecto no tiene temas.'));
    } else {
      tabla.querySelector('tbody').append(...temas.map((t) => this.filaChecklist(t)));
    }
    const salida = [nodo];
    if (this.accion === 'checklist') salida.push(this.panelChecklist());
    return salida;
  }

  filaChecklist(t) {
    const fila = this.pieza('fila-checklist');
    fila.id = `checklist-${t.id}`;
    fila.querySelector('[data-tema]').textContent = t.nombre;
    fila.querySelector('[data-master]').textContent = t.version_master ? identificador(t.version_master) : 'Sin máster aprobado';
    const lugar = fila.querySelector('[data-checklist]');
    const k = t.checklist;
    if (k) {
      lugar.append(this.etiqueta('Firmado', 'exito'), el('p', 'cie-checklist-fecha', `por ${k.autor?.nombre ?? 'el estudio'}, ${fechaCorta(k.registrado_en)}`), this.detalleChecklist(k));
    } else if (t.version_master) lugar.append(this.etiqueta('Pendiente', 'aviso'));
    else lugar.append('—');
    if (c_activo(this.c) && t.version_master) {
      const b = this.boton('secundario', k ? 'Rehacer checklist' : 'Firmar checklist', { 'data-k-abrir': 'checklist', 'data-tema': t.id, 'aria-label': `${k ? 'Rehacer' : 'Firmar'} checklist de ${t.nombre}` });
      fila.querySelector('[data-accion]').append(b);
    }
    return fila;
  }

  detalleChecklist(k) {
    const d = el('details', 'cie-ver');
    d.append(el('summary', '', 'Ver checklist'));
    const lista = this.pieza('lectura');
    const fila = (dt, dd) => {
      const caja = document.createElement('div');
      caja.append(el('dt', '', dt), el('dd', '', dd));
      lista.append(caja);
    };
    const si = (v) => (v ? 'Sí' : 'No');
    fila('Formato y resolución acordados', si(k.formato));
    fila('Sonoridad y picos dentro de lo acordado', si(k.sonoridad));
    fila('Sin cortes, clics ni ruidos', si(k.limpieza));
    fila('Nombres de archivo correctos', si(k.nombres));
    fila('LUFS integrado', medida(k.lufs, 'LUFS'));
    fila('Pico real', medida(k.pico_real, 'dBTP'));
    fila('Observación', k.observacion || '—');
    fila('WAV', referenciaWav(k.wav) || '—');
    d.append(lista);
    return d;
  }

  // --- Paneles de accion ---

  panelAccion(nombre) {
    const nodo = this.pieza(nombre);
    nodo.dataset.panelAccion = nombre;
    if (nombre === 'pedir') {
      this.consecuenciasPedir(nodo.querySelector('[data-consecuencias]'));
    } else if (nombre === 'reabrir') {
      nodo.querySelector('[data-consecuencias]').textContent = `Vuelve a activo y se puede trabajar. Un nuevo cierre pedirá otra conformidad; la encuesta no se repite. ${this.nombreCliente} no recibe correo.`;
    } else if (nombre === 'observacion') this.entrada(nodo.querySelector('[name="observacion"]'));
    return nodo;
  }

  // El numero de dias sale de los parametros (solo el Administrador los lee); sin el, la frase no inventa un plazo.
  consecuenciasPedir(parrafo) {
    const texto = (dias) => `Avisamos a ${this.nombreCliente} por correo para que dé su conformidad. Mientras tanto no se suben entregables ni se cambian avance, fases o temas. Si no responde${dias ? ` en ${dias} días` : ' a tiempo'}, se cierra sin su conformidad.`;
    parrafo.textContent = texto(this.dias);
    if (this.dias === undefined) {
      this.dias = null;
      obtenerParametros().then((p) => {
        this.dias = Number(p.dias_conformidad_cierre) || null;
        if (parrafo.isConnected) parrafo.textContent = texto(this.dias);
      }, () => {});
    }
  }

  async abrir(nombre, idTema) {
    this.accion = nombre;
    this.idTema = idTema;
    limpiarAvisos(this);
    this.pintar();
    const titulo = this.querySelector(`[data-panel-accion="${nombre}"] .panel-titulo`);
    titulo.tabIndex = -1;
    titulo.focus();
  }

  volver() {
    const [nombre, tema] = [this.accion, this.idTema];
    this.accion = null;
    limpiarAvisos(this);
    this.pintar();
    this.querySelector(nombre === 'checklist' ? `[data-k-abrir="checklist"][data-tema="${tema}"]` : `[data-k-abrir="${nombre}"]`)?.focus();
  }

  panelChecklist() {
    const t = this.c.temas.find((x) => x.id === this.idTema);
    const nodo = this.pieza('checklist');
    nodo.dataset.panelAccion = 'checklist';
    const titulo = nodo.querySelector('.panel-titulo');
    titulo.textContent = `Checklist · ${t.nombre} · Máster ${identificador(t.version_master)}`;
    const wav = referenciaWav(t.version_master.wav ?? t.checklist?.wav);
    if (wav) {
      nodo.querySelector('[data-referencia]').hidden = false;
      nodo.querySelector('[data-wav]').textContent = wav;
    }
    const k = t.checklist;
    if (k) {
      for (const n of ['formato', 'sonoridad', 'limpieza', 'nombres']) nodo.querySelector(`[name="${n}"]`).checked = Boolean(k[n]);
      nodo.querySelector('[name="lufs"]').value = k.lufs == null ? '' : String(k.lufs).replace('.', ',');
      nodo.querySelector('[name="pico_real"]').value = k.pico_real == null ? '' : String(k.pico_real).replace('.', ',');
      nodo.querySelector('[name="observacion"]').value = k.observacion ?? '';
    }
    return nodo;
  }

  // --- K3: conformidad del cliente ---

  k3() {
    const { c } = this;
    const e = c.estado;
    const r = c.conformidad;
    if (e === 'en_cierre') {
      const nodo = this.bloque('k3-d', 'k3');
      const cuerpo = this.pieza('conformidad');
      cuerpo.querySelector('[data-texto]').textContent = c.texto_conformidad || TEXTO_CONFORMIDAD;
      cuerpo.querySelector('[data-plazo]').textContent = `Si no respondes antes del ${fechaTexto(c.vence_en)}, cerraremos el proyecto sin tu conformidad.`;
      nodo.querySelector('.panel-cuerpo').replaceChildren(cuerpo);
      const salida = [nodo];
      if (this.accion === 'observacion') salida.push(this.panelAccion('observacion'));
      return salida;
    }
    if (e === 'cerrado') {
      const nodo = this.bloque('k3', 'k3');
      const cierre = this.ultimoCierre;
      const caja = el('div', 'cie-bloque');
      if (cierre?.evento === 'sin_respuesta') {
        caja.append(el('p', '', `Cerramos el proyecto el ${fechaCorta(cierre.en)} porque no recibimos tu respuesta. No es una conformidad: si algo no está bien, escríbenos.`));
        const wa = this.pieza('enlace-sec');
        Object.assign(wa, { href: WHATSAPP, textContent: 'Escribir por WhatsApp' });
        caja.append(wa);
      } else caja.append(el('p', '', `Diste tu conformidad el ${fechaCorta(cierre?.en ?? r?.respondido_en)}.`));
      const descargas = el('p', '');
      descargas.append('Tus descargas siguen disponibles. ', Object.assign(el('a', 'cie-enlace', 'Ir a mis descargas'), { href: '#descargas' }));
      caja.append(descargas);
      nodo.querySelector('.panel-cuerpo').replaceChildren(caja);
      return [nodo];
    }
    // Activo tras una observacion: el estudio la revisa.
    if (e === 'activo' && r && r.conforme === false) {
      return [this.aviso('informacion', `Enviaste tu observación el ${fechaCorta(r.respondido_en)}`, 'El estudio la revisará y te volverá a pedir el cierre.')];
    }
    return [];
  }

  // --- K4: encuesta y testimonio ---

  k4() {
    if (this.errorEv) {
      const nodo = this.bloque('k4-l', 'k4', 'evaluacion');
      const aviso = this.aviso('error', 'No pudimos cargar la evaluación', 'Inténtalo de nuevo.', { boton: { texto: 'Reintentar', atributo: 'data-reintentar' } });
      nodo.querySelector('.panel-cuerpo').replaceChildren(aviso);
      return [nodo];
    }
    if (this.ev) return [this.k4Lectura()];
    if (this.admin) {
      const nodo = this.bloque('k4-a', 'k4', 'evaluacion');
      nodo.querySelector('.panel-cuerpo').replaceChildren(el('p', 'cie-nota', `${this.nombreCliente} aún no evalúa el servicio.`));
      return [nodo];
    }
    if (!this.puedeEvaluar) return [];
    return [this.k4Formulario()];
  }

  k4Lectura() {
    const ev = this.ev;
    const nodo = this.bloque(this.admin ? 'k4-a' : 'k4-l', 'k4', 'evaluacion');
    const lista = this.pieza('lectura');
    const fila = (dt, dd) => {
      const caja = document.createElement('div');
      caja.append(el('dt', '', dt), el('dd', '', dd));
      lista.append(caja);
    };
    for (const [clave, rotulo] of ESCALAS) fila(rotulo, `${ev[clave]} de 5`);
    fila('¿Nos recomendarías?', `${ev.recomendacion} de 10`);
    fila('Comentario', ev.comentario || 'Sin comentario.');
    const cuerpo = el('div', 'cie-cuerpo');
    cuerpo.append(lista, this.testimonio());
    if (this.admin) {
      const enlace = this.pieza('enlace-sec');
      Object.assign(enlace, { href: '/app/evaluaciones', textContent: 'Ver en opiniones' });
      cuerpo.append(enlace);
    }
    nodo.querySelector('.panel-cuerpo').replaceChildren(cuerpo);
    return nodo;
  }

  testimonio() {
    const t = this.ev.testimonio;
    const caja = el('div', 'cie-testimonio');
    const [rotulo, tono] = estadoTestimonio(t);
    const yo = this.cliente;
    caja.append(el('p', 'cie-secundario', 'Testimonio'));
    if (t.retirado_en) caja.append(el('p', '', `${yo ? 'Retiraste' : `${this.nombreCliente} retiró`} la autorización el ${fechaCorta(t.retirado_en)}.`));
    else if (!t.autorizado) caja.append(el('p', '', yo ? 'No autorizaste publicarlo.' : 'No autorizó publicarlo.'));
    else caja.append(el('p', '', yo ? 'Autorizaste publicar tu comentario con tu nombre artístico.' : `${this.nombreCliente} autorizó publicar su comentario con su nombre artístico.`));
    // El estado va siempre en texto: PUBLICADO o SIN PUBLICAR con autorizacion vigente; los demas, el del listado.
    if (testimonioVigente(t)) caja.append(this.etiqueta(t.publicado ? 'Publicado' : 'Sin publicar', t.publicado ? 'exito' : 'aviso'));
    else if (this.admin) caja.append(this.etiqueta(rotulo, tono));
    if (yo && testimonioVigente(t)) {
      caja.append(this.boton('secundario', 'Retirar autorización', { 'data-k-retirar-aut': '', 'data-envio': '' }), el('p', 'gestion-ayuda', 'Si la retiras, deja de publicarse al momento y no podrás volver a darla en esta evaluación.'));
    }
    return caja;
  }

  k4Formulario() {
    const nodo = this.bloque('k4', 'k4', 'evaluacion');
    const form = this.pieza('encuesta');
    const fin = this.finPlazo;
    form.querySelector('[data-ayuda]').textContent = `Opcional. No cambia nada de tu proyecto ni de tus descargas.${fin ? ` Puedes responderla hasta el ${diaMesAnio(fin)}.` : ''}`;
    form.querySelectorAll('fieldset.escala').forEach((f) => {
      const nombre = f.querySelector('input').name;
      f.id = `k-escala-${nombre}`;
      f.dataset.grupo = '';
      f.dataset.desc = f.getAttribute('aria-describedby') ?? '';
    });
    this.legal(form);
    const enviar = this.boton(this.c.estado === 'en_cierre' ? 'secundario' : 'primario', 'Enviar evaluación', { type: 'submit', 'data-envio': '' });
    form.querySelector('[data-envio-encuesta]').replaceChildren(enviar);
    nodo.querySelector('.panel-cuerpo').replaceChildren(form);
    return nodo;
  }

  // Resumen legal de testimonios (opcional, casilla desmarcada). Sin el texto de la politica no se ofrece la casilla.
  legal(form, aviso) {
    const caja = form.querySelector('[data-legal]');
    const resumen = this.politica?.resumenes?.testimonio;
    if (!resumen) return caja.replaceChildren(el('p', 'gestion-ayuda', 'No pudimos mostrar la autorización de testimonios ahora. Puedes enviar la evaluación sin ella.'));
    const raiz = resumenLegal(this, { variante: 'opcional', titulo: 'Testimonios', resumenes: [resumen], enlaces: enlacesDe([this.politica]), casillas: [{ nombre: 'testimonio', etiqueta: ETIQUETA_TESTIMONIO }] });
    if (aviso) avisoResumen(raiz, aviso);
    caja.replaceChildren(raiz);
  }

  // --- Eventos ---

  clic(e) {
    const b = e.target.closest('button, a');
    if (!b || !this.contains(b)) return;
    if (b.getAttribute('aria-disabled') === 'true') return e.preventDefault();
    const d = b.dataset;
    if ('kAbrir' in d) this.abrir(d.kAbrir, d.tema);
    else if ('kVolver' in d) this.volver();
    else if ('kRetirar' in d) this.retirar(b);
    else if ('kConforme' in d) this.conforme(b);
    else if ('kRetirarAut' in d) this.retirarAutorizacion(b);
    else if (b.matches('a[href^="#k-escala-"]')) {
      e.preventDefault();
      this.querySelector(b.getAttribute('href'))?.querySelector('input')?.focus();
    }
  }

  // Contador de la observacion; sin aria-live para no leer cada tecla.
  entrada(campo) {
    if (campo.name !== 'observacion' || campo.id !== 'k-observacion') return;
    const n = campo.value.length;
    campo.closest('form').querySelector('[data-contador]').textContent = `${n} de 1000 caracteres`;
  }

  alEnviar(formulario) {
    const acciones = { 'cierre-pedir': 'pedir', 'cierre-reabrir': 'reabrir', 'cierre-checklist': 'firmar', 'cierre-observacion': 'observar', 'cierre-encuesta': 'evaluar' };
    const metodo = acciones[formulario.dataset.formulario];
    if (metodo) this[metodo](formulario);
  }

  // --- Validacion: errores bajo cada campo o dentro del grupo, y resumen con enlaces ---

  ponerErrorGrupo(grupo, texto) {
    this.quitarErrorGrupo(grupo);
    const fragmento = this.querySelector('template[data-plantilla="error"]').content.cloneNode(true);
    const mensaje = fragmento.querySelector('p');
    mensaje.id = `${grupo.id}-error`;
    mensaje.dataset.errorGrupo = '';
    mensaje.querySelector('span').textContent = texto;
    grupo.append(fragmento);
    grupo.setAttribute('aria-describedby', [grupo.dataset.desc, mensaje.id].filter(Boolean).join(' '));
    grupo.querySelectorAll('input').forEach((i) => i.setAttribute('aria-invalid', 'true'));
  }

  quitarErrorGrupo(grupo) {
    grupo.querySelector('[data-error-grupo]')?.remove();
    grupo.querySelectorAll('input').forEach((i) => i.removeAttribute('aria-invalid'));
    if (grupo.dataset.desc) grupo.setAttribute('aria-describedby', grupo.dataset.desc);
    else grupo.removeAttribute('aria-describedby');
  }

  // errores: [{entrada | grupo, mensaje, texto}]; `grupo` es un <fieldset> con id.
  validar(errores) {
    limpiarAvisos(this);
    if (!errores.length) return true;
    errores.forEach(({ entrada, grupo, mensaje }) => (grupo ? this.ponerErrorGrupo(grupo, mensaje) : ponerError(this, entrada, mensaje)));
    const n = errores.length;
    const enlaces = errores.map((x) => ({ texto: x.texto, href: `#${(x.grupo ?? x.entrada).id}` }));
    enfocarAviso(mostrarAviso(this, 'error', `Revisa ${n} ${n === 1 ? 'campo' : 'campos'}`, '', { enlaces }));
    return false;
  }

  // --- Envio y errores comunes ---

  emitir(detalle) {
    this.dispatchEvent(new CustomEvent('bugalu-cierre-cambio', { bubbles: true, detail: detalle }));
  }

  // `estadoNoValido(estado)` -> [variante, titulo, texto]: el 409 estado_no_valido recarga la ficha con ese aviso.
  async accionar(boton, carga, llamar, alExito, { alError, estadoNoValido } = {}) {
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
      if (falla.estado === 409 && falla.codigo === 'estado_no_valido') {
        return this.emitir({ estadoNoValido: estadoNoValido ?? ((estado) => ['informacion', `El proyecto cambió: ahora está ${estado}`, 'Quizá lo cambió otro administrador o respondió el cliente.']) });
      }
      if (await alError?.(falla)) return;
      await this.falloAccion(falla);
    });
  }

  // 403: el perfil cambio y la accion desaparece; 401: sesion; 404: ya no existe; el resto, aviso con su texto. Lo escrito se conserva.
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

  // --- K1: pedir, retirar y reabrir ---

  pedir(formulario) {
    this.accionar(formulario.querySelector('[data-envio]'), 'Pidiendo cierre…', () => pedirCierre(this.idProyecto), async () => {
      let texto = `Avisamos a ${this.nombreCliente} por correo.`;
      try {
        const nuevo = await obtenerCierre(this.idProyecto);
        if (nuevo.vence_en) texto = `Avisamos a ${this.nombreCliente} por correo; tiene hasta el ${fechaTexto(nuevo.vence_en)} para responder.`;
      } catch {
        // Sin el plazo, el aviso no lo inventa.
      }
      this.emitir({ aviso: ['exito', 'Cierre pedido', texto] });
    }, {
      alError: async (e) => {
        if (e.estado !== 409 || e.codigo !== 'cierre_no_listo') return false;
        this.c = { ...this.c, listo: false, faltantes: e.detalles?.faltantes ?? this.c.faltantes };
        this.accion = null;
        this.pintar();
        enfocarAviso(mostrarAviso(this, 'informacion', 'Aún falta algo para cerrar', 'Lo marcamos abajo.'));
        return true;
      },
    });
  }

  retirar(boton) {
    this.accionar(boton, 'Retirando…', () => retirarPedido(this.idProyecto), () => this.emitir({ aviso: ['exito', 'Pedido de cierre retirado', 'El proyecto vuelve a trabajo.'] }));
  }

  reabrir(formulario) {
    const motivo = formulario.querySelector('[name="motivo"]');
    quitarError(motivo);
    const texto = motivo.value.trim();
    const error = { entrada: motivo, mensaje: 'Escribe el motivo, hasta 300 caracteres.', texto: 'Motivo' };
    if (!this.validar(texto && texto.length <= 300 ? [] : [error])) return;
    this.accionar(formulario.querySelector('[data-envio]'), 'Reabriendo…', () => reabrirProyecto(this.idProyecto, texto), () => this.emitir({ aviso: ['exito', 'Proyecto reabierto', 'Un nuevo cierre pedirá otra conformidad.'] }), {
      alError: (e) => e.estado === 422 && !this.validar([error]),
    });
  }

  // --- K2: firmar ---

  firmar(formulario) {
    const t = this.c.temas.find((x) => x.id === this.idTema);
    const grupo = formulario.querySelector('#k-comprobaciones');
    const [lufs, pico, observacion] = ['lufs', 'pico_real', 'observacion'].map((n) => formulario.querySelector(`[name="${n}"]`));
    [lufs, pico, observacion].forEach(quitarError);
    this.quitarErrorGrupo(grupo);
    const errores = [];
    const marcas = Object.fromEntries(['formato', 'sonoridad', 'limpieza', 'nombres'].map((n) => [n, formulario.querySelector(`[name="${n}"]`).checked]));
    const incompleto = { grupo, mensaje: ERROR_GRUPO, texto: 'Comprobaciones' };
    if (!Object.values(marcas).every(Boolean)) errores.push(incompleto);
    const valor = (campo, min, max, mensaje, texto) => {
      if (!campo.value.trim()) return null;
      const n = leerMedida(campo.value);
      if (n === null || n < min || n > max) errores.push({ entrada: campo, mensaje, texto });
      return n;
    };
    const eLufs = 'Escribe un valor de −70,0 a 0,0 LUFS, o déjalo vacío.';
    const ePico = 'Escribe un valor de −20,0 a 3,0 dBTP, o déjalo vacío.';
    const eObs = 'La observación admite hasta 500 caracteres.';
    const nLufs = valor(lufs, -70, 0, eLufs, 'LUFS integrado');
    const nPico = valor(pico, -20, 3, ePico, 'Pico real');
    if (observacion.value.length > 500) errores.push({ entrada: observacion, mensaje: eObs, texto: 'Observación' });
    if (!this.validar(errores)) return;
    const cuerpo = { ...marcas, ...(nLufs !== null && { lufs: nLufs }), ...(nPico !== null && { pico_real: nPico }), ...(observacion.value.trim() && { observacion: observacion.value.trim() }) };
    this.accionar(formulario.querySelector('[data-envio]'), 'Firmando…', () => firmarChecklist(t.version_master.id, cuerpo), async () => {
      this.accion = null;
      await this.cargar();
      const aviso = this.aviso('exito', `Checklist de ${t.nombre} firmado`);
      this.querySelector('[data-bloque="k2"] .panel-cuerpo').prepend(aviso);
      enfocarAviso(aviso);
    }, {
      estadoNoValido: (estado) => ['informacion', 'El checklist solo se firma con el proyecto activo', `Este está ${estado}.`],
      alError: async (e) => {
        if (e.estado === 409 && e.codigo === 'version_no_valida') {
          this.accion = null;
          await this.cargar();
          enfocarAviso(mostrarAviso(this, 'informacion', 'Llegó un máster nuevo o cambió su aprobación', 'Actualizamos la lista.'));
          return true;
        }
        if (e.estado === 422) {
          this.validar(e.codigo === 'checklist_incompleto' ? [incompleto] : [{ entrada: lufs, mensaje: eLufs, texto: 'LUFS integrado' }]);
          return true;
        }
        return false;
      },
    });
  }

  // --- K3: conformidad ---

  conforme(boton) {
    this.accionar(boton, 'Enviando…', () => responderConformidad(this.idProyecto, { conforme: true }), () => this.emitir({ aviso: ['exito', 'Gracias', 'Cerramos tu proyecto con tu conformidad.'] }), {
      estadoNoValido: (estado) => ['informacion', `Este proyecto ya no espera tu respuesta: está ${estado}`, ''],
    });
  }

  observar(formulario) {
    const campo = formulario.querySelector('[name="observacion"]');
    quitarError(campo);
    const texto = campo.value.trim();
    const error = { entrada: campo, mensaje: 'Escribe tu observación, de 10 a 1000 caracteres.', texto: 'Observación' };
    if (!this.validar(texto.length >= 10 && texto.length <= 1000 ? [] : [error])) return;
    this.accionar(formulario.querySelector('[data-envio]'), 'Enviando…', () => responderConformidad(this.idProyecto, { conforme: false, observacion: texto }), () => this.emitir({ aviso: ['exito', 'Enviamos tu observación al estudio', 'Te avisaremos cuando vuelva a pedirte el cierre.'] }), {
      // Lo escrito se conserva para copiarlo: viaja en el aviso de la ficha recargada.
      estadoNoValido: (estado) => ['informacion', `Este proyecto ya no espera tu respuesta: está ${estado}`, `Lo que escribiste: ${texto}`],
      alError: (e) => e.estado === 422 && !this.validar([error]),
    });
  }

  // --- K4: evaluar y retirar la autorizacion ---

  evaluar(formulario) {
    const cuerpo = {};
    const errores = [];
    limpiarAvisos(this);
    for (const [nombre, rotulo, aspecto] of ESCALAS) this.leerEscala(formulario, nombre, `Elige una nota de 1 a 5 para ${aspecto}.`, rotulo, cuerpo, errores);
    this.leerEscala(formulario, 'recomendacion', 'Elige de 0 a 10.', '¿Nos recomendarías?', cuerpo, errores);
    const comentario = formulario.querySelector('[name="comentario"]');
    quitarError(comentario);
    if (comentario.value.length > 1000) errores.push({ entrada: comentario, mensaje: 'El comentario admite hasta 1000 caracteres.', texto: 'Comentario' });
    const raiz = formulario.querySelector('.resumen-legal');
    const casilla = raiz?.querySelector('input[name="testimonio"]');
    if (raiz) errorResumen(raiz, '');
    const autoriza = Boolean(casilla?.checked);
    if (autoriza && !comentario.value.trim()) errores.push({ entrada: comentario, mensaje: 'Para autorizar tu testimonio, escribe un comentario.', texto: 'Comentario' });
    if (!this.validar(errores)) return;
    const envio = { ...cuerpo, ...(comentario.value.trim() && { comentario: comentario.value.trim() }), autoriza_testimonio: autoriza, ...(autoriza && { version_politica: this.politica?.version }) };
    this.accionar(formulario.querySelector('[data-envio]'), 'Enviando…', () => enviarEvaluacion(this.idProyecto, envio), (ev) => {
      this.ev = ev;
      limpiarAvisos(this);
      this.pintar();
      enfocarAviso(mostrarAviso(this, 'exito', 'Gracias por tu evaluación', autoriza ? 'Autorizaste tu testimonio; el estudio decide si lo publica.' : ''));
    }, {
      estadoNoValido: () => ['informacion', 'Podrás evaluar cuando el estudio te pida el cierre', ''],
      alError: (e) => this.errorEvaluacion(e, formulario),
    });
  }

  leerEscala(formulario, nombre, mensaje, texto, cuerpo, errores) {
    const grupo = formulario.querySelector(`#k-escala-${nombre}`);
    this.quitarErrorGrupo(grupo);
    const marcada = grupo.querySelector('input:checked');
    if (!marcada) errores.push({ grupo, mensaje, texto });
    else cuerpo[nombre] = Number(marcada.value);
  }

  async errorEvaluacion(e, formulario) {
    if (e.estado === 409 && e.codigo === 'ya_evaluado') {
      try {
        this.ev = await obtenerEvaluacion(this.idProyecto);
      } catch {
        this.ev = null;
      }
      this.pintar();
      enfocarAviso(mostrarAviso(this, 'informacion', 'Ya evaluaste este proyecto'));
      return true;
    }
    if (e.estado === 409 && e.codigo === 'fuera_de_plazo') {
      this.plazoTerminado = true;
      this.pintar();
      enfocarAviso(mostrarAviso(this, 'informacion', `El plazo para evaluar terminó el ${this.finPlazo ? diaMesAnio(this.finPlazo) : 'día indicado'}`));
      return true;
    }
    if (e.estado === 409 && e.codigo === 'texto_desactualizado') {
      await this.cargarTextos();
      const version = this.politica?.version;
      const aviso = `Actualizamos el texto a la versión ${version ?? 'nueva'}. Revísalo y marca la casilla otra vez.`;
      this.legal(formulario, aviso); // solo se rehace el resumen: las notas y el comentario siguen en el formulario
      return true;
    }
    if (e.estado === 422) {
      enfocarAviso(mostrarAviso(this, 'error', e.mensaje && e.mensaje !== 'x' ? e.mensaje : 'Revisa las notas y el comentario.'));
      return true;
    }
    return false;
  }

  retirarAutorizacion(boton) {
    this.accionar(boton, 'Retirando…', () => retirarTestimonio(this.ev.id), (ev) => {
      this.ev = ev;
      this.pintar();
      enfocarAviso(mostrarAviso(this, 'exito', 'Retiraste la autorización', 'Tu comentario ya no se publica.'));
    }, {
      alError: async (e) => {
        if (e.estado !== 404) return false;
        this.emitir({ aviso: ['informacion', 'No encontramos esa evaluación', 'Actualizamos la ficha.'] });
        return true;
      },
    });
  }
}

// El checklist solo se firma con el proyecto activo.
function c_activo(c) {
  return c.estado === 'activo';
}
