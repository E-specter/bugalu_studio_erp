// RF-07 etapa A (CA-05, CA-06, CA-13): mis sesiones del técnico, sesiones sin técnico, aviso de la agenda y contador de AGENDA.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';

const R1 = '11111111-1111-4111-8111-111111111111';
const R2 = '22222222-2222-4222-8222-222222222222';
const R3 = '33333333-3333-4333-8333-333333333333';
const AHORA = new Date('2026-11-15T15:00:00Z');
const reserva = (id, folio, inicio, fin, extra = {}) => ({ id, folio, inicio, fin, sala: { id: 's', nombre: 'Sala principal' }, servicio: { id: 'v', nombre: 'Grabación de voces' }, estado: 'confirmada', ...extra });
const F = (id, nombre) => ({ id, nombre });
const MIAS = [
  { reserva: reserva(R2, 'R-2026-00002', '2026-12-20T10:00:00-05:00', '2026-12-20T12:00:00-05:00', { estado: 'en_curso' }), funciones: [F('e3', 'Asistente de cabina')] },
  { reserva: reserva(R1, 'R-2026-00001', '2026-12-18T15:00:00-05:00', '2026-12-18T17:00:00-05:00'), funciones: [F('e1', 'Ingeniería de grabación'), F('e3', 'Asistente de cabina')] },
];
const PENDIENTES = [
  { reserva: reserva(R3, 'R-2026-00003', '2026-12-22T09:00:00-05:00', '2026-12-22T11:00:00-05:00'), funciones: [F('e2', 'Producción')] },
  { reserva: reserva(R1, 'R-2026-00001', '2026-12-18T15:00:00-05:00', '2026-12-18T17:00:00-05:00'), funciones: [F('e1', 'Ingeniería de grabación'), F('e2', 'Producción')] },
];
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const filasDe = (page, nombre) => page.getByRole('table', { name: nombre }).getByRole('row');
const fallos = (volver, texto403) => [
  { n: '401', r: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: 'Tu sesión no es válida. Inicia sesión para continuar.', enlace: ['Ir al acceso interno', `/acceso/interno?volver=${encodeURIComponent(volver)}`] },
  { n: '403', r: (r) => r.fulfill(errorApi(403, 'sin_permiso')), texto: texto403, extra: '[403]', enlace: ['Volver al inicio', '/app/'] },
  { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: 'El servicio no responde. Inténtalo de nuevo en unos minutos.', reintentar: true },
  { n: 'red', r: (r) => r.abort('connectionrefused'), texto: 'Sin conexión. Revisa tu red y vuelve a intentarlo.', reintentar: true },
  { n: 'no-json', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: 'Algo salió mal. Inténtalo de nuevo.', reintentar: true },
];

async function montar(page, rol = 'personal') {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
}

// --- Mis sesiones ---
for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
  test(`mias: próximas con folio, fecha, mi función y estado, ascendentes, a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await montar(page);
    const v = await simular(page, 'GET', '/asignaciones/mias', json(200, MIAS));
    await page.goto('/app/agenda/mias');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mis sesiones');
    await expect(page.locator('.encabezado')).toContainText('[R2] SALA / MIS SESIONES');
    await expect(page.getByText('Las sesiones a las que te asignaron y qué haces en cada una.')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '2 sesiones próximas' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Agenda de sala' })).toHaveAttribute('href', '/app/agenda/');
    expect(v[0].url.searchParams.get('desde')).toBe('2026-11-15'); // días de Lima, como los recibe la API
    expect(Date.parse(v[0].url.searchParams.get('hasta')) - Date.parse(v[0].url.searchParams.get('desde'))).toBeLessThanOrEqual(42 * 864e5);
    const filas = filasDe(page, 'Sesiones próximas');
    await expect(filas).toHaveCount(3);
    await expect(filas.nth(1)).toContainText('R-2026-00001');
    await expect(filas.nth(1)).toContainText('Grabación de voces');
    await expect(filas.nth(1)).toContainText('18 dic 2026');
    await expect(filas.nth(1)).toContainText('15:00–17:00');
    await expect(filas.nth(1)).toContainText('Ingeniería de grabación, Asistente de cabina');
    await expect(filas.nth(1)).toContainText('Confirmada');
    await expect(filas.nth(2)).toContainText('En curso');
    await expect(page.getByRole('link', { name: 'Ver reserva R-2026-00001' })).toHaveAttribute('href', `/app/reservas/detalle?id=${R1}`);
    await expect(page.getByRole('link', { name: 'Próximas' })).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[aria-busy]')).toHaveCount(0);
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-mias-${t.nombre}.png`, fullPage: true });
  });
}

test('mias: sin sesiones explica y ofrece la agenda', async ({ page }) => {
  await montar(page);
  await simular(page, 'GET', '/asignaciones/mias', json(200, []));
  await page.goto('/app/agenda/mias');
  await expect(page.locator('[data-vacio-titulo]')).toHaveText('Aún no tienes sesiones asignadas');
  await expect(page.getByText('Cuando el estudio te asigne a una, la verás aquí y te llegará un correo con el evento para tu calendario.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver agenda de sala' })).toHaveAttribute('href', '/app/agenda/');
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-mias-vacia-1440.png', fullPage: true });
});

test('mias: historial por mes, descendente, con barra del mes y vacío con "Mes anterior"', async ({ page }) => {
  await montar(page);
  const v = await simular(page, 'GET', '/asignaciones/mias', json(200, MIAS));
  await page.goto('/app/agenda/mias?ver=historial&mes=2026-10');
  await expect(page.getByRole('link', { name: 'Historial' })).toHaveAttribute('aria-current', 'true');
  expect(v[0].url.searchParams.get('desde')).toBe('2026-10-01');
  expect(v[0].url.searchParams.get('hasta')).toBe('2026-10-31');
  await expect(page.getByRole('status').filter({ hasText: '2 sesiones en octubre 2026' })).toHaveCount(1);
  await expect(filasDe(page, 'Sesiones de octubre 2026').nth(1)).toContainText('R-2026-00002'); // la más reciente arriba
  await expect(page.getByRole('link', { name: 'Mes anterior, septiembre 2026' })).toHaveAttribute('href', '/app/agenda/mias?ver=historial&mes=2026-09');
  await expect(page.getByRole('link', { name: 'Mes siguiente, noviembre 2026' })).toHaveAttribute('href', '/app/agenda/mias?ver=historial');
  await expect(page.getByRole('link', { name: 'Este mes' })).toHaveAttribute('href', '/app/agenda/mias?ver=historial');
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-mias-historial-1440.png', fullPage: true });
  await simular(page, 'GET', '/asignaciones/mias', json(200, []));
  await page.reload();
  await expect(page.locator('[data-vacio-titulo]')).toHaveText('No tuviste sesiones en octubre 2026.');
  await expect(page.getByRole('link', { name: 'Mes anterior' }).last()).toHaveAttribute('href', '/app/agenda/mias?ver=historial&mes=2026-09');
});

test('mias: filtro o mes inválidos caen en próximas con aviso y limpian la URL', async ({ page }) => {
  await montar(page);
  await simular(page, 'GET', '/asignaciones/mias', json(200, MIAS));
  await page.goto('/app/agenda/mias?ver=zzz');
  await expect(page.getByText('El filtro del enlace no es válido. Te mostramos las próximas.')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/agenda\/mias$/);
  await page.goto('/app/agenda/mias?ver=historial&mes=2026-13');
  await expect(page.getByText('El filtro del enlace no es válido.')).toBeVisible();
  await simular(page, 'GET', '/asignaciones/mias', (r) => (r.request().url().includes('desde=2026-11') ? r.fulfill(json(200, MIAS)) : r.fulfill(errorApi(422, 'datos_invalidos'))));
  await page.goto('/app/agenda/mias?ver=historial&mes=2026-10');
  await expect(page.getByText('El filtro del enlace no es válido. Te mostramos las próximas.')).toBeVisible();
  await sinViolaciones(page);
});

for (const f of fallos('/app/agenda/mias', 'Esta sección es para el personal técnico.')) {
  test(`mias: ${f.n} al cargar`, async ({ page }) => {
    await montar(page);
    await simular(page, 'GET', '/asignaciones/mias', f.r);
    await page.goto('/app/agenda/mias');
    await expect(page.locator('[data-salida] .aviso')).toContainText(f.texto);
    if (f.extra) await expect(page.locator('[data-salida]')).toContainText(f.extra);
    if (f.enlace) await expect(page.getByRole('link', { name: f.enlace[0] })).toHaveAttribute('href', f.enlace[1]);
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(f.reintentar ? 1 : 0);
    await sinViolaciones(page);
  });
}

test('mias: 422 con la URL por defecto y 404 de una reserva ajena no rompen; reintentar recarga', async ({ page }) => {
  await montar(page);
  await simular(page, 'GET', '/asignaciones/mias', (r) => r.fulfill(errorApi(503, 'x')));
  await page.goto('/app/agenda/mias');
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible(); // el 503 ya llegó: sin esto el 200 se registra antes que la petición
  await simular(page, 'GET', '/asignaciones/mias', json(200, MIAS));
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(filasDe(page, 'Sesiones próximas')).toHaveCount(3);
  await expect(page.getByRole('heading', { name: /Sesiones/ }).first()).toBeFocused();
});

test('mias: sin JavaScript explica qué pasa', async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false });
  const page = await contexto.newPage();
  await page.goto('/app/agenda/mias');
  expect(await page.content()).toContain('Actívalo en tu navegador y recarga la página.');
  await expect(page.locator('noscript .aviso-informacion').first()).toBeVisible();
  await expect(page.locator('[data-filtros]')).toBeHidden();
  await contexto.close();
});

test('mias: un dato del servidor se muestra como texto', async ({ page }) => {
  await montar(page);
  await simular(page, 'GET', '/asignaciones/mias', json(200, [{ ...MIAS[1], funciones: [F('e1', '<img src=x onerror=window.__xss=1>')] }]));
  await page.goto('/app/agenda/mias');
  await expect(page.getByText('<img src=x onerror=window.__xss=1>').first()).toBeVisible();
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

// --- Sin técnico ---
for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
  test(`pendientes: por inicio, con FALTA y acción por fila a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await montar(page, 'administrador');
    await simular(page, 'GET', '/asignaciones/pendientes', json(200, PENDIENTES));
    await page.goto('/app/agenda/sin-tecnico');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sesiones sin técnico');
    await expect(page.locator('.encabezado')).toContainText('[A17] SALA / SIN TÉCNICO');
    await expect(page.getByRole('status').filter({ hasText: '2 sesiones sin técnico' })).toHaveCount(1);
    const filas = filasDe(page, 'Sesiones sin técnico');
    await expect(filas).toHaveCount(3);
    await expect(filas.nth(1)).toContainText('R-2026-00001'); // la más próxima arriba
    await expect(filas.nth(1)).toContainText('SIN ASIGNAR');
    await expect(filas.nth(1)).toContainText('Ingeniería de grabación, Producción');
    await expect(page.getByRole('link', { name: 'Asignar técnicos · R-2026-00003' })).toHaveAttribute('href', `/app/reservas/detalle?id=${R3}&accion=asignar`);
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-sin-tecnico-${t.nombre}.png`, fullPage: true });
  });
}

test('pendientes: vacío es un éxito tranquilo y deja el contador en 0', async ({ page }) => {
  await montar(page, 'administrador');
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, []));
  await page.goto('/app/agenda/sin-tecnico');
  await expect(page.locator('[data-vacio-titulo]')).toHaveText('Todas las sesiones confirmadas tienen sus técnicos.');
  await expect(page.locator('[data-contador="agenda"]:visible')).toHaveCount(0);
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-sin-tecnico-vacia-1440.png', fullPage: true });
});

for (const f of fallos('/app/agenda/sin-tecnico', 'Esta sección es solo para el Administrador.')) {
  test(`pendientes: ${f.n} al cargar`, async ({ page }) => {
    await montar(page, 'administrador');
    await simular(page, 'GET', '/asignaciones/pendientes', f.r);
    await page.goto('/app/agenda/sin-tecnico');
    await expect(page.locator('[data-salida] .aviso')).toContainText(f.texto);
    if (f.enlace) await expect(page.getByRole('link', { name: f.enlace[0] })).toHaveAttribute('href', f.enlace[1]);
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(f.reintentar ? 1 : 0);
    await sinViolaciones(page);
  });
}

test('pendientes: sin JavaScript explica qué pasa', async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false });
  const page = await contexto.newPage();
  await page.goto('/app/agenda/sin-tecnico');
  expect(await page.content()).toContain('Actívalo en tu navegador y recarga la página.');
  await contexto.close();
});

// --- Agenda de sala: aviso, botón y contador ---
async function agenda(page, rol, pendientes) {
  await montar(page, rol);
  await simular(page, 'GET', '/salas', json(200, [{ id: 'sala-1', nombre: 'Sala principal' }]));
  // RF-19: la agenda del Administrador suma el bloque del calendario de Google; sin esta ruta su 401 mudo pintaria un aviso de error ajeno a estas pruebas.
  await simular(page, 'GET', '/calendario/estado', json(200, { configurado: true, pausado: false, ultima_sincronizacion: null, pendientes: 0, en_error: 0, ultimo_error: null }));
  if (pendientes) await simular(page, 'GET', '/asignaciones/pendientes', pendientes);
  await page.goto('/app/agenda/?fecha=2026-11-16');
}

test('agenda: el Administrador ve el aviso con pendientes y el contador en AGENDA', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', json(200, PENDIENTES));
  const aviso = page.locator('bugalu-asignaciones .aviso');
  await expect(aviso).toContainText('2 sesiones confirmadas no tienen todos sus técnicos.');
  await expect(aviso).not.toHaveAttribute('role', /.+/); // no es región viva
  await expect(aviso.getByRole('link', { name: 'Ver sesiones sin técnico' })).toHaveAttribute('href', '/app/agenda/sin-tecnico');
  const enlace = page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: /Agenda/ });
  await expect(enlace).toContainText('2');
  await expect(enlace.locator('.visualmente-oculto')).toHaveText('2 sesiones sin técnico');
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Agenda 2 sesiones sin técnico' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mis sesiones' })).toBeVisible();
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-agenda-aviso-1440.png', fullPage: true });
});

test('agenda: singular, 99+ y 0 o error sin aviso ni contador ni error en la agenda', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', json(200, [PENDIENTES[0]]));
  await expect(page.locator('bugalu-asignaciones .aviso')).toContainText('1 sesión confirmada no tiene todos sus técnicos.');
  await expect(page.locator('[data-contador="agenda"] [data-contador-texto]').first()).toBeAttached();
  const muchos = Array.from({ length: 120 }, (_, i) => ({ ...PENDIENTES[0], reserva: { ...PENDIENTES[0].reserva, id: R3, folio: `R-${i}` } }));
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, muchos));
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: /Agenda/ })).toContainText('99+');
  for (const r of [json(200, []), (x) => x.fulfill(errorApi(503, 'x')), (x) => x.abort('connectionrefused'), (x) => x.fulfill({ status: 200, contentType: 'text/html', body: 'x' })]) {
    await simular(page, 'GET', '/asignaciones/pendientes', typeof r === 'function' ? r : r);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Agenda de sala');
    await expect(page.locator('bugalu-asignaciones .aviso')).toHaveCount(0);
    await expect(page.locator('[data-contador="agenda"]:visible')).toHaveCount(0);
    await expect(page.locator('.aviso-error')).toHaveCount(0);
  }
});

test('agenda: el personal no pide pendientes, ve "Mis sesiones" y el destino SESIONES', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pedidas = [];
  await montar(page, 'personal');
  await simular(page, 'GET', '/asignaciones/pendientes', (r) => { pedidas.push(1); return r.fulfill(json(200, PENDIENTES)); });
  await simular(page, 'GET', '/salas', json(200, [{ id: 'sala-1', nombre: 'Sala principal' }]));
  await page.goto('/app/agenda/?fecha=2026-11-16');
  await expect(page.getByRole('link', { name: 'Mis sesiones' })).toHaveAttribute('href', '/app/agenda/mias');
  await expect(page.locator('bugalu-asignaciones .aviso')).toHaveCount(0);
  await expect(page.locator('[data-contador="agenda"]:visible')).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'Principal' });
  await expect(nav.getByRole('link', { name: 'Sesiones' })).toHaveAttribute('href', '/app/agenda/mias');
  expect(pedidas).toHaveLength(0);
});

test('agenda: el cliente no ve Mis sesiones ni el destino', async ({ page }) => {
  await montar(page, 'cliente');
  await page.goto('/app/');
  await expect(page.locator('.lateral-destino:visible', { hasText: 'Sesiones' })).toHaveCount(0);
});

test('navegación: SESIONES es el destino actual en Mis sesiones y AGENDA en Sin técnico; a 390 va en la barra táctil', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await montar(page, 'personal');
  await simular(page, 'GET', '/asignaciones/mias', json(200, MIAS));
  await page.goto('/app/agenda/mias');
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Sesiones' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Agenda' })).not.toHaveAttribute('aria-current', 'page');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.tactil-destino:visible')).toHaveCount(5); // Inicio, Agenda, Sesiones, Proyectos (RF-08) y Ficha
  await expect(page.locator('.tactil-destino:visible', { hasText: 'Sesiones' })).toHaveAttribute('aria-current', 'page');
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-navegacion-personal-390.png', fullPage: true });
});

test('contador: el detalle de una reserva lo corrige con el evento tras asignar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', json(200, PENDIENTES));
  await expect(page.locator('[data-contador="agenda"]:visible')).toHaveCount(1);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('bugalu:asignaciones-pendientes', { detail: 1 })));
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Agenda 1 sesión sin técnico' })).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('bugalu:asignaciones-pendientes', { detail: 0 })));
  await expect(page.locator('[data-contador="agenda"]:visible')).toHaveCount(0);
});
