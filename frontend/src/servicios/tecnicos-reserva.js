// D6 TÉCNICOS del detalle de una reserva de sala (spec RF-07-asignar): el Administrador asigna, el personal y el cliente leen.
// Lo monta la isla <bugalu-reservas>; el marcado vive en sus <template data-d6-*> y aqui solo se clona y se llena.
import { listarAsignaciones, guardarAsignaciones, listarTecnicos, listarFunciones, asignacionesPendientes } from './personal.js';
import { mensajeError, hacerUnico } from './isla-gestion.js';
import { mostrarAviso, enfocarAviso, ponerError, quitarError } from './formulario.js';
import { fechaDe, horaDe, diaMes, soles } from './formatos.js';

const VISIBLES = ['confirmada', 'en_curso', 'finalizada'];
const EDITABLES = ['confirmada', 'en_curso']; // precision 3: se asigna en Confirmada y en En curso
const ESTADOS = { pre_reservada: 'pre-reservada', confirmada: 'confirmada', en_curso: 'en curso', finalizada: 'finalizada', cancelada: 'cancelada', no_asistio: 'no asistió' };
const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export class PanelTecnicos {
  constructor(isla, reserva, rol, { asignar = false } = {}) {
    this.isla = isla;
    this.r = reserva;
    this.rol = rol;
    this.asignar = asignar;
    this.contador = 0; // ids unicos de las filas
    this.raiz = isla.querySelector('[data-d6]');
  }

  get editable() {
    return this.rol === 'administrador' && EDITABLES.includes(this.r.estado) && !this.lectura;
  }

  // Muestra o no el panel segun el rol y el estado; las cargas no bloquean el resto del detalle.
  montar() {
    const { r, rol, raiz } = this;
    // Pre-reservada: solo se pinta si hay elegidos del cliente (RF-07 B); el Administrador, siempre, con el texto de espera.
    const pre = r.estado === 'pre_reservada';
    raiz.hidden = !(VISIBLES.includes(r.estado) || pre);
    if (raiz.hidden) return;
    if (pre && rol !== 'administrador') raiz.hidden = true; // se muestra al saber que hay elegidos
    raiz.replaceChildren(this.isla.querySelector('template[data-d6-panel]').content.cloneNode(true));
    this.panel = raiz.querySelector('.panel');
    this.panel.querySelector('.panel-titulo').lastChild.textContent = rol === 'cliente' ? ' Tu equipo técnico' : ' Técnicos'; // tras el código D6
    this.panel.addEventListener('click', (e) => this.alClic(e));
    this.cargar();
  }

  // --- Bloques del panel: solo uno de estos a la vez ---

  bloque(nombre) {
    for (const b of this.panel.querySelectorAll('[data-d6-bloque]')) b.hidden = b.dataset.d6Bloque !== nombre;
    const cuerpo = this.panel.querySelector('.panel-cuerpo');
    if (nombre === 'carga') cuerpo.setAttribute('aria-busy', 'true');
    else cuerpo.removeAttribute('aria-busy');
  }

  texto(contenido) {
    this.bloque('texto');
    this.panel.querySelector('[data-d6-texto]').textContent = contenido;
  }

  avisos() {
    return this.panel.querySelector('[data-d6-avisos]');
  }

  aviso(variante, titulo, texto, opciones) {
    return mostrarAviso(this.isla, variante, titulo, texto, { ...opciones, destino: this.avisos() });
  }

  // --- Carga ---

  async cargar() {
    this.bloque('carga');
    this.avisos().replaceChildren();
    try {
      const editable = this.rol === 'administrador' && EDITABLES.includes(this.r.estado);
      const [asignaciones, tecnicos, funciones] = await Promise.all([
        listarAsignaciones(this.r.id),
        editable ? listarTecnicos({ inicio: this.r.inicio, fin: this.r.fin }) : [],
        editable ? listarFunciones() : [],
      ]);
      if (!Array.isArray(asignaciones) || !Array.isArray(tecnicos) || !Array.isArray(funciones)) throw new Error('respuesta_inesperada');
      this.asignaciones = asignaciones;
      this.tecnicos = tecnicos;
      this.funciones = funciones.filter((f) => f.activo !== false).sort(porNombre);
      this.pintar();
      if (this.asignar && this.editable) {
        this.asignar = false;
        const titulo = this.panel.querySelector('.panel-titulo');
        titulo.tabIndex = -1;
        titulo.focus();
      }
    } catch (error) {
      this.falloCarga(error);
    }
  }

  falloCarga(error) {
    // Pre-reservada, no Administrador: el panel solo existe si hay elegidos; si no se pudo saber, no se muestra nada.
    if (this.r.estado === 'pre_reservada' && this.rol !== 'administrador' && error.estado !== 404) return this.raiz.replaceChildren();
    this.bloque('error');
    const caja = this.panel.querySelector('[data-d6-error]');
    if (error.estado === 404) return this.isla.sustituir('no-encontrada');
    if (error.estado === 401) {
      const enlace = { texto: 'Ir al acceso interno', href: `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}` };
      caja.replaceChildren();
      return this.aviso('aviso', 'Tu sesión no es válida', 'Inicia sesión para continuar.', { enlace });
    }
    const [titulo, texto] = mensajeError(error);
    this.avisos().replaceChildren();
    this.aviso('error', titulo, texto, { boton: { texto: 'Reintentar', atributo: 'data-d6-reintentar' } });
  }

  alClic(e) {
    if (e.target.closest('[data-d6-reintentar]')) this.cargar();
    else if (e.target.closest('[data-d6-anadir]')) this.anadirFila();
    else if (e.target.closest('[data-d6-quitar]')) this.quitarFila(e.target.closest('[data-d6-fila]'));
  }

  // --- Lectura (cliente, personal, Administrador fuera de estado editable) ---

  pintar() {
    if (this.editable) return this.pintarFormulario();
    const pre = this.r.estado === 'pre_reservada';
    if (pre) {
      this.asignaciones = this.asignaciones.filter((a) => a.elegida_por_cliente);
      this.raiz.hidden = !this.asignaciones.length && this.rol !== 'administrador';
      if (!this.asignaciones.length) return this.texto('Asignarás técnicos cuando la reserva se confirme.');
    }
    if (!this.asignaciones.length) return this.texto(this.rol === 'cliente' ? 'Te diremos quién te atiende cuando el estudio lo asigne.' : 'Aún no hay técnicos asignados.');
    this.bloque('lectura');
    const cuerpo = this.panel.querySelector('[data-d6-bloque="lectura"] tbody');
    cuerpo.replaceChildren(...[...this.asignaciones].sort((a, b) => a.funcion.nombre.localeCompare(b.funcion.nombre, 'es') || a.persona.nombre.localeCompare(b.persona.nombre, 'es')).map((a) => {
      const fila = this.isla.querySelector('template[data-d6-fila-lectura]').content.cloneNode(true);
      fila.querySelector('[data-funcion]').textContent = a.funcion.nombre;
      const celda = fila.querySelector('[data-tecnico]');
      if (a.elegida_por_cliente && this.rol === 'cliente') {
        // El cliente abre la ficha publica de quien eligio (sin `volver`: esa ruta es solo de /reservar).
        const enlace = Object.assign(document.createElement('a'), { href: `/tecnicos/ficha/?${new URLSearchParams({ id: a.persona.id })}`, textContent: a.persona.nombre });
        enlace.append(Object.assign(document.createElement('span'), { className: 'visualmente-oculto', textContent: ', ver ficha' }));
        celda.append(enlace);
      } else celda.textContent = a.persona.nombre;
      if (a.elegida_por_cliente) celda.append(' ', this.etiquetaElegido());
      return fila;
    }));
    // Solo el Administrador ve D6 en estados no editables con la ayuda de por que.
    const ayuda = this.panel.querySelector('[data-d6-ayuda-lectura]');
    ayuda.hidden = this.rol !== 'administrador';
    ayuda.textContent = pre ? 'Asignarás el resto cuando la reserva se confirme.' : 'Solo se cambian técnicos en reservas confirmadas o en curso.';
  }

  etiquetaElegido() {
    return this.isla.querySelector(`template[data-d6-etiqueta-elegido${this.rol === 'cliente' ? '-cliente' : ''}]`).content.cloneNode(true);
  }

  // --- Formulario del Administrador ---

  pintarFormulario() {
    this.bloque('formulario');
    this.panel.querySelector('[data-d6-ayuda-selector]').hidden = this.tecnicos.some((t) => typeof t.libre === 'boolean');
    const cobrados = (this.r.especialistas ?? []).map((e) => ({ id: e.id, nombre: e.nombre ?? e })).filter((e) => e.id);
    const resto = this.asignaciones.map((a) => ({ funcion: a.funcion, persona: a.persona }));
    const filas = [];
    for (const c of cobrados) {
      const i = resto.findIndex((a) => a.funcion.id === c.id);
      const propia = i >= 0 ? resto.splice(i, 1)[0] : null;
      filas.push({ fija: true, funcion: c, persona: propia?.persona ?? null });
    }
    for (const a of resto) filas.push({ fija: false, funcion: a.funcion, persona: a.persona });
    this.original = this.huella(this.asignaciones.map((a) => [a.persona.id, a.funcion.id]));
    this.panel.querySelector('[data-d6-filas]').replaceChildren(...filas.map((f) => this.crearFila(f)));
    this.avisarFaltan();
    const formulario = this.panel.querySelector('[data-d6-form]');
    if (!formulario.dataset.escucha) {
      formulario.dataset.escucha = '1';
      formulario.addEventListener('submit', (e) => {
        e.preventDefault();
        e.stopPropagation(); // el submit no debe llegar al despachador de formularios de la isla
        this.guardar();
      });
      formulario.addEventListener('change', (e) => {
        const fila = e.target.closest('[data-d6-fila]');
        if (!fila) return;
        if (e.target.matches('[name="funcion"]')) this.llenarTecnicos(fila);
        if (e.target.matches('[name="tecnico"]')) this.avisoReemplazo(fila, e.target);
        quitarError(e.target);
      });
    }
  }

  // Aviso en la fila al cambiar a quien eligio el cliente; volver a elegirlo lo quita.
  avisoReemplazo(fila, select) {
    fila.querySelector('[data-d6-reemplazo-aviso]')?.remove();
    const id = fila.dataset.elegidoId;
    select.removeAttribute('aria-describedby');
    if (!id || select.value === id) return;
    const nombre = fila.dataset.elegidoNombre;
    const caja = Object.assign(document.createElement('div'), { id: `${select.id}-reemplazo` });
    caja.dataset.d6ReemplazoAviso = '';
    fila.append(caja);
    mostrarAviso(this.isla, 'informacion', `Reemplazas a ${nombre}, a quien eligió el cliente. Al guardar, la diferencia de adicional rebaja primero lo que el cliente aún debe y solo lo pagado en exceso queda como crédito; el total no sube. Le avisamos por correo. Si prefiere conservar a ${nombre}, reprograma la reserva sin costo en lugar de reemplazarlo.`, undefined, { destino: caja });
    select.setAttribute('aria-describedby', caja.id);
    this.isla.querySelector('[data-anuncio]').textContent = `Reemplazo de ${nombre}: la diferencia rebaja el saldo o queda como crédito`;
  }

  huella(pares) {
    return pares.map(([persona, funcion]) => `${persona}|${funcion}`).sort().join();
  }

  // Aviso de lo que falta: cobrados sin persona, segun lo mostrado (no segun lo guardado).
  avisarFaltan() {
    const faltan = [...this.panel.querySelectorAll('[data-d6-fila][data-fija]')].filter((f) => f.dataset.guardada === undefined).length;
    const caja = this.panel.querySelector('[data-d6-faltan]');
    caja.hidden = faltan === 0;
    if (faltan) caja.querySelector('.aviso-titulo').textContent = `Faltan técnicos para ${plural(faltan, 'función cobrada', 'funciones cobradas')}. La sesión aparece como pendiente hasta que las asignes.`;
  }

  crearFila({ fija, funcion, persona }, seleccion = persona?.id ?? '') {
    const n = ++this.contador;
    const plantilla = this.isla.querySelector(`template[data-d6-fila-${fija ? 'cobrada' : 'extra'}]`);
    const nodo = plantilla.content.cloneNode(true);
    hacerUnico(nodo, `d6-${n}`);
    const fila = nodo.querySelector('[data-d6-fila]');
    fila.dataset.nombrePersona = persona?.nombre ?? '';
    if (fija) {
      fila.dataset.fija = '';
      fila.dataset.funcion = funcion.id;
      fila.dataset.nombreFuncion = funcion.nombre;
      if (persona) fila.dataset.guardada = '';
      fila.querySelector('[data-d6-funcion-texto]').textContent = funcion.nombre;
      fila.querySelector('[data-d6-sin-asignar]').hidden = Boolean(persona);
    } else {
      const select = fila.querySelector('[name="funcion"]');
      select.replaceChildren(new Option('Elige la función', ''), ...this.funciones.map((f) => new Option(f.nombre, f.id)));
      // Una función que ya no esta activa sigue visible mientras la persona la tenga asignada.
      if (funcion?.id && !this.funciones.some((f) => f.id === funcion.id)) select.append(new Option(funcion.nombre, funcion.id));
      select.value = funcion?.id ?? '';
      fila.querySelector('[data-d6-quitar] [data-objeto]').textContent = funcion?.nombre ? ` ${funcion.nombre}` : ' función';
      fila.querySelector('legend').textContent = funcion?.nombre ? `Función adicional: ${funcion.nombre}` : 'Función adicional';
    }
    const elegida = persona && this.asignaciones.find((a) => a.persona.id === persona.id && a.elegida_por_cliente);
    if (elegida) {
      fila.dataset.elegidoId = persona.id;
      fila.dataset.elegidoNombre = persona.nombre;
      fila.querySelector('legend').append(' ', this.etiquetaElegido());
    }
    this.llenarTecnicos(fila, seleccion, persona);
    return fila;
  }

  funcionDe(fila) {
    return fila.dataset.fija === undefined ? fila.querySelector('[name="funcion"]').value : fila.dataset.funcion;
  }

  // Candidatos con la funcion de la fila; con disponibilidad, en dos grupos (la persona ya guardada va siempre entre los libres).
  llenarTecnicos(fila, seleccion = '', persona = null) {
    const select = fila.querySelector('[name="tecnico"]');
    const funcion = this.funcionDe(fila);
    select.disabled = !funcion;
    const actual = seleccion || select.value;
    const candidatos = funcion ? this.tecnicos.filter((t) => t.funciones.some((f) => f.id === funcion)).sort(porNombre) : [];
    const guardadas = new Set(this.asignaciones.map((a) => a.persona.id));
    const opcion = (t) => new Option(t.nombre, t.id);
    const hayDisponibilidad = this.tecnicos.some((t) => typeof t.libre === 'boolean');
    const hijos = [new Option('Sin asignar', '')];
    if (hayDisponibilidad) {
      const libres = candidatos.filter((t) => t.libre !== false || guardadas.has(t.id));
      const ocupados = candidatos.filter((t) => !libres.includes(t));
      for (const [etiqueta, lista] of [['Libres en este horario', libres], ['Ocupados en este horario', ocupados]]) {
        if (!lista.length) continue;
        const grupo = document.createElement('optgroup');
        grupo.label = etiqueta;
        grupo.append(...lista.map(opcion));
        hijos.push(grupo);
      }
    } else hijos.push(...candidatos.map(opcion));
    // La persona de la fila sigue disponible aunque ya no tenga la funcion: el servidor decide al guardar (422).
    if (actual && !candidatos.some((t) => t.id === actual)) {
      const nombre = persona?.nombre ?? fila.dataset.nombrePersona ?? this.tecnicos.find((t) => t.id === actual)?.nombre ?? 'Persona';
      hijos.push(new Option(funcion ? `${nombre} (sin esta función)` : nombre, actual));
    }
    select.replaceChildren(...hijos);
    select.value = actual && [...select.options].some((o) => o.value === actual) ? actual : '';
  }

  anadirFila() {
    const fila = this.crearFila({ fija: false, funcion: null, persona: null });
    this.panel.querySelector('[data-d6-filas]').append(fila);
    fila.querySelector('[name="funcion"]').focus();
  }

  quitarFila(fila) {
    const nombre = fila.querySelector('[name="funcion"]')?.selectedOptions[0]?.textContent;
    fila.remove();
    this.panel.querySelector('[data-d6-anadir]').focus();
    this.isla.querySelector('[data-anuncio]').textContent = nombre && nombre !== 'Elige la función' ? `Fila de ${nombre} quitada` : 'Fila quitada';
    this.avisarFaltan();
  }

  // Lo elegido ahora: [{fila, funcion, persona}] (filas sin persona no viajan).
  leer() {
    return [...this.panel.querySelectorAll('[data-d6-fila]')].map((fila) => ({
      fila,
      fija: fila.dataset.fija !== undefined,
      funcion: this.funcionDe(fila),
      persona: fila.querySelector('[name="tecnico"]').value,
    }));
  }

  nombreFuncion(fila) {
    return fila.dataset.nombreFuncion ?? fila.querySelector('[name="funcion"]')?.selectedOptions[0]?.textContent ?? '';
  }

  // Validacion local: persona repetida, fila extra incompleta. Devuelve la lista de errores o [].
  validar(filas) {
    const errores = [];
    const vistos = new Map();
    for (const f of filas) {
      const selFuncion = f.fila.querySelector('[name="funcion"]');
      const selTecnico = f.fila.querySelector('[name="tecnico"]');
      [selFuncion, selTecnico].filter(Boolean).forEach(quitarError);
      if (!f.fija && !f.funcion) errores.push({ entrada: selFuncion, mensaje: 'Elige la función o quita la fila.', texto: 'Función de una fila añadida' });
      else if (!f.fija && !f.persona) errores.push({ entrada: selTecnico, mensaje: `Elige quién hace ${this.nombreFuncion(f.fila)} o quita la fila.`, texto: `Técnico de ${this.nombreFuncion(f.fila)}` });
      if (f.persona && f.funcion) {
        if (vistos.has(f.persona)) errores.push({ entrada: selTecnico, mensaje: `${selTecnico.selectedOptions[0].textContent} ya va como ${vistos.get(f.persona)}. Una persona va con una sola función.`, texto: `Técnico de ${this.nombreFuncion(f.fila)}` });
        else vistos.set(f.persona, this.nombreFuncion(f.fila));
      }
    }
    return errores;
  }

  // --- Guardar ---

  ocupar(si) {
    const boton = this.panel.querySelector('[data-d6-guardar]');
    this.ocupado = si;
    boton.disabled = si;
    this.panel.querySelectorAll('[data-d6-anadir], [data-d6-quitar]').forEach((b) => (b.disabled = si));
    if (si) {
      this.textoBoton = boton.textContent;
      boton.setAttribute('aria-busy', 'true');
      boton.textContent = 'Guardando…';
    } else {
      boton.removeAttribute('aria-busy');
      boton.textContent = this.textoBoton ?? 'Guardar técnicos';
    }
  }

  async guardar() {
    if (this.ocupado) return;
    this.avisos().replaceChildren();
    const filas = this.leer();
    const errores = this.validar(filas);
    if (errores.length) {
      errores.forEach(({ entrada, mensaje }) => ponerError(this.isla, entrada, mensaje));
      return enfocarAviso(this.aviso('error', `Revisa ${plural(errores.length, 'campo', 'campos')}`, '', { enlaces: errores.map((e) => ({ texto: e.texto, href: `#${e.entrada.id}` })) }));
    }
    const cuerpo = filas.filter((f) => f.persona).map((f) => ({ id_personal: f.persona, id_especialista: f.funcion }));
    if (this.huella(cuerpo.map((c) => [c.id_personal, c.id_especialista])) === this.original) return this.aviso('informacion', 'No hay cambios que guardar.');
    this.ocupar(true);
    await this.enviar(cuerpo, filas, false);
  }

  async enviar(cuerpo, filas, confirmar, cifras = []) {
    try {
      const resultado = await guardarAsignaciones(this.r.id, cuerpo, confirmar);
      this.ocupar(false);
      if (!Array.isArray(resultado)) throw new Error('respuesta_inesperada');
      this.asignaciones = resultado;
      this.pintar();
      if (!cifras.length) this.aviso('exito', 'Técnicos guardados', 'Avisamos por correo a quienes entran, cambian o salen.');
      else {
        const suma = (k) => cifras.reduce((t, c) => t + Math.round(Number(c[k] ?? 0) * 100), 0) / 100;
        const partes = [['Se rebaja del saldo pendiente', suma('rebaja_saldo')], ['Recibe como crédito', suma('credito')]].filter(([, n]) => n > 0).map(([t, n]) => `${t}: ${soles(n)}.`);
        this.aviso('exito', 'Técnicos guardados', `${partes.length ? `${partes.join(' ')} ` : 'Su precio no cambia. '}Avisamos al cliente por correo.`);
      }
      this.actualizarContador();
    } catch (error) {
      this.ocupar(false);
      if (confirmar) this.cerrarConfirmacion();
      if (error.estado === 428 && error.codigo === 'confirmacion_requerida') return this.pedirConfirmacion(error.detalles?.reemplazos, cuerpo, filas);
      await this.falloGuardar(error, filas);
    }
  }

  cerrarConfirmacion(enfocar = false) {
    this.panel.querySelector('[data-d6-confirmacion]').hidden = true;
    this.panel.querySelector('[data-d6-confirmacion]').replaceChildren();
    this.panel.querySelector('[data-d6-pie]').hidden = false;
    if (enfocar) this.panel.querySelector('[data-d6-guardar]').focus();
  }

  // 428 confirmacion_requerida: los importes los da el servidor; el navegador no calcula el credito.
  pedirConfirmacion(reemplazos, cuerpo, filas) {
    const lista = Array.isArray(reemplazos) ? reemplazos : [];
    const caja = this.panel.querySelector('[data-d6-confirmacion]');
    const nodo = this.isla.querySelector('template[data-d6-confirmar]').content.cloneNode(true);
    const nombre = (id) => this.asignaciones.find((a) => a.persona.id === id)?.persona.nombre ?? this.tecnicos.find((t) => t.id === id)?.nombre ?? 'Sin asignar';
    nodo.querySelector('[data-d6-reemplazos]').replaceChildren(...lista.map((r) => {
      const dl = this.isla.querySelector('template[data-d6-reemplazo]').content.cloneNode(true);
      dl.querySelector('[data-r-funcion]').textContent = this.asignaciones.find((a) => a.persona.id === r.id_personal_anterior)?.funcion.nombre ?? '—';
      dl.querySelector('[data-r-elegido]').textContent = nombre(r.id_personal_anterior);
      dl.querySelector('[data-r-nuevo]').textContent = r.id_personal_nuevo ? nombre(r.id_personal_nuevo) : 'Sin asignar';
      const cifras = [['rebaja', r.rebaja_saldo], ['credito', r.credito]].filter(([, n]) => Number(n) > 0);
      for (const [k, n] of cifras) {
        dl.querySelector(`[data-r-fila-${k}]`).hidden = false;
        dl.querySelector(`[data-r-${k}]`).textContent = soles(n);
      }
      dl.querySelector('[data-r-fila-igual]').hidden = cifras.length > 0;
      return dl;
    }));
    nodo.querySelector('[data-d6-consecuencias]').textContent = 'Al confirmar: avisamos por correo al cliente del cambio y a cada técnico que entra o sale. El total de la reserva no sube. La rebaja y el crédito no se deshacen quitando el reemplazo.';
    caja.replaceChildren(nodo);
    caja.hidden = false;
    this.panel.querySelector('[data-d6-pie]').hidden = true;
    const titulo = caja.querySelector('#d6-confirmar-titulo');
    titulo.focus();
    caja.querySelector('[data-d6-volver]').addEventListener('click', () => this.cerrarConfirmacion(true));
    const confirmar = caja.querySelector('[data-d6-confirmar-reemplazo]');
    confirmar.addEventListener('click', async () => {
      confirmar.disabled = true;
      confirmar.setAttribute('aria-busy', 'true');
      confirmar.textContent = 'Guardando…';
      caja.querySelector('[data-d6-volver]').disabled = true;
      this.ocupado = true;
      this.panel.querySelectorAll('[data-d6-anadir], [data-d6-quitar]').forEach((b) => (b.disabled = true));
      await this.enviar(cuerpo, filas, true, lista);
    });
  }

  // El contador de AGENDA se corrige con el evento (nunca un error por esta llamada).
  async actualizarContador() {
    try {
      const lista = await asignacionesPendientes();
      if (Array.isArray(lista)) this.isla.dispatchEvent(new CustomEvent('bugalu:asignaciones-pendientes', { detail: lista.length, bubbles: true }));
    } catch {}
  }

  async falloGuardar(error, filas) {
    const { estado, codigo } = error;
    if (estado === 401) {
      return enfocarAviso(this.aviso('aviso', 'Tu sesión no es válida', 'Inicia sesión para continuar.', { enlace: { texto: 'Ir al acceso interno', href: `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}` } }));
    }
    if (estado === 403) {
      this.lectura = true;
      this.pintar();
      return enfocarAviso(this.aviso('error', 'Solo el Administrador asigna técnicos.'));
    }
    if (estado === 404) return this.isla.sustituir('no-encontrada');
    if (estado === 409 && codigo === 'reserva_no_confirmada') {
      await this.isla.cargar();
      const actual = this.isla.reserva?.estado;
      return enfocarAviso(mostrarAviso(this.isla, 'informacion', `Esta reserva ya no está confirmada${actual ? ` (está ${ESTADOS[actual] ?? actual})` : ''}`, 'Sus técnicos no se pueden cambiar.'));
    }
    if (estado === 409 && codigo === 'funcion_con_linea') return this.funcionConLinea(error, filas);
    if (estado === 409 && codigo === 'personal_ocupado') return this.choques(error.detalles?.choques, filas);
    if (estado === 422 && codigo === 'funcion_no_admitida') return this.funcionNoAdmitida(error, filas);
    if (estado === 422 && codigo === 'datos_invalidos') return enfocarAviso(this.aviso('error', 'Revisa las filas', 'Falta la función o la persona en alguna.'));
    const [titulo, texto] = mensajeError(error);
    enfocarAviso(this.aviso('error', titulo, texto));
  }

  // 409 personal_ocupado: bajo el selector de cada persona; nada se guardo.
  choques(choques, filas) {
    const lista = (Array.isArray(choques) ? choques : []).filter((c) => c && c.inicio && c.fin);
    const personas = new Set();
    const de = (c) => `el ${diaMes(fechaDe(c.inicio))}, ${horaDe(c.inicio)}–${horaDe(c.fin)} (${c.tipo === 'asesoria' ? 'una asesoría' : `otra sesión${c.folio ? ` ${c.folio}` : ''}`})`;
    for (const c of lista) {
      const fila = filas.find((f) => f.persona && f.persona === c.id_personal);
      if (!fila) continue;
      const select = fila.fila.querySelector('[name="tecnico"]');
      const nombre = select.selectedOptions[0]?.textContent.replace(/ \(sin esta función\)$/, '') ?? c.persona ?? 'Esta persona';
      ponerError(this.isla, select, `${nombre} está ocupado ${de(c)}. Elige a otra persona.`);
      personas.add(c.id_personal);
    }
    const n = personas.size || new Set(lista.map((c) => c.id_personal ?? c.persona ?? c.folio)).size || 1;
    enfocarAviso(this.aviso('error', `No se guardó ningún cambio: ${n === 1 ? '1 persona tiene otra sesión' : `${n} personas tienen otra sesión`} a esa hora.`));
  }

  // 409 funcion_con_linea: esa persona tiene un adicional cobrado; el mensaje va bajo su selector y se enfoca.
  funcionConLinea(error, filas) {
    const id = error.detalles?.id_personal;
    const afectada = filas.find((f) => f.persona && f.persona === id);
    const select = afectada?.fila.querySelector('[name="tecnico"]');
    if (!select) return enfocarAviso(this.aviso('error', 'Una persona tiene un adicional cobrado', 'Quítala y vuelve a añadirla para cambiar su función.'));
    const nombre = (select.selectedOptions[0]?.textContent || 'la persona').replace(/ \(sin esta función\)$/, '');
    ponerError(this.isla, select, `Quita a ${nombre} y vuelve a añadirlo para cambiar su función: tiene un adicional cobrado.`);
    select.focus();
  }

  // 422 funcion_no_admitida: la lista de candidatos se recarga y el error cae bajo el selector de la persona.
  async funcionNoAdmitida(error, filas) {
    const d = error.detalles ?? {};
    const eleccion = filas.map((f) => ({ fila: f.fila, persona: f.persona }));
    try {
      this.tecnicos = await listarTecnicos({ inicio: this.r.inicio, fin: this.r.fin });
    } catch {}
    for (const { fila, persona } of eleccion) this.llenarTecnicos(fila, persona);
    const afectada = filas.find((f) => f.persona && f.persona === (d.id_personal ?? d.persona?.id)) ?? null;
    const select = afectada?.fila.querySelector('[name="tecnico"]');
    if (!select) return enfocarAviso(this.aviso('error', 'Alguien ya no tiene la función elegida', 'Elige a otra persona o dale la función en Técnicos.', { enlace: { texto: 'Ir a técnicos', href: '/app/usuarios/tecnicos' } }));
    const nombre = select.selectedOptions[0]?.textContent.replace(/ \(sin esta función\)$/, '') ?? 'La persona';
    const funcion = this.nombreFuncion(afectada.fila);
    const enlace = Object.assign(document.createElement('a'), { href: '/app/usuarios/tecnicos', textContent: 'Ir a técnicos' });
    ponerError(this.isla, select, [`${nombre} ya no tiene la función ${funcion}. Elige a otra persona o dale la función en Técnicos. `, enlace]);
    select.focus();
  }
}
