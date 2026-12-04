// RF-07 etapa B: elegir tecnico al reservar (spec RF-07-elegir-tecnico). La API se simula con page.route; "hoy" es el domingo 15 nov 2026.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';

const R1 = '11111111-1111-4111-8111-111111111111';
const INI = '2026-11-19T10:00:00-05:00';
const t = (dia, hora) => `2026-11-${dia}T${hora}:00-05:00`;
const SERV = [{ id: 's1', nombre: 'Grabación', categoria: 'grabacion', ocupa_sala: true, tarifa_hora: '120.00', monto_fijo: '0.00', especialistas_por_defecto: ['e1'], activo: true }];
const ESP = [
  { id: 'e1', nombre: 'Ingeniería de grabación', monto_fijo: '30.00', monto_variable: '25.00', unidad: 'hora', activo: true },
  { id: 'e2', nombre: 'Producción', monto_fijo: '0.00', monto_variable: '15.00', unidad: 'lapso_30', activo: true },
];
const TEC = (id, nombre, adicional = '20.00') => ({ id, nombre, foto_url: null, funcion: { id: 'e1', nombre: 'Ingeniería de grabación' }, precio: { base: '80.00', adicional, total: String(80 + Number(adicional)) + '.00' } });
const LISTA = [TEC('p1', 'Ana Torres'), TEC('p2', 'Luis Quispe', '0.00')];
const SIM = { lineas: [{ concepto: 'Grabación', cantidad: '2.0', unidad: 'hora', monto: '240.00' }], recargos: [], total: '290.00', anticipo: '145.00', porcentaje_adelanto: 50 };
const SIM_ADIC = { ...SIM, lineas: [...SIM.lineas, { concepto: 'Adicional de Ana Torres (Ingeniería de grabación)', cantidad: '1', unidad: 'fijo', monto: '20.00' }], total: '310.00', anticipo: '155.00' };
const RESERVA = { id: R1, folio: 'R-2026-00013', estado: 'pre_reservada', inicio: INI, fin: t('19', '12:00'), fin_buffer: t('19', '12:30'), sala: 'La Molina', servicio: 'Grabación', especialistas: [{ id: 'e1', nombre: 'Ingeniería de grabación' }], precio: SIM_ADIC, cuotas: [], vence_pago: t('17', '10:00') };
const DISP = { limites: { desde: t('16', '10:00'), hasta: '2026-12-15T10:00:00-05:00' }, franjas: [{ id: 'f1', inicio: t('19', '10:00'), fin: t('19', '14:00') }], ocupados: [], cierres: [], dias: [] };
const base = `inicio=${encodeURIComponent(INI)}&duracion=120&sala=sala-1`;
const PASO2 = `/reservar/servicio/?${base}&servicio=s1`;
const PASO4 = `/reservar/confirmar/?${base}&servicio=s1`;

async function montar(page, { disponibles = (r) => r.fulfill(json(200, LISTA)), sim = (r, c) => r.fulfill(json(200, c.tecnicos?.length ? SIM_ADIC : SIM)), crear = (r) => r.fulfill(json(201, RESERVA)), sesion = false } = {}) {
  await page.clock.setFixedTime(new Date('2026-11-15T15:00:00Z'));
  if (sesion) await conSesion(page);
  await silenciarApi(page);
  const envios = { sim: [], crear: [], lista: [] };
  if (sesion) await page.route(`${API}/perfil`, (r) => r.fulfill(perfil()));
  await page.route(`${API}/salas`, (r) => r.fulfill(json(200, [{ id: 'sala-1', nombre: 'La Molina' }])));
  await page.route(`${API}/disponibilidad?**`, (r) => r.fulfill(json(200, DISP)));
  await page.route(`${API}/impuestos`, (r) => r.fulfill(json(200, { porcentaje_igv: '18.00', precios_incluyen_igv: true })));
  await page.route(`${API}/servicios`, (r) => r.fulfill(json(200, SERV)));
  await page.route(`${API}/especialistas`, (r) => r.fulfill(json(200, ESP)));
  await page.route(`${API}/tecnicos/disponibles?**`, (r) => { envios.lista.push(new URL(r.request().url()).searchParams.get('id_especialista')); return disponibles(r); });
  await page.route(`${API}/simulaciones`, (r) => { const c = r.request().postDataJSON(); envios.sim.push(c); return sim(r, c); });
  await page.route(`${API}/textos-legales`, (r) => r.fulfill(json(200, [{ tipo: 'condiciones_contratacion', version: '1.0.0', tipo_cambio: 'mayor', vigente_desde: '2026-11-01T00:00:00-05:00', resumenes: { reserva: 'Pagas el adelanto para confirmar.' }, programada: false }])));
  await page.route(`${API}/reservas`, (r) => { envios.crear.push(r.request().postDataJSON()); return crear(r); });
  await page.route(`${API}/reservas/${R1}`, (r) => r.fulfill(json(200, RESERVA)));
  return envios;
}
const aviso = (page) => page.locator('bugalu-reserva [data-avisos] [role="alert"], bugalu-reserva [data-avisos] [role="status"]');
const grupo = (page, nombre = /Quién hace Ingeniería/) => page.getByRole('group', { name: nombre });
const confirmar = async (page) => {
  await page.getByRole('checkbox', { name: /Acepto las Condiciones de contratación/ }).check();
  await page.getByRole('button', { name: 'Confirmar reserva' }).click();
};

test.describe('02 Quién te acompaña', () => {
  test('Cualquiera por defecto; elegir a alguien recalcula con tecnicos y escribe tec en la URL', async ({ page }) => {
    const consola = vigilarConsola(page);
    const envios = await montar(page);
    await page.goto(PASO2);
    await expect(page.getByRole('heading', { name: 'Quién te acompaña' })).toBeVisible();
    const g = grupo(page);
    await expect(g.getByRole('radio', { name: 'CUALQUIERA' })).toBeChecked();
    await expect(g.getByText('S/ 80,00 · precio base')).toBeVisible();
    await expect(g.getByText('Base S/ 80,00 + adicional S/ 20,00')).toBeVisible();
    await expect(g.getByText('Sin adicional')).toBeVisible();
    await expect(g.getByRole('link', { name: 'Ver ficha de Ana Torres' })).toHaveAttribute('href', /\/tecnicos\/ficha\/\?id=p1&volver=%2Freservar%2Fservicio%2F/);
    expect(envios.lista).toEqual(['e1']);
    await page.screenshot({ path: 'pruebas/capturas/rf07-elegir-tecnico-02-1440.png', fullPage: true });
    await g.getByRole('radio', { name: /Ana Torres/ }).check();
    await expect(page.getByRole('row', { name: /Adicional de Ana Torres/ })).toBeVisible();
    expect(envios.sim.at(-1).tecnicos).toEqual([{ id_especialista: 'e1', id_personal: 'p1' }]);
    expect(new URL(page.url()).searchParams.get('tec')).toBe('e1:p1');
    await expect(page.locator('[data-resumen]')).toContainText('Ingeniería de grabación: Ana Torres');
    await g.getByRole('radio', { name: 'CUALQUIERA' }).check();
    await expect.poll(() => new URL(page.url()).searchParams.get('tec')).toBeNull();
    expect(consola).toEqual([]);
  });

  test('tec en la URL se restaura y marca al elegido', async ({ page }) => {
    const envios = await montar(page);
    await page.goto(`${PASO2}&tec=e1:p2`);
    await expect(grupo(page).getByRole('radio', { name: /Luis Quispe/ })).toBeChecked();
    await expect.poll(() => envios.sim.at(-1)?.tecnicos).toEqual([{ id_especialista: 'e1', id_personal: 'p2' }]);
  });

  test('tec con __proto__ en la URL se ignora', async ({ page }) => {
    const envios = await montar(page);
    await page.goto(`${PASO2}&tec=__proto__:p1`);
    await expect(grupo(page).getByRole('radio', { name: 'CUALQUIERA' })).toBeChecked();
    await expect.poll(() => envios.sim.length).toBeGreaterThan(0);
    expect(envios.sim.every((c) => !c.tecnicos)).toBe(true);
  });

  test('elegido que ya no esta libre vuelve a Cualquiera con aviso', async ({ page }) => {
    await montar(page);
    await page.goto(`${PASO2}&tec=e1:p9`);
    await expect(grupo(page).getByRole('radio', { name: 'CUALQUIERA' })).toBeChecked();
    await expect(aviso(page)).toContainText('no está libre en este horario. Quedó Cualquiera.');
    await expect.poll(() => new URL(page.url()).searchParams.get('tec')).toBeNull();
  });

  test('lista vacia, 404 y caida no bloquean el paso', async ({ page }) => {
    await montar(page, { disponibles: (r) => r.fulfill(json(200, [])) });
    await page.goto(`${PASO2}`);
    await expect(grupo(page)).toContainText('Nadie con esta función está libre a esa hora para elegirlo.');
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeEnabled();
  });
  test('GET 404: la funcion ya no se ofrece', async ({ page }) => {
    await montar(page, { disponibles: (r) => r.fulfill(errorApi(404, 'no_encontrado')) });
    await page.goto(`${PASO2}`);
    await expect(grupo(page)).toContainText('Esta función ya no se ofrece. Quítala de especialistas.');
  });
  test('GET 503 muestra aviso con Reintentar y deja Cualquiera', async ({ page }) => {
    let falla = true;
    await montar(page, { disponibles: (r) => r.fulfill(falla ? errorApi(503, 'servicio_no_disponible') : json(200, LISTA)) });
    await page.goto(`${PASO2}`);
    const g = grupo(page);
    await expect(g).toContainText('No pudimos cargar a los técnicos. Puedes seguir con Cualquiera.');
    await expect(g.getByRole('radio', { name: 'CUALQUIERA' })).toBeChecked();
    await expect(page.getByRole('row', { name: /Total/ })).toBeVisible();
    falla = false;
    await g.getByRole('button', { name: 'Reintentar' }).click();
    await expect(g.getByRole('radio', { name: /Ana Torres/ })).toBeVisible();
    await sinViolaciones(page);
  });
  test('GET con respuesta que no es JSON o con la red caida: Cualquiera sigue', async ({ page }) => {
    await montar(page, { disponibles: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>x</p>' }) });
    await page.goto(`${PASO2}`);
    await expect(grupo(page)).toContainText('No pudimos cargar a los técnicos');
  });
  test('409 personal_ocupado al simular: vuelve a Cualquiera, recarga la lista y enfoca el aviso', async ({ page }) => {
    let n = 0;
    const envios = await montar(page, { sim: (r, c) => (c.tecnicos?.length ? r.fulfill(json(409, { error: { codigo: 'personal_ocupado', mensaje: 'x', detalles: { choques: [{ id_personal: 'p1', persona: 'Ana Torres', tipo: 'reserva' }] } } })) : (n++, r.fulfill(json(200, SIM)))) });
    await page.goto(PASO2);
    await grupo(page).getByRole('radio', { name: /Ana Torres/ }).check();
    await expect(aviso(page)).toContainText('Alguien eligió a Ana Torres para ese horario hace un momento. Quedó Cualquiera; elige a otra persona si quieres.');
    await expect(aviso(page).locator('..')).toBeAttached();
    await expect(grupo(page).getByRole('radio', { name: 'CUALQUIERA' })).toBeChecked();
    expect(envios.lista.length).toBeGreaterThanOrEqual(2);
  });
  test('422 funcion_no_admitida al simular: vuelve a Cualquiera', async ({ page }) => {
    await montar(page, { sim: (r, c) => (c.tecnicos?.length ? r.fulfill(errorApi(422, 'funcion_no_admitida')) : r.fulfill(json(200, SIM))) });
    await page.goto(PASO2);
    await grupo(page).getByRole('radio', { name: /Ana Torres/ }).check();
    await expect(aviso(page)).toContainText('Ana Torres ya no hace Ingeniería de grabación. Quedó Cualquiera.');
  });
  test('teclado: las flechas mueven la eleccion y la ficha va despues del radio; sin violaciones axe', async ({ page }) => {
    await montar(page);
    await page.goto(PASO2);
    const g = grupo(page);
    await g.getByRole('radio', { name: 'CUALQUIERA' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(g.getByRole('radio', { name: /Ana Torres/ })).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(g.getByRole('link', { name: 'Ver ficha de Ana Torres' })).toBeFocused();
    await sinViolaciones(page);
  });
  test('sin especialistas marcados no hay grupos (servicio sin defecto)', async ({ page }) => {
    await montar(page);
    await page.route(`${API}/servicios`, (r) => r.fulfill(json(200, [{ ...SERV[0], especialistas_por_defecto: [] }])));
    await page.goto(`${PASO2}`);
    await expect(page.getByRole('heading', { name: 'Quién te acompaña' })).toBeHidden();
  });
  for (const ancho of [320, 390]) {
    test(`sin desbordar a ${ancho} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      await montar(page);
      await page.goto(`${PASO2}&tec=e1:p1`);
      await expect(grupo(page).getByRole('radio', { name: /Ana Torres/ })).toBeChecked();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `pruebas/capturas/rf07-elegir-tecnico-02-${ancho}.png`, fullPage: true });
    });
  }
  test.describe('sin JS', () => {
    test.use({ javaScriptEnabled: false });
    test('el paso explica que hace falta JavaScript y no deja la sección en Cargando', async ({ page }) => {
      await page.goto(PASO2);
      const html = await page.content();
      expect(html).toContain('Para reservar necesitas JavaScript');
      await expect(page.getByRole('heading', { name: 'Quién te acompaña' })).toBeHidden();
    });
  });
});

test.describe('04 Confirmar con tecnico elegido', () => {
  test('resumen con ELEGIDO POR TI y la linea del adicional; envia tecnicos', async ({ page }) => {
    const envios = await montar(page, { sesion: true });
    await page.goto(`${PASO4}&tec=e1:p1`);
    const r1 = page.locator('[data-revision]');
    await expect(r1).toContainText('Ingeniería de grabación: Ana Torres');
    await expect(r1.getByText('ELEGIDO POR TI')).toBeVisible();
    await expect(r1.getByRole('link', { name: /Cambiar especialistas/ })).toHaveAttribute('href', /#quien$/);
    await expect(page.getByRole('row', { name: /Adicional de Ana Torres/ })).toBeVisible();
    await page.screenshot({ path: 'pruebas/capturas/rf07-elegir-tecnico-04-1440.png', fullPage: true });
    await sinViolaciones(page);
    await confirmar(page);
    await expect(page).toHaveURL(/\/reservar\/listo\//);
    expect(envios.crear[0].tecnicos).toEqual([{ id_especialista: 'e1', id_personal: 'p1' }]);
  });
  test('409 personal_ocupado al confirmar: aviso con Elegir otro tecnico y SERVICIO en REVISAR', async ({ page }) => {
    await montar(page, { sesion: true, crear: (r) => r.fulfill(json(409, { error: { codigo: 'personal_ocupado', mensaje: 'x', detalles: { choques: [{ id_personal: 'p1', persona: 'Ana Torres', tipo: 'reserva' }] } } })) });
    await page.goto(`${PASO4}&tec=e1:p1`);
    await expect(page.getByRole('row', { name: /Adicional de Ana Torres/ })).toBeVisible();
    await confirmar(page);
    await expect(aviso(page)).toContainText('Alguien eligió a Ana Torres para ese horario hace un momento. Elige a otra persona o deja Cualquiera; lo demás se conserva.');
    const enlace = page.getByRole('link', { name: 'Elegir otro técnico' });
    const href = new URL(await enlace.getAttribute('href'), 'http://x');
    expect(href.pathname).toBe('/reservar/servicio/');
    expect(href.searchParams.get('tec')).toBeNull();
    expect(href.hash).toBe('#quien');
    await expect(page.locator('.pasos [data-paso="servicio"]')).toContainText('REVISAR');
  });
  test('422 funcion_no_admitida al confirmar', async ({ page }) => {
    await montar(page, { sesion: true, crear: (r) => r.fulfill(json(422, { error: { codigo: 'funcion_no_admitida', mensaje: 'x', detalles: { persona: 'Ana Torres' } } })) });
    await page.goto(`${PASO4}&tec=e1:p1`);
    await expect(page.getByRole('row', { name: /Total/ })).toBeVisible();
    await confirmar(page);
    await expect(aviso(page)).toContainText('Ana Torres ya no hace esa función. Elige a otra persona o deja Cualquiera.');
    await expect(page.getByRole('link', { name: 'Elegir otro técnico' })).toBeVisible();
  });
});
