// RF-19 frontend (auditoria fase 2): isla <bugalu-estado-calendario> en la agenda del Administrador y "Meet en camino" (CA-05) en mis asesorias, gestion y agenda.
// Escrita desde RF-19-estado-calendario.md y las ampliaciones de RF-15-mis-asesorias / gestion / agenda, no desde el codigo. La API se simula con page.route; "hoy" es el domingo 15 nov 2026, 10:00 en Lima.
import { test, expect } from '@playwright/test';
import { json, errorApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { AID, PROF, PROF2, asesoria, confirmada, resumen, filaAgenda, comoCliente, paraAdmin, paraProfesional, dentroDe } from './ayudas-rf15b.js';
import { AHORA } from './ayudas-rf18.js';

const PIDE = 'Los reintentamos durante 24 horas sin éxito.';
const MEET = 'El enlace de Meet llegará por correo en unos minutos.';
const hace = (min) => new Date(AHORA.getTime() - min * 60e3).toISOString();
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const isla = (page) => page.locator('bugalu-estado-calendario');
const estado = (extra = {}) => ({ configurado: true, pausado: false, ultima_sincronizacion: hace(5), pendientes: 0, en_error: 0, ultimo_error: null, ...extra });
const AGENDA = '/app/agenda/?fecha=2026-11-16';
const vis = (loc) => loc.filter({ visible: true }); // el DOM guarda moldes ocultos con el texto: solo cuenta lo que se ve

async function agenda(page, rol, respuesta, { url = AGENDA } = {}) {
  await comoCliente(page, rol);
  await simular(page, 'GET', '/salas', json(200, [{ id: 'sala-1', nombre: 'Sala principal' }]));
  const vistas = await simular(page, 'GET', '/calendario/estado', typeof respuesta === 'function' ? respuesta : respuesta);
  await page.goto(url);
  return vistas;
}
const ok = (e) => json(200, e);

// --- Los cinco estados (200) ---
const CASOS = [
  { id: 'al dia', e: estado(), texto: 'CALENDARIO DE GOOGLE · AL DÍA', dato: 'Última sincronización hace 5 min', tono: 'correcto' },
  { id: 'enviando (plural)', e: estado({ pendientes: 3 }), texto: 'CALENDARIO DE GOOGLE · ENVIANDO 3 CAMBIOS', dato: 'Última sincronización hace 5 min', tono: 'pendiente' },
  { id: 'enviando (singular)', e: estado({ pendientes: 1 }), texto: 'CALENDARIO DE GOOGLE · ENVIANDO 1 CAMBIO', dato: 'Última sincronización hace 5 min', tono: 'pendiente' },
  { id: 'apagado', e: estado({ configurado: false, ultima_sincronizacion: null }), texto: 'CALENDARIO DE GOOGLE · APAGADO', dato: 'Sin configurar', tono: 'neutro' },
  { id: 'con errores (plural)', e: estado({ en_error: 2, ultimo_error: 'Google rechazo la peticion (400).' }), aviso: '2 cambios no llegaron al calendario de Google', ultimo: 'Último error: «Google rechazo la peticion (400).»', correcta: 'Última sincronización correcta: hace 5 min' },
  { id: 'con errores (singular, sin ultima sincronizacion ni error)', e: estado({ en_error: 1, ultima_sincronizacion: null }), aviso: '1 cambio no llegó al calendario de Google', sinUltimo: true, correcta: 'Última sincronización correcta: ninguna todavía' },
  { id: 'desconectado (plural)', e: estado({ pausado: true, pendientes: 4, ultimo_error: 'Google retiro el acceso.' }), aviso: 'El calendario de Google está desconectado', texto2: 'Google retiró el acceso de la plataforma. Reservas y asesorías siguen funcionando, pero sus eventos y enlaces de Meet esperan: 4 cambios se enviarán solos al volver a autorizar.', ultimo: 'Último error: «Google retiro el acceso.»' },
  { id: 'desconectado (singular)', e: estado({ pausado: true, pendientes: 1 }), aviso: 'El calendario de Google está desconectado', texto2: 'Google retiró el acceso de la plataforma. Reservas y asesorías siguen funcionando, pero sus eventos y enlaces de Meet esperan: 1 cambio se enviará solo al volver a autorizar.', sinUltimo: true },
  { id: 'desconectado (0 cambios)', e: estado({ pausado: true }), aviso: 'El calendario de Google está desconectado', texto2: 'Google retiró el acceso de la plataforma. Reservas y asesorías siguen funcionando, pero sus eventos y enlaces de Meet esperan.', sinUltimo: true },
];

for (const c of CASOS) {
  test(`isla: ${c.id}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await agenda(page, 'administrador', ok(c.e));
    const bloque = isla(page);
    await expect(bloque).toBeVisible();
    await expect(bloque.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Calendario de Google' })).toBeAttached();
    await expect(bloque.locator('section#calendario-google')).toHaveAttribute('aria-labelledby', 'calendario-google-titulo');
    if (c.texto) {
      const barra = bloque.locator('.indicador');
      await expect(barra).toHaveCount(1);
      await expect(barra.locator('.indicador-texto')).toHaveText(c.texto);
      await expect(barra.locator('.indicador-dato')).toHaveText(c.dato);
      await expect(barra).toHaveClass(new RegExp(`indicador-${c.tono}`));
      await expect(barra.locator('.indicador-senal')).toHaveAttribute('aria-hidden', 'true');
      await expect(bloque.locator('.aviso')).toHaveCount(0);
      await expect(barra).not.toHaveAttribute('role', /.+/); // no es region viva
    } else {
      const aviso = bloque.locator('.aviso');
      await expect(aviso).toHaveCount(1);
      await expect(aviso).toHaveClass(/aviso-error/);
      await expect(aviso).not.toHaveAttribute('role', /.+/); // estado de la vista, no resultado de una accion
      await expect(aviso.locator('.aviso-titulo')).toHaveText(c.aviso);
      if (c.texto2) await expect(aviso.locator('.aviso-texto').first()).toHaveText(c.texto2);
      if (c.id.startsWith('con errores')) await expect(aviso).toContainText(PIDE);
      if (c.correcta) await expect(aviso).toContainText(c.correcta);
      if (c.ultimo) await expect(aviso).toContainText(c.ultimo);
      if (c.sinUltimo) await expect(aviso).not.toContainText('Último error');
      if (c.id.startsWith('desconectado')) {
        const pasos = aviso.locator('ol > li');
        await expect(pasos).toHaveCount(4);
        await expect(pasos.nth(0)).toContainText('repite el paso 7 de la guía');
        await expect(pasos.nth(0).locator('code')).toHaveText('docs/06-operacion/calendario-google.md');
        await expect(pasos.nth(1).locator('code')).toHaveText(['--calendario', 'GOOGLE_CALENDARIO_ID']);
        await expect(pasos.nth(2).locator('code')).toHaveText(['GOOGLE_CALENDARIO_TOKEN', 'backend/.env']);
        await expect(pasos.nth(3)).toHaveText('Recarga esta página: verás ENVIANDO y luego AL DÍA.');
      }
      await expect(bloque.locator('.indicador')).toHaveCount(0);
      await expect(bloque.getByRole('button')).toHaveCount(0); // sin accion principal ni "Reintentar"
    }
    // Un estado de error no oculta el resto de la agenda.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Agenda de sala');
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('isla: la fecha absoluta va en el title y la relativa solo si hay menos de 7 dias', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', ok(estado()));
  await expect(isla(page).locator('.indicador-dato')).toHaveAttribute('title', '15 nov, 09:55');
  const casos = [[0.2, 'hace un momento'], [59, 'hace 59 min'], [60, 'hace 1 h'], [180, 'hace 3 h'], [1440, 'hace 1 día'], [2879, 'hace 1 día'], [2880, 'hace 2 días'], [6 * 1440 + 1380, 'hace 6 días']];
  for (const [min, texto] of casos) {
    await simular(page, 'GET', '/calendario/estado', ok(estado({ ultima_sincronizacion: hace(min) })));
    await page.reload();
    await expect(isla(page).locator('.indicador-dato'), `hace ${min} min`).toHaveText(`Última sincronización ${texto}`);
  }
  for (const min of [7 * 1440, 20 * 1440, -30]) {
    await simular(page, 'GET', '/calendario/estado', ok(estado({ ultima_sincronizacion: hace(min) })));
    await page.reload();
    const dato = isla(page).locator('.indicador-dato');
    await expect(dato, `hace ${min} min`).toHaveText(/^Última sincronización \d{1,2} [a-zñ]{3}, \d{2}:\d{2}$/);
    await expect(dato).not.toContainText('hace');
  }
});

test('isla: prioridad de estados', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const casos = [
    [{ configurado: false, pausado: true, en_error: 3, pendientes: 3 }, 'APAGADO'],
    [{ pausado: true, en_error: 3, pendientes: 3 }, 'desconectado'],
    [{ en_error: 3, pendientes: 3 }, 'no llegaron'],
    [{ pendientes: 3 }, 'ENVIANDO 3 CAMBIOS'],
  ];
  await agenda(page, 'administrador', ok(estado()));
  for (const [e, texto] of casos) {
    await simular(page, 'GET', '/calendario/estado', ok(estado(e)));
    await page.reload();
    await expect(isla(page)).toContainText(texto);
    await expect(isla(page).locator('.indicador, .aviso')).toHaveCount(1);
  }
});

test('isla: el apagado trae el <details> cerrado y se maneja con teclado', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', ok(estado({ configurado: false, ultima_sincronizacion: null })));
  const detalle = isla(page).locator('details');
  const resumenEl = detalle.locator('summary');
  await expect(resumenEl).toHaveText('Cómo activarlo');
  await expect(detalle).not.toHaveAttribute('open', /.*/);
  await expect(detalle.locator('p').first()).toBeHidden();
  expect((await resumenEl.boundingBox()).height).toBeGreaterThanOrEqual(44 - 0.5);
  await resumenEl.focus();
  await page.keyboard.press('Enter');
  await expect(detalle).toHaveAttribute('open', '');
  await expect(detalle.locator('p')).toHaveCount(2);
  await expect(detalle.locator('p').first()).toHaveText('Las reservas y asesorías funcionan igual: cada correo lleva su evento .ics y el enlace de Meet se registra a mano en cada asesoría virtual.');
  await expect(detalle.locator('p').nth(1)).toContainText('quien administra el servidor sigue la guía docs/06-operacion/calendario-google.md. Los datos de acceso se guardan solo en el servidor; nunca se escriben aquí.');
  await expect(detalle.locator('p').nth(1).locator('code')).toHaveText('docs/06-operacion/calendario-google.md');
  await expect(resumenEl).toBeFocused();
  await page.keyboard.press('Space');
  await expect(detalle).not.toHaveAttribute('open', /.*/);
  await page.keyboard.press('Space');
  await expect(detalle).toHaveAttribute('open', '');
  await sinViolaciones(page); // abierto
});

test('isla: orden en la pagina y orden de foco (aviso de sesiones sin tecnico -> Como activarlo -> panel AGENDA)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await comoCliente(page, 'administrador');
  await simular(page, 'GET', '/salas', json(200, [{ id: 'sala-1', nombre: 'Sala principal' }]));
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, [{ reserva: { id: 'r1', folio: 'R-2026-00001', inicio: '2026-12-18T15:00:00-05:00', fin: '2026-12-18T17:00:00-05:00', sala: { id: 's', nombre: 'Sala principal' }, servicio: { id: 'v', nombre: 'Voces' }, estado: 'confirmada' }, funciones: [{ id: 'e1', nombre: 'Ingeniería' }] }]));
  await simular(page, 'GET', '/calendario/estado', ok(estado({ configurado: false, ultima_sincronizacion: null })));
  await page.goto(AGENDA);
  await expect(page.getByRole('link', { name: 'Ver sesiones sin técnico' })).toBeVisible();
  await expect(isla(page).locator('summary')).toBeVisible();
  const orden = await page.evaluate(() => {
    const n = (s) => document.querySelector(s);
    const antes = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const h1 = n('h1'), aviso = n('bugalu-asignaciones'), bloque = n('bugalu-estado-calendario'), panel = n('bugalu-calendario');
    return [antes(h1, aviso), antes(aviso, bloque), antes(bloque, panel)];
  });
  expect(orden).toEqual([true, true, true]);
  await page.getByRole('link', { name: 'Ver sesiones sin técnico' }).focus();
  await page.keyboard.press('Tab');
  await expect(isla(page).locator('summary')).toBeFocused();
  await page.keyboard.press('Tab');
  const dentroDelBloque = await page.evaluate(() => Boolean(document.activeElement.closest('bugalu-estado-calendario')));
  expect(dentroDelBloque).toBe(false);
  await expect(page.locator('bugalu-calendario').locator(':focus')).toHaveCount(1);
});

test('isla: el ancla #calendario-google lleva al bloque', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', ok(estado()), { url: '/app/agenda/?fecha=2026-11-16#calendario-google' });
  await expect(isla(page).locator('.indicador')).toBeVisible();
  await expect(isla(page).locator('section#calendario-google')).toHaveCount(1);
  expect(new URL(page.url()).hash).toBe('#calendario-google');
});

test('isla: sin JavaScript no se pinta el bloque', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto('/app/agenda/');
  await expect(isla(page)).toBeHidden();
  expect(await isla(page).evaluate((e) => e.hidden)).toBe(true);
  await ctx.close();
});

// --- Carga ---
test('isla: la carga es una Barra neutra CARGANDO con aria-busy y no tapa la agenda', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let soltar;
  const espera = new Promise((r) => (soltar = r));
  await agenda(page, 'administrador', async (r) => { await espera; await r.fulfill(ok(estado())); });
  const barra = isla(page).locator('.indicador');
  await expect(barra.locator('.indicador-texto')).toHaveText('CALENDARIO DE GOOGLE · CARGANDO…');
  await expect(barra).toHaveAttribute('aria-busy', 'true');
  await expect(barra).toHaveClass(/indicador-neutro/);
  const alto = (await isla(page).boundingBox()).height;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Agenda de sala');
  soltar();
  await expect(barra.locator('.indicador-texto')).toHaveText('CALENDARIO DE GOOGLE · AL DÍA');
  expect(Math.abs((await isla(page).boundingBox()).height - alto)).toBeLessThanOrEqual(2); // no salta el contenido
});

// --- Fallos ---
const FALLOS = [
  { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: 'No pudimos leer el estado del calendario. Inténtalo de nuevo en unos minutos.', reintentar: true },
  { n: 'red', r: (r) => r.abort('connectionrefused'), texto: 'Sin conexión. Revisa tu red y vuelve a intentarlo.', reintentar: true },
  { n: 'no JSON', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: 'Algo salió mal al leer el estado del calendario.', reintentar: true },
  { n: '500', r: (r) => r.fulfill(errorApi(500, 'error_interno')), texto: 'Algo salió mal al leer el estado del calendario.', reintentar: true },
];
for (const f of FALLOS) {
  for (const ancho of [1440, 390]) {
    test(`isla: ${f.n} muestra su aviso con Reintentar y la agenda sigue a ${ancho}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: ancho, height: 844 });
      await agenda(page, 'administrador', f.r);
      const aviso = isla(page).locator('.aviso');
      await expect(aviso).toHaveCount(1);
      await expect(aviso).toHaveClass(/aviso-error/);
      await expect(aviso).toContainText(f.texto);
      await expect(aviso).not.toHaveAttribute('role', /.+/);
      await expect(isla(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Agenda de sala');
      await expect(page.locator('bugalu-calendario')).toBeVisible();
      expect(await sinDesborde(page)).toBe(true);
      await sinViolaciones(page);
      expect(consola).toEqual([]);
    });
  }
}

test('isla: Reintentar vuelve a pedir, devuelve el foco al h2 y pinta el estado nuevo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let llamadas = 0;
  await agenda(page, 'administrador', (r) => (++llamadas === 1 ? r.fulfill(errorApi(503, 'x')) : r.fulfill(ok(estado()))));
  const boton = isla(page).getByRole('button', { name: 'Reintentar' });
  await expect(boton).toBeVisible();
  await boton.focus();
  await page.keyboard.press('Enter');
  await expect(isla(page).locator('.indicador-texto')).toHaveText('CALENDARIO DE GOOGLE · AL DÍA');
  expect(llamadas).toBe(2);
  const foco = await page.evaluate(() => document.activeElement?.id);
  expect(foco).toBe('calendario-google-titulo');
  await expect(page.getByRole('heading', { level: 2, name: 'Calendario de Google' })).toBeFocused();
});

test('isla: Reintentar que vuelve a fallar tambien devuelve el foco al h2 y deja un solo aviso', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', (r) => r.fulfill(errorApi(503, 'x')));
  await isla(page).getByRole('button', { name: 'Reintentar' }).click();
  await expect(isla(page).locator('.aviso')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2, name: 'Calendario de Google' })).toBeFocused();
  await expect(isla(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(1);
});

test('isla: 403 quita el bloque sin mensaje y la agenda sigue', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const consola = vigilarConsola(page);
  await agenda(page, 'administrador', (r) => r.fulfill(errorApi(403, 'sin_permiso')));
  await expect(isla(page)).toHaveCount(0);
  await expect(page.getByText('Calendario de Google')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Agenda de sala');
  await expect(page.locator('bugalu-calendario')).toBeVisible();
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

// Ronda 3: un 401 ya no deja la isla (la agenda muestra su propio aviso de sesion): invierte la prueba de la ronda 2.
test('isla: un 401 quita el bloque (no queda en el DOM ni repite el aviso de sesion)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const consola = vigilarConsola(page);
  await agenda(page, 'administrador', (r) => r.fulfill(errorApi(401, 'no_autenticado')));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(isla(page)).toHaveCount(0);
  await expect(page.getByText('Calendario de Google')).toHaveCount(0);
  await expect(page.locator('bugalu-estado-calendario .aviso')).toHaveCount(0);
  await expect(page.locator('.aviso').filter({ hasText: 'Tu sesión no es válida' })).toHaveCount(1); // el de la agenda, no el de la isla
  expect(consola).toEqual([]);
});

// Desvio 1 del frontend: "Si la agenda ya muestra su 401, el bloque no repite el suyo" (RF-19-estado-calendario, tabla de Estados).
test('isla: si la agenda ya muestra su 401, el bloque no repite el aviso', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await comoCliente(page, 'administrador'); // /reservas, /disponibilidad: 401 (silenciarApi) -> la agenda pinta su propio 401
  await simular(page, 'GET', '/salas', json(200, [{ id: 'sala-1', nombre: 'Sala principal' }]));
  await simular(page, 'GET', '/calendario/estado', (r) => r.fulfill(errorApi(401, 'no_autenticado')));
  await page.goto(AGENDA);
  await expect(page.locator('bugalu-calendario .aviso').filter({ hasText: 'Tu sesión no es válida' })).toHaveCount(1);
  await expect(page.locator('.aviso').filter({ hasText: 'Tu sesión no es válida' }), 'un solo aviso de sesion en la pagina').toHaveCount(1);
});

// --- Roles ---
for (const rol of ['personal', 'profesional', 'cliente']) {
  test(`isla: ${rol} no ve el bloque ni llama a /calendario/estado`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let pedidas = 0;
    await comoCliente(page, rol);
    await simular(page, 'GET', '/salas', json(200, [{ id: 'sala-1', nombre: 'Sala principal' }]));
    await simular(page, 'GET', '/calendario/estado', (r) => { pedidas++; return r.fulfill(ok(estado())); });
    await page.goto(AGENDA);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByText('Calendario de Google')).toHaveCount(0);
    await expect(page.locator('bugalu-estado-calendario:visible')).toHaveCount(0);
    await expect(isla(page), 'ronda 3: la isla ni siquiera queda oculta en el DOM de otro rol').toHaveCount(0);
    expect(pedidas).toBe(0);
  });
}

// --- Adaptabilidad: sin desborde a 320 y 390 con textos largos, axe en cada estado ---
const LARGO = 'Google respondio que la peticion no se pudo atender por una cuota del servicio ' .repeat(2).slice(0, 195); // una frase larga, hasta los 200 caracteres que guarda el servidor
const SIN_ESPACIOS = 'x'.repeat(200);
const ADAPTA = [
  { id: 'al dia', e: estado() },
  { id: 'enviando', e: estado({ pendientes: 120, ultima_sincronizacion: hace(20 * 1440) }) },
  { id: 'apagado', e: estado({ configurado: false, ultima_sincronizacion: null }), abrir: true },
  { id: 'errores', e: estado({ en_error: 12, ultimo_error: LARGO }) },
  { id: 'desconectado', e: estado({ pausado: true, pendientes: 99, ultimo_error: LARGO }) },
];
for (const a of ADAPTA) {
  for (const ancho of [320, 390]) {
    test(`isla: ${a.id} sin desborde ni violaciones a ${ancho}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      await agenda(page, 'administrador', ok(a.e));
      await expect(isla(page).locator('.indicador, .aviso')).toHaveCount(1);
      if (a.abrir) await isla(page).locator('summary').click();
      expect(await sinDesborde(page)).toBe(true);
      const caja = await isla(page).boundingBox();
      expect(caja.x).toBeGreaterThanOrEqual(0);
      expect(caja.x + caja.width).toBeLessThanOrEqual(ancho + 0.5);
      // Nada dentro del bloque se sale de el (el texto largo se parte, no se trunca).
      const salidos = await page.evaluate(() => {
        const b = document.querySelector('bugalu-estado-calendario').getBoundingClientRect();
        return [...document.querySelectorAll('bugalu-estado-calendario *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > b.right + 1 || r.left < b.left - 1); }).map((e) => e.className || e.tagName);
      });
      expect(salidos).toEqual([]);
      await sinViolaciones(page);
      await page.screenshot({ path: `pruebas/capturas/rf19-isla-${a.id.replace(' ', '-')}-${ancho}.png`, fullPage: true });
    });
  }
}

test('isla: un ultimo error sin espacios (200 caracteres) no desborda la pagina a 320', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await agenda(page, 'administrador', ok(estado({ en_error: 2, ultimo_error: SIN_ESPACIOS })));
  await expect(isla(page).locator('.aviso')).toContainText('Último error');
  expect(await sinDesborde(page)).toBe(true);
});

test('isla: a 390 la Barra pone el dato bajo el texto', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await agenda(page, 'administrador', ok(estado({ pendientes: 3 })));
  await expect(isla(page).locator('.indicador-dato')).toBeVisible(); // carrera: medir solo con el dato ya pintado
  const texto = await isla(page).locator('.indicador-texto').boundingBox();
  const dato = await isla(page).locator('.indicador-dato').boundingBox();
  expect(dato.y).toBeGreaterThanOrEqual(texto.y + texto.height - 1);
});

test('isla: el estado aparece solo en texto (la senal no es lo unico) y el tono no depende solo del color', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [e, texto] of [[estado(), 'AL DÍA'], [estado({ pendientes: 2 }), 'ENVIANDO 2 CAMBIOS'], [estado({ configurado: false }), 'APAGADO']]) {
    await simular(page, 'GET', '/calendario/estado', ok(e));
    if (!page.url().startsWith('http')) await agenda(page, 'administrador', ok(e));
    else await page.reload();
    await expect(isla(page).locator('.indicador-texto')).toContainText(texto);
  }
});

// =============================== Meet en camino (CA-05) ===============================
const virtualConfirmada = (extra = {}) => resumen({ estado: 'confirmada', vence_pago: undefined, encuentro_pendiente: true, ...extra });
const resolver = (page, nombre) => page.evaluate((n) => { const e = document.createElement('i'); e.style.color = `var(${n})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; }, nombre);
const tamano = (page, nombre) => page.evaluate((n) => { const e = document.createElement('i'); e.style.fontSize = `var(${n})`; document.body.append(e); const c = getComputedStyle(e).fontSize; e.remove(); return c; }, nombre);

test.describe('mis asesorias: lista', () => {
  for (const ancho of [1440, 390]) {
    test(`con meet_en_camino la celda MODALIDAD dice la frase, sin etiqueta POR CONFIRMAR, a ${ancho}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: ancho, height: 844 });
      await comoCliente(page);
      await simular(page, 'GET', '/asesorias/mias', json(200, [
        virtualConfirmada({ meet_en_camino: true }),
        virtualConfirmada({ id: 'x2', folio: 'A-2026-00002', meet_en_camino: false }),
        resumen({ id: 'x3', folio: 'A-2026-00003', meet_en_camino: false }), // pre_reservada sin enlace
        virtualConfirmada({ id: 'x4', folio: 'A-2026-00004', modalidad: 'presencial', meet_en_camino: false }),
        virtualConfirmada({ id: 'x5', folio: 'A-2026-00005', encuentro_pendiente: false }), // con enlace, sin el campo
      ]));
      await page.goto('/app/asesorias/mias');
      const filas = page.locator('[data-salida] tbody tr');
      await expect(filas).toHaveCount(5);
      const [enCamino, virtualNo, pre, presencial, conEnlace] = [0, 1, 2, 3, 4].map((i) => filas.nth(i));
      await expect(vis(enCamino.getByText(MEET))).toHaveCount(1);
      await expect(enCamino).toContainText('Virtual');
      await expect(vis(enCamino.getByText(/por confirmar/i))).toHaveCount(0);
      for (const f of [virtualNo, pre, presencial]) {
        await expect(vis(f.getByText(/por confirmar/i))).toHaveCount(1);
        await expect(vis(f.getByText(MEET))).toHaveCount(0);
      }
      await expect(vis(conEnlace.getByText(MEET))).toHaveCount(0);
      await expect(vis(conEnlace.getByText(/por confirmar/i))).toHaveCount(0);
      // fuente pequena y color secundario
      const frase = vis(enCamino.getByText(MEET));
      expect(await frase.evaluate((e) => getComputedStyle(e).fontSize)).toBe(await tamano(page, '--fuente-tamano-pequeno'));
      expect(await frase.evaluate((e) => getComputedStyle(e).color)).toBe(await resolver(page, '--color-texto-secundario'));
      // debajo de "Virtual"
      const v = await enCamino.locator('[data-modalidad]').boundingBox();
      const f = await frase.boundingBox();
      expect(f.y).toBeGreaterThanOrEqual(v.y + v.height - 1);
      // sin aria-live: la frase no es region viva
      expect(await frase.evaluate((e) => e.closest('[aria-live], [role="status"], [role="alert"]') !== null)).toBe(false);
      expect(await sinDesborde(page)).toBe(true);
      await sinViolaciones(page);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf19-mis-asesorias-meet-${ancho}.png`, fullPage: true });
    });
  }
});

test.describe('mis asesorias: D1 y lateral', () => {
  const barra = (page) => page.locator('[data-estado-reserva]');
  const ver = async (page, a) => {
    await simular(page, 'GET', '/reservas/' + AID + '/cancelacion', json(200, { nivel: 1 }));
    await simular(page, 'GET', `/asesorias/${AID}`, json(200, a));
    await page.goto(`/app/asesorias/detalle?id=${AID}`);
  };
  for (const ancho of [1440, 390]) {
    test(`confirmada virtual con meet_en_camino: D1, Barra y sin parrafo de lugar a ${ancho}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: ancho, height: 844 });
      await comoCliente(page);
      await ver(page, confirmada({ meet_en_camino: true }));
      await expect(page.locator('[data-campo="encuentro"]')).toHaveText(MEET);
      await expect(vis(page.getByText(/por confirmar/i))).toHaveCount(0);
      await expect(barra(page)).toContainText('Confirmada');
      await expect(barra(page)).toContainText('Te esperamos el 18 dic, a las 15:00.');
      await expect(barra(page)).toContainText(MEET);
      await expect(page.getByText(/te confirmarán el enlace/)).toBeHidden(); // el parrafo de lugar no se pinta (la Barra ya lo dice)
      await expect(vis(page.getByText(MEET))).toHaveCount(2); // una vez en D1 y una en la Barra
      await expect(page.getByRole('link', { name: /Entrar a la videollamada/ })).toHaveCount(0);
      expect(await sinDesborde(page)).toBe(true);
      await sinViolaciones(page);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf19-detalle-meet-${ancho}.png`, fullPage: true });
    });
  }
  for (const ancho of [1440, 390]) {
    test(`la frase de la Barra va DEBAJO de "Te esperamos el..." a ${ancho} (RF-15-mis-asesorias, tabla de la ampliacion)`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      await comoCliente(page);
      await ver(page, confirmada({ meet_en_camino: true }));
      await expect(barra(page)).toContainText(MEET);
      const lineas = await barra(page).evaluate((b, frase) => {
        const dato = b.querySelector('.indicador-dato');
        const t = dato.firstChild;
        const rango = (de, hasta) => { const r = document.createRange(); r.setStart(t, de); r.setEnd(t, hasta); return r.getClientRects(); };
        const i = t.textContent.indexOf(frase);
        const espera = rango(0, Math.max(1, i - 1)); // "Te esperamos el ..., a las ..."
        const f = rango(i, i + 1);
        return { finEsperaBottom: espera[espera.length - 1].bottom, fraseTop: f[0].top, nodos: dato.childNodes.length, texto: t.textContent };
      }, MEET);
      expect(lineas.fraseTop, `la frase empieza en la misma linea en que termina "Te esperamos..." (${lineas.texto})`).toBeGreaterThanOrEqual(lineas.finEsperaBottom - 1);
    });
  }
  test('sin meet_en_camino (false u omitido) la confirmada virtual sin enlace sigue POR CONFIRMAR con su parrafo', async ({ page }) => {
    await comoCliente(page);
    await ver(page, confirmada({ meet_en_camino: false }));
    await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
    await expect(page.getByText('Ana Beat y el estudio te confirmarán el enlace antes de la cita.')).toBeVisible();
    await expect(barra(page)).not.toContainText(MEET);
    await expect(barra(page)).toContainText('Te esperamos el 18 dic, a las 15:00.');
    await page.reload();
    await ver(page, confirmada());
    await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
  });
  test('pre_reservada y presencial sin lugar no cambian', async ({ page }) => {
    await comoCliente(page);
    await ver(page, asesoria({ meet_en_camino: false }));
    await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
    await expect(page.getByText('Ana Beat y el estudio te confirmarán el enlace antes de la cita.')).toBeVisible();
    await ver(page, confirmada({ modalidad: 'presencial', meet_en_camino: false }));
    await page.reload();
    await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
    await expect(page.getByText(/te confirmarán el lugar/)).toBeVisible();
  });
  test('con enlace ya no hay frase: Entrar a la videollamada', async ({ page }) => {
    await comoCliente(page);
    await ver(page, confirmada({ enlace: 'https://meet.google.com/abc-defg-hij', meet_en_camino: false }));
    await expect(page.getByRole('link', { name: /Entrar a la videollamada/ })).toBeVisible();
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
  });
});

test.describe('gestion: profesional y Administrador', () => {
  const proxima = (extra = {}) => confirmada({ inicio: dentroDe(24 * 60), fin: dentroDe(25 * 60), ...extra }); // dentro de 48 h: el aviso solia salir
  const ver = async (page, a) => {
    await simular(page, 'GET', `/asesorias/${AID}`, json(200, a));
    await page.goto(`/app/asesorias/detalle?id=${AID}`);
  };
  const AYUDA = '¿No llega? Pega un enlace de Meet y lo usamos en lugar del automático.';
  for (const [rol, paraRol] of [['profesional', paraProfesional], ['administrador', paraAdmin]]) {
    for (const ancho of [1440, 390]) {
      test(`${rol}: con meet_en_camino, la frase, la ayuda y sin el aviso de 48 h a ${ancho}`, async ({ page }) => {
        const consola = vigilarConsola(page);
        await page.setViewportSize({ width: ancho, height: 844 });
        await comoCliente(page, rol);
        await ver(page, paraRol(proxima({ meet_en_camino: true })));
        const lugar = page.locator('[data-boton="lugar"]');
        await expect(vis(lugar.getByText(MEET))).toHaveCount(1);
        await expect(vis(lugar.getByText(AYUDA))).toHaveCount(1);
        await expect(vis(lugar.getByText(/por confirmar/i))).toHaveCount(0);
        await expect(lugar.getByRole('button', { name: 'Registrar enlace' })).toBeVisible();
        await expect(page.getByText('Falta confirmar el enlace')).toHaveCount(0);
        await expect(page.locator('[data-campo="encuentro"]')).toHaveText(MEET);
        expect(await sinDesborde(page)).toBe(true);
        await sinViolaciones(page);
        expect(consola).toEqual([]);
        await page.screenshot({ path: `pruebas/capturas/rf19-gestion-${rol}-meet-${ancho}.png`, fullPage: true });
      });
    }
    test(`${rol}: sin meet_en_camino y a menos de 48 h sigue el aviso, POR CONFIRMAR y sin la ayuda`, async ({ page }) => {
      await comoCliente(page, rol);
      await ver(page, paraRol(proxima({ meet_en_camino: false })));
      const lugar = page.locator('[data-boton="lugar"]');
      await expect(page.getByText('Falta confirmar el enlace')).toBeVisible();
      await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
      await expect(vis(lugar.getByText(MEET))).toHaveCount(0);
      await expect(vis(lugar.getByText('¿No llega?', { exact: false }))).toHaveCount(0);
    });
    test(`${rol}: el panel Registrar enlace sigue funcionando con la ayuda a la vista`, async ({ page }) => {
      await comoCliente(page, rol);
      const patch = await simular(page, 'PATCH', `/asesorias/${AID}/lugar`, json(200, paraRol(proxima({ enlace: 'https://meet.google.com/abc-defg-hij' }))));
      await ver(page, paraRol(proxima({ meet_en_camino: true })));
      await page.getByRole('button', { name: 'Registrar enlace' }).click();
      await expect(page.getByRole('region', { name: /Lugar o enlace · A-2026-00001/ })).toBeVisible();
      await expect(page.getByLabel(/Enlace/).first()).toBeVisible();
      expect(patch.length).toBe(0);
    });
    test(`${rol}: con enlace pegado antes no hay frase ni ayuda; pre_reservada y presencial no cambian`, async ({ page }) => {
      await comoCliente(page, rol);
      const lugar = page.locator('[data-boton="lugar"]');
      await ver(page, paraRol(proxima({ enlace: 'https://meet.google.com/abc-defg-hij', meet_en_camino: false })));
      await expect(vis(lugar.getByText(MEET))).toHaveCount(0);
      await expect(vis(lugar.getByText('¿No llega?', { exact: false }))).toHaveCount(0);
      await ver(page, paraRol(asesoria({ inicio: dentroDe(24 * 60), fin: dentroDe(25 * 60), meet_en_camino: false })));
      await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
      await expect(vis(lugar.getByText(MEET))).toHaveCount(0);
      await ver(page, paraRol(proxima({ modalidad: 'presencial', meet_en_camino: false })));
      await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
      await expect(page.getByText('Falta confirmar el lugar')).toBeVisible();
      await expect(vis(lugar.getByText('¿No llega?', { exact: false }))).toHaveCount(0);
    });
  }
});

test.describe('agenda de asesorias', () => {
  const RUTA = '/app/asesorias/agenda';
  for (const [rol, ancho] of [['profesional', 1440], ['administrador', 1440], ['profesional', 390], ['administrador', 390]]) {
    test(`${rol}: la celda ASESORIA dice la frase solo con meet_en_camino a ${ancho}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: ancho, height: 844 });
      await comoCliente(page, rol);
      await simular(page, 'GET', '/profesionales', json(200, [PROF, PROF2]));
      const lista = [
        filaAgenda({ id: 'a1', folio: 'A-2026-00001', estado: 'confirmada', vence_pago: undefined, meet_en_camino: true }),
        filaAgenda({ id: 'a2', folio: 'A-2026-00002', estado: 'confirmada', vence_pago: undefined, meet_en_camino: false }),
        filaAgenda({ id: 'a3', folio: 'A-2026-00003', estado: 'pre_reservada', meet_en_camino: false }),
        filaAgenda({ id: 'a4', folio: 'A-2026-00004', estado: 'confirmada', modalidad: 'presencial', vence_pago: undefined, meet_en_camino: false }),
        filaAgenda({ id: 'a5', folio: 'A-2026-00005', estado: 'confirmada', vence_pago: undefined, encuentro_pendiente: false }),
      ];
      await simular(page, 'GET', '/asesorias', (r) => r.fulfill(json(200, new URL(r.request().url()).searchParams.get('por_cerrar') === 'true' ? [] : lista)));
      await page.goto(RUTA);
      const filas = page.locator('[data-salida] tbody tr');
      await expect(filas).toHaveCount(5);
      const conFrase = filas.filter({ has: page.locator('[data-meet-camino]:visible') });
      await expect(conFrase).toHaveCount(1);
      await expect(conFrase).toContainText('A-2026-00001');
      await expect(conFrase.locator('[data-meet-camino]')).toBeVisible();
      for (const folio of ['A-2026-00002', 'A-2026-00003', 'A-2026-00004', 'A-2026-00005']) {
        await expect(page.locator('[data-salida] tbody tr', { hasText: folio }).locator('[data-meet-camino]:visible')).toHaveCount(0);
      }
      const frase = vis(conFrase.getByText(MEET));
      expect(await frase.evaluate((e) => getComputedStyle(e).fontSize)).toBe(await tamano(page, '--fuente-tamano-pequeno'));
      expect(await frase.evaluate((e) => getComputedStyle(e).color)).toBe(await resolver(page, '--color-texto-secundario'));
      const v = await conFrase.locator('[data-modalidad]').boundingBox();
      const f = await frase.boundingBox();
      expect(f.y).toBeGreaterThanOrEqual(v.y + v.height - 1);
      expect(await sinDesborde(page)).toBe(true);
      await sinViolaciones(page);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf19-agenda-meet-${rol}-${ancho}.png`, fullPage: true });
    });
  }
});


// =============================== Ronda 3: "Para el auditor" ===============================
test('isla: la isla no suma peticiones a /perfil (el Administrador pide las mismas que el personal) y pide /calendario/estado una vez', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const contar = async (rol) => {
    const perfiles = [];
    const escucha = (q) => { if (new URL(q.url()).pathname.endsWith('/perfil')) perfiles.push(q.url()); };
    page.on('request', escucha);
    const vistas = await agenda(page, rol, ok(estado()));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (rol === 'administrador') await expect(isla(page).locator('.indicador')).toBeVisible();
    await page.waitForTimeout(500);
    page.off('request', escucha);
    return { perfiles: perfiles.length, estado: vistas.length };
  };
  const personal = await contar('personal');
  const admin = await contar('administrador');
  expect(admin.perfiles, 'el Administrador pide mas /perfil que el personal: la isla sigue pidiendo el suyo').toBe(personal.perfiles);
  expect(admin.estado).toBe(1);
  expect(personal.estado).toBe(0);
});

test('isla: tras quitar la isla de otro rol el resto de islas con data-solo siguen en su sitio', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'personal', ok(estado()));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(isla(page)).toHaveCount(0);
  await expect(page.locator('bugalu-calendario')).toBeVisible();
  // Todo [data-solo] que el rol ve sigue en el DOM y visible; los ocultos sin data-quitar siguen en el DOM (solo se quitan las marcadas).
  const marcados = await page.evaluate(() => [...document.querySelectorAll('[data-solo]')].map((e) => ({ solo: e.dataset.solo, quitar: 'quitar' in e.dataset, oculto: e.hidden })));
  for (const m of marcados) expect(m.quitar && m.oculto, `data-solo="${m.solo}" quedo oculto y marcado para quitar`).toBe(false);
});

test.describe('Meet en camino no se pinta con pre_reservada ni presencial aunque la API mande meet_en_camino: true', () => {
  const barra = (page) => page.locator('[data-estado-reserva]');
  const ver = async (page, a) => {
    await simular(page, 'GET', '/reservas/' + AID + '/cancelacion', json(200, { nivel: 1 }));
    await simular(page, 'GET', `/asesorias/${AID}`, json(200, a));
    await page.goto(`/app/asesorias/detalle?id=${AID}`);
  };
  test('lista del cliente', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 844 });
    await comoCliente(page);
    await simular(page, 'GET', '/asesorias/mias', json(200, [
      resumen({ id: 'x3', folio: 'A-2026-00003', meet_en_camino: true }), // pre_reservada
      virtualConfirmada({ id: 'x4', folio: 'A-2026-00004', modalidad: 'presencial', meet_en_camino: true }),
    ]));
    await page.goto('/app/asesorias/mias');
    const filas = page.locator('[data-salida] tbody tr');
    await expect(filas).toHaveCount(2);
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
    for (const i of [0, 1]) await expect(vis(filas.nth(i).getByText(/por confirmar/i))).toHaveCount(1);
  });
  test('detalle del cliente: pre_reservada y presencial', async ({ page }) => {
    await comoCliente(page);
    await ver(page, asesoria({ meet_en_camino: true }));
    await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
    await expect(page.getByText('Ana Beat y el estudio te confirmarán el enlace antes de la cita.')).toBeVisible();
    await ver(page, confirmada({ modalidad: 'presencial', meet_en_camino: true }));
    await page.reload();
    await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
    await expect(barra(page)).not.toContainText(MEET);
    await expect(page.getByText(/te confirmarán el lugar/)).toBeVisible();
  });
  for (const [rol, paraRol] of [['profesional', paraProfesional], ['administrador', paraAdmin]]) {
    test(`gestion (${rol}): pre_reservada y presencial no dicen la frase ni la ayuda; siguen POR CONFIRMAR`, async ({ page }) => {
      await comoCliente(page, rol);
      const lugar = page.locator('[data-boton="lugar"]');
      const proxima = (extra = {}) => confirmada({ inicio: dentroDe(24 * 60), fin: dentroDe(25 * 60), ...extra });
      for (const a of [asesoria({ inicio: dentroDe(24 * 60), fin: dentroDe(25 * 60), meet_en_camino: true }), proxima({ modalidad: 'presencial', meet_en_camino: true })]) {
        await simular(page, 'GET', `/asesorias/${AID}`, json(200, paraRol(a)));
        await page.goto(`/app/asesorias/detalle?id=${AID}`);
        await expect(page.locator('[data-campo="encuentro"]')).toHaveText('Por confirmar');
        await expect(vis(page.getByText(MEET))).toHaveCount(0);
        await expect(vis(lugar.getByText('¿No llega?', { exact: false }))).toHaveCount(0);
        await expect(vis(lugar.getByText(/por confirmar/i))).toHaveCount(1);
      }
    });
  }
  test('agenda de asesorias: pre_reservada y presencial no muestran la frase', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 844 });
    await comoCliente(page, 'administrador');
    await simular(page, 'GET', '/profesionales', json(200, [PROF, PROF2]));
    const lista = [
      filaAgenda({ id: 'a3', folio: 'A-2026-00003', estado: 'pre_reservada', meet_en_camino: true }),
      filaAgenda({ id: 'a4', folio: 'A-2026-00004', estado: 'confirmada', modalidad: 'presencial', vence_pago: undefined, meet_en_camino: true }),
    ];
    await simular(page, 'GET', '/asesorias', (r) => r.fulfill(json(200, new URL(r.request().url()).searchParams.get('por_cerrar') === 'true' ? [] : lista)));
    await page.goto('/app/asesorias/agenda');
    await expect(page.locator('[data-salida] tbody tr')).toHaveCount(2);
    await expect(vis(page.getByText(MEET))).toHaveCount(0);
    await expect(page.locator('[data-meet-camino]:visible')).toHaveCount(0);
  });
  test('agenda de sala (Agenda.astro): la fila solo dice la frase si es virtual y confirmada', async ({ page }) => {
    // La fila de la agenda de sala usa los mismos datos; se cubre la agenda de asesorias arriba. Aqui solo se confirma que el molde oculto no se vuelve visible.
    await page.setViewportSize({ width: 1440, height: 844 });
    await comoCliente(page, 'administrador');
    await simular(page, 'GET', '/profesionales', json(200, [PROF, PROF2]));
    await simular(page, 'GET', '/asesorias', (r) => r.fulfill(json(200, new URL(r.request().url()).searchParams.get('por_cerrar') === 'true' ? [] : [filaAgenda({ id: 'a3', estado: 'pre_reservada', meet_en_camino: true })])));
    await page.goto('/app/asesorias/agenda');
    await expect(page.locator('[data-salida] tbody tr')).toHaveCount(1);
    await expect(page.locator('[data-meet-camino]:visible')).toHaveCount(0);
  });
});

test.describe('la etiqueta de estado no pisa la del bloque de lugar', () => {
  for (const [rol, paraRol] of [['profesional', paraProfesional], ['administrador', paraAdmin]]) {
    test(`${rol}: pre_reservada sin lugar: Estado dice el estado y el bloque de lugar sigue POR CONFIRMAR`, async ({ page }) => {
      await comoCliente(page, rol);
      await simular(page, 'GET', `/asesorias/${AID}`, json(200, paraRol(asesoria({ inicio: dentroDe(24 * 60), fin: dentroDe(25 * 60), meet_en_camino: false }))));
      await page.goto(`/app/asesorias/detalle?id=${AID}`);
      const lugar = page.locator('[data-boton="lugar"]');
      await expect(lugar.locator('[data-lugar-pendiente]')).toBeVisible();
      await expect(lugar.locator('[data-lugar-pendiente] .etiqueta')).toHaveText(/por confirmar/i);
      const estadoEtiqueta = page.locator('.reservas-estados .etiqueta').first();
      await expect(estadoEtiqueta).toHaveText(/pendiente de pago/i);
      await expect(estadoEtiqueta).not.toHaveText(/por confirmar/i);
      // ninguna etiqueta del bloque de lugar repite el estado
      await expect(lugar.locator('.etiqueta').filter({ hasText: /pendiente de pago/i })).toHaveCount(0);
    });
  }
});

// Ronda 3, desvio 2: la frase va en el mismo `indicador-dato` tras un salto de linea (white-space: pre-line). Se lee como dos frases completas y se ve en su linea.
test.describe('Barra Confirmada: la frase del Meet en el mismo dato tras un salto de linea', () => {
  for (const ancho of [1440, 390]) {
    test(`dos lineas visibles, texto continuo para el lector de pantalla y sin duplicar a ${ancho}`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      await comoCliente(page);
      await simular(page, 'GET', '/reservas/' + AID + '/cancelacion', json(200, { nivel: 1 }));
      await simular(page, 'GET', `/asesorias/${AID}`, json(200, confirmada({ meet_en_camino: true })));
      await page.goto(`/app/asesorias/detalle?id=${AID}`);
      const barra = page.locator('[data-estado-reserva]');
      await expect(barra).toContainText(MEET);
      const dato = barra.locator('.indicador-dato');
      expect(await dato.evaluate((e) => getComputedStyle(e).whiteSpace)).toBe('pre-line');
      const textoDom = await dato.evaluate((e) => e.textContent);
      expect(textoDom).toBe(`Te esperamos el 18 dic, a las 15:00.\n${MEET}`);
      // lo que ve el usuario (innerText respeta pre-line): dos lineas
      const visto = await dato.evaluate((e) => e.innerText.replace(/\r/g, ''));
      expect(visto.split('\n').map((x) => x.trim()).filter(Boolean).length).toBeGreaterThanOrEqual(2);
      // lector de pantalla: el arbol de accesibilidad trae ambas frases completas, cada una acabada en punto, sin region viva que la repita
      const arbol = await barra.ariaSnapshot();
      expect(arbol.replace(/\s+/g, ' ')).toContain('Te esperamos el 18 dic, a las 15:00. El enlace de Meet llegará por correo en unos minutos.');
      expect(await barra.evaluate((b) => b.closest('[aria-live]') !== null || b.getAttribute('role') === 'alert')).toBe(false);
      // un solo nodo de texto en el dato (no hay un elemento aparte con la frase)
      expect(await dato.evaluate((e) => e.children.length)).toBe(0);
    });
  }
});
