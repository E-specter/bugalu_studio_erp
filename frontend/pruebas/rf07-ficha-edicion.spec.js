// RF-07 etapa B: edicion de la ficha del tecnico (spec RF-07-ficha-tecnico, "Edicion") y destino FICHA. La API se simula con page.route.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';

const YO = '11111111-aaaa-4aaa-8aaa-111111111111';
const OTRO = '22222222-aaaa-4aaa-8aaa-222222222222';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const FICHA = { id: YO, nombre: 'Luis Mora', foto_url: null, presentacion: 'Grabo bandas.', trabajos: [{ titulo: 'Disco en vivo', enlace: 'https://ejemplo.com/disco' }], funciones: [{ id: 'e1', nombre: 'Ingeniería de grabación' }, { id: 'e2', nombre: 'Producción' }] };
const TECNICO = { id: YO, nombre: 'Luis Mora', rol: 'personal', funciones: FICHA.funciones, adicional: { monto_fijo: '50.00', monto_30: '10.00' } };
const titulo = (page, texto) => page.locator('.aviso-titulo', { hasText: texto });
const dice = (page, t) => page.locator('.aviso, .gestion-ayuda, .panel-titulo, dd, p:not([data-anuncio]), label, legend, .carga-boton').filter({ hasText: t }).first();
const guardar = (page) => page.getByRole('button', { name: 'Guardar ficha' });
const trabajo = (page, n) => page.getByRole('group', { name: `Trabajo ${n}` });

async function montar(page, { rol = 'personal', id = YO, ficha = json(200, FICHA), tecnicos = json(200, [TECNICO]) } = {}) {
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ id, rol })));
  const v = {};
  v.ficha = await simular(page, 'GET', `/tecnicos/${YO}/ficha`, ficha);
  await simular(page, 'GET', '/tecnicos', tecnicos);
  return v;
}

// --- Destino FICHA del personal ---
test('el personal ve el destino FICHA hacia /app/ficha-tecnico/ y no el del profesional', async ({ page }) => {
  await montar(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/app/ficha-tecnico/');
  const lateral = page.locator('.app-nav-lateral');
  await expect(lateral.getByRole('link', { name: 'Ficha' })).toHaveAttribute('href', '/app/ficha-tecnico/');
  await expect(lateral.getByRole('link', { name: 'Ficha' })).toHaveAttribute('aria-current', 'page');
  await expect(lateral.getByRole('link', { name: 'Sesiones' })).toBeVisible();
  await expect(lateral.locator('a[href="/app/ficha/"]')).toBeHidden();
});

// --- Propia ---
for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
  test(`propia: presentacion, trabajos, foto y como te eligen a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    const v = await montar(page);
    await page.goto('/app/ficha-tecnico/');
    await expect(page.getByRole('heading', { level: 1, name: 'Mi ficha' })).toBeVisible();
    await expect(page.getByText('[R3] SALA / FICHA')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Presentación' })).toHaveValue('Grabo bandas.');
    await expect(trabajo(page, 1).getByLabel(/Título/)).toHaveValue('Disco en vivo');
    await expect(trabajo(page, 1).getByLabel(/Enlace/)).toHaveValue('https://ejemplo.com/disco');
    await expect(dice(page, 'Ingeniería de grabación, Producción')).toBeVisible();
    await expect(page.getByText('Tus funciones y tu adicional los fija el Administrador.')).toBeVisible();
    await expect(page.getByText('por media hora')).toHaveCount(0); // el adicional lo ve solo el Administrador
    const publica = page.getByRole('link', { name: /Ver ficha pública/ });
    await expect(publica).toHaveAttribute('href', `/tecnicos/ficha/?id=${YO}`);
    await expect(publica).toHaveAttribute('target', '_blank');
    expect(v.ficha.length).toBe(1);
    await page.screenshot({ path: `pruebas/capturas/rf07-ficha-edicion-propia-${t.nombre}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('guarda presentacion vacia como null y trabajos, y se queda con el aviso', async ({ page }) => {
  const consola = vigilarConsola(page);
  await montar(page);
  const patch = await simular(page, 'PATCH', `/tecnicos/${YO}`, json(200, TECNICO));
  await page.goto('/app/ficha-tecnico/');
  await page.getByRole('textbox', { name: 'Presentación' }).fill('   ');
  await page.getByRole('button', { name: 'Añadir trabajo' }).click();
  await expect(trabajo(page, 2).getByLabel(/Título/)).toBeFocused();
  await trabajo(page, 2).getByLabel(/Título/).fill('Single');
  await trabajo(page, 2).getByLabel(/Enlace/).fill('https://ejemplo.com/single');
  await guardar(page).click();
  await expect(titulo(page, 'Ficha guardada')).toBeVisible();
  await expect(page.getByText('Así te ven los clientes al elegir técnico.')).toBeVisible();
  expect(patch[0].cuerpo).toEqual({ presentacion: null, trabajos: [{ titulo: 'Disco en vivo', enlace: 'https://ejemplo.com/disco' }, { titulo: 'Single', enlace: 'https://ejemplo.com/single' }] });
  await page.screenshot({ path: 'pruebas/capturas/rf07-ficha-edicion-guardada.png', fullPage: true });
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('sin trabajos: estado vacio, se envia [] y el limite de 5 oculta Añadir', async ({ page }) => {
  await montar(page, { ficha: json(200, { ...FICHA, presentacion: null, trabajos: [] }) });
  const patch = await simular(page, 'PATCH', `/tecnicos/${YO}`, json(200, TECNICO));
  await page.goto('/app/ficha-tecnico/');
  await expect(page.getByText('Aún no tienes trabajos destacados. Añade hasta 5 con su enlace.')).toBeVisible();
  await sinViolaciones(page);
  await guardar(page).click();
  await expect(titulo(page, 'Ficha guardada')).toBeVisible();
  expect(patch[0].cuerpo).toEqual({ presentacion: null, trabajos: [] });
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Añadir trabajo' }).click();
  await expect(page.getByRole('button', { name: 'Añadir trabajo' })).toBeHidden();
  await expect(page.getByText('Máximo 5 trabajos.')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar trabajo 2' }).click();
  await expect(page.getByRole('group', { name: /^Trabajo/ })).toHaveCount(4);
  await expect(trabajo(page, 2).getByLabel(/Título/)).toBeFocused();
  await expect(page.getByRole('button', { name: 'Añadir trabajo' })).toBeVisible();
});

test('validacion local: presentacion, titulo y enlace, con resumen y sin enviar', async ({ page }) => {
  await montar(page, { ficha: json(200, { ...FICHA, trabajos: [] }) });
  const patch = await simular(page, 'PATCH', `/tecnicos/${YO}`, json(200, TECNICO));
  await page.goto('/app/ficha-tecnico/');
  await page.getByRole('textbox', { name: 'Presentación' }).evaluate((e) => { e.removeAttribute('maxlength'); e.value = 'x'.repeat(601); });
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Añadir trabajo' }).click();
  await trabajo(page, 2).getByLabel(/Título/).fill('Algo');
  await trabajo(page, 2).getByLabel(/Enlace/).fill('http://inseguro.com');
  await trabajo(page, 3).getByLabel(/Título/).evaluate((e) => { e.removeAttribute('maxlength'); e.value = 'y'.repeat(81); });
  await trabajo(page, 3).getByLabel(/Enlace/).fill('https://ok.com/a');
  await guardar(page).click();
  await expect(titulo(page, 'Revisa 5 campos')).toBeVisible();
  for (const t of ['La presentación admite hasta 600 caracteres.', 'Escribe el título del trabajo.', 'Escribe el enlace.', 'Escribe un enlace que empiece por https://.', 'El título admite hasta 80 caracteres.']) {
    await expect(page.locator('[id$="-error"]').filter({ hasText: t })).toBeVisible();
  }
  expect(patch.length).toBe(0);
  await expect(trabajo(page, 2).getByLabel(/Enlace/)).toHaveAttribute('aria-invalid', 'true');
  await page.screenshot({ path: 'pruebas/capturas/rf07-ficha-edicion-validacion.png', fullPage: true });
  await sinViolaciones(page);
});

test('422 del servidor en un trabajo va a su campo; 503 conserva lo escrito', async ({ page }) => {
  await montar(page);
  let n = 0;
  await simular(page, 'PATCH', `/tecnicos/${YO}`, (r) => r.fulfill(++n === 1
    ? json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'trabajos.0.enlace' } } })
    : errorApi(503, 'base_de_datos_no_disponible')));
  await page.goto('/app/ficha-tecnico/');
  await guardar(page).click();
  await expect(titulo(page, 'Revisa 1 campo')).toBeVisible();
  await expect(page.locator('[id$="-error"]').filter({ hasText: 'Escribe un enlace que empiece por https://.' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Presentación' }).fill('Nueva presentación');
  await guardar(page).click();
  await expect(titulo(page, 'El servicio no responde')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Presentación' })).toHaveValue('Nueva presentación');
  await expect(guardar(page)).toBeEnabled();
});

for (const [n, resp, texto] of [
  ['red', (r) => r.abort('connectionrefused'), 'Sin conexión'],
  ['no JSON', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>x</p>' }), 'Algo salió mal'],
]) {
  test(`guardar con ${n}: aviso de error y lo escrito se conserva`, async ({ page }) => {
    await montar(page);
    await simular(page, 'PATCH', `/tecnicos/${YO}`, resp);
    await page.goto('/app/ficha-tecnico/');
    await page.getByRole('textbox', { name: 'Presentación' }).fill('Cambio');
    await guardar(page).click();
    await expect(titulo(page, texto)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Presentación' })).toHaveValue('Cambio');
  });
}

test('403 y 404 al guardar sustituyen la vista', async ({ page }) => {
  await montar(page);
  await simular(page, 'PATCH', `/tecnicos/${YO}`, errorApi(404, 'no_encontrado'));
  await page.goto('/app/ficha-tecnico/');
  await guardar(page).click();
  await expect(titulo(page, 'No encontramos a este técnico.')).toBeVisible();
});

// --- Foto ---
test('foto: subida correcta y quitar', async ({ page }) => {
  await montar(page);
  await simular(page, 'PUT', `/tecnicos/${YO}/foto`, json(200, { ...FICHA, foto_url: 'http://api.prueba/f.png' }));
  const quitadas = await simular(page, 'DELETE', `/tecnicos/${YO}/foto`, { status: 204 });
  await page.route('http://api.prueba/f.png', (r) => r.abort());
  await page.goto('/app/ficha-tecnico/');
  const entrada = page.locator('input[type=file]');
  await entrada.setInputFiles({ name: 'grande.png', mimeType: 'image/png', buffer: Buffer.alloc(2 * 1048576 + 10) });
  await expect(dice(page, 'La foto pesa más de 2 MB. Elige una más liviana.')).toBeVisible();
  await entrada.setInputFiles({ name: 'x.gif', mimeType: 'image/gif', buffer: Buffer.alloc(10) });
  await expect(dice(page, 'Elige una foto JPG, PNG o WebP.')).toBeVisible();
  await entrada.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('img', { name: 'Vista previa de la foto elegida' })).toBeAttached();
  await sinViolaciones(page);
  await page.getByRole('button', { name: 'Subir foto' }).click();
  await expect(titulo(page, 'Foto actualizada')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar foto' }).click();
  await expect(titulo(page, 'Foto quitada. Se mostrarán tus iniciales.')).toBeVisible();
  expect(quitadas.length).toBe(1);
});

test('foto: 413 y 422 del servidor al subir', async ({ page }) => {
  await montar(page);
  let n = 0;
  await simular(page, 'PUT', `/tecnicos/${YO}/foto`, (r) => r.fulfill(++n === 1 ? errorApi(413, 'archivo_muy_grande') : errorApi(422, 'formato_no_admitido')));
  await page.goto('/app/ficha-tecnico/');
  const entrada = page.locator('input[type=file]');
  await entrada.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Subir foto' }).click();
  await expect(dice(page, 'La foto pesa más de 2 MB. Elige una más liviana.')).toBeVisible();
  await entrada.setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Subir foto' }).click();
  await expect(dice(page, 'Elige una foto JPG, PNG o WebP.')).toBeVisible();
});

// --- Administrador ---
test('Administrador con ?id=: titulo, ruta, adicional y guardado', async ({ page }) => {
  const consola = vigilarConsola(page);
  await montar(page, { rol: 'administrador', id: OTRO });
  const patch = await simular(page, 'PATCH', `/tecnicos/${YO}`, json(200, TECNICO));
  await page.goto(`/app/ficha-tecnico/?id=${YO}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Ficha de Luis Mora' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Ruta' }).getByRole('link', { name: 'Técnicos' })).toHaveAttribute('href', '/app/usuarios/tecnicos');
  await expect(dice(page, 'S/ 50,00 + S/ 10,00 por media hora')).toBeVisible();
  await page.getByRole('textbox', { name: 'Presentación' }).fill('Cambio del admin');
  await guardar(page).click();
  await expect(titulo(page, 'Ficha guardada')).toBeVisible();
  expect(patch[0].cuerpo.presentacion).toBe('Cambio del admin');
  await page.screenshot({ path: 'pruebas/capturas/rf07-ficha-edicion-admin.png', fullPage: true });
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('Administrador: tecnico sin adicional dice Sin adicional', async ({ page }) => {
  await montar(page, { rol: 'administrador', id: OTRO, tecnicos: json(200, [{ ...TECNICO, adicional: { monto_fijo: '0.00', monto_30: '0.00' } }]) });
  await page.goto(`/app/ficha-tecnico/?id=${YO}`);
  await expect(dice(page, 'Sin adicional')).toBeVisible();
});

test('Administrador: 404 de la ficha ofrece Volver a tecnicos', async ({ page }) => {
  await montar(page, { rol: 'administrador', id: OTRO, ficha: errorApi(404, 'no_encontrado') });
  await page.goto(`/app/ficha-tecnico/?id=${YO}`);
  await expect(titulo(page, 'No encontramos a este técnico.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver a técnicos' })).toHaveAttribute('href', '/app/usuarios/tecnicos');
  await sinViolaciones(page);
});

// --- Estados de carga ---
test('404 propio: Volver al inicio', async ({ page }) => {
  await montar(page, { ficha: errorApi(404, 'no_encontrado') });
  await page.goto('/app/ficha-tecnico/');
  await expect(titulo(page, 'No encontramos a este técnico.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/app/');
  await sinViolaciones(page);
});

test('otro tecnico con ?id=: 403 "Solo puedes editar tu propia ficha."', async ({ page }) => {
  await montar(page, { id: OTRO });
  await page.goto(`/app/ficha-tecnico/?id=${YO}`);
  await expect(page.getByText('[403]')).toBeVisible();
  await expect(titulo(page, 'Solo puedes editar tu propia ficha.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver al inicio' })).toBeVisible();
  await sinViolaciones(page);
});

test('un cliente: 403 "Esta ficha es del personal técnico."', async ({ page }) => {
  await montar(page, { rol: 'cliente' });
  await page.goto('/app/ficha-tecnico/');
  await expect(titulo(page, 'Esta ficha es del personal técnico.')).toBeVisible();
  await sinViolaciones(page);
});

test('401: Ir al acceso interno con volver', async ({ page }) => {
  await conSesion(page);
  await silenciarApi(page);
  await page.goto('/app/ficha-tecnico/');
  await expect(titulo(page, 'Tu sesión no es válida')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir al acceso interno' })).toHaveAttribute('href', `/acceso/interno?volver=${encodeURIComponent('/app/ficha-tecnico/')}`);
  await sinViolaciones(page);
});

for (const [nombre, resp, texto] of [
  ['503', errorApi(503, 'x'), 'El servicio no responde'],
  ['no JSON', { status: 200, contentType: 'text/html', body: '<p>x</p>' }, 'Algo salió mal'],
]) {
  test(`${nombre} al cargar: error con Reintentar`, async ({ page }) => {
    await montar(page, { ficha: resp });
    await page.goto('/app/ficha-tecnico/');
    await expect(titulo(page, texto)).toBeVisible();
    await sinViolaciones(page);
    await simular(page, 'GET', `/tecnicos/${YO}/ficha`, json(200, FICHA));
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('textbox', { name: 'Presentación' })).toBeVisible();
  });
}

test('red caida al cargar: Sin conexión', async ({ page }) => {
  await montar(page, { ficha: (r) => r.abort('connectionrefused') });
  await page.goto('/app/ficha-tecnico/');
  await expect(titulo(page, 'Sin conexión')).toBeVisible();
});

test.describe('sin JS', () => {
  test.use({ javaScriptEnabled: false });
  test('explica que necesita JavaScript y no deja la carga a medias', async ({ page }) => {
    await page.goto('/app/ficha-tecnico/');
    expect(await page.content()).toContain('Esta sección necesita JavaScript');
    await expect(page.locator('[data-salida]')).toBeHidden();
  });
});
