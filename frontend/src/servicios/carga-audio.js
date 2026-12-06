// Variante "audio" de <bugalu-carga-archivos> (spec RF-09-entregables y ficha carga-archivos): elegir uno o varios WAV, reservar la subida,
// subir por TUS (trozos de 6 MB, pausar y reanudar), confirmar y validar. Los WAV se suben uno tras otro; un fallo detiene la cola en ese archivo.
// El elemento pinta con los <template data-pieza> de CargaArchivos.astro; aqui solo se rellenan.
import * as tus from 'tus-js-client';
import { quitarError, mostrarAviso } from './formulario.js';
import { hacerUnico } from './isla-gestion.js';
import { reservarSubida, confirmarSubida, tamanoTexto, MAX_BYTES, pistaDeArchivo } from './entregables.js';

const TROZO = 6 * 1024 * 1024;
const CUARTOS = [25, 50, 75, 100];
const PIE_FORMATO = 'Sube un WAV PCM de 16, 24 o 32 bits o de coma flotante de 32 bits, de 44,1 a 192 kHz, mono o estéreo.';
const esWav = (f) => /\.wav$/i.test(f.name);

export class CargaAudio {
  constructor(isla) {
    this.isla = isla;
    this.items = [];
    this.multiple = false;
    this.activa = false; // hay una cola en marcha (reservando, subiendo, en pausa o detenida)
    this.sugerencias = [];
    this.avisarAntes = (e) => { e.preventDefault(); e.returnValue = ''; };
  }

  q(selector) {
    return this.isla.querySelector(selector);
  }

  pieza(nombre) {
    return this.q(`template[data-pieza="${nombre}"]`).content.firstElementChild.cloneNode(true);
  }

  iniciar() {
    const isla = this.isla;
    this.entrada = isla.querySelector('input[type="file"]');
    this.zona = this.q('[data-zona]');
    this.cola = this.q('[data-cola]');
    this.vivo = this.q('[data-vivo-carga]');
    this.entrada.classList.add('carga-entrada', 'visualmente-oculto');
    this.boton = this.q('.carga-boton');
    this.boton.htmlFor = this.entrada.id;
    this.entrada.addEventListener('change', () => { this.agregar([...this.entrada.files]); this.entrada.value = ''; });
    for (const nombre of ['dragenter', 'dragover']) this.zona.addEventListener(nombre, (e) => { e.preventDefault(); this.zona.dataset.encima = ''; });
    for (const nombre of ['dragleave', 'drop']) this.zona.addEventListener(nombre, () => delete this.zona.dataset.encima);
    this.zona.addEventListener('drop', (e) => { e.preventDefault(); if (!this.activa) this.agregar([...e.dataTransfer.files]); });
    this.cola.addEventListener('click', (e) => this.clic(e));
    this.cola.addEventListener('input', (e) => e.target.matches('[name="pista"]') && (this.itemDe(e.target).pista = e.target.value));
  }

  get ocupada() {
    return this.activa;
  }

  get nombresTexto() {
    return this.items.map((i) => i.archivo.name);
  }

  // Un solo WAV (mezcla y master) o varios (multipistas).
  modo(multiple) {
    this.multiple = multiple;
    this.entrada.multiple = multiple;
    if (!multiple && this.items.length > 1 && !this.activa) {
      this.items = this.items.slice(0, 1);
      this.pintar();
    }
    this.pintar();
  }

  itemDe(nodo) {
    return this.items[[...this.cola.children].indexOf(nodo.closest('li'))];
  }

  agregar(archivos) {
    if (this.activa || !archivos.length) return;
    const nuevos = this.multiple ? archivos : archivos.slice(0, 1);
    if (!this.multiple) this.items = [];
    this.items.push(...nuevos.map((archivo) => ({ archivo, pista: pistaDeArchivo(archivo.name), estado: 'lista', pct: 0 })));
    this.quitarErrorGrupo();
    this.pintar();
    this.dispatchEvent('cambio');
    this.anunciar(`${this.items.length === 1 ? 'Elegiste' : 'Elegiste'} ${nuevos.map((a) => a.name).join(', ')}.`);
  }

  dispatchEvent(nombre, detail) {
    this.isla.dispatchEvent(new CustomEvent(nombre, { bubbles: true, detail }));
  }

  anunciar(texto) {
    this.vivo.textContent = '';
    setTimeout(() => (this.vivo.textContent = texto), 50);
  }

  quitarErrorGrupo() {
    quitarError(this.entrada);
  }

  // --- Validacion local (antes de reservar) ---

  // Devuelve [{entrada, mensaje, texto}] para el resumen de errores del formulario.
  validar() {
    this.quitarErrorGrupo();
    this.cola.querySelectorAll('[name="pista"]').forEach(quitarError);
    const errores = [];
    if (!this.items.length) errores.push({ entrada: this.entrada, mensaje: 'Elige el WAV que vas a subir.', texto: 'Archivo' });
    this.items.forEach((item) => {
      const { archivo } = item;
      if (!esWav(archivo)) errores.push({ entrada: this.entrada, mensaje: `${archivo.name} no es un WAV. Sube el WAV de la sesión.`, texto: 'Archivo' });
      else if (archivo.size > MAX_BYTES) errores.push({ entrada: this.entrada, mensaje: `${archivo.name} pesa ${tamanoTexto(archivo.size)}. El máximo es 2 GB por archivo.`, texto: 'Archivo' });
    });
    if (this.multiple) {
      const vistos = new Set();
      this.items.forEach((item, i) => {
        const campo = this.cola.children[i]?.querySelector('[name="pista"]');
        const pista = item.pista.trim();
        const clave = pista.toLowerCase();
        if (!campo) return;
        if (!pista || pista.length > 60) errores.push({ entrada: campo, mensaje: 'Escribe el nombre de la pista, hasta 60 caracteres.', texto: `Pista de ${item.archivo.name}` });
        else if (vistos.has(clave)) errores.push({ entrada: campo, mensaje: 'Usa un nombre distinto para cada pista.', texto: `Pista de ${item.archivo.name}` });
        vistos.add(clave);
      });
    }
    return errores;
  }

  // --- Cola ---

  // campos: {id_tema, tipo}. Sube cada archivo pendiente; se detiene en el primero que falle o quede en pausa.
  async comenzar(campos) {
    this.campos = campos;
    this.activa = true;
    this.zona.hidden = true;
    this.cancelado = false;
    addEventListener('beforeunload', this.avisarAntes);
    this.dispatchEvent('cambio');
    await this.seguir();
  }

  async seguir() {
    this.detenida = false;
    for (const item of this.items) {
      if (item.estado === 'hecha') continue;
      await this.procesar(item);
      if (this.cancelado || this.detenida) return;
    }
    this.terminar();
  }

  terminar() {
    removeEventListener('beforeunload', this.avisarAntes);
    this.activa = false;
    const versiones = this.items.map((i) => i.version).filter(Boolean);
    this.dispatchEvent('terminada', { versiones, nombres: this.items.map((i) => i.subida?.nombre_final) });
    this.items = [];
    this.pintar();
  }

  // Un paso falló o se pausó: la cola espera a que el usuario actúe.
  detener() {
    this.detenida = true;
    this.dispatchEvent('cambio');
  }

  async procesar(item) {
    try {
      if (!item.subida) {
        this.estado(item, 'reservando');
        item.subida = await reservarSubida(this.isla.getAttribute('proyecto') ?? this.isla.closest('bugalu-entregables').getAttribute('proyecto'), {
          id_tema: this.campos.id_tema, tipo: this.campos.tipo, ...(this.campos.tipo === 'multipista' && { pista: item.pista.trim() }),
          nombre_original: item.archivo.name, tamano_bytes: item.archivo.size,
        });
      }
    } catch (e) {
      return this.falla(item, e, 'reservar');
    }
    if (!item.completa) {
      this.estado(item, 'subiendo');
      const resultado = await this.subir(item);
      if (resultado !== 'ok') return;
      item.completa = true;
    }
    try {
      this.estado(item, 'validando');
      item.version = await confirmarSubida(item.subida.id);
      this.estado(item, 'hecha');
    } catch (e) {
      if (e.estado === 409 && e.codigo === 'subida_confirmada') {
        item.version = { nombre_archivo: item.subida.nombre_final }; // ya estaba confirmada: igual que un 201
        return this.estado(item, 'hecha');
      }
      this.falla(item, e, 'confirmar');
    }
  }

  // TUS: devuelve 'ok' al terminar; 'pausa' o 'cortada' si hay que esperar al usuario; 'vencida' si la reserva ya no existe.
  // Los callbacks resuelven `item.resolver`, que cambia al reanudar.
  subir(item) {
    return new Promise((resolver) => {
      item.resolver = resolver;
      item.upload = new tus.Upload(item.archivo, {
        endpoint: item.subida.url_subida,
        headers: { 'x-signature': item.subida.token, 'x-upsert': 'false' },
        metadata: { bucketName: 'entregables', objectName: item.subida.ruta, contentType: 'audio/wav', cacheControl: '3600' },
        chunkSize: TROZO,
        retryDelays: [0, 1000, 3000, 5000, 10000],
        storeFingerprintForResuming: false,
        onProgress: (hechos, total) => this.progreso(item, hechos, total),
        onSuccess: () => item.resolver('ok'),
        onError: (error) => this.errorTus(item, error),
      });
      item.upload.start();
    });
  }

  errorTus(item, error) {
    const estado = error.originalResponse?.getStatus?.();
    if ([401, 403, 404, 410].includes(estado)) {
      this.estado(item, 'vencida');
      this.detener();
      return item.resolver('vencida');
    }
    if (estado === 413) {
      this.falla(item, Object.assign(new Error('grande'), { estado: 413, codigo: 'archivo_muy_grande' }), 'reservar');
      return item.resolver('error');
    }
    this.estado(item, 'cortada');
    this.detener();
    item.resolver('cortada');
  }

  progreso(item, hechos, total) {
    const pct = Math.floor((hechos / total) * 100);
    item.hechos = hechos;
    item.total = total;
    const antes = item.pct;
    item.pct = pct;
    this.pintarProgreso(item);
    const cuarto = CUARTOS.filter((c) => antes < c && pct >= c).pop();
    if (cuarto) this.anunciar(`Subida al ${cuarto} %.`);
  }

  pausar(item) {
    item.upload.abort();
    this.estado(item, 'pausa');
    this.detener();
    item.resolver('pausa');
  }

  async reanudar(item) {
    item.error = null;
    item.incompleta = false;
    if (!item.upload || item.estado === 'vencida') return this.reintentar(item);
    this.detenida = false;
    this.estado(item, 'subiendo');
    const resultado = await new Promise((resolver) => {
      item.resolver = resolver;
      item.upload.start();
    });
    if (resultado !== 'ok') return;
    item.completa = true;
    await this.confirmarYSeguir(item);
  }

  async confirmarYSeguir(item) {
    this.detenida = false;
    await this.procesar(item);
    if (this.cancelado || this.detenida) return;
    await this.seguir();
  }

  // Repite el paso que falló (reservar o confirmar) o, tras una reserva vencida, vuelve al estado inicial del archivo.
  async reintentar(item) {
    item.error = null;
    if (item.estado === 'vencida') Object.assign(item, { subida: null, upload: null, completa: false, pct: 0 });
    await this.confirmarYSeguir(item);
  }

  cancelar() {
    this.cancelado = true;
    for (const item of this.items) {
      item.upload?.abort();
      if (item.estado !== 'hecha') Object.assign(item, { subida: null, upload: null, completa: false, pct: 0, estado: 'lista', error: null });
    }
    removeEventListener('beforeunload', this.avisarAntes);
    this.activa = false;
    const hechas = this.items.filter((i) => i.estado === 'hecha');
    this.items = this.items.filter((i) => i.estado !== 'hecha');
    this.pintar();
    this.dispatchEvent('cambio');
    this.dispatchEvent('cancelada', { parcial: hechas.length > 0 });
  }

  // --- Errores por paso ---

  falla(item, e, paso) {
    const c = e.codigo;
    item.paso = paso;
    if (e.estado === 401 || e.estado === 403) this.dispatchEvent('sesion', { estado: e.estado });
    if (e.estado === 409 && c === 'estado_no_valido') this.dispatchEvent('estado-no-valido');
    if (e.estado === 404 && paso === 'reservar') this.dispatchEvent('tema-borrado');
    if (e.estado === 404 && paso === 'confirmar') return (this.estado(item, 'vencida'), this.detener());
    if (e.estado === 422 && paso === 'reservar' && this.campos.tipo === 'multipista') return this.pistaInvalida(item);
    item.error = this.textoError(item, e, paso);
    item.rechazo = e.estado === 413 || (e.estado === 422 && c === 'formato_no_admitido');
    item.incompleta = e.estado === 422 && c === 'subida_incompleta';
    this.estado(item, item.rechazo ? 'rechazado' : item.incompleta ? 'cortada' : 'error');
    this.detener();
  }

  // 422 al reservar una multipista: el nombre de la pista no pasa; vuelve a editarse bajo su campo, como en la validacion local.
  pistaInvalida(item) {
    removeEventListener('beforeunload', this.avisarAntes);
    this.activa = false;
    this.detenida = true; // la cola no sigue sola: el usuario corrige la pista y vuelve a enviar
    Object.assign(item, { estado: 'lista', subida: null });
    this.pintar();
    this.dispatchEvent('cambio');
    const campo = item.nodo.querySelector('[name="pista"]');
    this.isla.closest('bugalu-entregables').validar([{ entrada: campo, mensaje: 'Escribe el nombre de la pista, hasta 60 caracteres.', texto: `Pista de ${item.archivo.name}` }]);
  }

  textoError(item, e, paso) {
    const n = item.archivo.name;
    if (e.estado === 413) return `${n} pesa ${tamanoTexto(item.archivo.size)}. El máximo es 2 GB por archivo.`;
    if (e.estado === 404 && paso === 'reservar') return 'Ese tema ya no está en el proyecto. Recargamos la lista.';
    if (e.estado === 403) return 'Solo el Administrador y el ingeniero asignado suben entregables.';
    if (e.estado === 422 && e.codigo === 'formato_no_admitido') return `${n} no es un WAV sin pérdida admitido y lo borramos. ${PIE_FORMATO}`;
    if (e.estado === 422 && e.codigo === 'subida_incompleta') return 'La subida no terminó. Reanúdala para completarla.';
    if (e.estado === 422) return 'Revisa el tema, el tipo y el nombre de la pista, hasta 60 caracteres.';
    if (e.estado === 503) return 'El almacenamiento no responde. Lo subido se conserva; inténtalo en unos minutos.';
    if (e.estado === 0) return 'No hay conexión con el servidor. Lo subido se conserva; revisa tu red e inténtalo de nuevo.';
    if (e.estado === 409) return 'Solo se suben entregables a proyectos activos.';
    return paso === 'confirmar' ? 'No pudimos validar el WAV. Inténtalo de nuevo.' : 'No pudimos preparar la subida. Inténtalo de nuevo.';
  }

  // --- Pintado ---

  estado(item, estado) {
    item.estado = estado;
    this.pintarFila(item);
    this.dispatchEvent('cambio');
  }

  pintar() {
    this.cola.replaceChildren(...this.items.map((item, i) => this.fila(item, i)));
    this.zona.hidden = this.activa || (!this.multiple && this.items.length > 0);
    this.q('[data-sugerencias]')?.replaceChildren(...this.sugerencias.map((s) => Object.assign(document.createElement('option'), { value: s })));
    this.cola.querySelectorAll('[name="pista"]').forEach((c) => c.setAttribute('list', this.q('[data-sugerencias]').id));
  }

  fila(item, i) {
    const nodo = this.pieza('fila');
    hacerUnico(nodo, `f${i}`);
    item.nodo = nodo;
    this.pintarFila(item);
    return nodo;
  }

  pintarFila(item) {
    const nodo = item.nodo;
    if (!nodo?.isConnected && !this.items.includes(item)) return;
    const sub = (s) => nodo.querySelector(s);
    const e = item.estado;
    const blando = e === 'lista';
    sub('.archivo-nombre').textContent = item.archivo.name;
    sub('.archivo-nombre').title = item.archivo.name;
    sub('.archivo-metadato').textContent = `WAV · ${tamanoTexto(item.archivo.size)}`;
    const quitar = sub('.archivo-accion');
    quitar.hidden = !blando;
    quitar.setAttribute('aria-label', `Quitar ${item.archivo.name}`);
    const pista = sub('[data-pista]');
    pista.hidden = !this.multiple;
    if (!pista.hidden) {
      const campo = pista.querySelector('input');
      campo.value = item.pista;
      campo.disabled = !blando;
    }
    const final = sub('[data-final]');
    final.hidden = !item.subida || e === 'lista';
    final.textContent = item.subida ? `Se guardará como ${item.subida.nombre_final}` : '';
    sub('[data-barra]').hidden = !['subiendo', 'pausa', 'cortada', 'validando', 'hecha'].includes(e) && !(e === 'error' && item.completa);
    this.pintarProgreso(item);
    this.pintarControles(item, nodo);
    this.pintarAviso(item, nodo);
  }

  pintarProgreso(item) {
    const nodo = item.nodo;
    if (!nodo) return;
    const pista = nodo.querySelector('progress');
    const texto = nodo.querySelector('.barra-progreso-texto');
    const e = item.estado;
    if (e === 'validando') {
      pista.removeAttribute('value');
      clearTimeout(item.espera);
      texto.textContent = 'Validando el WAV…';
      item.espera = setTimeout(() => item.estado === 'validando' && (texto.textContent = 'Validando el WAV, puede tardar un minuto.'), 10000);
    } else if (e === 'hecha') {
      pista.max = 1;
      pista.value = 1;
      texto.textContent = 'Subido';
    } else if (item.total) {
      pista.max = item.total;
      pista.value = item.hechos;
      texto.textContent = `${item.pct} % · ${tamanoTexto(item.hechos)} de ${tamanoTexto(item.total)}`;
    } else {
      pista.max = 1;
      pista.value = 0;
      texto.textContent = '0 %';
    }
    pista.setAttribute('aria-label', `Progreso de ${item.archivo.name}`);
    texto.hidden = false;
  }

  crearBoton(texto, atributo, variante = 'boton-sec') {
    const b = this.pieza(variante);
    b.textContent = texto;
    b.setAttribute(atributo, '');
    return b;
  }

  pintarControles(item, nodo) {
    const e = item.estado;
    const c = nodo.querySelector('[data-controles]');
    const botones = [];
    if (e === 'subiendo') botones.push(this.crearBoton('Pausar subida', 'data-pausar'), this.crearBoton('Cancelar subida', 'data-cancelar', 'boton-pel'));
    else if (e === 'pausa' || e === 'cortada') botones.push(this.crearBoton('Reanudar subida', 'data-reanudar'), this.crearBoton('Cancelar subida', 'data-cancelar', 'boton-pel'));
    else if (e === 'error') botones.push(this.crearBoton('Reintentar', 'data-reintentar-paso'), this.crearBoton('Quitar de la lista', 'data-quitar-error'));
    else if (e === 'vencida') botones.push(this.crearBoton('Volver a subir', 'data-reintentar-paso'));
    else if (e === 'rechazado') botones.push(this.crearBoton('Elegir otro archivo', 'data-elegir-otro'));
    c.replaceChildren(...botones);
  }

  pintarAviso(item, nodo) {
    const e = item.estado;
    const lugar = nodo.querySelector('[data-aviso]');
    const texto = nodo.querySelector('[data-texto]');
    texto.hidden = true;
    lugar.replaceChildren();
    if (e === 'pausa') {
      texto.hidden = false;
      texto.textContent = `Subida en pausa en ${item.pct} %. Lo subido se conserva.`;
    } else if (e === 'cortada') {
      mostrarAviso(this.isla, 'error', item.incompleta ? item.error : `Se cortó la conexión en ${item.pct} %. Lo subido se conserva. Revisa tu red y reanuda.`, '', { destino: lugar });
      this.enfocar(lugar.firstElementChild);
    } else if (e === 'vencida') {
      mostrarAviso(this.isla, 'error', 'Esta subida venció y se borró. Vuelve a subir el archivo.', '', { destino: lugar });
      this.enfocar(lugar.firstElementChild);
    } else if (e === 'error') {
      mostrarAviso(this.isla, 'error', item.error, '', { destino: lugar });
      this.enfocar(lugar.firstElementChild);
    } else if (e === 'rechazado') {
      mostrarAviso(this.isla, 'error', item.error, '', { destino: lugar });
      nodo.querySelector('.archivo').dataset.error = '';
      this.enfocar(lugar.firstElementChild, true);
    }
  }

  // El foco va al aviso (se lee el mensaje); el rechazo conserva su role="alert".
  enfocar(aviso, conRol = false) {
    if (!conRol) aviso.removeAttribute('role');
    aviso.tabIndex = -1;
    aviso.focus();
  }

  // --- Clics ---

  clic(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const item = this.itemDe(b);
    if (b.matches('.archivo-accion')) this.quitar(item);
    else if (b.matches('[data-pausar]')) this.pausar(item);
    else if (b.matches('[data-reanudar]')) this.reanudar(item);
    else if (b.matches('[data-cancelar]')) this.cancelar();
    else if (b.matches('[data-reintentar-paso]')) this.reintentar(item);
    else if (b.matches('[data-quitar-error], [data-elegir-otro]')) {
      this.quitar(item);
      this.boton.focus();
    }
  }

  quitar(item) {
    const i = this.items.indexOf(item);
    this.items.splice(i, 1);
    this.pintar();
    this.dispatchEvent('cambio');
    this.anunciar(`Quitaste ${item.archivo.name}.`);
    // En cola detenida: sigue con lo pendiente o, si no queda nada, cierra la tanda.
    if (this.activa) return this.items.some((x) => x.estado !== 'hecha') ? this.seguir() : this.terminar();
    (this.cola.querySelectorAll('.archivo-accion')[Math.min(i, this.items.length - 1)] ?? this.boton).focus();
  }
}
