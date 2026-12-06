// Contrato de RF-13 (opiniones del Administrador) y <bugalu-evaluaciones> (spec RF-13-cierre, "Opiniones").
import { pedir } from './api.js';
import { IslaGestion } from './isla-gestion.js';
import { quitarError, ponerError, mostrarAviso, enfocarAviso, limpiarAvisos, llenarAviso } from './formulario.js';
import { esFecha, diaMesAnio } from './formatos.js';
import { sello, nombreCliente, plural } from './proyectos.js';
import { fechaCorta, decimal, estadoTestimonio, testimonioVigente } from './cierre.js';

const consulta = (p) => {
  const q = new URLSearchParams(Object.entries(p).filter(([, v]) => v)).toString();
  return q ? `?${q}` : '';
};
// `filtros`: {desde?, hasta?, publicado?: 'true' | 'false'}.
export const listarEvaluaciones = (filtros = {}) => pedir(`/api/v1/evaluaciones${consulta(filtros)}`);
export const publicarEvaluacion = (id, publicado) => pedir(`/api/v1/evaluaciones/${encodeURIComponent(id)}`, { method: 'PATCH', cuerpo: { publicado } });

const SIN_DATOS = '—';
const FILTROS = { true: 'publicadas', false: 'sin publicar' };

export class IslaEvaluaciones extends IslaGestion {
  iniciar() {
    this.textosEstado = { 'no-autenticado': ['Tu sesión no es válida', 'Inicia sesión para ver las opiniones.'], 'sin-permiso': ['Solo administración'] };
    this.addEventListener('click', (e) => {
      const boton = e.target.closest('[data-publicar]');
      if (boton) this.publicar(boton);
    });
  }

  // Panel 403 con el codigo de la spec: [403] SOLO ADMINISTRACION.
  mostrar(estado) {
    super.mostrar(estado);
    if (estado === 'sin-permiso') {
      this.querySelector('[data-salida] .panel-codigo').textContent = '[403]';
      this.querySelector('[data-salida] .panel-titulo').lastChild.textContent = ' SOLO ADMINISTRACIÓN';
    }
  }

  // Fechas del filtro: las que no son fecha se ignoran; HASTA anterior a DESDE es un error local.
  leerFiltros() {
    const q = new URLSearchParams(location.search);
    const fecha = (n) => (esFecha(q.get(n)) ? q.get(n) : '');
    return { desde: fecha('desde'), hasta: fecha('hasta'), publicado: ['true', 'false'].includes(q.get('publicado')) ? q.get('publicado') : '' };
  }

  async evaluaciones() {
    const filtros = this.leerFiltros();
    let incoherente = filtros.desde && filtros.hasta && filtros.hasta < filtros.desde;
    const vacia = { evaluaciones: [], promedios: {} };
    // 422 del servidor por las fechas: se dice lo mismo que la validacion local.
    const datos = incoherente ? vacia : await listarEvaluaciones(filtros).catch((e) => {
      if (e.estado !== 422) throw e;
      incoherente = true;
      return vacia;
    });
    this.filtros = filtros;
    this.lista = datos.evaluaciones ?? [];
    this.mostrar('datos');
    const formulario = this.querySelector('[data-formulario="filtros"]');
    for (const n of ['desde', 'hasta', 'publicado']) formulario.querySelector(`[name="${n}"]`).value = filtros[n];
    const hayFiltros = Boolean(filtros.desde || filtros.hasta || filtros.publicado);
    this.querySelector('[data-quitar]').hidden = !hayFiltros;
    this.metricas(datos.promedios ?? {}, hayFiltros, filtros);
    if (incoherente) {
      this.errorFechas();
      this.querySelector('[data-resultado]').replaceChildren();
      return 'La fecha final no puede ser anterior a la inicial.';
    }
    if (!this.lista.length && !hayFiltros) {
      formulario.remove();
      this.querySelector('[data-resultado]').append(this.vacio('Aún no hay evaluaciones', 'Los clientes evalúan al cerrar sus proyectos.', false));
      return 'Aún no hay evaluaciones.';
    }
    if (!this.lista.length) {
      const partes = [FILTROS[filtros.publicado], filtros.desde && filtros.hasta ? `del ${diaMesAnio(filtros.desde)} al ${diaMesAnio(filtros.hasta)}` : filtros.desde ? `desde el ${diaMesAnio(filtros.desde)}` : filtros.hasta ? `hasta el ${diaMesAnio(filtros.hasta)}` : ''].filter(Boolean);
      this.querySelector('[data-resultado]').append(this.vacio(`No hay evaluaciones ${partes.join(' ')}.`.replace(' .', '.'), '', true));
      return 'Sin resultados.';
    }
    this.querySelector('[data-resultado]').append(this.tabla());
    return plural(this.lista.length, 'evaluación', 'evaluaciones');
  }

  pieza(nombre) {
    return this.querySelector(`template[data-pieza="${nombre}"]`).content.firstElementChild.cloneNode(true);
  }

  metricas(p, hayFiltros) {
    const valores = [
      [p.general, 5], [p.calidad, 5], [p.atencion, 5], [p.plazos, 5], [p.recomendacion, 10],
    ].map(([v, max]) => (v == null || p.total === 0 ? SIN_DATOS : `${decimal(v)} de ${max}`));
    const metricas = [...this.querySelectorAll('[data-metricas] .metrica')];
    metricas.forEach((m, i) => (m.querySelector('.metrica-valor').textContent = valores[i]));
    const meta = metricas[0].querySelector('.metrica-meta span');
    meta.textContent = `${plural(p.total ?? 0, 'evaluación', 'evaluaciones')} ${hayFiltros && (this.filtros.desde || this.filtros.hasta) ? 'en el periodo' : 'en total'}`;
  }

  vacio(titulo, texto, quitar) {
    const nodo = this.pieza('vacio');
    llenarAviso(nodo.querySelector('.aviso'), titulo, texto);
    if (!quitar) nodo.querySelector('[data-quitar-filtros]').remove();
    return nodo;
  }

  errorFechas() {
    const hasta = this.querySelector('[name="hasta"]');
    quitarError(hasta);
    ponerError(this, hasta, 'La fecha final no puede ser anterior a la inicial.');
  }

  // Orden por fecha de creacion, la mas nueva primero.
  tabla() {
    const nodo = this.pieza('panel');
    nodo.querySelector('tbody').append(...[...this.lista].sort((a, b) => Date.parse(b.creada_en) - Date.parse(a.creada_en)).map((ev) => this.fila(ev)));
    return nodo;
  }

  fila(ev) {
    const fila = this.pieza('fila');
    fila.dataset.evaluacion = ev.id;
    const folio = fila.querySelector('[data-folio]');
    Object.assign(folio, { textContent: ev.folio, href: `/app/proyectos/detalle?id=${encodeURIComponent(ev.id_proyecto)}#evaluacion` });
    fila.querySelector('[data-cliente]').textContent = nombreCliente(ev.cliente);
    const fecha = fila.querySelector('[data-fecha]');
    Object.assign(fecha, { dateTime: ev.creada_en, textContent: fechaCorta(ev.creada_en) });
    fila.querySelector('[data-notas]').textContent = `General ${ev.general} · Calidad ${ev.calidad} · Atención ${ev.atencion} · Plazos ${ev.plazos}`;
    if (ev.general <= 2) fila.querySelector('[data-baja]').hidden = false;
    fila.querySelector('[data-recomienda]').textContent = `${ev.recomendacion} de 10`;
    fila.querySelector('[data-comentario]').textContent = ev.comentario || SIN_DATOS;
    const t = ev.testimonio;
    sello(fila.querySelector('[data-testimonio] .etiqueta'), ...estadoTestimonio(t));
    if (t.retirado_en) Object.assign(fila.querySelector('[data-retiro]'), { hidden: false, textContent: fechaCorta(t.retirado_en) });
    if (testimonioVigente(t)) {
      const boton = this.pieza('boton');
      boton.textContent = t.publicado ? 'Despublicar' : 'Publicar';
      boton.setAttribute('aria-label', `${t.publicado ? 'Despublicar' : 'Publicar'} testimonio de ${nombreCliente(ev.cliente)}, ${ev.folio}`);
      boton.dataset.envio = '';
      boton.dataset.id = ev.id;
      fila.querySelector('[data-accion]').append(boton);
    }
    return fila;
  }

  // Publicar o despublicar: la fila en carga ("Publicando…"), el resultado en la region viva.
  publicar(boton) {
    const ev = this.lista.find((x) => x.id === boton.dataset.id);
    if (!ev) return;
    const publicar = !ev.testimonio.publicado;
    limpiarAvisos(this);
    let falla = null;
    this.enviar(boton, publicar ? 'Publicando…' : 'Despublicando…', async () => {
      try {
        return await publicarEvaluacion(ev.id, publicar);
      } catch (e) {
        falla = e;
        return null;
      }
    }, async (nueva) => {
      const cliente = nombreCliente(ev.cliente);
      if (!falla) {
        this.lista = this.lista.map((x) => (x.id === ev.id ? nueva : x));
        this.querySelector(`tr[data-evaluacion="${ev.id}"]`).replaceWith(this.fila(nueva));
        this.querySelector('[data-anuncio]').textContent = `Testimonio de ${cliente} ${publicar ? 'publicado' : 'despublicado'}.`;
        this.querySelector(`tr[data-evaluacion="${ev.id}"] [data-publicar]`)?.focus();
        return;
      }
      if (falla.estado === 409 && falla.codigo === 'sin_autorizacion') {
        await this.cargar();
        return enfocarAviso(mostrarAviso(this, 'informacion', `${cliente} retiró su autorización: ya no se puede publicar`));
      }
      if (falla.estado === 404) {
        await this.cargar();
        return enfocarAviso(mostrarAviso(this, 'informacion', 'Esa evaluación ya no existe'));
      }
      if (falla.estado === 401 || falla.estado === 403) return this.sustituir(falla.estado === 401 ? 'no-autenticado' : 'sin-permiso');
      enfocarAviso(mostrarAviso(this, 'error', ...this.mensajeError(falla)));
    });
  }

  // El boton "Filtrar" navega (WCAG 3.2.2); HASTA anterior a DESDE se dice sin pedir nada.
  alEnviar(formulario) {
    const [desde, hasta, publicado] = ['desde', 'hasta', 'publicado'].map((n) => formulario.querySelector(`[name="${n}"]`));
    quitarError(hasta);
    if (desde.value && hasta.value && hasta.value < desde.value) {
      limpiarAvisos(this);
      ponerError(this, hasta, 'La fecha final no puede ser anterior a la inicial.');
      return enfocarAviso(mostrarAviso(this, 'error', 'Revisa 1 campo', '', { enlaces: [{ texto: 'Hasta', href: `#${hasta.id}` }] }));
    }
    location.assign(`${location.pathname}${consulta({ desde: desde.value, hasta: hasta.value, publicado: publicado.value })}`);
  }
}
