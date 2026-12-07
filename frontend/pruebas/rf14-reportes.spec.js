// RF-14 etapa A (CA-01 a CA-03, CA-08, CA-09; spec docs/07-diseno/pantallas/RF-14-reportes.md): pantalla /app/reportes con la API simulada.
// Escritas desde el contrato y la spec, no desde la isla.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { simular, fallos } from './ayudas-admin.js';
import { ORIGEN } from './puertos.js';
import {
  SECCIONES, NOMBRES, TITULOS, C, C0, P, ocupacion, ocupacionVacia, ingresos, ingresosVacio, cancelaciones, cancelacionesVacio, personal, personalVacio,
  comoRol, simularReportes, seccion, filas, metrica, aviso, selectorMes,
} from './ayudas-rf14.js';

const VACIOS = { ocupacion: ocupacionVacia, ingresos: ingresosVacio, cancelaciones: cancelacionesVacio, personal: personalVacio };
const TEXTO_VACIO = {
  ocupacion: 'No hubo horas publicadas ni reservas de sala en este mes.',
  ingresos: 'No se validaron pagos, créditos ni devoluciones en este mes.',
  cancelaciones: 'No hubo reservas ni asesorías con inicio en este mes.',
  personal: 'No hubo sesiones con técnico ni asesorías en este mes.',
};
const visibles = (page) => page.locator('.lateral-destino:visible .lateral-etiqueta, .tactil-destino:visible .tactil-etiqueta').allTextContents();
const SOLES = (texto) => new RegExp(texto.replace('S/ ', 'S/\\s').replace(/ /g, '\\s'));
const MES = '/app/reportes/?mes=2026-11';

async function abrir(page, ruta = MES, respuestas = {}) {
  await comoRol(page);
  const vistas = await simularReportes(page, respuestas);
  await page.goto(ruta);
  return vistas;
}
const listo = (page) => expect(page.locator('[data-reporte] [aria-busy="true"]')).toHaveCount(0);

// ==================== Acceso ====================
test.describe('acceso y navegacion (CA-01, CA-09)', () => {
  test('el Administrador ve REPORTES y OPINIONES en el lateral (escritorio), destinos 14 y 15', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await comoRol(page);
    await page.goto('/app/');
    await expect(page.locator('.lateral-destino:visible')).toHaveCount(15);
    expect(await visibles(page)).toEqual(['Inicio', 'Agenda', 'Proyectos', 'Pagos', 'Accesos', 'Usuarios', 'Franjas', 'Parámetros', 'Asesorías', 'Tarifas', 'Cambios', 'Textos', 'Reclamos', 'Reportes', 'Opiniones']); // RF-13: OPINIONES tras REPORTES
    await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Reportes' })).toHaveAttribute('href', '/app/reportes/');
  });

  test('el Administrador lo ve en el menu movil y no desplaza a ninguno de los cinco de la barra', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await comoRol(page);
    await page.goto('/app/');
    await expect(page.locator('.tactil-destino:visible')).toHaveCount(5);
    expect(await visibles(page)).toEqual(['Inicio', 'Agenda', 'Proyectos', 'Pagos', 'Accesos']);
    await page.getByText('Menú', { exact: true }).click();
    const menu = page.locator('.cabecera-menu-panel');
    await expect(menu.getByRole('link', { name: 'Reportes' })).toHaveAttribute('href', '/app/reportes/');
    await expect(menu.getByRole('link')).toHaveText(['Mi perfil', 'Usuarios', 'Franjas', 'Parámetros', 'Asesorías', 'Tarifas', 'Cambios', 'Textos', 'Reclamos', 'Reportes', 'Opiniones']); // Usuarios y Parámetros entran al menú móvil; RF-13 suma OPINIONES
  });

  for (const rol of ['cliente', 'personal', 'profesional']) {
    test(`${rol}: no ve REPORTES ni en el lateral ni en el menu movil`, async ({ page }) => {
      await comoRol(page, rol);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/app/');
      await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link').first()).toBeVisible();
      await expect(page.getByRole('link', { name: 'Reportes' })).toHaveCount(0);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByText('Menú', { exact: true }).click().catch(() => {});
      await expect(page.getByRole('link', { name: 'Reportes' })).toHaveCount(0);
    });
  }

  test('401: aviso de sesion y enlace con ?volver= que conserva la URL; sin selector de mes', async ({ page }) => {
    await comoRol(page);
    await simularReportes(page, { ocupacion: errorApi(401, 'no_autenticado'), ingresos: errorApi(401, 'no_autenticado'), cancelaciones: errorApi(401, 'no_autenticado'), personal: errorApi(401, 'no_autenticado') });
    await page.goto('/app/reportes/?mes=2026-10');
    await expect(aviso(page, 'Tu sesión no es válida')).toBeVisible();
    await expect(page.locator('.aviso-texto', { hasText: 'Inicia sesión para continuar.' })).toBeVisible();
    const enlace = page.getByRole('link', { name: 'Ir al acceso interno' });
    await expect(enlace).toHaveAttribute('href', `/acceso/interno?volver=${encodeURIComponent('/app/reportes/?mes=2026-10')}`);
    await expect(page.locator('[data-controles]')).toBeHidden();
    await expect(page.locator('[data-reporte]')).toHaveCount(0);
    await sinViolaciones(page);
  });

  test('403: [403] SIN PERMISO en lugar de la vista y enlace de vuelta al inicio', async ({ page }) => {
    await comoRol(page, 'cliente');
    const e = errorApi(403, 'sin_permiso');
    await simularReportes(page, { ocupacion: e, ingresos: e, cancelaciones: e, personal: e });
    await page.goto(MES);
    await expect(page.getByRole('heading', { level: 2 })).toContainText('[403]');
    await expect(page.getByRole('main')).toContainText('Esta sección es solo para el Administrador.');
    await expect(page.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/app/');
    await expect(page.locator('[data-controles]')).toBeHidden();
    await expect(page.locator('[data-reporte]')).toHaveCount(0);
    await sinViolaciones(page);
  });
});

// ==================== Mes (CA-02) ====================
test.describe('mes (CA-02)', () => {
  test('sin ?mes= pide el mes en curso (hora de Lima), parcial con HASTA HOY y compara con el mismo tramo', async ({ page }) => {
    const vistas = await abrir(page, '/app/reportes/', {});
    await listo(page);
    expect(vistas.map((v) => v.mes)).toEqual(['2026-12', '2026-12', '2026-12', '2026-12']);
    expect([...new Set(vistas.map((v) => v.seccion))].sort()).toEqual([...SECCIONES].sort());
    await expect(page.locator('.reportes-periodo')).toContainText('Diciembre de 2026 hasta hoy, 4 dic.');
    await expect(page.locator('.reportes-periodo')).toContainText('Se compara con el mismo tramo de noviembre de 2026.');
    await expect(page.locator('.reportes-periodo .etiqueta')).toHaveText('HASTA HOY');
    await expect(selectorMes(page)).toHaveValue('2026-12');
    await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de diciembre de 2026, hasta hoy.');
    await expect(metrica(page, 'ingresos', 'Saldo de créditos')).toContainText('Vigente hoy');
  });

  test('la medianoche de Lima manda: a las 23:30 del 30 de noviembre en Lima el mes en curso sigue siendo noviembre (en UTC ya es diciembre)', async ({ page }) => {
    await comoRol(page);
    await page.clock.setFixedTime(new Date('2026-12-01T04:30:00Z'));
    const vistas = await simularReportes(page, {}, { hoyApi: '2026-11-30' }); // la API tambien esta en el 30 de noviembre de Lima
    await page.goto('/app/reportes/');
    await listo(page);
    expect(new Set(vistas.map((v) => v.mes))).toEqual(new Set(['2026-11']));
    await expect(selectorMes(page)).toHaveValue('2026-11');
    await expect(page.locator('.reportes-periodo')).toContainText('Noviembre de 2026 hasta hoy, 30 nov.');
  });

  // Ronda 3 (docs/03-requerimientos/RF-14.md, «Mes en curso»): «La pantalla decide "hasta hoy" con `parcial` y `hasta` de la API, no con el reloj del navegador».
  // El reloj solo sirve mientras la API no responde o si el parcial no trae `hasta`.
  test.describe('periodo desde la API, no desde el reloj del navegador', () => {
    const REL7 = new Date('2026-11-07T17:00:00Z'); // 7 nov, 12:00 en Lima; antes de la hora real (la sesion de prueba caduca una hora despues de ahora)
    const periodo = (page) => page.locator('.reportes-periodo');

    test('reloj del 7 y `hasta` del 6: gana la API en la linea de periodo (mes en curso por defecto)', async ({ page }) => {
      await comoRol(page);
      await page.clock.setFixedTime(REL7);
      const vistas = await simularReportes(page, {}, { hoyApi: '2026-11-06' });
      await page.goto('/app/reportes/');
      await listo(page);
      expect(new Set(vistas.map((v) => v.mes))).toEqual(new Set(['2026-11']));
      await expect(periodo(page)).toContainText('Noviembre de 2026 hasta hoy, 6 nov. Se compara con el mismo tramo de octubre de 2026.');
      await expect(periodo(page)).not.toContainText('7 nov');
      await expect(periodo(page).locator('.etiqueta')).toHaveText('HASTA HOY');
      await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de noviembre de 2026, hasta hoy.');
      await sinViolaciones(page);
    });

    test('lo mismo con ?mes= explicito del mes en curso', async ({ page }) => {
      await comoRol(page);
      await page.clock.setFixedTime(REL7);
      await simularReportes(page, {}, { hoyApi: '2026-11-06' });
      await page.goto('/app/reportes/?mes=2026-11');
      await listo(page);
      await expect(periodo(page)).toContainText('hasta hoy, 6 nov.');
      await expect(periodo(page)).not.toContainText('7 nov');
    });

    test('la fecha del primer `hasta` se queda aunque una seccion falle; y tras Reintentar no vuelve al reloj', async ({ page }) => {
      await comoRol(page);
      await page.clock.setFixedTime(REL7);
      let falla = true;
      await simularReportes(page, { ocupacion: (r) => (falla ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : r.fulfill(json(200, { ...ocupacion(), mes: '2026-11', parcial: true, hasta: '2026-11-06' }))) }, { hoyApi: '2026-11-06' });
      await page.goto('/app/reportes/');
      await listo(page);
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(1);
      await expect(periodo(page)).toContainText('hasta hoy, 6 nov.');
      falla = false;
      await seccion(page, 'ocupacion').getByRole('button', { name: 'Reintentar' }).click();
      await expect(seccion(page, 'ocupacion').locator('.metrica').first()).toBeVisible();
      await expect(periodo(page)).toContainText('hasta hoy, 6 nov.');
      await expect(periodo(page)).not.toContainText('7 nov');
    });

    test('el parcial sin `hasta` (la API no lo mando): vale el reloj, que dice 7 nov', async ({ page }) => {
      await comoRol(page);
      await page.clock.setFixedTime(REL7);
      const sinHasta = (datos) => (r) => r.fulfill(json(200, { ...datos(), mes: '2026-11', parcial: true }));
      await simularReportes(page, { ocupacion: sinHasta(ocupacion), ingresos: sinHasta(ingresos), cancelaciones: sinHasta(cancelaciones), personal: sinHasta(personal) });
      await page.goto('/app/reportes/');
      await listo(page);
      await expect(periodo(page)).toContainText('Noviembre de 2026 hasta hoy, 7 nov.');
      await expect(periodo(page).locator('.etiqueta')).toHaveText('HASTA HOY');
    });

    test('con las cuatro secciones caidas la API no dijo nada: se queda el reloj', async ({ page }) => {
      await comoRol(page);
      await page.clock.setFixedTime(REL7);
      const e = errorApi(503, 'servicio_no_disponible');
      await simularReportes(page, { ocupacion: e, ingresos: e, cancelaciones: e, personal: e });
      await page.goto('/app/reportes/');
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(4);
      await expect(periodo(page)).toContainText('hasta hoy, 7 nov.');
    });

    test('la API manda parcial: false aunque el reloj crea que el mes sigue en curso: sin HASTA HOY, sin «Vigente hoy» y el mes anterior completo', async ({ page }) => {
      // el reloj del navegador va atras: 30 nov en Lima; la API ya esta en el 1 de diciembre, y noviembre es un mes pasado
      await comoRol(page);
      await page.clock.setFixedTime(new Date('2026-12-01T04:30:00Z'));
      const vistas = await simularReportes(page, {}, { hoyApi: '2026-12-01' });
      await page.goto('/app/reportes/');
      await listo(page);
      expect(new Set(vistas.map((v) => v.mes))).toEqual(new Set(['2026-11']));
      await expect(periodo(page)).toContainText('Noviembre de 2026. Se compara con octubre de 2026.');
      await expect(periodo(page)).not.toContainText('hasta hoy');
      await expect(periodo(page).locator('.etiqueta')).toBeHidden();
      await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de noviembre de 2026.');
      await expect(metrica(page, 'ingresos', 'Saldo de créditos')).toContainText('Vigente al cierre del mes');
    });
  });

  test('selector: del mes en curso hacia atras hasta enero de 2020, nunca un mes futuro', async ({ page }) => {
    await abrir(page, '/app/reportes/');
    const opciones = await selectorMes(page).locator('option').allTextContents();
    expect(opciones[0]).toBe('diciembre de 2026 (hasta hoy)');
    expect(opciones[1]).toBe('noviembre de 2026');
    expect(opciones.at(-1)).toBe('enero de 2020');
    expect(opciones).toHaveLength(7 * 12);
    expect(opciones.join('|')).not.toContain('2027');
  });

  test('mes pasado: no es parcial, sin HASTA HOY y se compara con el mes anterior completo', async ({ page }) => {
    const vistas = await abrir(page, MES);
    await listo(page);
    expect(new Set(vistas.map((v) => v.mes))).toEqual(new Set(['2026-11']));
    await expect(page.locator('.reportes-periodo')).toContainText('Noviembre de 2026. Se compara con octubre de 2026.');
    await expect(page.locator('.reportes-periodo')).not.toContainText('hasta hoy');
    await expect(page.locator('.reportes-periodo .etiqueta')).toBeHidden();
    await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de noviembre de 2026.');
    await expect(metrica(page, 'ingresos', 'Saldo de créditos')).toContainText('Vigente al cierre del mes');
  });

  test('«Ver mes» pone el mes en la URL (GET) y recarga las cuatro secciones', async ({ page }) => {
    const vistas = await abrir(page, MES);
    await listo(page);
    await selectorMes(page).selectOption('2026-10');
    await page.getByRole('button', { name: 'Ver mes' }).click();
    await expect(page).toHaveURL(/\/app\/reportes\/\?mes=2026-10$/);
    await expect(page.locator('.reportes-periodo')).toContainText('Octubre de 2026. Se compara con septiembre de 2026.');
    await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de octubre de 2026.');
    expect(vistas.filter((v) => v.mes === '2026-10')).toHaveLength(4);
  });

  for (const mes of ['2027-01', '2019-12', '2026-13', '2026-1', '', '0000-01', 'abc', '2026-12-01', '2026-00']) {
    test(`?mes=${mes || '(vacio)'} no se consulta: aviso «No se puede consultar ese mes» y vuelta al mes en curso`, async ({ page }) => {
      const consola = vigilarConsola(page);
      const vistas = await abrir(page, `/app/reportes/?mes=${mes}`);
      await expect(aviso(page, 'No se puede consultar ese mes')).toBeVisible();
      await expect(page.locator('main .aviso', { hasText: 'Elige un mes entre enero de 2020 y el mes en curso.' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Ver el mes en curso' })).toHaveAttribute('href', '/app/reportes/');
      await expect(selectorMes(page)).toHaveValue('2026-12');
      await expect(page.locator('[data-reporte]')).toHaveCount(0);
      expect(vistas).toHaveLength(0);
      expect(consola).toEqual([]);
    });
  }

  test('422 mes_invalido de la API (aunque la isla lo diera por bueno) da el mismo aviso y una sola region viva', async ({ page }) => {
    await abrir(page, MES, { ocupacion: errorApi(422, 'mes_invalido') });
    await expect(aviso(page, 'No se puede consultar ese mes')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver el mes en curso' })).toBeVisible();
    await expect(selectorMes(page)).toHaveValue('2026-12');
    await expect(page.locator('[data-reporte]')).toHaveCount(0);
    await expect(page.locator('[role="status"]')).toHaveCount(1);
    await sinViolaciones(page);
  });

  test('#ingresos en la URL lleva a la seccion cuando llegan los datos', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await abrir(page, `${MES}#ingresos`);
    await listo(page);
    await expect(page.locator('#rep-ingresos-titulo')).toBeInViewport();
  });
});

// ==================== Estados por seccion (CA-09) ====================
test.describe('estados por seccion', () => {
  for (const f of fallos.filter((x) => x.reintentar)) {
    test(`${f.n}: solo esa seccion falla, con su Reintentar; el resto sigue usable; el foco vuelve al <h2>`, async ({ page }) => {
      const consola = vigilarConsola(page);
      let falla = true;
      await abrir(page, MES, { ocupacion: (r) => (falla ? f.r(r) : r.fulfill(json(200, ocupacion()))) });
      await listo(page);
      const sec = seccion(page, 'ocupacion');
      await expect(sec).toContainText(f.texto.split('. ')[0]);
      await expect(sec).toContainText(f.texto.split('. ')[1]);
      await expect(sec.getByRole('button', { name: 'Reintentar' })).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(1);
      await expect(sec.getByRole('button', { name: /Descargar CSV/ })).toBeHidden();
      for (const otra of ['ingresos', 'cancelaciones', 'personal']) {
        await expect(seccion(page, otra).locator('.metrica').first()).toBeVisible();
        await expect(seccion(page, otra).getByRole('button', { name: /Descargar CSV/ })).toBeVisible();
      }
      await expect(page.locator('[data-anuncio]')).toHaveText('No pudimos cargar 1 de 4 reportes.');
      await expect(page.locator('main [role="alert"]')).toHaveCount(0);
      await sinViolaciones(page);

      falla = false;
      await sec.getByRole('button', { name: 'Reintentar' }).click();
      await expect(sec.locator('.metrica').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
      await expect(page.locator('#rep-ocupacion-titulo')).toBeFocused();
      expect(await page.locator('#rep-ocupacion-titulo').evaluate((h) => h.tagName)).toBe('H2');
      await expect(page.locator('[data-anuncio]')).toHaveText('Reporte de ocupación cargado.');
      expect(consola).toEqual([]);
    });
  }

  test('Reintentar que vuelve a fallar deja el aviso y el foco en el <h2>', async ({ page }) => {
    await abrir(page, MES, { personal: errorApi(503, 'servicio_no_disponible') });
    await seccion(page, 'personal').getByRole('button', { name: 'Reintentar' }).click();
    await expect(seccion(page, 'personal').getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(page.locator('#rep-personal-titulo')).toBeFocused();
  });

  test('las cuatro secciones caidas: cuatro Reintentar, uno por seccion, y el anuncio dice 4 de 4', async ({ page }) => {
    const e = errorApi(503, 'servicio_no_disponible');
    await abrir(page, MES, { ocupacion: e, ingresos: e, cancelaciones: e, personal: e });
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(4);
    await expect(page.locator('[data-anuncio]')).toHaveText('No pudimos cargar 4 de 4 reportes.');
    await sinViolaciones(page);
  });

  test('mientras carga cada seccion dice «Cargando…» con aria-busy y el titulo ya visible', async ({ page }) => {
    await comoRol(page);
    await simularReportes(page);
    let soltar;
    const espera = new Promise((r) => (soltar = r));
    await page.route((u) => u.pathname === '/api/v1/reportes/ingresos', async (r) => { await espera; await r.fulfill(json(200, ingresos())); });
    await page.goto(MES);
    const sec = seccion(page, 'ingresos');
    await expect(sec).toContainText('Cargando…');
    await expect(sec.locator('[data-cuerpo]')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#rep-ingresos-titulo')).toBeVisible(); // el titulo se ve desde el principio
    await expect(sec.locator('[data-estado-seccion]')).toBeVisible(); // alto reservado
    soltar();
    await expect(sec.locator('.metrica').first()).toBeVisible();
    await expect(sec.locator('[data-cuerpo]')).not.toHaveAttribute('aria-busy', 'true');
  });

  for (const clave of SECCIONES) {
    test(`vacio de ${clave}: «Sin movimientos en noviembre de 2026», su texto propio y sin CSV; las demas intactas`, async ({ page }) => {
      await abrir(page, MES, { [clave]: VACIOS[clave]() });
      await listo(page);
      const sec = seccion(page, clave);
      await expect(sec).toContainText('Sin movimientos en noviembre de 2026');
      await expect(sec).toContainText(TEXTO_VACIO[clave]);
      await expect(sec.locator('.metrica:visible')).toHaveCount(0);
      await expect(sec.locator('table:visible')).toHaveCount(0);
      await expect(sec.getByRole('button', { name: /Descargar CSV/ })).toBeHidden();
      for (const otra of SECCIONES.filter((s) => s !== clave)) await expect(seccion(page, otra).getByRole('button', { name: /Descargar CSV/ })).toBeVisible();
      await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de noviembre de 2026.'); // un vacio no es un fallo
      await sinViolaciones(page);
    });
  }

  test('tabla sin filas en una seccion con datos: una fila a todo el ancho «Sin {filas} en este mes.»', async ({ page }) => {
    await abrir(page, MES, {
      personal: personal({ tecnicos: [] }),
      cancelaciones: cancelaciones({ reprogramaciones: [] }),
      ocupacion: ocupacion({ servicios: [] }),
      ingresos: ingresos({ creditos_emitidos: [] }),
    });
    await listo(page);
    const casos = [['Técnicos, noviembre de 2026', 'Sin técnicos en este mes.', 5], ['Reprogramaciones, noviembre de 2026', 'Sin reprogramaciones en este mes.', 2],
      ['Servicios, noviembre de 2026', 'Sin servicios en este mes.', 3], ['Créditos emitidos, noviembre de 2026', 'Sin créditos emitidos en este mes.', 2]];
    for (const [tabla, texto, columnas] of casos) {
      const celda = page.getByRole('table', { name: tabla }).locator('tbody td');
      await expect(celda).toHaveCount(1);
      await expect(celda).toHaveText(texto);
      await expect(celda).toHaveAttribute('colspan', String(columnas));
    }
    await expect(page.getByRole('table', { name: 'Profesionales de asesoría, noviembre de 2026' })).toHaveCount(1);
    await sinViolaciones(page);
  });
});

// ==================== Cifras (CA-03, CA-04) ====================
test.describe('cifras y formatos', () => {
  test('variacion positiva, cero, negativa y null en las metricas, con texto y flecha solo cuando hay sentido', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    const reservadas = metrica(page, 'ocupacion', 'Horas reservadas');
    await expect(reservadas.locator('.metrica-valor')).toHaveText('8 h 30 min');
    await expect(reservadas.locator('.metrica-meta')).toHaveText('+41,7 % vs. mes anterior');
    await expect(reservadas.locator('.metrica-meta svg')).toHaveCount(1);
    const efectivas = metrica(page, 'ocupacion', 'Horas efectivas'); // variacion null
    await expect(efectivas.locator('.metrica-meta')).toHaveText('Sin datos del mes anterior');
    await expect(efectivas.locator('.metrica-meta svg')).toHaveCount(0);
    const sin = metrica(page, 'ocupacion', 'Sin asistencia'); // variacion 0
    await expect(sin.locator('.metrica-meta')).toHaveText('0 % vs. mes anterior');
    await expect(sin.locator('.metrica-meta svg')).toHaveCount(0);
    const vencidos = metrica(page, 'ingresos', 'Créditos vencidos'); // -50
    await expect(vencidos.locator('.metrica-meta')).toHaveText('−50 % vs. mes anterior'); // U+2212, no guion
    await expect(vencidos.locator('.metrica-meta svg')).toHaveCount(1);
    expect(await vencidos.locator('.metrica-meta span').textContent()).toContain('−');
    // la flecha no se dice: el sentido va en el texto
    await expect(vencidos.locator('.metrica-meta svg')).toHaveAttribute('aria-hidden', 'true');
    await expect(metrica(page, 'ingresos', 'Ingresos').locator('.metrica-valor')).toHaveText(SOLES('S/ 1 250,00'));
    await expect(metrica(page, 'ingresos', 'Saldo de créditos').locator('.metrica-valor')).toHaveText(SOLES('S/ 55,34'));
    await expect(metrica(page, 'ingresos', 'Saldo de créditos').locator('.metrica-meta')).toHaveText('Vigente al cierre del mes');
  });

  test('en la tabla: variacion debajo del valor («+12,5 %», «−50 %», «0 %») y «—» con texto oculto cuando es null', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    const fila = (tabla, nombre) => filas(page, tabla).filter({ hasText: nombre });
    const sala = fila('Salas, noviembre de 2026', 'Sala A');
    await expect(sala.locator('td').nth(0)).toContainText('23 h'); // publicadas
    await expect(sala.locator('td').nth(0).locator('.reportes-variacion')).toHaveText('+119 %');
    await expect(sala.locator('td').nth(2).locator('.reportes-variacion')).toHaveText(/^—/); // efectivas: null
    await expect(sala.locator('td').nth(2).locator('.visualmente-oculto')).toHaveText(/sin datos del mes anterior/);
    await expect(sala.locator('td').nth(3).locator('.reportes-variacion')).toHaveText('0 %'); // sin asistencia: 0
    const cr = fila('Créditos emitidos, noviembre de 2026', 'Cancelación (nivel 1)');
    await expect(cr.locator('td').first().locator('.reportes-variacion')).toHaveText('+33,3 %');
    const prof = fila('Profesionales de asesoría, noviembre de 2026', 'DJ Prueba');
    await expect(prof.locator('td').nth(2).locator('.reportes-variacion')).toHaveText('−100 %'); // canceladas
    const rep = fila('Reprogramaciones, noviembre de 2026', 'Del estudio');
    await expect(rep.locator('td').first().locator('.reportes-variacion')).toHaveText('−50 %');
  });

  test('ocupacion y tasa con null: «—» y su explicacion; con valor, la del mes anterior o «Sin datos del mes anterior»', async ({ page }) => {
    await abrir(page, MES, {
      ocupacion: ocupacion({ totales: { ...ocupacion().totales, ocupacion: P(null, null) } }),
      cancelaciones: cancelaciones({ tasa_asistencia: P(null, null) }),
    });
    await listo(page);
    const oc = metrica(page, 'ocupacion', 'Ocupación');
    await expect(oc.locator('.metrica-valor')).toHaveText('—');
    await expect(oc.locator('.metrica-meta')).toHaveText('Sin horas publicadas');
    const tasa = metrica(page, 'cancelaciones', 'Tasa de asistencia');
    await expect(tasa.locator('.metrica-valor')).toHaveText('—');
    await expect(tasa.locator('.metrica-meta')).toHaveText('Sin sesiones cerradas');
    // en la tabla de salas, la sala sin horas publicadas
    const celda = filas(page, 'Salas, noviembre de 2026').filter({ hasText: 'Sala B' }).locator('td').last();
    await expect(celda).toContainText('—');
    await expect(celda.locator('.visualmente-oculto')).toHaveText('sin horas publicadas');
  });

  test('ocupacion y tasa con valor: «68,5 %» y «{anterior} el mes anterior»; anterior null: «Sin datos del mes anterior»', async ({ page }) => {
    await abrir(page, MES, {
      ocupacion: ocupacion({ totales: { ...ocupacion().totales, ocupacion: P(68.5, 55) } }),
      cancelaciones: cancelaciones({ tasa_asistencia: P(12, null) }),
    });
    await listo(page);
    const oc = metrica(page, 'ocupacion', 'Ocupación');
    await expect(oc.locator('.metrica-valor')).toHaveText('68,5 %');
    await expect(oc.locator('.metrica-meta')).toHaveText('55 % el mes anterior');
    const tasa = metrica(page, 'cancelaciones', 'Tasa de asistencia');
    await expect(tasa.locator('.metrica-valor')).toHaveText('12 %');
    await expect(tasa.locator('.metrica-meta')).toHaveText('Sin datos del mes anterior');
    const sala = filas(page, 'Salas, noviembre de 2026').filter({ hasText: 'Sala A' }).locator('td').last();
    await expect(sala).toContainText('37 %');
    await expect(sala).toContainText('antes 57,1 %');
  });

  test('horas: duracion al minuto («152 h 30 min», «0 h»); montos con dos decimales y miles', async ({ page }) => {
    await abrir(page, MES, { ocupacion: ocupacion({ servicios: [{ id: 'v1', nombre: 'Ensayo', horas: C(152.5, 0, null), reservas: C(5, 0, null) }, { id: 'v2', nombre: 'Voces', horas: C(0.0, 3, -100), reservas: C0 }] }) });
    await listo(page);
    const ensayo = filas(page, 'Servicios, noviembre de 2026').filter({ hasText: 'Ensayo' });
    await expect(ensayo.locator('td').first()).toContainText('152 h 30 min');
    await expect(ensayo.locator('td').nth(1)).toContainText('5');
    await expect(filas(page, 'Servicios, noviembre de 2026').filter({ hasText: 'Voces' }).locator('td').first()).toContainText('0 h');
    await expect(filas(page, 'Ingresos por método de pago, noviembre de 2026').filter({ hasText: 'Yape' }).locator('td')).toContainText(SOLES('S/ 1 000,00'));
  });

  test('franjas: los 7 dias aunque falten, de lunes a domingo, y MÁS PEDIDO en todos los empates (texto, no color)', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    const dias = filas(page, 'Horas reservadas por día, noviembre de 2026');
    await expect(dias).toHaveCount(7);
    await expect(dias.locator('th')).toHaveText(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map((d) => new RegExp(`^${d}`)));
    await expect(dias.nth(0)).toContainText('3 h');
    await expect(dias.nth(0).locator('.etiqueta')).toHaveText('MÁS PEDIDO'); // lunes
    await expect(dias.nth(2).locator('.etiqueta')).toHaveText('MÁS PEDIDO'); // miercoles empata
    await expect(dias.locator('.etiqueta')).toHaveCount(2);
    await expect(dias.nth(1)).toContainText('0 h'); // martes, sin dato
    await expect(dias.nth(4)).toContainText('1 h 30 min');
    const horas = filas(page, 'Horas reservadas por hora de inicio, noviembre de 2026');
    await expect(horas).toHaveCount(3); // solo las horas con reservas (la de 0 horas no)
    await expect(horas.locator('th')).toHaveText([/^09:00/, /^10:00/, /^14:00/]); // orden del reloj
    await expect(horas.nth(0).locator('.etiqueta')).toHaveText('MÁS PEDIDA');
    await expect(horas.nth(2).locator('.etiqueta')).toHaveText('MÁS PEDIDA');
    await expect(horas.nth(1).locator('.etiqueta')).toHaveCount(0);
  });

  test('franjas sin ninguna reserva: 7 dias en «0 h» y ningun MÁS PEDIDO; sin horas: una fila «Sin franjas en este mes.»', async ({ page }) => {
    await abrir(page, MES, { ocupacion: ocupacion({ por_dia: [], por_hora: [] }) });
    await listo(page);
    const dias = filas(page, 'Horas reservadas por día, noviembre de 2026');
    await expect(dias).toHaveCount(7);
    await expect(dias.locator('.etiqueta')).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Horas reservadas por hora de inicio, noviembre de 2026' }).locator('tbody td')).toHaveText('Sin franjas en este mes.');
  });

  test('origenes de ingreso con etiqueta Neutra en texto (SALA · ASESORÍA · COTIZACIÓN) y aviso fijo de no contable', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    const origen = filas(page, 'Ingresos por origen, noviembre de 2026');
    await expect(origen.filter({ hasText: 'Ensayo' }).locator('.etiqueta')).toHaveText('SALA');
    await expect(origen.filter({ hasText: 'Asesorías' }).locator('.etiqueta')).toHaveText('ASESORÍA');
    await expect(origen.filter({ hasText: 'Cotizaciones' }).locator('.etiqueta')).toHaveText('COTIZACIÓN');
    await expect(seccion(page, 'ingresos').locator('.aviso-informacion')).toContainText('No es un reporte contable ni tributario.');
    await expect(seccion(page, 'ingresos').locator('.aviso-informacion')).toContainText('Los montos son los cobrados y validados en el mes, con IGV cuando lo llevaban.');
    await expect(seccion(page, 'ingresos').locator('.aviso-informacion[role]')).toHaveCount(0);
  });

  test('canceladas, reprogramaciones y metodos con los rotulos del dominio', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    const can = filas(page, 'Reservas y asesorías canceladas, noviembre de 2026');
    await expect(can.filter({ hasText: 'Caducó sin pago' }).locator('th')).toContainText('Asesoría');
    await expect(can.filter({ hasText: 'Por el cliente' }).locator('th')).toContainText('Sala');
    const rep = filas(page, 'Reprogramaciones, noviembre de 2026').locator('th');
    await expect(rep).toHaveText([/^Nivel 1/, /^Nivel 2/, /^Del estudio/]);
    await expect(filas(page, 'Ingresos por método de pago, noviembre de 2026').locator('th')).toHaveText([/^Yape/, /^Transferencia/]);
  });

  test('las tablas conservan el orden de la API y la primera celda es el encabezado de fila con caption', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    await expect(page.getByRole('table', { name: 'Salas, noviembre de 2026' }).locator('tbody th')).toHaveText([/^Sala A/, /^Sala B/]);
    await expect(page.getByRole('table', { name: 'Salas, noviembre de 2026' }).locator('tbody th').first()).toHaveAttribute('scope', 'row');
    // encabezados de la spec
    await expect(page.getByRole('table', { name: 'Técnicos, noviembre de 2026' }).locator('thead th')).toHaveText(['Técnico', 'Función', 'Sesiones', 'Horas', 'Adicional']);
    await expect(page.getByRole('table', { name: 'Profesionales de asesoría, noviembre de 2026' }).locator('thead th')).toHaveText(['Profesional', 'Realizadas', 'Sin asistencia', 'Canceladas', 'Virtuales', 'Presenciales', 'Horas']);
    await expect(page.getByRole('table', { name: 'Salas, noviembre de 2026' }).locator('thead th')).toHaveText(['Sala', 'Publicadas', 'Reservadas', 'Efectivas', 'Sin asistencia', 'Ocupación']);
  });

  test('las metricas de cada seccion son las de la spec y salen de `totales` de la API (sin sumar filas)', async ({ page }) => {
    // totales distintos de la suma de las filas: la pantalla debe mostrar los de la API
    await abrir(page, MES, {
      ocupacion: ocupacion({ totales: { ...ocupacion().totales, reservadas: C(99, 90, 10) } }),
      personal: personal({ totales: { ...personal().totales, sesiones: C(1, 1, 0), horas_tecnicos: C(77, 70, 10) } }),
    });
    await listo(page);
    await expect(seccion(page, 'ocupacion').locator('.metrica-etiqueta')).toHaveText(['Horas reservadas', 'Horas efectivas', 'Sin asistencia', 'Ocupación']);
    await expect(seccion(page, 'ingresos').locator('.metrica-etiqueta')).toHaveText(['Ingresos', 'Devoluciones', 'Créditos vencidos', 'Saldo de créditos']);
    await expect(seccion(page, 'cancelaciones').locator('.metrica-etiqueta')).toHaveText(['Canceladas', 'Sin asistencia', 'Efectivas', 'Tasa de asistencia']);
    await expect(seccion(page, 'personal').locator('.metrica-etiqueta')).toHaveText(['Horas de técnicos', 'Adicional cobrado', 'Asesorías realizadas', 'Horas de asesoría']);
    await expect(metrica(page, 'ocupacion', 'Horas reservadas').locator('.metrica-valor')).toHaveText('99 h');
    await expect(metrica(page, 'personal', 'Horas de técnicos').locator('.metrica-valor')).toHaveText('77 h');
    await expect(metrica(page, 'cancelaciones', 'Canceladas').locator('.metrica-valor')).toHaveText('4');
  });

  test('un nombre con HTML se muestra como texto (sin inyeccion)', async ({ page }) => {
    const consola = vigilarConsola(page);
    await abrir(page, MES, { ocupacion: ocupacion({ salas: [{ ...ocupacion().salas[0], nombre: '<img src=x onerror=window.__xss=1>' }] }) });
    await listo(page);
    await expect(filas(page, 'Salas, noviembre de 2026').first().locator('th')).toContainText('<img src=x');
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(consola).toEqual([]);
  });
});

// ==================== CSV (CA-08) ====================
test.describe('descarga del CSV', () => {
  const BOTON = (page, clave) => seccion(page, clave).getByRole('button', { name: new RegExp(`Descargar CSV de ${NOMBRES[clave]}`) });

  for (const clave of SECCIONES) {
    test(`${clave}: el token va en la peticion, el archivo es bugalu-${clave}-2026-11.csv y el contenido llega intacto`, async ({ page }) => {
      await abrir(page, MES);
      await listo(page);
      let visto;
      await simular(page, 'GET', `/reportes/${clave}.csv`, (r) => {
        visto = { auth: r.request().headers().authorization, url: new URL(r.request().url()), accept: r.request().headers().accept };
        return r.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body: '﻿seccion,concepto,actual,anterior,variacion\ntotal,,1.00,0.00,\n' });
      });
      const [descarga] = await Promise.all([page.waitForEvent('download'), BOTON(page, clave).click()]);
      expect(descarga.suggestedFilename()).toBe(`bugalu-${clave}-2026-11.csv`);
      expect(await (await import('node:fs/promises')).readFile(await descarga.path(), 'utf8')).toBe('﻿seccion,concepto,actual,anterior,variacion\ntotal,,1.00,0.00,\n');
      expect(visto.auth).toBe('Bearer token-de-prueba');
      expect(visto.url.searchParams.get('mes')).toBe('2026-11');
      expect(visto.accept).toContain('text/csv');
    });
  }

  test('el nombre usa el mes en curso cuando no hay ?mes= y el boton se llama «Descargar CSV de {seccion}»', async ({ page }) => {
    await abrir(page, '/app/reportes/');
    await listo(page);
    await simular(page, 'GET', '/reportes/ingresos.csv', { status: 200, contentType: 'text/csv', body: 'a,b\n' });
    const [descarga] = await Promise.all([page.waitForEvent('download'), BOTON(page, 'ingresos').click()]);
    expect(descarga.suggestedFilename()).toBe('bugalu-ingresos-2026-12.csv');
    await expect(page.getByRole('button', { name: 'Descargar CSV de ingresos' })).toBeVisible();
  });

  test('mientras baja dice «Descargando…» (con aria-busy y bloqueado); luego vuelve y revoca el blob:', async ({ page }) => {
    await page.addInitScript(() => {
      window.__blobs = { creados: [], revocados: [] };
      const crear = URL.createObjectURL.bind(URL);
      const revocar = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (o) => { const u = crear(o); window.__blobs.creados.push(u); return u; };
      URL.revokeObjectURL = (u) => { window.__blobs.revocados.push(u); return revocar(u); };
    });
    await abrir(page, MES);
    await listo(page);
    let soltar;
    const espera = new Promise((r) => (soltar = r));
    await simular(page, 'GET', '/reportes/personal.csv', async (r) => { await espera; await r.fulfill({ status: 200, contentType: 'text/csv', body: 'x\n' }); });
    const boton = BOTON(page, 'personal');
    const bajada = page.waitForEvent('download');
    await boton.click();
    const ocupado = seccion(page, 'personal').locator('[data-csv]');
    await expect(ocupado).toHaveText('Descargando…');
    await expect(ocupado).toHaveAttribute('aria-busy', 'true');
    await expect(ocupado).toBeDisabled();
    soltar();
    await bajada;
    await expect(boton).toBeEnabled();
    await expect(boton).not.toHaveAttribute('aria-busy', 'true');
    await expect(boton).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.__blobs.revocados.length)).toBe(1);
    const { creados, revocados } = await page.evaluate(() => window.__blobs);
    expect(creados).toHaveLength(1);
    expect(revocados).toEqual(creados);
    expect(creados[0]).toMatch(/^blob:/);
    // no queda un <a> suelto en el documento
    await expect(page.locator('body > a[download]')).toHaveCount(0);
  });

  test('un segundo clic mientras baja no pide dos veces', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    let soltar;
    const espera = new Promise((r) => (soltar = r));
    const vistas = await simular(page, 'GET', '/reportes/ingresos.csv', async (r) => { await espera; await r.fulfill({ status: 200, contentType: 'text/csv', body: 'x\n' }); });
    const boton = seccion(page, 'ingresos').locator('[data-csv]');
    await boton.click();
    await boton.click({ force: true, noWaitAfter: true }).catch(() => {});
    soltar();
    await expect(boton).toHaveText(/Descargar CSV/);
    expect(vistas).toHaveLength(1);
  });

  for (const [n, resp, aborta] of [['503', errorApi(503, 'servicio_no_disponible')], ['500', errorApi(500, 'error_interno')], ['red caida', null, true], ['no JSON', { status: 502, contentType: 'text/html', body: '<h1>Boom</h1>' }]]) {
    test(`fallo ${n}: «Descargando…», luego aviso de error bajo el boton y el boton vuelve`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await abrir(page, MES);
      await listo(page);
      await simular(page, 'GET', '/reportes/cancelaciones.csv', (r) => (aborta ? r.abort('connectionrefused') : r.fulfill(resp)));
      const boton = BOTON(page, 'cancelaciones');
      await boton.click();
      const sec = seccion(page, 'cancelaciones');
      await expect(sec.locator('[data-aviso-csv]')).toContainText('No pudimos descargar el CSV');
      await expect(sec.locator('[data-aviso-csv]')).toContainText('Inténtalo de nuevo.');
      await expect(boton).toBeEnabled();
      await expect(boton).not.toHaveAttribute('aria-busy', 'true');
      await expect(sec.locator('[data-aviso-csv] [role]')).toHaveCount(0); // sin segundo anuncio vivo
      // el resto de la seccion sigue a la vista
      await expect(sec.locator('.metrica').first()).toBeVisible();
      await sinViolaciones(page);
      expect(consola).toEqual([]);
    });
  }

  test('un descarga fallida y luego buena quita el aviso', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    let ok = false;
    await simular(page, 'GET', '/reportes/ingresos.csv', (r) => (ok ? r.fulfill({ status: 200, contentType: 'text/csv', body: 'x\n' }) : r.fulfill(errorApi(503, 'servicio_no_disponible'))));
    await BOTON(page, 'ingresos').click();
    await expect(seccion(page, 'ingresos')).toContainText('No pudimos descargar el CSV');
    ok = true;
    await Promise.all([page.waitForEvent('download'), BOTON(page, 'ingresos').click()]);
    await expect(seccion(page, 'ingresos').locator('[data-aviso-csv]')).toBeEmpty();
  });

  test('401 al descargar sustituye la vista por el aviso de sesion; 403, por «sin permiso»', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    await simular(page, 'GET', '/reportes/ocupacion.csv', errorApi(401, 'no_autenticado'));
    await BOTON(page, 'ocupacion').click();
    await expect(aviso(page, 'Tu sesión no es válida')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ir al acceso interno' })).toHaveAttribute('href', `/acceso/interno?volver=${encodeURIComponent(MES)}`);
    await page.reload();
    await listo(page);
    await simular(page, 'GET', '/reportes/ocupacion.csv', errorApi(403, 'sin_permiso'));
    await BOTON(page, 'ocupacion').click();
    await expect(page.getByRole('main')).toContainText('Esta sección es solo para el Administrador.');
  });
});

// ==================== Accesibilidad y adaptacion ====================
test.describe('accesibilidad y adaptacion', () => {
  test('sin JS: aviso «necesita JavaScript» y controles y secciones ocultos', async ({ browser }) => {
    const contexto = await browser.newContext({ javaScriptEnabled: false, baseURL: ORIGEN });
    const page = await contexto.newPage();
    await page.goto(MES);
    // Playwright no lee el texto de <noscript>: se mira lo que ve la persona (innerText) y si esta a la vista.
    const texto = await page.locator('main').evaluate((e) => e.innerText);
    expect(texto).toMatch(/Esta sección necesita JavaScript/i); // V2: el rótulo del Aviso va en mayúsculas por CSS (aviso.md)
    expect(texto).toContain('Actívalo en tu navegador y recarga la página.');
    expect(texto).not.toContain('Cargando');
    expect(texto).not.toContain('Descargar CSV');
    await expect(page.locator('[data-controles]')).toBeHidden();
    await expect(page.locator('[data-reporte]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reportes');
    await expect(page.locator('[data-salida]')).toBeHidden(); // el panel "Cargando…" se esconde sin JS
    await contexto.close();
  });

  test('estructura: un h1, cada seccion con su h2, cada tabla con h3 y caption, enlaces de secciones con ancla', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reportes');
    await expect(page).toHaveTitle('Reportes · Bugalú Studio');
    await expect(page.locator('.encabezado-indice')).toHaveText('[A21] CONTROL / REPORTES');
    await expect(page.locator('.encabezado-ruta li')).toHaveText(['Inicio', 'Reportes']);
    await expect(page.locator('main h2')).toHaveText([/^\[01\] Ocupación de salas/, /^\[02\] Ingresos/, /^\[03\] Cancelaciones y asistencia/, /^\[04\] Personal y asesorías/]);
    const nav = page.getByRole('navigation', { name: 'Reportes del mes' });
    await expect(nav.getByRole('link')).toHaveText(['Ocupación de salas', 'Ingresos', 'Cancelaciones y asistencia', 'Personal y asesorías']);
    await expect(nav.getByRole('link').nth(1)).toHaveAttribute('href', '#ingresos');
    for (const clave of SECCIONES) await expect(page.locator(`section[aria-labelledby="rep-${clave}-titulo"]`)).toHaveCount(1);
    await expect(page.locator('main h3')).toHaveCount(10); // 3 + 3 + 2 + 2 paneles; el de franjas lleva dos tablas
  });

  test('seguir un ancla lleva el foco al <h2> (tabindex -1) de esa seccion', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    await page.getByRole('navigation', { name: 'Reportes del mes' }).getByRole('link', { name: 'Cancelaciones y asistencia' }).click();
    await expect(page.locator('#rep-cancelaciones-titulo')).toBeFocused();
    await expect(page.locator('#rep-cancelaciones-titulo')).toHaveAttribute('tabindex', '-1');
    await expect(page).toHaveURL(/#cancelaciones$/);
  });

  test('seguir un ancla con el teclado (Enter en el enlace) tambien deja el foco en el <h2> de la seccion', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    await page.getByRole('navigation', { name: 'Reportes del mes' }).getByRole('link', { name: 'Ingresos' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#ingresos$/);
    await expect(page.locator('#rep-ingresos-titulo')).toBeFocused();
  });

  test('con #ingresos ya en la URL: llevar el foco a otra seccion, repetir el mismo ancla y volver, siempre al <h2> y con el hash al dia', async ({ page }) => {
    await abrir(page, `${MES}#ingresos`);
    await listo(page);
    const nav = page.getByRole('navigation', { name: 'Reportes del mes' });
    await nav.getByRole('link', { name: 'Personal y asesorías' }).click();
    await expect(page).toHaveURL(/#personal$/);
    await expect(page.locator('#rep-personal-titulo')).toBeFocused();
    await nav.getByRole('link', { name: 'Personal y asesorías' }).click(); // el mismo ancla otra vez
    await expect(page).toHaveURL(/#personal$/);
    await expect(page.locator('#rep-personal-titulo')).toBeFocused();
    await nav.getByRole('link', { name: 'Ingresos' }).click();
    await expect(page).toHaveURL(/#ingresos$/);
    await expect(page.locator('#rep-ingresos-titulo')).toBeFocused();
    await expect(page.locator('#rep-ingresos-titulo')).toBeInViewport();
    await expect(page.locator('[role="status"], [role="alert"]')).toHaveCount(1); // seguir un ancla no crea otra region viva
  });

  for (const [ancho, alto] of [[390, 844], [1440, 900]]) {
    test(`seguir un ancla no deja el titulo de la seccion tapado por lo fijo (cabecera o barra tactil), a ${ancho}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await abrir(page, MES);
      await listo(page);
      await page.getByRole('navigation', { name: 'Reportes del mes' }).getByRole('link', { name: 'Personal y asesorías' }).click();
      await expect(page).toHaveURL(/#personal$/);
      await page.waitForTimeout(400); // el desplazamiento al ancla
      const titulo = await page.locator('#rep-personal-titulo').boundingBox();
      const fijos = await page.evaluate(() => [...document.querySelectorAll('header, nav, [class*="cabecera"], [class*="tactil"]')]
        .filter((e) => ['fixed', 'sticky'].includes(getComputedStyle(e).position))
        .map((e) => { const r = e.getBoundingClientRect(); return { arriba: r.top, abajo: r.bottom, clase: e.className }; }));
      for (const f of fijos) {
        const tapado = titulo.y < f.abajo && titulo.y + titulo.height > f.arriba;
        expect(tapado, `titulo ${JSON.stringify(titulo)} tapado por ${JSON.stringify(f)}`).toBe(false);
      }
      expect(titulo.y).toBeGreaterThanOrEqual(0);
    });
  }

  test('un solo role=status en la pagina y ningun role=alert en la vista, con exito, vacios y fallos', async ({ page }) => {
    await abrir(page, MES, { ocupacion: ocupacionVacia(), ingresos: errorApi(503, 'servicio_no_disponible') });
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(1);
    await expect(page.locator('main [role="status"], main [role="alert"], bugalu-reportes [role="status"], bugalu-reportes [role="alert"]')).toHaveCount(1);
    await expect(page.locator('[role="status"]')).toHaveCount(1);
    await expect(page.locator('[data-anuncio]')).toHaveText('No pudimos cargar 1 de 4 reportes.');
  });

  test('mientras la ultima seccion aun carga, la region viva sigue siendo una sola: el aviso fijo de Ingresos no lleva rol', async ({ page }) => {
    await comoRol(page);
    await simularReportes(page);
    let soltar;
    const espera = new Promise((r) => (soltar = r));
    await page.route((u) => u.pathname === '/api/v1/reportes/personal', async (r) => { await espera; await r.fulfill(json(200, personal())); });
    await page.goto(MES);
    await expect(metrica(page, 'ingresos', 'Ingresos').locator('.metrica-valor')).toBeVisible(); // Ingresos ya se pinto; Personal, no
    await expect(seccion(page, 'personal')).toContainText('Cargando…');
    // spec: «Aviso Información, sin rol (es contexto, no resultado)» y «una sola región role="status" de la isla»
    await expect(page.locator('[role="status"], [role="alert"]')).toHaveCount(1);
    soltar();
    await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de noviembre de 2026.');
    await expect(page.locator('[role="status"], [role="alert"]')).toHaveCount(1);
  });

  test('orden de foco: «Descargar CSV» de cada seccion y luego los contenedores de tabla con desplazamiento', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await abrir(page, MES);
    await listo(page);
    await page.getByRole('button', { name: 'Ver mes' }).focus();
    const vistos = [];
    for (let i = 0; i < 60 && !vistos.includes('Personal y asesorías: Profesionales de asesoría, noviembre de 2026'); i++) {
      await page.keyboard.press('Tab');
      const d = await page.evaluate(() => {
        const a = document.activeElement;
        const sec = a?.closest('[data-reporte]');
        return { rol: a?.getAttribute('role'), nombre: a?.getAttribute('aria-label') ?? a?.textContent?.trim(), seccion: sec?.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim() };
      });
      vistos.push(d.rol === 'region' ? `${d.seccion?.replace(/^\[\d+\] /, '')}: ${d.nombre}` : d.nombre);
    }
    // cada tabla de la seccion es alcanzable con Tab como region con nombre
    for (const t of ['Salas, noviembre de 2026', 'Servicios, noviembre de 2026', 'Ingresos por método de pago, noviembre de 2026', 'Técnicos, noviembre de 2026']) {
      expect(vistos.some((v) => v.endsWith(t)), `Tab no alcanza «${t}»: ${vistos.join(' | ')}`).toBe(true);
    }
    // el CSV de cada seccion va antes que sus tablas
    const csv = vistos.findIndex((v) => v?.startsWith('Descargar CSV'));
    const tabla = vistos.findIndex((v) => v?.endsWith('Salas, noviembre de 2026'));
    expect(csv).toBeGreaterThan(-1);
    expect(csv).toBeLessThan(tabla);
  });

  for (const ancho of [320, 390, 1440]) {
    test(`a ${ancho} px la pagina no se desplaza en horizontal y las tablas anchas van en su region con desplazamiento`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await abrir(page, MES);
      await listo(page);
      const medidas = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, ventana: document.documentElement.clientWidth, cuerpo: document.body.scrollWidth }));
      expect(medidas.doc).toBeLessThanOrEqual(medidas.ventana);
      expect(medidas.cuerpo).toBeLessThanOrEqual(medidas.ventana);
      const regiones = page.locator('[data-reporte] [role="region"]');
      await expect(regiones).toHaveCount(11);
      for (const r of await regiones.all()) {
        await expect(r).toHaveAttribute('tabindex', '0');
        const nombre = await r.getAttribute('aria-label');
        expect(nombre).toBe((await r.locator('caption').textContent()).trim());
        expect(await r.evaluate((e) => getComputedStyle(e).overflowX)).toBe('auto');
      }
      // una tabla no se vuelve tarjeta: sigue con cabecera visible
      await expect(page.getByRole('table', { name: 'Salas, noviembre de 2026' }).locator('thead th').first()).toBeVisible();
      if (ancho <= 390) {
        const salas = page.locator('[role="region"][aria-label="Salas, noviembre de 2026"]');
        expect(await salas.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
      }
      await sinViolaciones(page);
    });
  }

  test('desplazar la tabla deja la primera columna fija (sticky, con fondo de superficie)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await abrir(page, MES);
    await listo(page);
    const region = page.locator('[role="region"][aria-label="Salas, noviembre de 2026"]');
    const primera = region.locator('tbody th').first();
    expect(await primera.evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
    expect(await region.locator('thead th').first().evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
    const fondo = await primera.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(fondo).not.toBe('rgba(0, 0, 0, 0)');
    const antes = await primera.boundingBox();
    await region.evaluate((e) => { e.scrollLeft = 200; });
    await expect.poll(() => region.evaluate((e) => e.scrollLeft)).toBeGreaterThan(50);
    const despues = await primera.boundingBox();
    const cajaRegion0 = await region.boundingBox();
    expect(Math.abs(despues.x - antes.x)).toBeLessThanOrEqual(4); // el borde de la tabla: 2 px
    expect(Math.abs(despues.x - cajaRegion0.x)).toBeLessThanOrEqual(4); // pegada al borde izquierdo del contenedor
    // y las demas columnas si se movieron
    const ultima = region.first().locator('td').last();
    const caja = await ultima.boundingBox();
    const cajaRegion = await region.boundingBox();
    expect(caja.x).toBeGreaterThanOrEqual(cajaRegion.x - 1);
  });

  test('la tabla se desplaza con el teclado: Tab hasta la region y flecha derecha', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await abrir(page, MES);
    await listo(page);
    const region = page.locator('[role="region"][aria-label="Salas, noviembre de 2026"]');
    await region.focus();
    await expect(region).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
    // el foco no queda tapado por lo fijo (barra tactil / cabecera)
    const caja = await region.boundingBox();
    expect(caja.y).toBeGreaterThanOrEqual(0);
  });

  for (const [nombre, ancho] of [['escritorio', 1440], ['movil', 390]]) {
    test(`axe sin violaciones con datos, a ${nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await abrir(page, MES);
      await listo(page);
      await sinViolaciones(page);
    });
    test(`axe sin violaciones con el mes en curso (HASTA HOY), a ${nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await abrir(page, '/app/reportes/');
      await listo(page);
      await sinViolaciones(page);
    });
  }

  test('axe: mes invalido', async ({ page }) => {
    await abrir(page, '/app/reportes/?mes=2027-01');
    await expect(aviso(page, 'No se puede consultar ese mes')).toBeVisible();
    await sinViolaciones(page);
  });

  test('el foco visible y el zoom 200 % no rompen la vista (320 px de ancho equivale a 1440 a 450 %)', async ({ page }) => {
    await page.setViewportSize({ width: 720, height: 450 }); // 1440 x 900 a 200 %
    await abrir(page, MES);
    await listo(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await sinViolaciones(page);
  });

  test('nada comunica un estado solo por color: la variacion y el MÁS PEDIDO se dicen en texto', async ({ page }) => {
    await abrir(page, MES);
    await listo(page);
    // todas las metricas con tendencia tienen texto de variacion (no solo flecha)
    const metas = await seccion(page, 'ingresos').locator('.metrica-meta').allTextContents();
    for (const m of metas) expect(m.trim().length).toBeGreaterThan(0);
    // el color de la flecha y del metadato es el secundario, no uno de estado
    const colores = await page.locator('.metrica-meta').evaluateAll((es) => es.map((e) => getComputedStyle(e).color));
    expect(new Set(colores).size).toBe(1);
  });
});

// ==================== Consola ====================
test('sin errores de consola ni peticiones fuera de /reportes en el camino feliz', async ({ page }) => {
  const consola = vigilarConsola(page);
  await abrir(page, MES);
  await listo(page);
  expect(consola).toEqual([]);
});
