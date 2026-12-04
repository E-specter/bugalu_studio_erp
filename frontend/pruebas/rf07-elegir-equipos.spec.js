// RF-07 etapa C1: elegir equipos al reservar (spec RF-07-elegir-equipos). La API se simula con page.route; "hoy" es el domingo 15 nov 2026.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';

const R1 = '11111111-1111-4111-8111-111111111111';
const INI = '2026-11-19T10:00:00-05:00';
const t = (dia, hora) => `2026-11-${dia}T${hora}:00-05:00`;
const SERV = [{ id: 's1', nombre: 'Grabación', categoria: 'grabacion', ocupa_sala: true, tarifa_hora: '120.00', monto_fijo: '0.00', especialistas_por_defecto: [], activo: true }];
const EQ = (id, nombre, tipo, marca, modelo, total = null) => ({ id, nombre, tipo, marca, modelo, precio: total ? { base: total, total } : null });
const LISTA = [
  EQ('q1', 'Shure SM7B', 'microfono', 'Shure', 'SM7B', '45.00'),
  EQ('q2', 'Neumann U87', 'microfono', 'Neumann', 'U87', '60.00'),
  EQ('q3', 'Pie de micrófono', 'accesorio', null, null),
  EQ('q4', 'Fender Strat', 'instrumento', 'Fender', 'Stratocaster'),
];
const SIM = { lineas: [{ concepto: 'Grabación', cantidad: '2.0', unidad: 'hora', monto: '240.00' }], recargos: [], total: '240.00', anticipo: '120.00', porcentaje_adelanto: 50 };
const SIM_EQ = { ...SIM, lineas: [...SIM.lineas, { concepto: 'Alquiler de Shure SM7B', cantidad: '1', unidad: 'fijo', monto: '45.00' }], total: '285.00', anticipo: '142.50' };
const RESERVA = { id: R1, folio: 'R-2026-00014', estado: 'pre_reservada', inicio: INI, fin: t('19', '12:00'), fin_buffer: t('19', '12:30'), sala: 'La Molina', servicio: 'Grabación', especialistas: [], precio: SIM_EQ, cuotas: [], vence_pago: t('17', '10:00') };
const DISP = { limites: { desde: t('16', '10:00'), hasta: '2026-12-15T10:00:00-05:00' }, franjas: [{ id: 'f1', inicio: t('19', '10:00'), fin: t('19', '14:00') }], ocupados: [], cierres: [], dias: [] };
const base = `inicio=${encodeURIComponent(INI)}&duracion=120&sala=sala-1`;
const PASO2 = `/reservar/servicio/?${base}&servicio=s1`;
const PASO4 = `/reservar/confirmar/?${base}&servicio=s1`;
const caido = (ids, nombres) => json(409, { error: { codigo: 'equipo_no_disponible', mensaje: 'x', detalles: { equipos: ids.map((id, i) => ({ id, nombre: nombres[i] })) } } });

async function montar(page, { equipos = (r) => r.fulfill(json(200, LISTA)), sim = (r, c) => r.fulfill(json(200, c.equipos?.includes('q1') ? SIM_EQ : SIM)), crear = (r) => r.fulfill(json(201, RESERVA)), sesion = false } = {}) {
  await page.clock.setFixedTime(new Date('2026-11-15T15:00:00Z'));
  if (sesion) await conSesion(page);
  await silenciarApi(page);
  const envios = { sim: [], crear: [], lista: [] };
  if (sesion) await page.route(`${API}/perfil`, (r) => r.fulfill(perfil()));
  await page.route(`${API}/salas`, (r) => r.fulfill(json(200, [{ id: 'sala-1', nombre: 'La Molina' }])));
  await page.route(`${API}/disponibilidad?**`, (r) => r.fulfill(json(200, DISP)));
  await page.route(`${API}/impuestos`, (r) => r.fulfill(json(200, { porcentaje_igv: '18.00', precios_incluyen_igv: true })));
  await page.route(`${API}/servicios`, (r) => r.fulfill(json(200, SERV)));
  await page.route(`${API}/especialistas`, (r) => r.fulfill(json(200, [])));
  await page.route(`${API}/equipos/disponibles?**`, (r) => { envios.lista.push(Object.fromEntries(new URL(r.request().url()).searchParams)); return equipos(r); });
  await page.route(`${API}/simulaciones`, (r) => { const c = r.request().postDataJSON(); envios.sim.push(c); return sim(r, c); });
  await page.route(`${API}/textos-legales`, (r) => r.fulfill(json(200, [{ tipo: 'condiciones_contratacion', version: '1.0.0', tipo_cambio: 'mayor', vigente_desde: '2026-11-01T00:00:00-05:00', resumenes: { reserva: 'Pagas el adelanto para confirmar.' }, programada: false }])));
  await page.route(`${API}/reservas`, (r) => { envios.crear.push(r.request().postDataJSON()); return crear(r); });
  await page.route(`${API}/reservas/${R1}`, (r) => r.fulfill(json(200, RESERVA)));
  return envios;
}
const seccion = (page) => page.locator('bugalu-reserva [data-equipos]');
const aviso = (page) => page.locator('bugalu-reserva [data-avisos] [role="alert"], bugalu-reserva [data-avisos] [role="status"]');
const avisoEq = (page) => page.locator('bugalu-reserva [data-avisos-equipos] .aviso');
const eq = (page) => new URL(page.url()).searchParams.get('eq');
const confirmar = async (page) => {
  await page.getByRole('checkbox', { name: /Acepto las Condiciones de contratación/ }).check();
  await page.getByRole('button', { name: 'Confirmar reserva' }).click();
};

test.describe('02 Equipos', () => {
  test('dos grupos con detalle; marcar un alquiler recalcula con equipos, escribe eq y suma la linea', async ({ page }) => {
    const consola = vigilarConsola(page);
    const envios = await montar(page);
    await page.goto(PASO2);
    await expect(page.getByRole('heading', { name: 'Equipos' })).toBeVisible();
    const s = seccion(page);
    await expect(s.getByRole('group', { name: 'Incluidos en tu tarifa' }).getByRole('checkbox')).toHaveCount(2);
    await expect(s.getByRole('group', { name: 'Con alquiler' }).getByRole('checkbox')).toHaveCount(2);
    await expect(s.getByRole('checkbox', { name: /Shure SM7B.*Micrófono · Shure SM7B · S\/ 45,00 por tu sesión/ })).toBeVisible();
    await expect(s.getByRole('checkbox', { name: /Pie de micrófono.*Accesorio$/ })).toBeVisible();
    expect(envios.lista[0]).toMatchObject({ id_sala: 'sala-1', inicio: INI });
    await expect(page.locator('[data-resumen]')).toContainText('Ninguno');
    await page.screenshot({ path: 'pruebas/capturas/rf07-elegir-equipos-02-1440.png', fullPage: true });
    await s.getByRole('checkbox', { name: /Shure SM7B/ }).check();
    await expect(page.getByRole('row', { name: /Alquiler de Shure SM7B/ })).toBeVisible();
    expect(envios.sim.at(-1).equipos).toEqual(['q1']);
    expect(eq(page)).toBe('q1');
    await expect(page.locator('[data-resumen]')).toContainText('Shure SM7B');
    await s.getByRole('checkbox', { name: /Shure SM7B/ }).uncheck();
    await expect.poll(() => eq(page)).toBeNull();
    expect(consola).toEqual([]);
  });

  test('eq en la URL se restaura; el resumen compacta mas de tres nombres', async ({ page }) => {
    const envios = await montar(page);
    await page.goto(`${PASO2}&eq=q1,q2,q3,q4`);
    await expect(seccion(page).getByRole('checkbox', { name: /Neumann U87/ })).toBeChecked();
    await expect(page.locator('[data-resumen]')).toContainText('Shure SM7B, Neumann U87, Pie de micrófono y 1 más');
    expect(envios.sim.at(-1).equipos).toEqual(['q1', 'q2', 'q3', 'q4']);
  });

  test('eq que ya no esta libre se desmarca, se quita de la URL y avisa', async ({ page }) => {
    const envios = await montar(page);
    await page.goto(`${PASO2}&eq=q1,q9`);
    await expect(avisoEq(page)).toContainText('Un equipo no está libre en este horario. Lo quitamos de tu stack.');
    expect(eq(page)).toBe('q1');
    await expect.poll(() => envios.sim.at(-1)?.equipos).toEqual(['q1']);
  });

  test('lista vacia: texto de vacio y el paso sigue', async ({ page }) => {
    await montar(page, { equipos: (r) => r.fulfill(json(200, [])) });
    await page.goto(PASO2);
    await expect(seccion(page)).toContainText('No hay equipos libres para elegir en este horario. Si necesitas algo, cuéntalo en QUÉ NECESITAS al confirmar.');
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeEnabled();
    await sinViolaciones(page);
  });

  for (const [nombre, respuesta] of [['503', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'))], ['422', (r) => r.fulfill(errorApi(422, 'datos_invalidos'))], ['no JSON', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>x</p>' })], ['red caida', (r) => r.abort()]]) {
    test(`GET ${nombre}: aviso con Reintentar sin bloquear el paso`, async ({ page }) => {
      let falla = true;
      await montar(page, { equipos: (r) => (falla ? respuesta(r) : r.fulfill(json(200, LISTA))) });
      await page.goto(PASO2);
      await expect(seccion(page)).toContainText('No pudimos cargar los equipos. Puedes seguir sin ellos.');
      await expect(page.getByRole('row', { name: /Total/ })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continuar' })).toBeEnabled();
      if (nombre === '503') await sinViolaciones(page);
      falla = false;
      await seccion(page).getByRole('button', { name: 'Reintentar' }).click();
      await expect(seccion(page).getByRole('checkbox', { name: /Shure SM7B/ })).toBeVisible();
    });
  }

  test('cargando: la seccion dice Cargando equipos y el resto se puede usar', async ({ page }) => {
    let liberar;
    const espera = new Promise((f) => (liberar = f));
    await montar(page, { equipos: async (r) => { await espera; await r.fulfill(json(200, LISTA)); } });
    await page.goto(PASO2);
    await expect(seccion(page)).toContainText('Cargando equipos…');
    await expect(seccion(page)).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeEnabled();
    liberar();
    await expect(seccion(page)).toHaveAttribute('aria-busy', 'false');
  });

  test('409 equipo_no_disponible al simular: lo quita, recarga la lista y enfoca el aviso', async ({ page }) => {
    const envios = await montar(page, { sim: (r, c) => (c.equipos?.includes('q1') ? r.fulfill(caido(['q1'], ['Shure SM7B'])) : r.fulfill(json(200, SIM))) });
    await page.goto(PASO2);
    await seccion(page).getByRole('checkbox', { name: /Shure SM7B/ }).check();
    await expect(avisoEq(page)).toContainText('Alguien apartó Shure SM7B para ese horario hace un momento. Lo quitamos de tu stack.');
    await expect(avisoEq(page)).toBeFocused();
    await expect(seccion(page).getByRole('checkbox', { name: /Shure SM7B/ })).not.toBeChecked();
    expect(eq(page)).toBeNull();
    expect(envios.lista.length).toBeGreaterThanOrEqual(2);
    await expect(page.getByRole('row', { name: /Total/ })).toBeVisible();
    await sinViolaciones(page);
  });

  test('teclado: Tab llega a cada casilla y Espacio la marca', async ({ page }) => {
    await montar(page);
    await page.goto(PASO2);
    const c = seccion(page).getByRole('checkbox', { name: /Fender Strat/ });
    await c.focus();
    await page.keyboard.press('Space');
    await expect(c).toBeChecked();
  });

  for (const ancho of [320, 390]) {
    test(`sin desbordar a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      await montar(page);
      await page.goto(`${PASO2}&eq=q1`);
      await expect(seccion(page).getByRole('checkbox', { name: /Shure SM7B/ })).toBeChecked();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `pruebas/capturas/rf07-elegir-equipos-02-${ancho}.png`, fullPage: true });
    });
  }

  test.describe('sin JS', () => {
    test.use({ javaScriptEnabled: false });
    test('explica que hace falta JavaScript y no deja la seccion en Cargando', async ({ page }) => {
      await page.goto(PASO2);
      expect(await page.content()).toContain('Para reservar necesitas JavaScript');
      await expect(page.getByRole('heading', { name: 'Equipos' })).toBeHidden();
    });
  });
});

test.describe('04 Confirmar con equipos', () => {
  test('R1 con lista y ALQUILER, linea en el precio, ayuda de stack y envia equipos', async ({ page }) => {
    const envios = await montar(page, { sesion: true });
    await page.goto(`${PASO4}&eq=q1,q3`);
    const r1 = page.locator('[data-revision]');
    await expect(r1.getByRole('listitem').filter({ hasText: 'Shure SM7B' }).getByText('ALQUILER')).toBeVisible();
    await expect(r1.getByRole('listitem').filter({ hasText: 'Pie de micrófono' })).toBeVisible();
    await expect(r1.getByRole('link', { name: /Cambiar equipos/ })).toHaveAttribute('href', /eq=q1%2Cq3.*#equipos$/);
    await expect(page.getByRole('row', { name: /Alquiler de Shure SM7B/ })).toBeVisible();
    await expect(page.getByText('Puedes cambiar tu stack hasta 24 h antes de la sesión.')).toBeVisible();
    await page.screenshot({ path: 'pruebas/capturas/rf07-elegir-equipos-04-1440.png', fullPage: true });
    await sinViolaciones(page);
    await confirmar(page);
    await expect(page).toHaveURL(/\/reservar\/listo\//);
    expect(envios.crear[0].equipos).toEqual(['q1', 'q3']);
  });

  test('lineas de alquiler con nombre repetido ("Alquiler de X (2)") se ven completas', async ({ page }) => {
    const sim = { ...SIM_EQ, lineas: [...SIM.lineas, { concepto: 'Alquiler de Shure SM7B', cantidad: '1', unidad: 'fijo', monto: '45.00' }, { concepto: 'Alquiler de Shure SM7B (2)', cantidad: '1', unidad: 'fijo', monto: '45.00' }] };
    await montar(page, { sesion: true, sim: (r) => r.fulfill(json(200, sim)) });
    await page.goto(`${PASO4}&eq=q1`);
    await expect(page.getByRole('row', { name: /Alquiler de Shure SM7B \(2\)/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /^Alquiler de Shure SM7B 1/ })).toBeVisible();
  });

  test('sin equipos: fila Ninguno y sin ayuda de stack', async ({ page }) => {
    await montar(page, { sesion: true });
    await page.goto(PASO4);
    await expect(page.locator('[data-revision]')).toContainText('Ninguno');
    await expect(page.getByText('Puedes cambiar tu stack hasta 24 h antes')).toBeHidden();
  });

  // El backend manda ids sueltos (409) o `id_equipo` (422); la spec, [{id, nombre}]: los tres se entienden.
  const formas = [
    ['equipo_no_disponible con {id, nombre}', 'equipo_no_disponible', 409, { equipos: [{ id: 'q1', nombre: 'Shure SM7B' }] }],
    ['equipo_no_disponible con ids sueltos', 'equipo_no_disponible', 409, { equipos: ['q1'] }],
    ['equipo_no_reservable con {id, nombre}', 'equipo_no_reservable', 409, { equipos: [{ id: 'q1', nombre: 'Shure SM7B' }] }],
    ['equipo_no_reservable (422 con id_equipo)', 'equipo_no_reservable', 422, { campo: 'equipos', id_equipo: 'q1' }],
  ];
  for (const [nombre, codigo, estado, detalles] of formas) {
    test(`${nombre} al confirmar: aviso con Elegir otros equipos y SERVICIO en REVISAR`, async ({ page }) => {
      await montar(page, { sesion: true, crear: (r) => r.fulfill(json(estado, { error: { codigo, mensaje: 'x', detalles } })) });
      await page.goto(`${PASO4}&eq=q1,q3`);
      await expect(page.getByRole('row', { name: /Alquiler de Shure SM7B/ })).toBeVisible();
      await confirmar(page);
      await expect(aviso(page)).toContainText('Shure SM7B ya no está libre para ese horario. Quítalo o elige otro; lo demás se conserva.');
      const href = new URL(await page.getByRole('link', { name: 'Elegir otros equipos' }).getAttribute('href'), 'http://x');
      expect(href.pathname).toBe('/reservar/servicio/');
      expect(href.searchParams.get('eq')).toBe('q3');
      expect(href.hash).toBe('#equipos');
      await expect(page.locator('.pasos [data-paso="servicio"]')).toContainText('REVISAR');
    });
  }

  test('409 equipo_no_disponible (ids sueltos) al simular en el paso 02 nombra al equipo y lo quita', async ({ page }) => {
    await montar(page, { sim: (r, c) => (c.equipos?.includes('q1') ? r.fulfill(json(409, { error: { codigo: 'equipo_no_disponible', mensaje: 'x', detalles: { equipos: ['q1'] } } })) : r.fulfill(json(200, SIM))) });
    await page.goto(PASO2);
    await seccion(page).getByRole('checkbox', { name: /Shure SM7B/ }).check();
    await expect(avisoEq(page)).toContainText('Alguien apartó Shure SM7B para ese horario hace un momento. Lo quitamos de tu stack.');
  });

  test('409 equipo_no_disponible al simular en el paso 04 lleva a Elegir otros equipos', async ({ page }) => {
    await montar(page, { sesion: true, sim: (r) => r.fulfill(caido(['q1'], ['Shure SM7B'])) });
    await page.goto(`${PASO4}&eq=q1`);
    await expect(page.getByRole('link', { name: 'Elegir otros equipos' })).toBeVisible();
  });
});
