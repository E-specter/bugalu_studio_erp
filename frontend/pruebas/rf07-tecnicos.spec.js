// RF-07 etapa A (CA-02, CA-13): técnicos y sus funciones, solo del Administrador. La API se simula con page.route.
import { test, expect } from '@playwright/test';
import { sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular, comoAdministrador, fallos, json, errorApi } from './ayudas-admin.js';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const T3 = '33333333-3333-4333-8333-333333333333';
const F = (id, nombre) => ({ id, nombre });
const TECNICOS = [
  { id: T1, nombre: 'Luis Mora', rol: 'personal', funciones: [F('e1', 'Ingeniería de grabación'), F('e3', 'Asistente de cabina')] },
  { id: T2, nombre: 'Ana Pérez', rol: 'administrador', funciones: [] },
  { id: T3, nombre: 'Beto Ríos', rol: 'personal', funciones: [] },
];
const FUNCIONES = [
  { id: 'e1', nombre: 'Ingeniería de grabación', cobrable: true, monto_fijo: '0.00', monto_variable: '25.00', unidad: 'hora', activo: true },
  { id: 'e2', nombre: 'Producción', cobrable: true, monto_fijo: '100.00', monto_variable: '40.00', unidad: 'lapso_30', activo: true },
  { id: 'e3', nombre: 'Asistente de cabina', cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', unidad: 'hora', activo: true },
  { id: 'e4', nombre: 'Operador de mezcla', cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', unidad: 'hora', activo: false },
];
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function base(page, extra = {}) {
  await comoAdministrador(page);
  await simular(page, 'GET', '/tecnicos', extra.tecnicos ?? json(200, TECNICOS));
  await simular(page, 'GET', '/especialistas', extra.funciones ?? json(200, FUNCIONES));
}

// --- Lista ---
for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
  test(`lista: sin funciones primero, rol, funciones y acción por fila a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await base(page);
    await page.goto('/app/usuarios/tecnicos');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Técnicos');
    await expect(page.locator('.encabezado')).toContainText('[A16] EQUIPO / TÉCNICOS');
    await expect(page.getByRole('status').filter({ hasText: '3 técnicos' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Crear función' })).toHaveAttribute('href', '/app/tarifas/especialista/nueva');
    await expect(page.getByText('2 personas no tienen funciones y no se les puede asignar a sesiones.')).toBeVisible();
    const filas = page.getByRole('table', { name: 'Técnicos' }).getByRole('row');
    await expect(filas).toHaveCount(4);
    await expect(filas.nth(1)).toContainText('Ana Pérez');
    await expect(filas.nth(1)).toContainText('ADMINISTRADOR');
    await expect(filas.nth(1)).toContainText('SIN FUNCIONES');
    await expect(filas.nth(2)).toContainText('Beto Ríos');
    await expect(filas.nth(2)).toContainText('PERSONAL');
    await expect(filas.nth(3)).toContainText('Luis Mora');
    await expect(filas.nth(3)).toContainText('Ingeniería de grabación, Asistente de cabina');
    await expect(page.getByRole('link', { name: 'Editar funciones de Luis Mora' })).toHaveAttribute('href', `/app/usuarios/funciones?id=${T1}`);
    await expect(page.locator('[aria-busy]')).toHaveCount(0);
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-tecnicos-lista-${t.nombre}.png`, fullPage: true });
  });
}

test('lista: vacía explica y lleva a usuarios', async ({ page }) => {
  await base(page, { tecnicos: json(200, []) });
  await page.goto('/app/usuarios/tecnicos');
  await expect(page.locator('.gestion-vacio-titulo')).toHaveText('Aún no hay personal en el estudio');
  await expect(page.getByText('Aprueba solicitudes de acceso o da el rol de Personal en Usuarios.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a usuarios' })).toHaveAttribute('href', '/app/usuarios');
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-tecnicos-vacia-1440.png', fullPage: true });
});

test('lista: sin personas sin funciones no hay aviso; datos del servidor como texto', async ({ page }) => {
  await base(page, { tecnicos: json(200, [{ ...TECNICOS[0], nombre: '<img src=x onerror=window.__xss=1>' }]) });
  await page.goto('/app/usuarios/tecnicos');
  await expect(page.getByText('<img src=x onerror=window.__xss=1>').first()).toBeVisible();
  await expect(page.getByText(/no tienen funciones|no tiene funciones/)).toBeHidden();
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

for (const f of fallos) {
  test(`lista: ${f.n} al cargar`, async ({ page }) => {
    await comoAdministrador(page);
    await simular(page, 'GET', '/tecnicos', f.r);
    await page.goto('/app/usuarios/tecnicos');
    await expect(page.locator('[data-salida] .aviso')).toContainText(f.texto);
    if (f.extra) await expect(page.locator('[data-salida]')).toContainText(f.extra);
    if (f.enlace) await expect(page.getByRole('link', { name: f.enlace[0] })).toHaveAttribute('href', f.enlace[1]('/app/usuarios/tecnicos'));
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(f.reintentar ? 1 : 0);
    await sinViolaciones(page);
  });
}

test('lista: aviso de éxito con el nombre de la lista recargada; sólo lo de la lista cerrada', async ({ page }) => {
  await base(page);
  await page.goto(`/app/usuarios/tecnicos?aviso=funciones-actualizadas&persona=${T1}`);
  await expect(page.getByText('Funciones de Luis Mora guardadas. Ya puedes asignarle sesiones con ellas.')).toBeVisible();
  await expect(page.locator('.aviso-exito')).toBeFocused();
  await expect(page).not.toHaveURL(/aviso|persona/);
  await page.goto('/app/usuarios/tecnicos?aviso=funciones-actualizadas&persona=<script>');
  await expect(page.getByText('Funciones guardadas. Ya puedes asignarle sesiones con ellas.')).toBeVisible();
  await page.goto('/app/usuarios/tecnicos?aviso=lo-que-sea');
  await expect(page.locator('.aviso-exito')).toHaveCount(0);
});

test('lista: sin JavaScript explica qué pasa', async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false });
  const page = await contexto.newPage();
  await page.goto('/app/usuarios/tecnicos');
  expect(await page.content()).toContain('Actívalo en tu navegador y recarga la página.');
  await expect(page.locator('noscript .aviso-informacion').first()).toBeVisible();
  await expect(page.locator('[data-salida]')).toBeHidden();
  await contexto.close();
});

// --- Funciones de una persona ---
for (const t of tamanos) {
  test(`funciones: casillas del catálogo, las de la persona marcadas y contador a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await base(page);
    await page.goto(`/app/usuarios/funciones?id=${T1}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar funciones');
    await expect(page.getByText('Qué puede hacer Luis Mora en una sesión. Solo se le asigna con estas funciones.')).toBeVisible();
    await expect(page.locator('.encabezado-ruta [aria-current="page"]')).toHaveText('Luis Mora');
    const grupo = page.getByRole('group', { name: 'Funciones' });
    await expect(grupo.getByLabel(/Ingeniería de grabación/)).toBeChecked();
    await expect(grupo.getByLabel(/Producción/)).not.toBeChecked();
    await expect(grupo.getByLabel(/Asistente de cabina/)).toBeChecked();
    // Cobrables primero; la inactiva que la persona no tiene no se ofrece.
    await expect(grupo.locator('.casilla-etiqueta')).toHaveText(['Ingeniería de grabación', 'Producción', 'Asistente de cabina']);
    await expect(grupo.getByText('Se cobra').first()).toBeVisible();
    await expect(grupo.getByText('No se cobra')).toBeVisible();
    await expect(page.getByText('2 de 10')).toBeVisible();
    await grupo.getByLabel(/Producción/).check();
    await expect(page.getByText('3 de 10')).toBeVisible();
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-tecnicos-funciones-${t.nombre}.png`, fullPage: true });
  });
}

test('funciones: guarda el conjunto completo y vuelve a la lista con el aviso', async ({ page }) => {
  await base(page);
  const parches = await simular(page, 'PATCH', `/tecnicos/${T1}`, json(200, TECNICOS[0]));
  await page.goto(`/app/usuarios/funciones?id=${T1}`);
  const grupo = page.getByRole('group', { name: 'Funciones' });
  await grupo.getByLabel(/Asistente de cabina/).uncheck();
  await grupo.getByLabel(/Producción/).check();
  await page.getByRole('button', { name: 'Guardar funciones' }).click();
  await expect(page).toHaveURL(/\/app\/usuarios\/tecnicos/);
  await expect(page.getByText('Funciones de Luis Mora guardadas.')).toBeVisible();
  expect(parches[0].cuerpo).toEqual({ funciones: ['e1', 'e2'] });
});

test('funciones: una persona sin funciones puede quedar con ninguna; las inactivas que ya tiene salen marcadas', async ({ page }) => {
  await base(page, { tecnicos: json(200, [{ ...TECNICOS[0], funciones: [F('e4', 'Operador de mezcla')] }, TECNICOS[1]]) });
  const parches = await simular(page, 'PATCH', `/tecnicos/${T1}`, json(200, { ...TECNICOS[0], funciones: [] }));
  await page.goto(`/app/usuarios/funciones?id=${T1}`);
  const grupo = page.getByRole('group', { name: 'Funciones' });
  await expect(grupo.getByLabel(/Operador de mezcla/)).toBeChecked();
  await expect(grupo.getByText('Inactiva: ya no se ofrece')).toBeVisible();
  await grupo.getByLabel(/Operador de mezcla/).uncheck();
  await page.getByRole('button', { name: 'Guardar funciones' }).click();
  await expect(page).toHaveURL(/\/app\/usuarios\/tecnicos/);
  expect(parches[0].cuerpo).toEqual({ funciones: [] });
});

test('funciones: más de 10 marcadas da el error del grupo y no envía', async ({ page }) => {
  const muchas = Array.from({ length: 11 }, (_, i) => ({ id: `f${i}`, nombre: `Función ${String(i).padStart(2, '0')}`, cobrable: false, activo: true }));
  await base(page, { funciones: json(200, muchas) });
  const parches = await simular(page, 'PATCH', `/tecnicos/${T1}`, json(200, TECNICOS[0]));
  await page.goto(`/app/usuarios/funciones?id=${T1}`);
  for (const c of await page.getByRole('group', { name: 'Funciones' }).getByRole('checkbox').all()) await c.check();
  await expect(page.getByText('11 de 10')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar funciones' }).click();
  await expect(page.getByText('Puedes marcar hasta 10 funciones.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Funciones' })).toHaveAttribute('aria-describedby', /tecnicos-error/);
  expect(parches).toHaveLength(0);
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-tecnicos-error-grupo-1440.png', fullPage: true });
});

test('funciones: id desconocido o no UUID → no encontrada con salida', async ({ page }) => {
  await base(page);
  for (const id of ['99999999-9999-4999-8999-999999999999', 'x']) {
    await page.goto(`/app/usuarios/funciones?id=${id}`);
    await expect(page.locator('[data-salida] .aviso')).toContainText('No encontramos a esta persona entre el personal.');
    await expect(page.getByRole('link', { name: 'Volver a técnicos' })).toHaveAttribute('href', '/app/usuarios/tecnicos');
  }
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-tecnicos-no-encontrada-1440.png', fullPage: true });
});

test('funciones: catálogo vacío ofrece crear función y no guardar', async ({ page }) => {
  await base(page, { funciones: json(200, []) });
  await page.goto(`/app/usuarios/funciones?id=${T2}`);
  await expect(page.getByText('Aún no hay funciones.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Crear función' }).last()).toHaveAttribute('href', '/app/tarifas/especialista/nueva');
  await expect(page.getByRole('button', { name: 'Guardar funciones' })).toBeHidden();
  await sinViolaciones(page);
});

test('funciones: 409 con sesiones futuras lista las reservas a reasignar', async ({ page }) => {
  await base(page);
  await simular(page, 'PATCH', `/tecnicos/${T1}`, json(409, { error: { codigo: 'funcion_con_asignaciones', mensaje: 'x', detalles: { asignaciones: [{ id_reserva: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', folio: 'R-2026-00007', funcion: { id: 'e3', nombre: 'Asistente de cabina' } }] } } }));
  await page.goto(`/app/usuarios/funciones?id=${T1}`);
  await page.getByRole('group', { name: 'Funciones' }).getByLabel(/Asistente de cabina/).uncheck();
  await page.getByRole('button', { name: 'Guardar funciones' }).click();
  await expect(page.locator('.aviso-error')).toContainText('No se quitó ninguna función');
  await expect(page.locator('.aviso-error')).toBeFocused();
  await expect(page.getByRole('link', { name: 'Reasignar R-2026-00007 · Asistente de cabina' })).toHaveAttribute('href', '/app/reservas/detalle?id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa&accion=asignar');
  await expect(page.getByRole('group', { name: 'Funciones' }).getByLabel(/Asistente de cabina/)).not.toBeChecked(); // lo marcado se conserva
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-tecnicos-409-1440.png', fullPage: true });
});

const erroresDeEnvio = [
  { n: '422 rol_no_admitido', r: errorApi(422, 'rol_no_admitido'), texto: 'Luis Mora ya no es personal ni administrador', enlace: ['Ir a usuarios', '/app/usuarios'] },
  { n: '422 datos_invalidos con mensaje', r: errorApi(422, 'datos_invalidos', 'Hay una función que no existe.'), texto: 'Hay una función que no existe.' },
  { n: '503', r: errorApi(503, 'servicio_no_disponible'), texto: 'El servicio no responde. Inténtalo de nuevo en unos minutos.' },
  { n: 'no JSON', r: { status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }, texto: 'Algo salió mal. Inténtalo de nuevo.' },
];
for (const e of erroresDeEnvio) {
  test(`funciones: ${e.n} al guardar muestra el aviso y conserva lo marcado`, async ({ page }) => {
    await base(page);
    await simular(page, 'PATCH', `/tecnicos/${T1}`, (r) => r.fulfill(e.r));
    await page.goto(`/app/usuarios/funciones?id=${T1}`);
    await page.getByRole('group', { name: 'Funciones' }).getByLabel(/Producción/).check();
    await page.getByRole('button', { name: 'Guardar funciones' }).click();
    await expect(page.locator('.aviso-error')).toContainText(e.texto);
    if (e.enlace) await expect(page.getByRole('link', { name: e.enlace[0] })).toHaveAttribute('href', e.enlace[1]);
    await expect(page.locator('.aviso-error')).toBeFocused();
    await expect(page.getByRole('group', { name: 'Funciones' }).getByLabel(/Producción/)).toBeChecked();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Guardar funciones' })).toBeEnabled();
  });
}

test('funciones: red caída al guardar conserva lo marcado; 404 sustituye la vista; 401 y 403 también', async ({ page }) => {
  await base(page);
  await simular(page, 'PATCH', `/tecnicos/${T1}`, (r) => r.abort('connectionrefused'));
  await page.goto(`/app/usuarios/funciones?id=${T1}`);
  await page.getByRole('group', { name: 'Funciones' }).getByLabel(/Producción/).check();
  await page.getByRole('button', { name: 'Guardar funciones' }).click();
  await expect(page.locator('.aviso-error')).toContainText('Sin conexión. Revisa tu red y vuelve a intentarlo.');
  await expect(page.getByRole('group', { name: 'Funciones' }).getByLabel(/Producción/)).toBeChecked();
  for (const [estado, codigo, texto] of [[404, 'no_encontrado', 'No encontramos a esta persona entre el personal.'], [403, 'sin_permiso', 'Esta sección es solo para el Administrador.'], [401, 'no_autenticado', 'Tu sesión no es válida.']]) {
    await simular(page, 'PATCH', `/tecnicos/${T1}`, (r) => r.fulfill(errorApi(estado, codigo)));
    await page.reload();
    await page.getByRole('button', { name: 'Guardar funciones' }).click();
    await expect(page.locator('[data-salida] .aviso')).toContainText(texto);
  }
});

test('funciones: sin JavaScript explica qué pasa', async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false });
  const page = await contexto.newPage();
  await page.goto(`/app/usuarios/funciones?id=${T1}`);
  expect(await page.content()).toContain('Actívalo en tu navegador y recarga la página.');
  await expect(page.locator('noscript .aviso-informacion').first()).toBeVisible();
  await contexto.close();
});

test('usuarios: el encabezado ofrece "Técnicos y funciones"', async ({ page }) => {
  await comoAdministrador(page);
  await simular(page, 'GET', '/usuarios', json(200, []));
  await page.goto('/app/usuarios');
  await expect(page.getByRole('link', { name: 'Técnicos y funciones' })).toHaveAttribute('href', '/app/usuarios/tecnicos');
});
