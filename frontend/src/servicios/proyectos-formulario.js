// Vistas "nuevo", "proponer" y "editar" de <bugalu-proyectos> (spec RF-08-editar): alta del Administrador, propuesta del cliente y edicion en tres partes
// (datos, fases, temas; una por endpoint). Los campos y las filas se clonan de los <template> de Proyectos.astro.
import { obtenerPerfil } from './api.js';
import { listarUsuarios } from './administracion.js';
import { hacerUnico } from './isla-gestion.js';
import { ponerError, quitarError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import { hoyLima } from './formatos.js';
import {
  obtenerProyecto, crearProyecto, actualizarProyecto, guardarFases, guardarTemas, nombreCliente, dia, fechaTexto, duracionTexto, leerDuracion, faseConAvance, temaConAvance,
} from './proyectos.js';

const PLANTILLA = ['Preproducción', 'Grabación', 'Edición', 'Mezcla', 'Máster', 'Entregado'];
const MAXIMO = { fase: 12, tema: 50 };
const NOMBRE_MAX = { fase: 60, tema: 120 };
const ERROR_FECHA = 'Elige una fecha de hoy en adelante.';
const ERROR_INGENIERO = 'Esa persona ya no puede ser ingeniero: elige a alguien del personal o un administrador, o deja el proyecto sin asignar.';
const minuscula = (t) => t.trim().toLocaleLowerCase('es');
const PARTES = { datos: 'Datos', fases: 'Fases', temas: 'Temas' };
const BOTONES = { nuevo: ['Crear proyecto', 'Creando…'], proponer: ['Enviar propuesta', 'Enviando…'], datos: ['Guardar datos', 'Guardando…'], fases: ['Guardar fases', 'Guardando…'], temas: ['Guardar temas', 'Guardando…'] };

const entradaFila = (fila, f) => fila.querySelector(`[data-f="${f}"]`);
const lista = (promesa) => promesa.then((valor) => ({ valor }), (error) => ({ error }));

export const metodosFormulario = {
  nuevo() { return this.preparar('nuevo'); },
  proponer() { return this.preparar('proponer'); },
  editar() { return this.preparar('editar'); },

  // Carga lo que el formulario necesita (perfil, proyecto, listas), comprueba el permiso y lo arma.
  async preparar(modo) {
    const id = new URLSearchParams(location.search).get('id') ?? '';
    const parte = modo === 'editar' ? new URLSearchParams(location.search).get('parte') : '';
    if (modo === 'editar' && (!/^[\w-]{1,64}$/.test(id) || !PARTES[parte])) throw Object.assign(new Error('sin proyecto'), { estado: 404 });
    this.modo = modo === 'editar' ? parte : modo; // nuevo | proponer | datos | fases | temas
    this.id = id;
    this.removidas = [];
    this.contador = 0;
    const [perfil, p] = await Promise.all([obtenerPerfil(), modo === 'editar' ? obtenerProyecto(id) : null]);
    this.rol = perfil.rol;
    this.p = p;
    this.permiso(modo, parte);
    const admin = this.rol === 'administrador';
    // Listas: clientes (alta) y personal (alta y datos del Administrador). Si no cargan, el formulario sigue con su aviso.
    const [clientes, personal, administradores] = await Promise.all([
      modo === 'nuevo' ? lista(listarUsuarios('cliente')) : null,
      admin && (modo === 'nuevo' || parte === 'datos') ? lista(listarUsuarios('personal')) : null,
      admin && (modo === 'nuevo' || parte === 'datos') ? lista(listarUsuarios('administrador')) : null,
    ]);
    for (const r of [clientes, personal, administradores]) if (r?.error && (r.error.estado === 401 || r.error.estado === 403)) throw r.error;
    this.listas = {
      clientes: clientes && (clientes.error ? null : clientes.valor),
      ingenieros: personal && (personal.error || administradores.error ? null : [...personal.valor, ...administradores.valor]),
    };
    this.mostrar('datos');
    this.armar();
    return null;
  },

  // Permisos por vista: nuevo y fases, Administrador; proponer, cliente; datos y temas, tambien el cliente con su propuesta.
  permiso(modo, parte) {
    const negar = (texto) => {
      this.textosEstado['sin-permiso'] = ['No tienes permiso', texto];
      throw Object.assign(new Error('sin permiso'), { estado: 403 });
    };
    const rol = this.rol;
    if (modo === 'nuevo' && rol !== 'administrador') negar('Solo el Administrador abre proyectos.');
    if (modo === 'proponer' && rol !== 'cliente') negar('Solo los clientes proponen proyectos desde aquí.');
    if (modo !== 'editar') return;
    if (rol === 'personal' || (rol !== 'administrador' && rol !== 'cliente')) negar('Solo el Administrador edita los datos, las fases y los temas.');
    if (rol === 'cliente' && (parte === 'fases' || this.p.estado !== 'propuesto')) negar('Esta propuesta ya no se puede editar.');
    if (this.p.estado === 'rechazado') negar('Este proyecto está rechazado y no se puede editar.');
    if (parte === 'fases' && !this.p.fases.length) negar('Las fases se definen cuando el estudio acepte el proyecto.');
  },

  // --- Armado ---

  armar() {
    const { modo, p } = this;
    const formulario = this.querySelector('[data-formulario="proyecto"]');
    const bloque = (n) => formulario.querySelector(`[data-bloque="${n}"]`);
    const cliente = this.rol === 'cliente';
    const conDatos = ['nuevo', 'proponer', 'datos'].includes(modo);
    const conFases = modo === 'nuevo' || modo === 'fases';
    const conTemas = modo !== 'datos' && modo !== 'fases';
    const conTemasEdicion = modo === 'temas';
    if (!conDatos) formulario.querySelector('[data-panel-e="1"]').remove();
    if (!conFases) formulario.querySelector('[data-panel-e="2"]').remove();
    if (!conTemas && !conTemasEdicion) formulario.querySelector('[data-panel-e="3"]').remove();

    // Cabecera de la pantalla
    if (modo === 'datos' || modo === 'fases' || modo === 'temas') {
      document.querySelector('h1').textContent = `EDITAR ${PARTES[modo].toUpperCase()}`;
      this.encabezado(cliente ? p.nombre : `${p.nombre} · ${nombreCliente(p.cliente)}`);
      const pasos = document.querySelectorAll('.encabezado-ruta li');
      const folio = pasos[2]?.querySelector('a');
      if (folio) Object.assign(folio, { textContent: p.folio, href: this.urlDetalle() });
      const actual = pasos[3]?.querySelector('[aria-current="page"]');
      if (actual) actual.textContent = PARTES[modo];
      document.querySelector('.encabezado-indice').textContent = cliente ? '[P6] PRODUCCIÓN / MIS PROYECTOS' : '[A19] PRODUCCIÓN / PROYECTOS';
    }

    if (conDatos) {
      const e1 = formulario.querySelector('[data-panel-e="1"] .panel-titulo');
      e1.lastChild.textContent = ` ${modo === 'nuevo' ? 'Cliente y datos' : modo === 'proponer' ? 'Tu proyecto' : 'Datos'}`;
      if (modo !== 'nuevo') bloque('cliente').remove();
      if (cliente) bloque('ingeniero').remove();
      if (!(cliente || modo === 'datos')) bloque('nota').remove();
      if (modo === 'nuevo' && bloque('nota')) bloque('nota').remove();
      if (cliente) bloque('entrega').querySelector('label').childNodes[0].textContent = 'Fecha de entrega deseada';
      bloque('entrega').querySelector('input').min = hoyLima();
      this.llenarListas(formulario);
      if (modo === 'datos') this.prellenar(formulario);
    }
    if (conFases) {
      const ayuda = formulario.querySelector('[data-ayuda-fases]');
      if (modo === 'fases') ayuda.textContent = 'El orden de la lista es el orden de trabajo.';
      const lista = modo === 'fases' ? [...p.fases].sort((a, b) => a.orden - b.orden) : PLANTILLA.map((nombre) => ({ nombre }));
      for (const f of lista) this.agregar('fase', { id: f.id, nombre: f.nombre, limite: f.fecha_limite ? dia(f.fecha_limite) : '', avance: f.id ? faseConAvance(p, f.id) : false });
    }
    if (conTemas) {
      const temas = modo === 'temas' ? p.temas : [{}];
      for (const t of temas) this.agregar('tema', { id: t.id, nombre: t.nombre ?? '', duracion: t.duracion ? duracionTexto(t.duracion) : '', avance: t.id ? temaConAvance(t) : false });
    }
    this.sincronizarLimites();

    const [texto] = BOTONES[modo];
    const boton = formulario.querySelector('[data-envio]');
    boton.textContent = texto;
    formulario.querySelector('[data-cancelar]').href = modo === 'nuevo' || modo === 'proponer' ? '/app/proyectos/' : this.urlDetalle();
  },

  urlDetalle() {
    return `/app/proyectos/detalle?id=${encodeURIComponent(this.id)}`;
  },

  avisoLista(contenedor, titulo, conBoton) {
    const nodo = document.createElement('div');
    mostrarAviso(this, 'error', titulo, '', { boton: conBoton ? { texto: 'Reintentar', atributo: 'data-reintentar' } : undefined, destino: nodo });
    nodo.firstElementChild.removeAttribute('role');
    contenedor.append(nodo.firstElementChild);
  },

  llenarListas(formulario) {
    const { clientes, ingenieros } = this.listas;
    const avisos = formulario.querySelector('[data-avisos-listas]');
    const selCliente = formulario.querySelector('[name="cliente"]');
    const selIngeniero = formulario.querySelector('[name="ingeniero"]');
    const crear = formulario.querySelector('[data-envio]');
    if (selCliente) {
      if (!clientes) {
        this.avisoLista(avisos, 'No pudimos cargar los clientes.', true);
        selCliente.disabled = true;
        crear.setAttribute('aria-disabled', 'true');
      } else if (!clientes.length) {
        selCliente.disabled = true;
        crear.setAttribute('aria-disabled', 'true');
        mostrarAviso(this, 'informacion', 'Aún no hay clientes registrados. El cliente necesita una cuenta para tener proyectos.', '', { destino: avisos });
        avisos.firstElementChild.removeAttribute('role');
      } else selCliente.append(...clientes.map((c) => new Option(nombreCliente(c), c.id)));
    }
    if (selIngeniero) {
      if (!ingenieros) {
        this.avisoLista(avisos, 'No pudimos cargar el personal.', !selCliente || clientes);
        selIngeniero.disabled = true;
      } else selIngeniero.append(...ingenieros.map((i) => new Option(i.nombre, i.id)));
    }
  },

  prellenar(formulario) {
    const { p } = this;
    const poner = (nombre, valor) => {
      const entrada = formulario.querySelector(`[name="${nombre}"]`);
      if (entrada) entrada.value = valor ?? '';
    };
    poner('nombre', p.nombre);
    poner('genero', p.genero);
    poner('fecha_entrega', p.fecha_entrega ? dia(p.fecha_entrega) : '');
    poner('ingeniero', p.ingeniero?.id ?? '');
    poner('nota', p.nota);
    this.original = { nombre: p.nombre, genero: p.genero, fecha_entrega: p.fecha_entrega ? dia(p.fecha_entrega) : '', ingeniero: p.ingeniero?.id ?? '', nota: p.nota ?? '' };
  },

  // --- Filas repetibles (fases y temas) ---

  filas(tipo) {
    return [...this.querySelectorAll(`[data-fila="${tipo}"]`)];
  },

  agregar(tipo, { id, nombre = '', limite = '', duracion = '', avance = false }) {
    const fila = this.pieza(`fila-${tipo}`);
    hacerUnico(fila, `${tipo}${this.contador += 1}`);
    fila.dataset.fila = tipo;
    if (id) fila.dataset.id = id;
    if (avance) fila.dataset.avance = '';
    entradaFila(fila, 'nombre').value = nombre;
    entradaFila(fila, 'nombre').dataset.original = nombre;
    if (tipo === 'fase') {
      const f = entradaFila(fila, 'limite');
      f.value = limite;
      f.dataset.original = limite;
      f.min = hoyLima();
    } else {
      const d = entradaFila(fila, 'duracion');
      d.value = duracion;
      d.dataset.original = duracion;
    }
    this.querySelector(`[data-filas="${tipo}"]`).append(fila);
    this.numerar(tipo);
    return fila;
  },

  // Numera, nombra y deja los botones de cada fila en su estado: limites de Subir/Bajar, Quitar (con avance o unica) y el tope de filas.
  numerar(tipo) {
    const filas = this.filas(tipo);
    const una = filas.length === 1;
    filas.forEach((fila, i) => {
      const nombre = entradaFila(fila, 'nombre').value.trim();
      const etiqueta = nombre || 'sin nombre';
      fila.setAttribute('aria-label', `${tipo === 'fase' ? 'Fase' : 'Tema'} ${i + 1}: ${nombre || 'sin nombre'}`);
      const numero = fila.querySelector('[data-numero]');
      if (numero) numero.textContent = String(i + 1).padStart(2, '0');
      const texto = (selector, verbo) => {
        const boton = fila.querySelector(selector);
        if (boton) boton.querySelector('.visualmente-oculto').textContent = `${verbo} ${etiqueta}`;
        return boton;
      };
      const subir = texto('[data-subir]', 'Subir');
      const bajar = texto('[data-bajar]', 'Bajar');
      subir?.setAttribute('aria-disabled', String(i === 0));
      bajar?.setAttribute('aria-disabled', String(i === filas.length - 1));
      const quitar = texto('[data-quitar]', 'Quitar');
      const ayuda = fila.querySelector('[data-ayuda-fila]');
      const conAvance = fila.hasAttribute('data-avance');
      quitar.hidden = una;
      quitar.setAttribute('aria-disabled', String(conAvance));
      ayuda.hidden = !(una || conAvance);
      ayuda.textContent = conAvance ? `Tiene avance: no se puede quitar. Puedes renombrar${tipo === 'fase' ? 'la' : 'lo'} o mover${tipo === 'fase' ? 'la' : 'lo'}.` : una ? `Al menos ${tipo === 'fase' ? 'una fase' : 'un tema'}.` : '';
    });
    const tope = filas.length >= MAXIMO[tipo];
    const anadir = this.querySelector(`[data-anadir="${tipo}"]`);
    const maximo = this.querySelector(`[data-maximo="${tipo}"]`);
    if (anadir) anadir.hidden = tope;
    if (maximo) {
      maximo.hidden = !tope;
      maximo.textContent = `Máximo ${MAXIMO[tipo]} ${tipo === 'fase' ? 'fases' : 'temas'}.`;
    }
  },

  mover(boton, sentido) {
    if (boton.getAttribute('aria-disabled') === 'true') return;
    const fila = boton.closest('[data-fila]');
    const tipo = fila.dataset.fila;
    const destino = sentido < 0 ? fila.previousElementSibling : fila.nextElementSibling;
    if (!destino) return;
    if (sentido < 0) destino.before(fila);
    else destino.after(fila);
    this.numerar(tipo);
    boton.focus(); // el foco sigue en el mismo boton de esa fila
    const filas = this.filas(tipo);
    this.querySelector('[data-anuncio]').textContent = `${entradaFila(fila, 'nombre').value.trim() || 'La fase'} pasó a la posición ${filas.indexOf(fila) + 1} de ${filas.length}.`;
  },

  quitar(boton) {
    if (boton.getAttribute('aria-disabled') === 'true') return;
    const fila = boton.closest('[data-fila]');
    const tipo = fila.dataset.fila;
    const filas = this.filas(tipo);
    if (filas.length === 1) return;
    if (fila.dataset.id) this.removidas.push({ fila, posicion: filas.indexOf(fila) });
    fila.remove();
    this.numerar(tipo);
    this.querySelector(`[data-anadir="${tipo}"]`).focus();
  },

  anadir(boton) {
    const tipo = boton.dataset.anadir;
    if (this.filas(tipo).length >= MAXIMO[tipo]) return;
    const fila = this.agregar(tipo, {});
    this.sincronizarLimites();
    entradaFila(fila, 'nombre').focus();
  },

  // La fecha limite de cada fase no puede pasar de la entrega.
  sincronizarLimites() {
    const entrega = this.querySelector('[name="fecha_entrega"]');
    const tope = entrega?.value || (this.modo === 'fases' && this.p.fecha_entrega ? dia(this.p.fecha_entrega) : '');
    for (const f of this.querySelectorAll('[data-f="limite"]')) {
      if (tope) f.max = tope;
      else f.removeAttribute('max');
    }
  },

  // --- Validacion local ---

  limpiarErrores() {
    this.querySelectorAll('[aria-invalid="true"]').forEach((e) => quitarError(e));
    limpiarAvisos(this);
  },

  // Devuelve {errores, cuerpo} (cuerpo solo si no hay errores).
  leer(formulario) {
    const { modo } = this;
    const hoy = hoyLima();
    const errores = [];
    const valor = (nombre) => formulario.querySelector(`[name="${nombre}"]`)?.value ?? '';
    const campo = (nombre) => formulario.querySelector(`[name="${nombre}"]`);
    const error = (entrada, mensaje, texto) => errores.push({ entrada, mensaje, texto });
    const datos = {};
    const conDatos = ['nuevo', 'proponer', 'datos'].includes(modo);
    if (conDatos) {
      if (modo === 'nuevo' && !valor('cliente')) error(campo('cliente'), 'Elige el cliente del proyecto.', 'Cliente');
      for (const [nombre, texto, maximo, vacio, largo] of [
        ['nombre', 'Nombre del proyecto', 120, 'Escribe el nombre del proyecto.', 'El nombre admite hasta 120 caracteres.'],
        ['genero', 'Género', 60, 'Escribe el género, por ejemplo «Salsa» o «Rock alternativo».', 'El género admite hasta 60 caracteres.'],
      ]) {
        const v = valor(nombre).trim();
        if (!v) error(campo(nombre), vacio, texto);
        else if (v.length > maximo) error(campo(nombre), largo, texto);
        datos[nombre] = v;
      }
      const entrega = valor('fecha_entrega');
      if (entrega && entrega < hoy && !(this.original && entrega === this.original.fecha_entrega)) error(campo('fecha_entrega'), ERROR_FECHA, this.etiqueta(campo('fecha_entrega')));
      datos.fecha_entrega = entrega;
      const nota = campo('nota');
      if (nota) {
        if (nota.value.length > 1000) error(nota, 'La nota admite hasta 1000 caracteres.', 'Nota');
        datos.nota = nota.value.trim();
      }
      if (campo('ingeniero')) datos.ingeniero = valor('ingeniero');
      if (modo === 'nuevo') datos.cliente = valor('cliente');
    }
    const fases = this.leerFilas('fase', errores, hoy);
    const temas = this.leerFilas('tema', errores, hoy);
    return { errores, datos, fases, temas };
  },

  leerFilas(tipo, errores, hoy) {
    const filas = this.filas(tipo);
    const vistos = new Set();
    return filas.map((fila, i) => {
      const rotulo = `${tipo === 'fase' ? 'Fase' : 'Tema'} ${i + 1}`;
      const entrada = entradaFila(fila, 'nombre');
      const nombre = entrada.value.trim();
      if (!nombre) errores.push({ entrada, mensaje: `Escribe el nombre ${tipo === 'fase' ? 'de la fase' : 'del tema'}.`, texto: `${rotulo}: Nombre` });
      else if (nombre.length > NOMBRE_MAX[tipo]) errores.push({ entrada, mensaje: `El nombre admite hasta ${NOMBRE_MAX[tipo]} caracteres.`, texto: `${rotulo}: Nombre` });
      else if (vistos.has(minuscula(nombre))) errores.push({ entrada, mensaje: `Ya hay ${tipo === 'fase' ? 'una fase' : 'un tema'} llamad${tipo === 'fase' ? 'a' : 'o'} «${nombre}». Usa otro nombre.`, texto: `${rotulo}: Nombre` });
      vistos.add(minuscula(nombre));
      const salida = { id: fila.dataset.id, nombre };
      if (tipo === 'fase') {
        const limite = entradaFila(fila, 'limite');
        if (limite.value && limite.value < hoy && limite.value !== limite.dataset.original) errores.push({ entrada: limite, mensaje: ERROR_FECHA, texto: `${rotulo}: Fecha límite` });
        salida.limite = limite.value;
      } else {
        const entradaDuracion = entradaFila(fila, 'duracion');
        const d = leerDuracion(entradaDuracion.value);
        if (d.error) errores.push({ entrada: entradaDuracion, mensaje: d.error === 'formato' ? 'Escribe la duración en minutos y segundos, por ejemplo 3:45.' : 'La duración va de 0:01 a 60:00.', texto: `${rotulo}: Duración` });
        salida.duracion = d.segundos;
      }
      return salida;
    });
  },

  // Cuerpo de la peticion segun la vista; `null` si en la edicion nada cambio.
  cuerpo({ datos, fases, temas }) {
    const { modo } = this;
    const sinVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
    const filaFase = (f) => sinVacios({ id: f.id, nombre: f.nombre, fecha_limite: f.limite || (modo === 'fases' ? null : undefined) });
    const filaTema = (t) => sinVacios({ id: t.id, nombre: t.nombre, duracion: t.duracion ?? (modo === 'temas' ? null : undefined) });
    if (modo === 'fases') return { fases: fases.map(filaFase) };
    if (modo === 'temas') return { temas: temas.map(filaTema) };
    if (modo === 'datos') {
      const o = this.original;
      const c = {};
      if (datos.nombre !== o.nombre) c.nombre = datos.nombre;
      if (datos.genero !== o.genero) c.genero = datos.genero;
      if (datos.fecha_entrega !== o.fecha_entrega) c.fecha_entrega = datos.fecha_entrega || null;
      if (datos.ingeniero !== undefined && datos.ingeniero !== o.ingeniero) c.id_ingeniero = datos.ingeniero || null;
      if (datos.nota !== undefined && datos.nota !== o.nota.trim()) c.nota = datos.nota || null;
      return Object.keys(c).length ? c : null;
    }
    const c = sinVacios({ nombre: datos.nombre, genero: datos.genero, fecha_entrega: datos.fecha_entrega, nota: datos.nota });
    c.temas = temas.map(filaTema);
    if (modo === 'nuevo') {
      c.id_cliente = datos.cliente;
      if (datos.ingeniero) c.id_ingeniero = datos.ingeniero;
      // La plantilla es la de la API: si sigue intacta, no se envia.
      const intacta = fases.length === PLANTILLA.length && fases.every((f, i) => f.nombre === PLANTILLA[i] && !f.limite);
      if (!intacta) c.fases = fases.map(filaFase);
    }
    return c;
  },

  // --- Envio ---

  enviarFormulario(formulario) {
    const boton = formulario.querySelector('[data-envio]');
    if (boton.getAttribute('aria-disabled') === 'true') return;
    this.limpiarErrores();
    const leido = this.leer(formulario);
    if (!this.validar(leido.errores)) return;
    const cuerpo = this.cuerpo(leido);
    if (!cuerpo) return enfocarAviso(mostrarAviso(this, 'informacion', 'No hay cambios que guardar.'));
    const { modo } = this;
    const llamada = { nuevo: () => crearProyecto(cuerpo), proponer: () => crearProyecto(cuerpo), datos: () => actualizarProyecto(this.id, cuerpo), fases: () => guardarFases(this.id, cuerpo.fases), temas: () => guardarTemas(this.id, cuerpo.temas) }[modo];
    const cancelar = formulario.querySelector('[data-cancelar]');
    cancelar.setAttribute('aria-disabled', 'true');
    this.accionar(boton, BOTONES[modo][1], llamada, (r) => {
      const aviso = { nuevo: 'proyecto-creado', proponer: 'proyecto-propuesto', datos: 'datos-guardados', fases: 'fases-guardadas', temas: 'temas-guardados' }[modo];
      this.bloquear(true);
      location.assign(`/app/proyectos/detalle?id=${encodeURIComponent(r?.id ?? this.id)}&aviso=${aviso}`);
    }, async (e) => (await this.errorFormulario(e, formulario, leido)) || (this.falloFormulario(e), true)).finally(() => cancelar.removeAttribute('aria-disabled'));
  },

  // Errores del contrato por campo; el resto, "Tu proyecto no se guardó" con lo escrito conservado.
  async errorFormulario(e, formulario, leido) {
    const campo = (nombre) => formulario.querySelector(`[name="${nombre}"]`);
    const fila = (tipo, i) => this.filas(tipo)[i];
    const detalle = e.detalles ?? {};
    const bajo = (entrada, mensaje, texto) => entrada && this.validar([{ entrada, mensaje, texto }]);
    if (e.estado === 404 && this.modo === 'nuevo') {
      await this.recargarListas(formulario);
      bajo(campo('cliente'), 'No encontramos a ese cliente. Elige otro de la lista.', 'Cliente');
      return true;
    }
    if (e.estado === 409 && e.codigo === 'estado_no_valido' && this.rol === 'cliente') return this.soloLectura(formulario);
    if (e.estado === 409 && (e.codigo === 'fase_con_avance' || e.codigo === 'tema_con_avance')) return this.devolverFila(e.codigo === 'fase_con_avance' ? 'fase' : 'tema');
    if (e.estado === 422) {
      if (e.codigo === 'ingeniero_no_valido') {
        await this.recargarListas(formulario);
        bajo(campo('ingeniero'), ERROR_INGENIERO, 'Ingeniero');
        return true;
      }
      if (e.codigo === 'fecha_invalida' || e.codigo === 'fecha_fuera_de_entrega') {
        const fuera = e.codigo === 'fecha_fuera_de_entrega';
        if (detalle.campo === 'fases' && detalle.indice !== undefined) {
          const entrada = fila('fase', detalle.indice) && entradaFila(fila('fase', detalle.indice), 'limite');
          const entrega = campo('fecha_entrega')?.value || this.p?.fecha_entrega;
          const mensaje = fuera ? `La fecha límite no puede ser posterior a la entrega (${entrega ? fechaTexto(entrega) : 'la fecha de entrega'}).` : ERROR_FECHA;
          if (entrada) return bajo(entrada, mensaje, `Fase ${detalle.indice + 1}: Fecha límite`) || true;
        }
        const entrada = campo('fecha_entrega');
        if (entrada) return bajo(entrada, fuera ? 'Hay fases con fecha límite posterior a esta entrega. Cambia primero esas fechas o elige una entrega más tardía.' : ERROR_FECHA, this.etiqueta(entrada)) || true;
      }
      return this.resumen422(detalle, formulario);
    }
    return false;
  },

  // 422 sin codigo propio: resumen con enlace al campo (y a su fila) o el aviso generico.
  resumen422({ campo, indice }, formulario) {
    const tipo = campo === 'fases' ? 'fase' : campo === 'temas' ? 'tema' : null;
    const entrada = tipo && indice !== undefined ? this.filas(tipo)[indice] && entradaFila(this.filas(tipo)[indice], 'nombre') : formulario.querySelector(`[name="${{ id_ingeniero: 'ingeniero', id_cliente: 'cliente', fecha_entrega: 'fecha_entrega' }[campo] ?? campo}"]`);
    if (!entrada) {
      enfocarAviso(mostrarAviso(this, 'error', 'Algo en el proyecto no es válido. Revisa los datos.'));
      return true;
    }
    const texto = tipo ? `${tipo === 'fase' ? 'Fase' : 'Tema'} ${indice + 1}: Nombre` : this.etiqueta(entrada);
    entrada.setAttribute('aria-invalid', 'true');
    enfocarAviso(mostrarAviso(this, 'error', 'Revisa los datos marcados.', '', { enlaces: [{ texto, href: `#${entrada.id}` }] }));
    return true;
  },

  async recargarListas(formulario) {
    const admin = this.rol === 'administrador';
    const [clientes, personal, administradores] = await Promise.all([
      this.modo === 'nuevo' ? lista(listarUsuarios('cliente')) : null,
      admin ? lista(listarUsuarios('personal')) : null,
      admin ? lista(listarUsuarios('administrador')) : null,
    ]);
    const poner = (nombre, items) => {
      const sel = formulario.querySelector(`[name="${nombre}"]`);
      if (!sel || !items) return;
      const actual = sel.value;
      [...sel.options].slice(1).forEach((o) => o.remove());
      sel.append(...items);
      sel.value = [...sel.options].some((o) => o.value === actual) ? actual : '';
    };
    if (clientes && !clientes.error) poner('cliente', clientes.valor.map((c) => new Option(nombreCliente(c), c.id)));
    if (personal && !personal.error && administradores && !administradores.error) poner('ingeniero', [...personal.valor, ...administradores.valor].map((i) => new Option(i.nombre, i.id)));
  },

  // 409 al quitar algo con avance: la primera fila original quitada vuelve a su sitio, ya sin poder quitarse.
  devolverFila(tipo) {
    const quitada = this.removidas.find((r) => r.fila.dataset.fila === tipo);
    let nombre = tipo === 'fase' ? 'Una fase' : 'Un tema';
    if (quitada) {
      const { fila, posicion } = quitada;
      fila.dataset.avance = '';
      const filas = this.filas(tipo);
      if (posicion >= filas.length) filas.at(-1).after(fila);
      else filas[posicion].before(fila);
      this.removidas = this.removidas.filter((r) => r !== quitada);
      this.numerar(tipo);
      nombre = entradaFila(fila, 'nombre').value.trim() || nombre;
    }
    enfocarAviso(mostrarAviso(this, 'error', `${nombre} ya tiene avance: no se puede quitar`, 'Lo volvimos a poner en la lista.'));
    return true;
  },

  // 409 del cliente: la propuesta ya no es editable; el formulario queda en lectura.
  async soloLectura(formulario) {
    const actual = await obtenerProyecto(this.id).catch(() => this.p);
    formulario.querySelectorAll('input, select, textarea, button:not([data-cancelar])').forEach((e) => { e.disabled = true; });
    formulario.querySelector('[data-envio]').remove();
    const aviso = mostrarAviso(this, 'informacion', `Tu propuesta ya no se puede editar: el estudio la ${actual?.estado === 'rechazado' ? 'rechazó' : 'aceptó'}.`, '', { enlace: { texto: 'Ver mi proyecto', href: this.urlDetalle() } });
    this.secundario(aviso.querySelector('a.boton'));
    enfocarAviso(aviso);
    return true;
  },

  // 401, 503, red y respuesta que no es JSON: el mismo aviso con "Tu proyecto no se guardó" y sin Reintentar.
  falloFormulario(e) {
    if (e.estado === 401) {
      return enfocarAviso(mostrarAviso(this, 'aviso', 'Tu sesión no es válida', 'Tu proyecto no se guardó. Inicia sesión y vuelve a intentarlo: lo que escribiste sigue aquí.', { enlace: { texto: 'Ir al acceso', href: `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}` } }));
    }
    const [titulo, texto] = this.mensajeError(e);
    enfocarAviso(mostrarAviso(this, 'error', titulo, `Tu proyecto no se guardó. ${texto}`));
  },
};
