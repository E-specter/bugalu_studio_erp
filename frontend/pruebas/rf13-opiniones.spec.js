// RF-13 fase 2 (frontend): /app/evaluaciones (OPINIONES), destino de menu OPINIONES y panel P6 CIERRE DE PROYECTOS en Parametros. Escrito por dev-audit
// (2026-12-06) desde RF-13.md (CA-08, CA-09, contrato y precisiones 1 a 5) y la spec RF-13-cierre ("Opiniones", "Estados" y "Parametros"), nunca desde el codigo.
// La API se simula con page.route (ayudas-rf13.js); no se usa la base ni la API real.
import { test, expect } from '@playwright/test';
import { vigilarConsola, sinViolaciones } from './ayudas-acceso.js';
import { sinDesborde, sesion } from './ayudas-rf09.js';
import { simular } from './ayudas-admin.js';
import { PARAMETROS } from './ayudas-rf11.js';
import { comoRol } from './ayudas-rf14.js';
import { EV, EV2, EV3, ev, evAutorizada, listaOpiniones, montarOpiniones, promedios, json, errorApi } from './ayudas-rf13.js';

const RUTA = '/app/evaluaciones/';
const aviso = (page, texto) => page.locator('.aviso', { hasText: texto });
const filas = (page) => page.locator('tbody tr');
const fila = (page, folio) => page.locator('tbody tr', { hasText: folio });
const visibles = (page) => page.locator('.lateral-destino:visible .lateral-etiqueta, .tactil-destino:visible .tactil-etiqueta').allTextContents();
const PROM = { general: 4.3, calidad: 4.5, atencion: 3.7, plazos: 3.0, recomendacion: 8.1, total: 3 };
const metrica = (page, etiqueta) => page.locator('.metrica').filter({ has: page.locator('.metrica-etiqueta', { hasText: new RegExp(`^${etiqueta}$`, 'i') }) });
const cargado = (page) => expect(page.locator('bugalu-evaluaciones [aria-busy="true"]')).toHaveCount(0);
const FALLOS = [
  { n: '401', r: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: /Tu sesión no es válida/ },
  { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: /El servicio no responde/ },
  { n: 'red', r: (r) => r.abort('connectionrefused'), texto: /Sin conexión/ },
  { n: 'no-json', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: /Algo salió mal/ },
];
const abrir = async (page, opciones = {}, ruta = RUTA) => {
  const o = await montarOpiniones(page, opciones);
  await page.goto(ruta);
  return o;
};

// =====================================================================================================================
test.describe('menu: destino OPINIONES', () => {
  test('el Administrador ve OPINIONES tras REPORTES en el lateral (escritorio) y con aria-current en su pantalla', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await abrir(page);
    const etiquetas = await visibles(page);
    expect(etiquetas.at(-1)).toBe('Opiniones');
    expect(etiquetas.at(-2)).toBe('Reportes');
    expect(etiquetas.every((t) => t.length <= 12)).toBe(true);
    await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Opiniones' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Opiniones' })).toHaveAttribute('href', RUTA);
  });

  test('en movil OPINIONES va al menu de la cabecera (no a la barra de cinco) y se llama como en la spec', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await abrir(page);
    await expect(page.locator('.tactil-destino:visible')).toHaveCount(5);
    expect(await visibles(page)).toEqual(['Inicio', 'Agenda', 'Proyectos', 'Pagos', 'Accesos']);
    await page.getByText('Menú', { exact: true }).click();
    const enlace = page.locator('.cabecera-menu-panel').getByRole('link', { name: 'Opiniones' });
    await expect(enlace).toHaveAttribute('href', RUTA);
    await expect(enlace).toHaveAttribute('aria-current', 'page');
  });

  for (const rol of ['cliente', 'personal', 'profesional']) {
    test(`${rol}: no ve OPINIONES en el lateral ni en el menu movil`, async ({ page }) => {
      await comoRol(page, rol);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/app/');
      await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link').first()).toBeVisible();
      await expect(page.getByRole('link', { name: 'Opiniones' })).toHaveCount(0);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByText('Menú', { exact: true }).click().catch(() => {});
      await expect(page.getByRole('link', { name: 'Opiniones' })).toHaveCount(0);
    });
  }
});

// =====================================================================================================================
test.describe('listado, promedios y filas', () => {
  test('encabezado de la spec: ruta Inicio / Opiniones, indice [A22] CONTROL / OPINIONES, titulo OPINIONES y descripcion; sin accion', async ({ page }) => {
    const consola = vigilarConsola(page);
    await abrir(page);
    await cargado(page);
    await expect(page.getByRole('heading', { level: 1, name: 'OPINIONES' })).toBeVisible();
    await expect(page.getByText('[A22] CONTROL / OPINIONES')).toBeVisible();
    await expect(page.getByText('Lo que dicen los clientes al cerrar sus proyectos. Publica los testimonios que autorizaron.')).toBeVisible();
    await expect(page.getByRole('navigation', { name: /Ruta|migas/i }).getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', '/app/');
    await expect(page.locator('.encabezado-ruta [aria-current="page"]')).toHaveText('Opiniones');
    await expect(page).toHaveTitle(/Opiniones/);
    expect(consola).toEqual([]);
  });

  test('cinco metricas con un decimal y coma ("4,3 de 5", "8,1 de 10") y "3 evaluaciones en total" bajo la primera', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.listar = (r) => r.fulfill(json(200, { evaluaciones: listaOpiniones().slice(0, 3), promedios: PROM }));
    await page.goto(RUTA);
    await expect(metrica(page, 'General')).toContainText('4,3 de 5');
    await expect(metrica(page, 'General')).toContainText('3 evaluaciones en total');
    await expect(metrica(page, 'Calidad')).toContainText('4,5 de 5');
    await expect(metrica(page, 'Atención')).toContainText('3,7 de 5');
    await expect(metrica(page, 'Plazos')).toContainText('3,0 de 5');
    await expect(metrica(page, 'Recomendación')).toContainText('8,1 de 10');
    await expect(page.locator('.metrica')).toHaveCount(5);
  });

  test('un promedio con un decimal exacto del servidor ("4.0") no pierde el decimal ni usa punto', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.listar = (r) => r.fulfill(json(200, { evaluaciones: listaOpiniones().slice(0, 1), promedios: { general: 4, calidad: 5.0, atencion: 4.25, plazos: 3, recomendacion: 10, total: 1 } }));
    await page.goto(RUTA);
    await expect(metrica(page, 'General')).toContainText('4,0 de 5');
    await expect(metrica(page, 'General')).toContainText('1 evaluación en total');
    await expect(metrica(page, 'Recomendación')).toContainText('10,0 de 10');
  });

  test('tabla EVALUACIONES: orden por creada_en descendente, folio enlazado a #evaluacion de su ficha, cliente con artistico y nombre', async ({ page }) => {
    await abrir(page);
    await cargado(page);
    await expect(page.getByRole('region', { name: 'EVALUACIONES' }).or(page.getByRole('heading', { name: 'EVALUACIONES' })).first()).toBeVisible();
    await expect(filas(page)).toHaveCount(4);
    const folios = await filas(page).locator('th').allTextContents();
    expect(folios.map((t) => t.trim())).toEqual(['P-2026-00013', 'P-2026-00012', 'P-2026-00014', 'P-2026-00015']);
    const enlace = fila(page, 'P-2026-00012').getByRole('link', { name: 'P-2026-00012' });
    await expect(enlace).toHaveAttribute('href', /\/app\/proyectos\/detalle\?id=11111111-1111-4111-8111-111111111111#evaluacion$/);
    await expect(fila(page, 'P-2026-00012')).toContainText('Ana Beat');
    await expect(fila(page, 'P-2026-00012')).toContainText('Ana Pérez');
    await expect(fila(page, 'P-2026-00013')).toContainText('Luis Soto');
    await expect(fila(page, 'P-2026-00012').getByRole('rowheader')).toBeVisible();
  });

  test('notas "General 4 · Calidad 5 · Atención 4 · Plazos 3", RECOMIENDA "9 de 10", fecha de Lima y comentario entero con saltos', async ({ page }) => {
    const largo = `Primera línea.\n${'palabra '.repeat(80)}fin.`;
    await abrir(page, { lista: [evAutorizada({ comentario: largo, creada_en: '2026-11-16T23:30:00-05:00' })] });
    const f = filas(page).first();
    await expect(f).toContainText('General 4 · Calidad 5 · Atención 4 · Plazos 3');
    await expect(f).toContainText('9 de 10');
    await expect(f).toContainText('16 nov 2026'); // 04:30 UTC del 17: la fecha es la de Lima
    await expect(f).not.toContainText('17 nov');
    await expect(f.locator('[data-comentario]')).toContainText('fin.');
    await expect(f.locator('[data-comentario]')).toHaveCSS('white-space', 'pre-line');
    const recortado = await f.locator('[data-comentario]').evaluate((x) => x.scrollHeight > x.clientHeight + 1 && getComputedStyle(x).overflow !== 'visible');
    expect(recortado).toBe(false);
  });

  test('"Nota baja" en texto solo cuando la nota general es 2 o menos (2 y 1 si; 3 no)', async ({ page }) => {
    const lista = [ev({ id: EV, general: 3, folio: 'P-1' }), ev({ id: EV2, general: 2, folio: 'P-2', creada_en: '2026-11-15T10:00:00-05:00' }), ev({ id: EV3, general: 1, folio: 'P-3', creada_en: '2026-11-14T10:00:00-05:00' })];
    await abrir(page, { lista });
    await expect(fila(page, 'P-1').getByText('Nota baja')).toBeHidden();
    await expect(fila(page, 'P-2').getByText('Nota baja')).toBeVisible();
    await expect(fila(page, 'P-3').getByText('Nota baja')).toBeVisible();
  });

  test('TESTIMONIO en texto: SIN AUTORIZACION, AUTORIZADO, PUBLICADO y RETIRADO con su fecha; acciones solo con autorizacion vigente', async ({ page }) => {
    await abrir(page);
    await expect(fila(page, 'P-2026-00014')).toContainText(/Sin autorización/i);
    await expect(fila(page, 'P-2026-00012')).toContainText(/Autorizado/i);
    await expect(fila(page, 'P-2026-00013')).toContainText(/Publicado/i);
    await expect(fila(page, 'P-2026-00015')).toContainText(/Retirado/i);
    await expect(fila(page, 'P-2026-00015')).toContainText('8 nov 2026');
    await expect(fila(page, 'P-2026-00012').getByRole('button', { name: /^Publicar testimonio de Ana Beat.*, P-2026-00012$/ })).toHaveText('Publicar');
    await expect(fila(page, 'P-2026-00013').getByRole('button', { name: /^Despublicar testimonio de Luis Soto, P-2026-00013$/ })).toHaveText('Despublicar');
    await expect(fila(page, 'P-2026-00014').getByRole('button')).toHaveCount(0);
    await expect(fila(page, 'P-2026-00015').getByRole('button')).toHaveCount(0);
  });

  test('un comentario hostil se pinta como texto y un cliente sin nombre artistico se llama por su nombre', async ({ page }) => {
    await abrir(page, { lista: [ev({ comentario: '<script>window.__x=1</script><b>negrita</b>', cliente: { id: 'c', nombre: '<i>Luis</i>', nombre_artistico: null } })] });
    await expect(filas(page).first()).toContainText('<script>window.__x=1</script><b>negrita</b>');
    await expect(filas(page).first().locator('b, script, i')).toHaveCount(0);
    expect(await page.evaluate(() => window.__x)).toBeUndefined();
  });

  test('sin comentario la celda dice "—"', async ({ page }) => {
    await abrir(page, { lista: [ev({ comentario: null })] });
    await expect(filas(page).first().locator('[data-comentario]')).toHaveText('—');
  });
});

// =====================================================================================================================
test.describe('publicar y despublicar', () => {
  test('Publicar: PATCH {publicado: true}, fila en "Publicando…" mientras responde, region viva "Testimonio de Ana Beat publicado." y el estado pasa a PUBLICADO', async ({ page }) => {
    const o = await montarOpiniones(page);
    let liberar;
    const espera = new Promise((r) => (liberar = r));
    o.con.publicar = async (r, n, cuerpo) => {
      await espera;
      o.lista = o.lista.map((x) => (x.id === EV ? { ...x, testimonio: { ...x.testimonio, publicado: cuerpo.publicado } } : x));
      return r.fulfill(json(200, o.lista.find((x) => x.id === EV)));
    };
    await page.goto(RUTA);
    const boton = fila(page, 'P-2026-00012').getByRole('button', { name: /Publicar testimonio/ });
    await boton.click();
    await expect(fila(page, 'P-2026-00012')).toContainText('Publicando…');
    await expect(fila(page, 'P-2026-00012').getByRole('button').first()).toBeDisabled();
    liberar();
    await expect(page.locator('[role="status"]', { hasText: /Testimonio de Ana Beat.* publicado\./ })).toHaveCount(1);
    expect(o.patches).toEqual([[EV, { publicado: true }]]);
    await expect(fila(page, 'P-2026-00012')).toContainText(/Publicado/i);
    await expect(fila(page, 'P-2026-00012').getByRole('button', { name: /Despublicar testimonio de Ana Beat/ })).toBeFocused();
  });

  test('Despublicar: PATCH {publicado: false} y "Testimonio de Luis Soto despublicado."', async ({ page }) => {
    const o = await abrir(page);
    await fila(page, 'P-2026-00013').getByRole('button', { name: /Despublicar/ }).click();
    await expect(page.locator('[role="status"]', { hasText: /Testimonio de Luis Soto despublicado\./ })).toHaveCount(1);
    expect(o.patches).toEqual([[EV2, { publicado: false }]]);
    await expect(fila(page, 'P-2026-00013')).toContainText(/Autorizado/i);
  });

  test('409 sin_autorizacion: "Ana Beat retiró su autorización: ya no se puede publicar." y la fila se recarga sin boton', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.publicar = (r) => {
      o.lista = o.lista.map((x) => (x.id === EV ? { ...x, testimonio: { ...x.testimonio, retirado_en: '2026-11-17T10:00:00-05:00' } } : x));
      return r.fulfill(errorApi(409, 'sin_autorizacion'));
    };
    await page.goto(RUTA);
    await fila(page, 'P-2026-00012').getByRole('button', { name: /Publicar testimonio/ }).click();
    await expect(aviso(page, /Ana Beat.* retiró su autorización: ya no se puede publicar/).first()).toBeVisible();
    await expect(fila(page, 'P-2026-00012')).toContainText(/Retirado/i);
    await expect(fila(page, 'P-2026-00012').getByRole('button')).toHaveCount(0);
  });

  test('404: "Esa evaluación ya no existe." y la lista se recarga sin ella', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.publicar = (r) => {
      o.lista = o.lista.filter((x) => x.id !== EV);
      return r.fulfill(errorApi(404, 'no_encontrado'));
    };
    await page.goto(RUTA);
    await fila(page, 'P-2026-00012').getByRole('button', { name: /Publicar testimonio/ }).click();
    await expect(aviso(page, 'Esa evaluación ya no existe').first()).toBeVisible();
    await expect(page.getByText('P-2026-00012')).toHaveCount(0);
  });

  for (const f of FALLOS) {
    test(`publicar con ${f.n}: aviso con su texto, el boton vuelve a estar disponible y la fila no cambia`, async ({ page }) => {
      const o = await montarOpiniones(page);
      o.con.publicar = (r) => f.r(r);
      await page.goto(RUTA);
      await fila(page, 'P-2026-00012').getByRole('button', { name: /Publicar testimonio/ }).click();
      await expect(aviso(page, f.texto).first()).toBeVisible();
      if (f.n === '401') return; // la sesion no es valida: la pantalla cambia al aviso de acceso
      await expect(fila(page, 'P-2026-00012')).toContainText(/Autorizado/i);
      await expect(fila(page, 'P-2026-00012').getByRole('button', { name: /Publicar testimonio/ })).toBeEnabled();
    });
  }

  test('403 al publicar: la pantalla pasa a [403] SOLO ADMINISTRACION', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.publicar = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await page.goto(RUTA);
    await fila(page, 'P-2026-00012').getByRole('button', { name: /Publicar testimonio/ }).click();
    await expect(page.getByRole('heading', { name: '[403] SOLO ADMINISTRACIÓN' })).toBeVisible();
  });
});

// =====================================================================================================================
test.describe('filtros', () => {
  test('el formulario GET navega con desde, hasta y publicado en la URL; la API recibe esos parametros; aparece "Quitar filtros"', async ({ page }) => {
    const o = await abrir(page);
    await page.getByLabel('Desde').fill('2026-11-06');
    await page.getByLabel('Hasta').fill('2026-11-30');
    await page.getByLabel('Publicado').selectOption('false');
    await page.getByRole('button', { name: 'Filtrar' }).click();
    await expect(page).toHaveURL(/\/app\/evaluaciones\/?\?desde=2026-11-06&hasta=2026-11-30&publicado=false$/);
    await expect(page.getByLabel('Desde')).toHaveValue('2026-11-06');
    await expect(page.getByLabel('Hasta')).toHaveValue('2026-11-30');
    await expect(page.getByLabel('Publicado')).toHaveValue('false');
    expect(o.vistas.at(-1)).toEqual({ desde: '2026-11-06', hasta: '2026-11-30', publicado: 'false' });
    await expect(filas(page)).toHaveCount(2); // 00012 (autorizada, sin publicar) y 00014 (sin autorizacion) del 10 nov; 00015 es del 5 nov
    await expect(page.getByRole('link', { name: 'Quitar filtros' })).toHaveAttribute('href', RUTA);
    await expect(metrica(page, 'General')).toContainText('en el periodo');
  });

  test('sin filtros no hay "Quitar filtros" y el metadato dice "en total"; los selectores son Todas, Publicadas y Sin publicar', async ({ page }) => {
    await abrir(page);
    await expect(page.getByRole('link', { name: 'Quitar filtros' })).toBeHidden();
    await expect(metrica(page, 'General')).toContainText('en total');
    await expect(page.getByLabel('Publicado').locator('option')).toHaveText(['Todas', 'Publicadas', 'Sin publicar']);
    await expect(page.getByLabel('Desde')).toHaveAttribute('type', 'date');
    await expect(page.getByLabel('Hasta')).toHaveAttribute('type', 'date');
  });

  test('solo publicadas: la API recibe publicado=true y la tabla trae solo la publicada', async ({ page }) => {
    const o = await abrir(page, {}, `${RUTA}?publicado=true`);
    await expect(filas(page)).toHaveCount(1);
    expect(o.vistas.at(-1)).toEqual({ publicado: 'true' });
    await expect(page.getByLabel('Publicado')).toHaveValue('true');
    await expect(metrica(page, 'General')).toContainText('en total');
  });

  for (const [consulta, texto] of [
    ['?publicado=true&desde=2027-01-01&hasta=2027-01-31', 'No hay evaluaciones publicadas del 1 ene 2027 al 31 ene 2027.'],
    ['?publicado=false&desde=2027-01-01', 'No hay evaluaciones sin publicar desde el 1 ene 2027.'],
    ['?hasta=2020-01-31', 'No hay evaluaciones hasta el 31 ene 2020.'],
    ['?publicado=true&desde=2027-01-01', 'No hay evaluaciones publicadas desde el 1 ene 2027.'],
  ]) {
    test(`sin resultados ${consulta}: "${texto}" con "Quitar filtros" y los controles siguen`, async ({ page }) => {
      await abrir(page, { lista: [evAutorizada()] }, `${RUTA}${consulta}`);
      await expect(aviso(page, texto)).toBeVisible();
      await expect(aviso(page, texto).getByRole('link', { name: 'Quitar filtros' })).toHaveAttribute('href', RUTA);
      await expect(page.getByRole('button', { name: 'Filtrar' })).toBeVisible();
      await expect(filas(page)).toHaveCount(0);
    });
  }

  test('sin evaluaciones y sin filtros: "Aún no hay evaluaciones" + texto, metricas en "—" y sin controles', async ({ page }) => {
    await abrir(page, { lista: [] });
    await expect(aviso(page, 'Aún no hay evaluaciones')).toContainText('Los clientes evalúan al cerrar sus proyectos.');
    await expect(page.getByRole('button', { name: 'Filtrar' })).toHaveCount(0);
    for (const m of ['General', 'Calidad', 'Atención', 'Plazos', 'Recomendación']) await expect(metrica(page, m).locator('.metrica-valor')).toHaveText('—');
    await expect(metrica(page, 'General')).toContainText('0 evaluaciones en total');
  });

  test('HASTA anterior a DESDE en el formulario: error local bajo HASTA "La fecha final no puede ser anterior a la inicial.", sin navegar ni pedir', async ({ page }) => {
    const o = await abrir(page);
    await cargado(page);
    const antes = o.vistas.length;
    await page.getByLabel('Desde').fill('2026-11-20');
    await page.getByLabel('Hasta').fill('2026-11-10');
    await page.getByRole('button', { name: 'Filtrar' }).click();
    await expect(page.getByText('La fecha final no puede ser anterior a la inicial.').first()).toBeVisible();
    await expect(page.getByLabel('Hasta')).toHaveAttribute('aria-invalid', 'true');
    await expect(aviso(page, 'Revisa 1 campo')).toBeVisible();
    await expect(page).not.toHaveURL(/desde=/);
    expect(o.vistas.length).toBe(antes);
  });

  test('una URL con hasta < desde dice lo mismo bajo HASTA y no llama a la API', async ({ page }) => {
    const o = await abrir(page, {}, `${RUTA}?desde=2026-11-20&hasta=2026-11-10`);
    await expect(page.getByText('La fecha final no puede ser anterior a la inicial.').first()).toBeVisible();
    expect(o.vistas).toEqual([]);
  });

  test('422 del servidor por fechas: el mismo texto bajo HASTA (spec: "local y servidor")', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.listar = (r) => r.fulfill(json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'hasta' } } }));
    await page.goto(`${RUTA}?desde=2026-11-01&hasta=2026-11-30`);
    await expect(page.getByText('La fecha final no puede ser anterior a la inicial.').first()).toBeVisible();
  });

  test('parametros basura en la URL (fecha invalida, publicado desconocido) se ignoran sin pedirlos al servidor', async ({ page }) => {
    const o = await abrir(page, {}, `${RUTA}?desde=ayer&hasta=2026-13-45&publicado=quizas`);
    await expect(filas(page)).toHaveCount(4);
    expect(o.vistas.at(-1)).toEqual({});
  });
});

// =====================================================================================================================
test.describe('estados del sistema', () => {
  test('mientras carga: "Cargando opiniones…" con aria-busy', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.listar = async (r) => {
      await new Promise((x) => setTimeout(x, 700));
      return r.fulfill(json(200, { evaluaciones: o.lista, promedios: promedios(o.lista) }));
    };
    await page.goto(RUTA);
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(page.getByText('Cargando opiniones…')).toBeVisible();
    await cargado(page);
  });

  test('401: aviso de sesion y enlace con ?volver= que conserva la URL, sin controles', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.listar = (r) => r.fulfill(errorApi(401, 'no_autenticado'));
    await page.goto(`${RUTA}?publicado=true`);
    await expect(aviso(page, 'Tu sesión no es válida').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Ir al acceso/ })).toHaveAttribute('href', `/acceso/interno?volver=${encodeURIComponent('/app/evaluaciones/?publicado=true')}`);
    await expect(page.getByRole('button', { name: 'Filtrar' })).toHaveCount(0);
    await sinViolaciones(page);
  });

  test('403: "[403] SOLO ADMINISTRACIÓN" y sin Reintentar', async ({ page }) => {
    const o = await montarOpiniones(page);
    o.con.listar = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await page.goto(RUTA);
    await expect(page.getByRole('heading', { name: '[403] SOLO ADMINISTRACIÓN' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await sinViolaciones(page);
  });

  for (const f of FALLOS.slice(1)) {
    test(`${f.n}: aviso con su texto y Reintentar; reintentar recupera la lista`, async ({ page }) => {
      const o = await montarOpiniones(page);
      o.con.listar = (r, n) => (n === 1 ? f.r(r) : undefined);
      await page.goto(RUTA);
      await expect(aviso(page, f.texto).first()).toBeVisible();
      await page.getByRole('button', { name: 'Reintentar' }).click();
      await expect(filas(page)).toHaveCount(4);
    });
  }

  test('sin JavaScript: "Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página."', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const p = await ctx.newPage();
    await p.goto(RUTA);
    const texto = await p.locator('main').innerText(); // innerText solo cuenta lo visible; Playwright ignora el texto dentro de <noscript>
    expect(texto).toMatch(/Esta sección necesita JavaScript/i); // V2: el rótulo del Aviso va en mayúsculas por CSS (aviso.md)
    expect(texto).toContain('Actívalo en tu navegador y recarga la página.');
    await ctx.close();
  });
});

// =====================================================================================================================
test.describe('formato y diseno: 320 px, axe, teclado', () => {
  for (const ancho of [1440, 320]) {
    test(`a ${ancho} px: sin desborde horizontal y sin violaciones de axe (con datos)`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho === 320 ? 700 : 900 });
      const consola = vigilarConsola(page);
      await abrir(page);
      await cargado(page);
      expect(await sinDesborde(page)).toBe(true);
      await sinViolaciones(page);
      expect(consola).toEqual([]);
    });
  }

  test('axe: vacio, sin resultados y con el error de fechas', async ({ page }) => {
    await abrir(page, { lista: [] });
    await sinViolaciones(page);
    const p2 = await page.context().newPage();
    await abrir(p2, { lista: [evAutorizada()] }, `${RUTA}?hasta=2020-01-01`);
    await sinViolaciones(p2);
    const p3 = await page.context().newPage();
    await abrir(p3, {}, `${RUTA}?desde=2026-11-20&hasta=2026-11-10`);
    await sinViolaciones(p3);
  });

  test('320 px: la tabla pasa a tarjetas <dl> (sin cabecera visible, cada celda con su etiqueta) y las cinco metricas van una por fila', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await abrir(page);
    await cargado(page);
    await expect(page.locator('thead')).toHaveClass(/visualmente-oculto/);
    const rotulos = await filas(page).first().locator('td').evaluateAll((tds) => tds.map((t) => (t.dataset.etiqueta ? getComputedStyle(t, '::before').content : '')));
    for (const r of ['Cliente', 'Fecha', 'Notas', 'Recomienda', 'Comentario', 'Testimonio']) expect(rotulos.join('|'), `etiqueta de tarjeta ${r}`).toContain(r);
    const ys = await page.locator('.metrica').evaluateAll((ms) => ms.map((m) => Math.round(m.getBoundingClientRect().y)));
    expect(new Set(ys).size, JSON.stringify(ys)).toBe(5);
    const recortado = await filas(page).first().evaluate((f) => [...f.querySelectorAll('*')].some((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow !== 'visible'));
    expect(recortado).toBe(false);
  });

  test('320 px: un comentario largo sin espacios se parte y no desborda; los botones de publicar tienen altura tactil', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await abrir(page, { lista: [evAutorizada({ comentario: 'x'.repeat(300) })] });
    await cargado(page);
    expect(await sinDesborde(page)).toBe(true);
    const caja = await filas(page).first().getByRole('button').boundingBox();
    expect(caja.height).toBeGreaterThanOrEqual(44);
  });

  test('teclado: Tab llega al boton Publicar y Enter lo activa; el foco queda en el boton de la fila repintada', async ({ page }) => {
    const o = await abrir(page);
    const boton = fila(page, 'P-2026-00012').getByRole('button', { name: /Publicar testimonio/ });
    await boton.focus();
    await page.keyboard.press('Enter');
    await expect(fila(page, 'P-2026-00012').getByRole('button', { name: /Despublicar testimonio/ })).toBeFocused();
    expect(o.patches).toHaveLength(1);
  });

  test('el estado del testimonio nunca va solo por color: cada etiqueta de TESTIMONIO tiene texto', async ({ page }) => {
    await abrir(page);
    const vacias = await page.locator('tbody .etiqueta').evaluateAll((es) => es.filter((e) => !e.textContent.trim()).length);
    expect(vacias).toBe(0);
    await expect(page.locator('tbody .etiqueta')).toHaveCount(4);
  });
});

// =====================================================================================================================
test.describe('P6 CIERRE DE PROYECTOS en Parametros', () => {
  async function montarParametros(page, { parametros = { ...PARAMETROS(), dias_conformidad_cierre: 7 } } = {}) {
    await sesion(page, 'administrador');
    const e = { parches: [], previas: [], parametros };
    await simular(page, 'GET', '/parametros', (r) => r.fulfill(json(200, e.parametros)));
    await simular(page, 'GET', '/parametros/danos', json(200, { tarifa_hora_gestion: '25.00', tope_horas_sesiones_perdidas: 4 }));
    await simular(page, 'PATCH', '/parametros', (r) => {
      const cuerpo = r.request().postDataJSON();
      e.parches.push(cuerpo);
      e.parametros = { ...e.parametros, ...cuerpo };
      return r.fulfill(json(200, e.parametros));
    });
    await simular(page, 'POST', '/cambios-sensibles/previsualizar', (r) => { e.previas.push(r.request().postDataJSON()); return r.fulfill(json(200, { cambios: [], impacto: {}, afectadas: [], token: 't' })); });
    return e;
  }
  const abrirParametros = async (page) => {
    await page.goto('/app/franjas/parametros');
    await expect(page.getByLabel('Días para la conformidad')).toBeVisible();
  };
  const dias = (page) => page.getByLabel('Días para la conformidad');

  test('panel P6 CIERRE DE PROYECTOS tras P5 y antes de "Guardar parámetros": campo numerico 1-30, entero, obligatorio, con ayuda y valor cargado', async ({ page }) => {
    await montarParametros(page);
    await abrirParametros(page);
    const titulos = await page.evaluate(() => [...document.querySelectorAll('main .panel-titulo')].map((h) => h.textContent.trim().replace(/\s+/g, ' ')));
    const i5 = titulos.findIndex((t) => /P5/.test(t));
    const i6 = titulos.findIndex((t) => /P6\s+Cierre de proyectos/i.test(t));
    expect(i6, titulos.join(' | ')).toBeGreaterThan(-1);
    expect(i6).toBeGreaterThan(i5);
    await expect(dias(page)).toHaveAttribute('type', 'number');
    for (const [k, v] of [['min', '1'], ['max', '30'], ['step', '1']]) await expect(dias(page)).toHaveAttribute(k, v);
    await expect(dias(page)).toHaveAttribute('required', '');
    await expect(dias(page)).toHaveValue('7');
    await expect(dias(page)).toHaveAccessibleDescription(/Días que tiene el cliente para responder antes de que el proyecto se cierre solo\. Le recordamos dos días antes\./);
    const orden = await page.evaluate(() => {
      const c = document.querySelector('[name="dias_conformidad_cierre"]');
      const g = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Guardar parámetros'));
      return Boolean(c.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(orden).toBe(true);
  });

  test('cambiar solo los dias se guarda en un paso (PATCH {dias_conformidad_cierre: 10} como numero) sin revision de cambios sensibles: no es sensible', async ({ page }) => {
    const e = await montarParametros(page);
    await abrirParametros(page);
    await dias(page).fill('10');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.getByText('Parámetros guardados')).toBeVisible();
    expect(e.previas).toEqual([]);
    expect(e.parches).toEqual([{ dias_conformidad_cierre: 10 }]);
    await expect(page.locator('bugalu-cambio-sensible').getByRole('heading')).toHaveCount(0);
  });

  for (const v of ['0', '31', '7.5', '-1', '', '1e1']) {
    test(`dias "${v}": "Escribe un número de días de 1 a 30." bajo el campo y no se envia`, async ({ page }) => {
      const e = await montarParametros(page);
      await abrirParametros(page);
      await dias(page).fill(v);
      await page.getByRole('button', { name: 'Guardar parámetros' }).click();
      await expect(page.getByText('Escribe un número de días de 1 a 30.').first()).toBeVisible();
      await expect(dias(page)).toHaveAttribute('aria-invalid', 'true');
      expect(e.parches).toEqual([]);
    });
  }

  for (const v of ['1', '30']) {
    test(`dias "${v}" (limites) se aceptan`, async ({ page }) => {
      const e = await montarParametros(page);
      await abrirParametros(page);
      await dias(page).fill(v);
      await page.getByRole('button', { name: 'Guardar parámetros' }).click();
      await expect(page.getByText('Parámetros guardados')).toBeVisible();
      expect(e.parches).toEqual([{ dias_conformidad_cierre: Number(v) }]);
    });
  }

  test('si /parametros aun no trae dias_conformidad_cierre: campo vacio y guardar otro parametro no lo envia ni lo valida', async ({ page }) => {
    const { dias_conformidad_cierre, ...sin } = { ...PARAMETROS(), dias_conformidad_cierre: 7 };
    const e = await montarParametros(page, { parametros: sin });
    await abrirParametros(page);
    await expect(dias(page)).toHaveValue('');
    await page.getByLabel(/Precio sugerido de mezcla/).fill('175');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.getByText('Parámetros guardados')).toBeVisible();
    expect(Object.keys(e.parches[0])).not.toContain('dias_conformidad_cierre');
  });

  test('un cambio sensible a la vez que los dias: los dias no viajan por la revision sensible sino en el guardado directo', async ({ page }) => {
    const e = await montarParametros(page);
    await abrirParametros(page);
    await dias(page).fill('12');
    await page.locator('[name="porcentaje_adelanto"]').fill('40');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect.poll(() => e.previas.length + e.parches.length).toBeGreaterThan(0);
    const sensibles = e.previas.flatMap((p) => Object.keys(p?.cambios ?? {}));
    expect(sensibles).not.toContain('dias_conformidad_cierre');
  });

  test('axe en Parametros con P6 y a 320 px sin desborde', async ({ page }) => {
    await montarParametros(page);
    await page.setViewportSize({ width: 320, height: 700 });
    await abrirParametros(page);
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
  });

  test('el PATCH con 503 del servidor muestra el aviso y conserva el valor escrito', async ({ page }) => {
    await montarParametros(page);
    await page.route((u) => u.pathname === '/api/v1/parametros', (r) => (r.request().method() === 'PATCH' ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : r.fallback()));
    await abrirParametros(page);
    await dias(page).fill('9');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.getByText(/El servicio no responde/).first()).toBeVisible();
    await expect(dias(page)).toHaveValue('9');
  });
});

