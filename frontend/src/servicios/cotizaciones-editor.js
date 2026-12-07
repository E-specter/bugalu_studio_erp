// Vistas "nueva" y "editar" de <bugalu-cotizaciones> (spec RF-02-editar-cotizacion): un solo formulario, un solo Primario.
// Las filas (lineas y cuotas) viven en el DOM; los importes y el total salen siempre de POST /cotizaciones/calcular (400 ms tras el ultimo cambio).
import { obtenerPerfil } from './api.js';
import { listarUsuarios } from './administracion.js';
import { listarServicios, listarEspecialistas } from './catalogo.js';
import { listarSalas } from './reservas.js';
import { obtenerAsesoria } from './asesorias.js';
import { hacerUnico } from './isla-gestion.js';
import { ponerError, quitarError, mostrarAviso, enfocarAviso, limpiarAvisos } from './formulario.js';
import { soles, leerImporte, hoyLima } from './formatos.js';
import { nombreCliente } from './proyectos.js';
import {
  obtenerCotizacion, calcularCotizacion, crearCotizacion, guardarCotizacion, ESTADOS, dia, fechaTexto, cantidadTexto, sesionAdicionalTexto, cuotaTexto, pie,
  centimos, deCentimos, plantilla5050, fechaMaxCuota,
} from './cotizaciones.js';
import { TEXTOS } from './cotizaciones-lista.js';

const MAXIMO = { linea: 30, cuota: 6 };
const UNIDAD = { hora: 'por hora', lapso_30: 'por media hora' };
const MENSAJES = {
  servicio: 'Elige el servicio.', sala: 'Elige la sala.', horas: 'Escribe las horas, de 0,5 a 200 en pasos de media hora.', concepto: 'Escribe el concepto, hasta 120 caracteres.',
  cantidad: 'La cantidad va de 1 a 999.', precio: 'El precio unitario va de S/ 0,01 a S/ 99 999,99.', monto: 'El monto va de S/ 0,01 a S/ 99 999,99.', fecha: 'Elige la fecha de la cuota.', cuando: 'Elige cuándo se paga la cuota.',
};
const NOMBRES = { servicio: 'Servicio', sala: 'Sala', horas: 'Horas', concepto: 'Concepto', cantidad: 'Cantidad', precio: 'Precio unitario', monto: 'Monto', fecha: 'Fecha', cuando: 'Cuándo' };
// campo del contrato (detalles.campo) -> campo de la fila
const DE_API = { id_servicio: 'servicio', id_sala: 'sala', concepto: 'concepto', precio_unitario: 'precio', monto: 'monto', vence: 'fecha', hito: 'cuando' };
const ENTRADA = (fila, f) => fila.querySelector(`[data-f="${f}"]`);
const lista = (promesa) => promesa.then((valor) => ({ valor }), (error) => ({ error }));

// Horas de sala: "2", "2,5" o "2.5", de 0,5 a 200 en pasos de media hora. Devuelve el texto con punto ("2.5") o null.
function leerHoras(texto) {
  const t = String(texto ?? '').trim();
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return n >= 0.5 && n <= 200 && Math.round(n * 100) % 50 === 0 ? String(n) : null;
}
const enRango = (texto, min, max) => { const x = leerImporte(texto); return x !== null && Number(x) >= min && Number(x) <= max ? x : null; };

export const metodosEditor = {
  nueva() { return this.preparar('nueva'); },
  editar() { return this.preparar('editar'); },

  // Carga lo que el formulario necesita (perfil, cotizacion o asesoria, catalogos), comprueba el permiso y lo arma.
  async preparar(modo) {
    const q = new URLSearchParams(location.search);
    const id = q.get('id') ?? '';
    const idAsesoria = modo === 'nueva' ? q.get('asesoria') ?? '' : '';
    const forma = (x) => /^[\w-]{1,64}$/.test(x);
    if ((modo === 'editar' && !forma(id)) || (idAsesoria && !forma(idAsesoria))) throw Object.assign(new Error('sin id'), { estado: 404 });
    const perfil = await obtenerPerfil();
    this.rol = perfil.rol;
    const admin = this.rol === 'administrador';
    if (!admin && this.rol !== 'profesional') {
      this.textosEstado['sin-permiso'] = ['No tienes permiso', 'Esta sección es del estudio.'];
      throw Object.assign(new Error('rol'), { estado: 403 });
    }
    this.textosEstado['sin-permiso'] = ['No tienes permiso', 'Solo el autor del borrador o el Administrador la editan.'];
    if (modo === 'nueva' && !admin && !idAsesoria) throw Object.assign(new Error('sin asesoria'), { estado: 404 });
    this.noEncontrada = [modo === 'nueva' && idAsesoria ? 'No encontramos esta asesoría.' : 'No encontramos esta cotización.'];
    Object.assign(this, { modo, id, idAsesoria, contador: 0, ciclo: 0, calculo: null, resultado: null });
    const [cot, ase, servicios, especialistas, salas, clientes] = await Promise.all([
      modo === 'editar' ? obtenerCotizacion(id) : null,
      idAsesoria ? obtenerAsesoria(idAsesoria) : null,
      lista(listarServicios()), lista(listarEspecialistas()), lista(listarSalas()),
      admin && modo === 'nueva' && !idAsesoria ? lista(listarUsuarios('cliente')) : null,
    ]);
    for (const r of [servicios, especialistas, salas, clientes]) if (r?.error && (r.error.estado === 401 || r.error.estado === 403)) throw r.error;
    this.cot = cot;
    let asesoria = ase;
    if (cot?.id_asesoria) asesoria = await obtenerAsesoria(cot.id_asesoria).catch(() => null);
    this.asesoria = asesoria;
    const ok = (r, f = (x) => x) => (r && !r.error && Array.isArray(r.valor) ? f(r.valor) : null);
    this.cat = {
      servicios: ok(servicios, (l) => l.filter((s) => s.ocupa_sala && s.activo)),
      especialistas: ok(especialistas, (l) => l.filter((x) => x.activo)),
      salas: ok(salas),
      clientes: clientes ? ok(clientes) : [],
    };
    this.mostrar('datos');
    this.armar();
    this.programar(cot ? 0 : 400);
    return modo === 'editar' ? 'Editar cotización' : 'Nueva cotización';
  },

  // --- Armado del formulario ---

  armar() {
    const { cot, rol, modo, asesoria } = this;
    const admin = rol === 'administrador';
    const textos = TEXTOS[rol];
    const guardar = this.querySelector('[data-envio][type="submit"]');
    const cancelar = this.querySelector('[data-cancelar]');
    this.cabecera(modo === 'nueva'
      ? { indice: textos.indice, titulo: 'Nueva cotización', descripcion: 'Arma el precio del proyecto con horas de sala y partidas libres. Se guarda como borrador.', ruta: [['Inicio', '/app/'], textos.seccion, ['Cotizaciones', '/app/cotizaciones/'], ['Nueva']] }
      : { indice: textos.indice, titulo: 'Editar cotización', descripcion: `${cot.titulo} · ${cot.cliente.nombre}`, ruta: [['Inicio', '/app/'], textos.seccion, ['Cotizaciones', '/app/cotizaciones/'], [cot.folio, `/app/cotizaciones/detalle?id=${encodeURIComponent(cot.id)}`], ['Editar']] });
    guardar.textContent = modo === 'nueva' ? 'Guardar borrador' : 'Guardar cambios';
    cancelar.href = modo === 'editar' ? `/app/cotizaciones/detalle?id=${encodeURIComponent(cot.id)}` : this.idAsesoria ? `/app/asesorias/detalle?id=${encodeURIComponent(this.idAsesoria)}` : '/app/cotizaciones/';
    // Los paneles E1 y E5 llevan un campo que se llama como parte de su titulo: el nombre de la region no va en aria-labelledby (getByLabel/lectores no los toman por el campo).
    for (const n of ['1', '5']) this.sinEtiquetaDeCampo(this.querySelector(`[data-panel-e="${n}"] .panel`));

    // E1: cliente (selector o <dl>) y titulo.
    const fijo = this.querySelector('[data-bloque="cliente-fijo"]');
    const selector = this.querySelector('[data-bloque="cliente"]');
    if (admin && modo === 'nueva' && !this.idAsesoria) {
      const sel = selector.querySelector('select');
      if (this.cat.clientes) sel.append(...this.cat.clientes.map((c) => new Option(nombreCliente(c), c.id)));
      else {
        sel.disabled = true;
        this.avisoCatalogo('los clientes', this.querySelector('[data-avisos-clientes]'));
      }
    } else {
      selector.remove();
      fijo.hidden = false;
      fijo.querySelector('[data-d="cliente"]').textContent = (cot ?? asesoria).cliente.nombre;
      const filaAsesoria = fijo.querySelector('[data-d-fila="asesoria"]');
      if (asesoria) fijo.querySelector('[data-d="asesoria"]').textContent = `${asesoria.folio} · ${fechaTexto(asesoria.inicio)}`;
      else filaAsesoria.remove();
    }
    if (cot) this.querySelector('[name="titulo"]').value = cot.titulo;

    // E2: filas de lineas. La nueva empieza con una fila de horas vacia.
    const sinHoras = !this.cat.servicios || !this.cat.especialistas || !this.cat.salas;
    for (const [campo, r] of [['servicios', this.cat.servicios], ['especialistas', this.cat.especialistas], ['salas', this.cat.salas]]) {
      if (!r) this.avisoCatalogo({ servicios: 'los servicios', especialistas: 'los especialistas', salas: 'las salas' }[campo], this.querySelector('[data-avisos-listas]'), true);
    }
    for (const l of cot?.lineas ?? [{ tipo: 'catalogo' }]) this.agregar(l.tipo === 'libre' ? 'libre' : 'horas', l);
    this.querySelector('[data-anadir="horas"]').disabled = sinHoras;
    if (sinHoras || (admin && modo === 'nueva' && !this.idAsesoria && !this.cat.clientes)) guardar.disabled = true;

    // E4 y E5 segun el rol.
    const plan = this.querySelector('[data-plan-admin]');
    const vigencia = this.querySelector('[data-bloque="vigencia"]');
    if (admin) {
      this.querySelector('[data-plan-texto]').remove();
      this.querySelector('[data-bloque="vigencia-fija"]').remove();
      plan.hidden = false;
      if (cot) {
        vigencia.querySelector('input').value = cot.vigencia_dias ?? 15;
        if (!this.esPlantilla(cot)) {
          plan.querySelector('[value="medida"]').checked = true;
          this.cambiarPlan('medida', cot.cuotas);
        }
      }
    } else {
      plan.remove();
      vigencia.remove();
      this.querySelector('[data-bloque="vigencia-fija"]').hidden = false;
      this.querySelector('[data-plan-texto]').hidden = false;
      if (cot && !this.esPlantilla(cot)) this.querySelector('[data-plan-aviso]').append(this.avisoPagina('informacion', 'Esta cotización tiene un plan de pagos a medida. Al guardar vuelve a la plantilla 50/50; el Administrador puede rehacerlo.'));
    }
    if (cot?.nota) this.querySelector('[name="nota"]').value = cot.nota;
    this.limites();
  },

  sinEtiquetaDeCampo(seccion) {
    const titulo = seccion.querySelector('.panel-titulo').textContent.trim();
    seccion.removeAttribute('aria-labelledby');
    seccion.setAttribute('role', 'region');
    seccion.setAttribute('title', titulo);
  },

  avisoCatalogo(que, destino, anade = false) {
    const aviso = mostrarAviso(this, 'error', `No pudimos cargar ${que}.`, '', { boton: { texto: 'Reintentar', atributo: 'data-reintentar-catalogos' }, destino: anade ? Object.assign(document.createElement('div'), { id: '' }) : destino });
    if (anade) destino.append(aviso);
  },

  esPlantilla(c) {
    const [a, b] = plantilla5050(c.total);
    return c.cuotas.length === 2 && c.cuotas[0].hito === 'al_aceptar' && c.cuotas[1].hito === 'al_aprobar_version' && centimos(c.cuotas[0].monto) === a && centimos(c.cuotas[1].monto) === b;
  },

  // --- Filas ---

  filas(tipo) {
    return [...this.querySelectorAll(`[data-filas="${tipo}"] > [data-fila]`)];
  },

  agregar(tipo, datos = {}) {
    const fila = this.pieza(`fila-${tipo === 'cuota' ? 'cuota' : tipo}`);
    hacerUnico(fila, ++this.contador);
    if (tipo === 'horas') this.prepararHoras(fila, datos);
    else if (tipo === 'libre') {
      ENTRADA(fila, 'concepto').value = datos.concepto ?? '';
      ENTRADA(fila, 'cantidad').value = datos.cantidad ? String(Number(datos.cantidad)) : '';
      ENTRADA(fila, 'precio').value = datos.precio_unitario ?? '';
      if (datos.monto) fila.querySelector('output').textContent = soles(datos.monto);
    } else this.prepararCuota(fila, datos);
    const grupo = tipo === 'cuota' ? 'cuota' : 'linea';
    this.querySelector(`[data-filas="${grupo}"]`).append(fila);
    this.numerar(grupo);
    return fila;
  },

  prepararHoras(fila, d) {
    const { servicios, salas } = this.cat;
    const sel = ENTRADA(fila, 'servicio');
    if (servicios) sel.append(...servicios.map((s) => new Option(s.nombre, s.id)));
    sel.value = d.id_servicio ?? '';
    const bloque = fila.querySelector('[data-bloque-sala]');
    if (salas?.length === 1) {
      fila.dataset.sala = salas[0].id;
      bloque.querySelector('.campo').remove();
      bloque.querySelector('dl').hidden = false;
      bloque.querySelector('[data-sala-nombre]').textContent = salas[0].nombre;
    } else {
      bloque.querySelector('dl').remove();
      const ss = ENTRADA(fila, 'sala');
      if (salas) ss.append(...salas.map((s) => new Option(s.nombre, s.id)));
      ss.value = d.id_sala ?? '';
    }
    ENTRADA(fila, 'horas').value = d.cantidad ? String(Number(d.cantidad)).replace('.', ',') : '';
    if (d.monto) fila.querySelector('output').textContent = soles(d.monto);
    this.pintarEspecialistas(fila, d.especialistas);
  },

  // Servicios sin elegir: viene marcado el especialista que todos los servicios incluyen.
  defectos(idServicio) {
    const todos = this.cat.servicios ?? [];
    const s = todos.find((x) => x.id === idServicio);
    if (s) return s.especialistas_por_defecto ?? [];
    return todos.length ? todos.map((x) => x.especialistas_por_defecto ?? []).reduce((a, b) => a.filter((i) => b.includes(i))) : [];
  },

  // `marcados`: ids ya elegidos (edicion o cambio de servicio); sin ellos, solo los del servicio.
  pintarEspecialistas(fila, marcados) {
    const lista = fila.querySelector('[data-lista-esp]');
    const defectos = this.defectos(ENTRADA(fila, 'servicio').value);
    fila.dataset.defectos = JSON.stringify(defectos);
    const marca = new Set([...(marcados ?? []), ...defectos]);
    const admin = this.rol === 'administrador';
    lista.replaceChildren(...(this.cat.especialistas ?? []).map((x) => {
      const nodo = this.pieza('casilla');
      const entrada = nodo.querySelector('input');
      const incluido = defectos.includes(x.id);
      entrada.value = x.id;
      entrada.checked = marca.has(x.id);
      nodo.querySelector('.casilla-etiqueta').textContent = x.nombre;
      nodo.querySelector('.casilla-detalle').textContent = `${Number(x.monto_fijo) ? `${soles(x.monto_fijo)} + ` : ''}${soles(x.monto_variable)} ${UNIDAD[x.unidad] ?? ''}`.trim();
      if (incluido && !admin) {
        entrada.setAttribute('aria-disabled', 'true');
        const id = `inc-${this.contador}-${x.id}`;
        entrada.setAttribute('aria-describedby', id);
        const caja = document.createElement('div');
        caja.append(nodo, Object.assign(document.createElement('p'), { id, className: 'gestion-ayuda', textContent: 'Incluido con este servicio' }));
        return caja;
      }
      return nodo;
    }));
  },

  cambiarServicio(fila) {
    const previos = JSON.parse(fila.dataset.defectos || '[]');
    const extras = [...fila.querySelectorAll('[data-lista-esp] input:checked')].map((i) => i.value).filter((v) => !previos.includes(v));
    this.pintarEspecialistas(fila, extras);
  },

  prepararCuota(fila, d) {
    const cuando = ENTRADA(fila, 'cuando');
    cuando.value = d.hito ?? (d.vence ? 'fecha' : 'al_aprobar_version');
    ENTRADA(fila, 'monto').value = d.monto ?? '';
    if (cuando.value === 'fecha') {
      fila.querySelector('[data-bloque-fecha]').hidden = false;
      ENTRADA(fila, 'fecha').value = d.vence ? dia(d.vence) : '';
    }
  },

  // Fecha de una cuota: de hoy en adelante y hasta hoy + vigencia + 12 meses (precision 6).
  limitesFecha() {
    const admin = this.rol === 'administrador';
    const v = admin ? Number(this.querySelector('[name="vigencia"]').value) : 15;
    const max = fechaMaxCuota(Number.isInteger(v) && v >= 1 && v <= 60 ? v : 15);
    for (const f of this.querySelectorAll('[data-f="fecha"]')) Object.assign(f, { min: hoyLima(), max });
  },

  // Numera, nombra y deja los botones de cada fila en su estado.
  numerar(grupo) {
    const filas = this.filas(grupo);
    const palabra = grupo === 'linea' ? 'línea' : 'cuota';
    filas.forEach((fila, i) => {
      const n = i + 1;
      const nombre = grupo === 'linea'
        ? (fila.dataset.tipo === 'catalogo' ? ENTRADA(fila, 'servicio').selectedOptions[0]?.textContent : ENTRADA(fila, 'concepto').value.trim()) || (fila.dataset.tipo === 'catalogo' ? 'sin servicio' : 'sin concepto')
        : ENTRADA(fila, 'cuando').selectedOptions[0]?.textContent;
      fila.setAttribute('aria-label', `${palabra === 'línea' ? 'Línea' : 'Cuota'} ${n}: ${nombre}`.replace(/: undefined$/, ''));
      const numero = fila.querySelector('[data-numero]');
      numero.textContent = String(n).padStart(2, '0');
      for (const [selector, verbo] of [['[data-subir]', 'Subir'], ['[data-bajar]', 'Bajar'], ['[data-quitar]', 'Quitar']]) fila.querySelector(`${selector} .visualmente-oculto`).textContent = `${verbo} ${palabra} ${n}`;
      fila.querySelector('[data-subir]').setAttribute('aria-disabled', String(i === 0));
      fila.querySelector('[data-bajar]').setAttribute('aria-disabled', String(i === filas.length - 1));
    });
    this.limitesFecha();
  },

  limites() {
    for (const g of ['linea', 'cuota']) this.querySelector(`[data-mensaje="${g}"]`).hidden = true;
  },

  mensaje(grupo, texto) {
    const nodo = this.querySelector(`[data-mensaje="${grupo}"]`);
    nodo.textContent = texto;
    nodo.hidden = false;
  },

  anadir(tipo) {
    const grupo = tipo === 'cuota' ? 'cuota' : 'linea';
    this.limites();
    if (this.filas(grupo).length >= MAXIMO[grupo]) return this.mensaje(grupo, grupo === 'linea' ? 'Máximo 30 líneas.' : 'Máximo 6 cuotas.');
    const fila = this.agregar(tipo, tipo === 'cuota' ? {} : tipo === 'horas' ? { tipo: 'catalogo' } : {});
    ENTRADA(fila, tipo === 'libre' ? 'concepto' : tipo === 'horas' ? 'servicio' : 'cuando').focus();
    if (grupo === 'linea') this.programar();
    else this.actualizarSuma();
  },

  quitar(boton) {
    const fila = boton.closest('[data-fila]');
    const grupo = fila.dataset.fila;
    this.limites();
    if (this.filas(grupo).length === 1) return this.mensaje(grupo, grupo === 'linea' ? 'Al menos una línea.' : 'Al menos una cuota.');
    const tipo = fila.dataset.tipo;
    fila.remove();
    this.numerar(grupo);
    this.querySelector(`[data-anadir="${tipo === 'catalogo' ? 'horas' : tipo === 'libre' ? 'libre' : 'cuota'}"]`).focus();
    if (grupo === 'linea') this.programar();
    else this.actualizarSuma();
  },

  mover(boton, sentido) {
    if (boton.getAttribute('aria-disabled') === 'true') return;
    const fila = boton.closest('[data-fila]');
    const grupo = fila.dataset.fila;
    const destino = sentido < 0 ? fila.previousElementSibling : fila.nextElementSibling;
    if (!destino) return;
    if (sentido < 0) destino.before(fila);
    else destino.after(fila);
    this.numerar(grupo);
    boton.focus(); // el foco sigue en el mismo boton de esa fila
    const filas = this.filas(grupo);
    this.querySelector('[data-anuncio]').textContent = `${grupo === 'linea' ? 'La línea' : 'La cuota'} pasó a la posición ${filas.indexOf(fila) + 1} de ${filas.length}.`;
    if (grupo === 'linea') this.programar();
  },

  // --- Eventos del formulario ---

  alCambiar(e) {
    const o = e.target;
    const fila = o.closest('[data-fila]');
    if (o.name === 'plan') return this.cambiarPlan(o.value);
    if (!fila) return;
    if (o.matches('[data-f="servicio"]')) {
      quitarError(o);
      this.cambiarServicio(fila);
      this.numerar('linea');
      this.programar();
    } else if (o.matches('[data-f="sala"], [name="especialista"]')) this.programar();
    else if (o.matches('[data-f="cuando"]')) {
      fila.querySelector('[data-bloque-fecha]').hidden = o.value !== 'fecha';
      this.numerar('cuota');
    } else if (o.matches('[data-f="monto"]')) {
      this.actualizarSuma();
      this.querySelector('[data-anuncio]').textContent = this.querySelector('[data-suma]').textContent;
    }
  },

  alEscribir(e) {
    const o = e.target;
    if (o.matches('[name="vigencia"]')) return this.limitesFecha();
    const fila = o.closest('[data-fila]');
    if (o.getAttribute('aria-invalid') === 'true') quitarError(o);
    if (!fila) return;
    if (fila.dataset.fila === 'linea' && o.matches('[data-f="horas"], [data-f="concepto"], [data-f="cantidad"], [data-f="precio"]')) {
      if (o.matches('[data-f="concepto"]')) this.numerar('linea');
      this.programar();
    } else if (o.matches('[data-f="monto"]')) this.actualizarSuma();
  },

  // --- Lectura de filas (sin cuenta de importes: solo formas y limites) ---

  leerLinea(fila) {
    const errores = [];
    const e = (f) => errores.push(f);
    if (fila.dataset.tipo === 'catalogo') {
      const servicio = ENTRADA(fila, 'servicio').value;
      const sala = fila.dataset.sala ?? ENTRADA(fila, 'sala')?.value;
      const horas = leerHoras(ENTRADA(fila, 'horas').value);
      if (!servicio) e('servicio');
      if (!sala) e('sala');
      if (!horas) e('horas');
      const especialistas = [...fila.querySelectorAll('[data-lista-esp] input:checked')].map((i) => i.value);
      return { errores, cuerpo: { tipo: 'catalogo', id_sala: sala, id_servicio: servicio, cantidad: horas, especialistas } };
    }
    const concepto = ENTRADA(fila, 'concepto').value.trim();
    const cantidadTxt = ENTRADA(fila, 'cantidad').value.trim();
    const cantidad = /^\d{1,3}$/.test(cantidadTxt) && +cantidadTxt >= 1 && +cantidadTxt <= 999 ? String(+cantidadTxt) : null;
    const precio = enRango(ENTRADA(fila, 'precio').value, 0.01, 99999.99);
    if (!concepto || concepto.length > 120) e('concepto');
    if (!cantidad) e('cantidad');
    if (!precio) e('precio');
    return { errores, cuerpo: { tipo: 'libre', concepto, cantidad, precio_unitario: precio } };
  },

  // Las lineas de la API, o null si alguna fila esta incompleta.
  lineasCompletas() {
    const filas = this.filas('linea').map((f) => this.leerLinea(f));
    return filas.length && filas.every((f) => !f.errores.length) ? filas.map((f) => f.cuerpo) : null;
  },

  // --- Calculo en vivo ---

  programar(demora = 400) {
    clearTimeout(this.temporizador);
    this.limpiarErroresDeCalculo();
    const lineas = this.lineasCompletas();
    if (!lineas) {
      this.ciclo += 1;
      this.calculo = null;
      this.pintarPrecio('incompleto');
      return;
    }
    this.pintarPrecio('calculando');
    this.temporizador = setTimeout(() => this.calcular(lineas), demora);
  },

  limpiarErroresDeCalculo() {
    for (const o of this.querySelectorAll('[data-fila="linea"] [data-f][aria-invalid="true"]')) if (o.dataset.deCalculo) { delete o.dataset.deCalculo; quitarError(o); }
  },

  async calcular(lineas) {
    const ciclo = ++this.ciclo;
    try {
      const r = await calcularCotizacion({ lineas });
      if (ciclo !== this.ciclo) return;
      this.calculo = r;
      this.pintarPrecio('ok');
    } catch (error) {
      if (ciclo !== this.ciclo) return;
      this.calculo = null;
      const d = error.estado === 422 ? error.detalles : null;
      const fila = Number.isInteger(d?.indice) ? this.filas('linea')[d.indice] : null;
      const entrada = fila && ENTRADA(fila, d.campo === 'cantidad' ? (fila.dataset.tipo === 'catalogo' ? 'horas' : 'cantidad') : DE_API[d.campo] ?? '');
      if (entrada) {
        ponerError(this, entrada, MENSAJES[entrada.dataset.f]);
        entrada.dataset.deCalculo = '';
        this.pintarPrecio('incompleto');
      } else this.pintarPrecio('error', error.estado === 422 ? 'No pudimos calcular el total. Revisa las líneas.' : 'No pudimos calcular el total ahora.');
    }
  },

  pintarPrecio(estado, texto) {
    const salida = this.querySelector('[data-precio]');
    salida.setAttribute('aria-busy', String(estado === 'calculando'));
    const importes = this.filas('linea').map((f) => f.querySelector('output'));
    if (estado === 'ok') {
      const r = this.calculo;
      importes.forEach((o, i) => { o.textContent = r.lineas[i] ? soles(r.lineas[i].monto) : '—'; });
      const filas = r.lineas.map((l) => this.filaPartida(l.concepto, cantidadTexto(l), soles(l.monto), sesionAdicionalTexto(l)));
      const t = this.pieza('tabla-partidas');
      t.querySelector('caption').textContent = 'Precio';
      t.querySelector('tbody').append(...filas);
      t.querySelector('tfoot').append(...pie(r).map(([etiqueta, importe, igv]) => {
        const tr = document.createElement('tr');
        const th = Object.assign(document.createElement('th'), { scope: 'row', colSpan: 2, textContent: etiqueta });
        const td = Object.assign(document.createElement('td'), { className: 'tabla-num', textContent: importe });
        tr.classList.toggle('tabla-igv', Boolean(igv));
        tr.append(th, td);
        return tr;
      }));
      salida.replaceChildren(t);
      const anuncio = `Total ${soles(r.total)}`;
      if (this.ultimoTotal !== anuncio) this.querySelector('[data-anuncio]').textContent = this.ultimoTotal = anuncio;
    } else {
      importes.forEach((o) => { o.textContent = '—'; });
      if (estado === 'calculando') salida.replaceChildren(Object.assign(document.createElement('p'), { className: 'gestion-ayuda', textContent: 'Calculando…' }));
      else if (estado === 'incompleto') salida.replaceChildren(Object.assign(document.createElement('p'), { className: 'gestion-ayuda', textContent: 'Completa las líneas para ver el total.' }));
      else {
        const aviso = this.avisoPagina('error', texto);
        const boton = this.pieza('boton-sec');
        boton.textContent = 'Reintentar';
        boton.dataset.reintentarCalculo = '';
        aviso.querySelector('.aviso-cuerpo').append(boton);
        salida.replaceChildren(aviso);
      }
    }
    this.pintarPlanTexto();
    this.actualizarSuma();
  },

  filaPartida(concepto, cantidad, importe, nota) {
    const f = this.pieza('fila-partida');
    f.querySelector('th').textContent = concepto;
    if (nota) f.querySelector('th').append(document.createElement('br'), Object.assign(document.createElement('span'), { className: 'cot-secundario', textContent: nota }));
    const [c, i] = f.querySelectorAll('td');
    c.textContent = cantidad;
    i.textContent = importe;
    return f;
  },

  // Profesional: el plan de la plantilla con los montos del calculo.
  pintarPlanTexto() {
    const lista = this.querySelector('[data-plan-lista]');
    if (lista) lista.replaceChildren(...(this.calculo?.cuotas ?? []).map((q) => Object.assign(document.createElement('li'), { textContent: `${cuotaTexto(q)} · ${soles(q.monto)}` })));
  },

  // --- Plan de pagos a medida (solo el Administrador) ---

  cambiarPlan(valor, cuotas) {
    const caja = this.querySelector('[data-plan-medida]');
    this.limites();
    if (valor === 'plantilla') {
      caja.hidden = true;
      this.filas('cuota').forEach((f) => f.remove());
      return;
    }
    caja.hidden = false;
    const base = cuotas ?? this.calculo?.cuotas ?? [{ hito: 'al_aceptar' }, { hito: 'al_aprobar_version' }];
    for (const q of base) this.agregar('cuota', q);
    this.actualizarSuma();
  },

  // La unica cuenta local: la suma de las cuotas en centimos, solo para mostrar cuanto falta (la API valida).
  actualizarSuma() {
    const suma = this.querySelector('[data-suma]');
    if (!suma) return;
    const total = centimos(this.calculo?.total);
    const hay = this.filas('cuota').length > 0;
    if (!hay || total === null) {
      suma.textContent = '';
      return;
    }
    const puesto = this.filas('cuota').reduce((s, f) => s + (centimos(leerImporte(ENTRADA(f, 'monto').value)) ?? 0), 0);
    const dif = total - puesto;
    suma.toggleAttribute('data-desajuste', dif !== 0);
    suma.textContent = dif === 0 ? `Suman ${soles(this.calculo.total)} de ${soles(this.calculo.total)}.` : dif > 0 ? `Faltan ${soles(deCentimos(dif))}.` : `Sobran ${soles(deCentimos(-dif))}.`;
  },

  // --- Guardar ---

  limpiarErrores() {
    this.querySelectorAll('[aria-invalid="true"]').forEach((e) => quitarError(e));
    limpiarAvisos(this);
  },

  // Devuelve el cuerpo, o null si hay errores (ya mostrados).
  leerFormulario() {
    this.limpiarErrores();
    this.limites();
    const errores = [];
    const poner = (entrada, mensaje, texto) => errores.push({ entrada, mensaje, texto });
    const admin = this.rol === 'administrador';
    const cliente = this.querySelector('select[name="cliente"]');
    if (cliente && !cliente.value) poner(cliente, 'Elige el cliente.', 'Cliente');
    const titulo = this.querySelector('[name="titulo"]');
    const t = titulo.value.trim();
    if (!t || t.length > 120) poner(titulo, 'Escribe el título, hasta 120 caracteres.', 'Título');
    const lineas = [];
    this.filas('linea').forEach((fila, i) => {
      const { errores: malos, cuerpo } = this.leerLinea(fila);
      for (const f of malos) poner(ENTRADA(fila, f === 'precio' ? 'precio' : f), MENSAJES[f], `Línea ${i + 1}: ${NOMBRES[f]}`);
      lineas.push(cuerpo);
    });
    let cuotas = null;
    if (admin && this.querySelector('[name="plan"]:checked')?.value === 'medida') {
      const filas = this.filas('cuota');
      if (!filas.length) this.mensaje('cuota', 'Al menos una cuota.');
      cuotas = filas.map((fila, i) => {
        const monto = enRango(ENTRADA(fila, 'monto').value, 0.01, 99999.99);
        if (!monto) poner(ENTRADA(fila, 'monto'), MENSAJES.monto, `Cuota ${i + 1}: Monto`);
        const cuando = ENTRADA(fila, 'cuando').value;
        const q = { orden: i + 1, monto };
        if (cuando === 'fecha') {
          const f = ENTRADA(fila, 'fecha');
          if (!f.value || f.value < f.min || f.value > f.max) poner(f, f.value ? `Elige una fecha entre hoy y el ${fechaTexto(f.max)}.` : MENSAJES.fecha, `Cuota ${i + 1}: Fecha`);
          q.vence = f.value;
        } else q.hito = cuando;
        return q;
      });
      if (!filas.length) return null;
    }
    let vigencia = 15;
    if (admin) {
      const v = this.querySelector('[name="vigencia"]');
      vigencia = Number(v.value);
      if (!/^\d{1,2}$/.test(v.value.trim()) || vigencia < 1 || vigencia > 60) poner(v, 'La vigencia va de 1 a 60 días.', 'Vigencia');
    }
    const nota = this.querySelector('[name="nota"]');
    if (nota.value.length > 2000) poner(nota, 'La nota admite hasta 2000 caracteres.', 'Nota');
    if (!this.validar(errores)) return null;
    return {
      ...(this.modo === 'nueva' && cliente && { id_cliente: cliente.value }),
      ...(this.modo === 'nueva' && this.idAsesoria && { id_asesoria: this.idAsesoria }),
      titulo: t,
      ...((nota.value.trim() || this.modo === 'editar') && { nota: nota.value.trim() }),
      lineas,
      ...(cuotas && { cuotas }),
      ...(admin && vigencia !== 15 && { vigencia_dias: vigencia }),
    };
  },

  guardar(formulario) {
    const cuerpo = this.leerFormulario();
    if (!cuerpo) return;
    const boton = formulario.querySelector('[type="submit"]');
    const edicion = this.modo === 'editar';
    this.accionar(boton, 'Guardando…', () => (edicion ? guardarCotizacion(this.id, cuerpo) : crearCotizacion(cuerpo)), (c) => {
      location.assign(`/app/cotizaciones/detalle?${new URLSearchParams({ id: c?.id ?? this.id, aviso: edicion ? 'cotizacion-guardada' : 'cotizacion-creada' })}`);
    }, (e) => this.errorGuardar(e));
  },

  // Errores del guardado: lo escrito se conserva y no hay "Reintentar". Devuelve true si lo trato.
  async errorGuardar(e) {
    const campoDe = (d) => {
      const fila = Number.isInteger(d?.indice) ? this.filas(['monto', 'vence', 'hito'].includes(d.campo) ? 'cuota' : 'linea')[d.indice] : null;
      return fila && ENTRADA(fila, d.campo === 'cantidad' ? (fila.dataset.tipo === 'catalogo' ? 'horas' : 'cantidad') : DE_API[d.campo] ?? d.campo);
    };
    const campoPlano = { titulo: 'titulo', nota: 'nota', vigencia_dias: 'vigencia', id_cliente: 'cliente' };
    if (e.estado === 422 && e.codigo === 'cuotas_no_suman') {
      enfocarAviso(mostrarAviso(this, 'error', `Las cuotas deben sumar exactamente el total (${soles(this.calculo?.total ?? '0')}). Ajusta un monto.`));
      return true;
    }
    if (e.estado === 422 && e.codigo === 'servicio_no_reservable') {
      const entrada = campoDe({ campo: 'id_servicio', indice: e.detalles?.indice });
      if (entrada) return this.validar([{ entrada, mensaje: 'Ese servicio ya no se reserva en sala. Elige otro.', texto: 'Servicio' }]), true;
      enfocarAviso(mostrarAviso(this, 'error', 'Ese servicio ya no se reserva en sala. Elige otro.'));
      return true;
    }
    if (e.estado === 422 && e.codigo === 'asesoria_no_valida') {
      const href = this.idAsesoria ? `/app/asesorias/detalle?id=${encodeURIComponent(this.idAsesoria)}` : '/app/asesorias/agenda';
      const aviso = mostrarAviso(this, 'error', 'Esa asesoría no admite cotización: debe estar realizada y ser tuya.', '', { enlace: { texto: 'Volver a la asesoría', href }, destino: this.querySelector('[data-aviso-asesoria]') });
      limpiarAvisos(this);
      enfocarAviso(aviso);
      return true;
    }
    if (e.estado === 422 && e.codigo === 'datos_invalidos') {
      const d = e.detalles;
      const entrada = campoDe(d) ?? (campoPlano[d?.campo] && this.querySelector(`[name="${campoPlano[d.campo]}"]`));
      if (entrada) {
        const f = entrada.dataset.f ?? entrada.name;
        const mensaje = { titulo: 'Escribe el título, hasta 120 caracteres.', nota: 'La nota admite hasta 2000 caracteres.', vigencia: 'La vigencia va de 1 a 60 días.', cliente: 'Elige el cliente.' }[f] ?? MENSAJES[f] ?? 'Revisa este campo.';
        this.validar([{ entrada, mensaje, texto: NOMBRES[f] ?? f }]);
        return true;
      }
      enfocarAviso(mostrarAviso(this, 'error', 'Algo en la cotización no es válido', 'Revisa los campos y vuelve a intentarlo.'));
      return true;
    }
    if (e.estado === 409 && e.codigo === 'estado_no_valido') {
      const fresca = await obtenerCotizacion(this.id).catch(() => null);
      this.querySelectorAll('input, select, textarea, button').forEach((c) => { c.disabled = true; });
      this.querySelector('[type="submit"]').remove();
      const estado = fresca ? ESTADOS[fresca.estado]?.[0].toLowerCase() : null;
      enfocarAviso(mostrarAviso(this, 'informacion', `Esta cotización ya no se puede editar${estado ? `: está ${estado}` : ''}`, '', { enlace: { texto: 'Ver la cotización', href: `/app/cotizaciones/detalle?id=${encodeURIComponent(this.id)}` } }));
      return true;
    }
    if (e.estado === 403) {
      enfocarAviso(mostrarAviso(this, 'error', 'Tu cotización no se guardó', 'Solo el autor del borrador o el Administrador la editan.'));
      return true;
    }
    // 401, 503, red y respuesta que no es JSON: sin "Reintentar" y con lo escrito.
    const enlace = e.estado === 401 ? { texto: 'Ir al acceso', href: `/acceso/interno?${new URLSearchParams({ volver: location.pathname + location.search })}` } : undefined;
    const [titulo, texto] = e.estado === 401 ? ['Tu sesión no es válida', 'Inicia sesión para guardar tu cotización; lo escrito se conserva.'] : this.mensajeError(e);
    enfocarAviso(mostrarAviso(this, 'error', 'Tu cotización no se guardó', `${titulo}. ${texto}`, enlace && { enlace }));
    return true;
  },
};
