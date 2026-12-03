// RF-07 etapa A (CA-01, CA-13): funciones del personal en Tarifas (lista con COBRO, función nueva, cobro en editar). La API se simula con page.route.
import { test, expect } from '@playwright/test';
import { sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular, comoAdministrador, fallos, json, errorApi } from './ayudas-admin.js';

const SERVICIOS = [{ id: 's1', nombre: 'Grabación de voces', categoria: 'grabacion', ocupa_sala: true, tarifa_hora: '120.00', monto_fijo: '15.00', especialistas_por_defecto: ['e1'], activo: true }];
const FUNCIONES = [
  { id: 'e1', nombre: 'Ingeniero de sonido', cobrable: true, monto_fijo: '0.00', monto_variable: '25.00', unidad: 'hora', activo: true },
  { id: 'e3', nombre: 'Asistente de cabina', cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', unidad: 'hora', activo: true },
];
const NUEVA = { id: 'e9', nombre: 'Coros', cobrable: true, monto_fijo: '20.00', monto_variable: '10.00', unidad: 'lapso_30', activo: true };
const previa = (cambios) => ({
  token: 't9', expira_en: '2026-11-15T15:10:00Z', palabra: 'CONFIRMAR', recurso: 'especialista', id_recurso: null, nombre_recurso: 'Coros',
  cambios, impacto: { ejemplos: [], operaciones_vigentes: 0 },
});
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const dice = (page, texto) => expect(page.locator('.aviso').filter({ hasText: texto }).first()).toBeVisible();

async function base(page, extra = {}) {
  await page.clock.setFixedTime(new Date('2026-11-15T15:00:00Z'));
  await comoAdministrador(page);
  const v = {};
  v.servicios = await simular(page, 'GET', '/servicios', json(200, SERVICIOS));
  v.funciones = await simular(page, 'GET', '/especialistas', extra.funciones ?? json(200, FUNCIONES));
  return v;
}

// --- Lista ---
for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
  test(`lista: FUNCIONES con COBRO, "—" en las no cobrables y Crear función a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    const v = await base(page);
    await page.goto('/app/tarifas');
    await expect(page.getByRole('heading', { level: 2, name: /T2 Funciones/i })).toBeVisible();
    await expect(page.getByText('Lo que hace cada técnico. Las que se cobran son los especialistas que el cliente elige al reservar.')).toBeVisible();
    expect(v.funciones[0].url.searchParams.get('todas')).toBe('true'); // el Administrador ve también las no cobrables
    const filas = page.getByRole('table', { name: 'Funciones' }).getByRole('row');
    await expect(filas).toHaveCount(3);
    await expect(filas.nth(1)).toContainText('SE COBRA');
    await expect(filas.nth(1)).toContainText('S/ 25,00');
    await expect(filas.nth(2)).toContainText('Asistente de cabina');
    await expect(filas.nth(2)).toContainText('NO SE COBRA');
    await expect(filas.nth(2)).not.toContainText('S/');
    await expect(filas.nth(2)).toContainText('—');
    await expect(page.getByRole('link', { name: 'Crear función' })).toHaveAttribute('href', '/app/tarifas/especialista/nueva');
    await expect(page.getByRole('link', { name: 'Editar Asistente de cabina' })).toHaveAttribute('href', '/app/tarifas/especialista?id=e3');
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-funciones-lista-${t.nombre}.png`, fullPage: true });
  });
}

test('lista: sin funciones explica y deja crear', async ({ page }) => {
  await base(page, { funciones: json(200, []) });
  await page.goto('/app/tarifas');
  await expect(page.getByText('Aún no hay funciones cargadas.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Crear función' })).toBeVisible();
  await sinViolaciones(page);
});

test('servicio: S2 solo lista las funciones cobrables como incluidas por defecto', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/servicio?id=s1');
  const grupo = page.getByRole('group', { name: 'Especialistas por defecto' });
  await expect(grupo.getByLabel('Ingeniero de sonido')).toBeChecked();
  await expect(grupo.getByLabel('Asistente de cabina')).toHaveCount(0);
});

// --- Función nueva ---
for (const t of tamanos) {
  test(`nueva: formulario con cobro marcado y montos visibles a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await base(page);
    await page.goto('/app/tarifas/especialista/nueva');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Crear función');
    await expect(page.getByText('Un trabajo que puede hacer el personal en una sesión. Si se cobra, el cliente lo elige al reservar como especialista.')).toBeVisible();
    await expect(page.locator('.encabezado-ruta')).toContainText('Función nueva');
    await expect(page.getByLabel('Se cobra al cliente')).toBeChecked();
    await expect(page.getByLabel('Monto fijo (S/)')).toBeVisible();
    await expect(page.getByLabel('Por hora')).toBeChecked();
    await expect(page.getByText('Los cambios valen para las simulaciones y reservas nuevas; las ya hechas guardan su precio.')).toBeVisible();
    await expect(page.getByText('Si cambias un importe o un porcentaje, te mostraremos el impacto y te pediremos confirmarlo.')).toBeVisible();
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-funcion-nueva-${t.nombre}.png`, fullPage: true });
  });
}

test('nueva: sin cobro oculta los montos y sustituye la ayuda', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Se cobra al cliente').uncheck();
  await expect(page.getByLabel('Monto fijo (S/)')).toBeHidden();
  await expect(page.getByText('No suma al precio ni se ofrece al reservar.')).toBeVisible();
  await expect(page.getByText('Si cambias un importe o un porcentaje')).toBeHidden();
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-funcion-nueva-sin-cobro-1440.png', fullPage: true });
  await page.getByLabel('Se cobra al cliente').check();
  await expect(page.getByLabel('Monto fijo (S/)')).toBeVisible();
});

test('nueva: una función no cobrable se crea en un paso con montos en cero y avisa', async ({ page }) => {
  await base(page);
  const altas = await simular(page, 'POST', '/especialistas', json(201, FUNCIONES[1]));
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Nombre').fill('  Operador de mezcla ');
  await page.getByLabel('Se cobra al cliente').uncheck();
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page).toHaveURL(/\/app\/tarifas$/);
  expect(altas[0].cuerpo).toEqual({ nombre: 'Operador de mezcla', cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', unidad: 'hora' });
  await dice(page, 'Función creada. No se cobra ni se ofrece al cliente.');
  await expect(page.getByRole('link', { name: 'Asignarla a técnicos' })).toHaveAttribute('href', '/app/usuarios/tecnicos');
  await expect(page.getByRole('link', { name: 'Ver en el registro de cambios' })).toHaveCount(0);
  await expect(page.locator('.aviso-exito')).toBeFocused();
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-funcion-creada-no-cobrable-1440.png', fullPage: true });
});

test('nueva: una cobrable pasa por la revisión (ANTES "—") y se crea al confirmar', async ({ page }) => {
  await base(page);
  const cuerpo = { nombre: 'Coros', cobrable: true, monto_fijo: '20.00', monto_variable: '10.00', unidad: 'lapso_30' };
  const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, previa([
    { campo: 'nombre', anterior: null, nuevo: 'Coros' }, { campo: 'monto_fijo', anterior: null, nuevo: '20.00' },
    { campo: 'monto_variable', anterior: null, nuevo: '10.00' }, { campo: 'unidad', anterior: null, nuevo: 'lapso_30' },
  ])));
  const altas = await simular(page, 'POST', '/especialistas', json(201, NUEVA));
  const confirmaciones = await simular(page, 'POST', '/cambios-sensibles/confirmar', json(200, { recurso: 'especialista', id_recurso: 'e9', valor: NUEVA, cambios: [] }));
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Nombre').fill('Coros');
  await page.getByLabel('Monto fijo (S/)').fill('20');
  await page.getByLabel('Monto variable (S/)').fill('10');
  await page.getByLabel('Por media hora').check();
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  expect(previas[0].cuerpo).toEqual({ recurso: 'especialista', cambios: cuerpo });
  expect(altas).toHaveLength(0);
  const c1 = page.getByRole('table', { name: 'Qué cambia' });
  await expect(c1).toContainText('NOMBRE');
  await expect(c1).toContainText('—');
  await expect(c1).toContainText('S/ 20,00');
  await expect(c1).toContainText('Por media hora');
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-funcion-nueva-revision-1440.png', fullPage: true });
  await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await page.getByRole('button', { name: 'Aplicar cambio' }).click();
  await expect(page).toHaveURL(/\/app\/tarifas$/);
  expect(confirmaciones[0].cuerpo).toEqual({ token: 't9', palabra: 'CONFIRMAR' });
  await dice(page, 'Función creada. Ya se ofrece al reservar.');
  await expect(page.getByRole('link', { name: 'Asignarla a técnicos' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver en el registro de cambios' })).toHaveAttribute('href', '/app/cambios?recurso=especialista');
});

test('nueva: validación local del nombre y de los importes, con resumen', async ({ page }) => {
  await base(page);
  const altas = await simular(page, 'POST', '/especialistas', json(201, NUEVA));
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Monto fijo (S/)').fill('-1');
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByText('Escribe el nombre de la función.')).toBeVisible();
  await expect(page.getByText('Escribe un importe de 0 o más, con hasta dos decimales, como 120,50.')).toHaveCount(2);
  await expect(page.getByText('Revisa 3 campos')).toBeVisible();
  await expect(page.locator('.aviso-error')).toBeFocused();
  expect(altas).toHaveLength(0);
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-funcion-nueva-errores-1440.png', fullPage: true });
});

test('nueva: 409 especialista_duplicado bajo el nombre, con enlace y lo escrito', async ({ page }) => {
  await base(page);
  await simular(page, 'POST', '/especialistas', (r) => r.fulfill(errorApi(409, 'especialista_duplicado')));
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Nombre').fill('Ingeniero de sonido');
  await page.getByLabel('Se cobra al cliente').uncheck();
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByText('Ya hay una función con ese nombre. Usa otro o edita la existente.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver funciones' })).toHaveAttribute('href', '/app/tarifas');
  await expect(page.getByLabel('Nombre')).toHaveValue('Ingeniero de sonido');
  await expect(page.getByRole('button', { name: 'Crear función' })).toBeEnabled();
  await sinViolaciones(page);
});

test('nueva: 409 duplicado al previsualizar y 422 del campo nombre', async ({ page }) => {
  await base(page);
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', (r) => r.fulfill(errorApi(409, 'especialista_duplicado')));
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Nombre').fill('Coros');
  await page.getByLabel('Monto fijo (S/)').fill('20');
  await page.getByLabel('Monto variable (S/)').fill('10');
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByText('Ya hay una función con ese nombre.')).toBeVisible();
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', (r) => r.fulfill(json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'nombre' } } })));
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByText('Escribe el nombre de la función.')).toBeVisible();
});

test('nueva: al confirmar, 409 duplicado devuelve al formulario con el aviso', async ({ page }) => {
  await base(page);
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, previa([{ campo: 'nombre', anterior: null, nuevo: 'Coros' }])));
  await simular(page, 'POST', '/cambios-sensibles/confirmar', (r) => r.fulfill(errorApi(409, 'especialista_duplicado')));
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Nombre').fill('Coros');
  await page.getByLabel('Monto fijo (S/)').fill('20');
  await page.getByLabel('Monto variable (S/)').fill('10');
  await page.getByRole('button', { name: 'Crear función' }).click();
  await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await page.getByRole('button', { name: 'Aplicar cambio' }).click();
  await dice(page, 'Ya hay una función con ese nombre. Usa otro o edita la existente.');
  await expect(page.getByLabel('Nombre')).toHaveValue('Coros');
});

test('nueva: 428 al crear abre la revisión con lo escrito; red y 503 conservan el formulario', async ({ page }) => {
  await base(page);
  await simular(page, 'POST', '/especialistas', (r) => r.fulfill(json(428, { error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles: { campos: ['cobrable'] } } })));
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, previa([{ campo: 'nombre', anterior: null, nuevo: 'Apoyo' }])));
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Nombre').fill('Apoyo');
  await page.getByLabel('Se cobra al cliente').uncheck();
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByLabel('Nombre')).toHaveValue('Apoyo');
  await simular(page, 'POST', '/especialistas', (r) => r.abort('connectionrefused'));
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByText('Sin conexión. Revisa tu red y vuelve a intentarlo.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  await simular(page, 'POST', '/especialistas', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')));
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByText('El servicio no responde. Inténtalo de nuevo en unos minutos.')).toBeVisible();
  await expect(page.getByLabel('Nombre')).toHaveValue('Apoyo');
});

test('nueva: 401, 403 y respuesta que no es JSON al crear', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/especialista/nueva');
  await page.getByLabel('Nombre').fill('Apoyo');
  await page.getByLabel('Se cobra al cliente').uncheck();
  await simular(page, 'POST', '/especialistas', (r) => r.fulfill({ status: 201, contentType: 'text/html', body: '<h1>Boom</h1>' }));
  await page.getByRole('button', { name: 'Crear función' }).click();
  await expect(page.getByText('Algo salió mal. Inténtalo de nuevo.')).toBeVisible();
  for (const [estado, texto] of [[403, 'Esta sección es solo para el Administrador.'], [401, 'Tu sesión no es válida.']]) {
    await simular(page, 'POST', '/especialistas', (r) => r.fulfill(errorApi(estado, 'x')));
    await page.reload();
    await page.getByLabel('Nombre').fill('Apoyo');
    await page.getByLabel('Se cobra al cliente').uncheck();
    await page.getByRole('button', { name: 'Crear función' }).click();
    await expect(page.locator('[data-salida] .aviso')).toContainText(texto);
  }
});

for (const f of fallos) {
  test(`nueva: ${f.n} al cargar`, async ({ page }) => {
    await comoAdministrador(page);
    await simular(page, 'GET', '/especialistas', f.r);
    await page.goto('/app/tarifas/especialista/nueva');
    // La vista no pide datos: el fallo de carga se prueba en la lista (misma isla); aquí el formulario sigue usable.
    await expect(page.getByLabel('Nombre')).toBeVisible();
  });
  test(`lista: ${f.n} al cargar las funciones`, async ({ page }) => {
    await comoAdministrador(page);
    await simular(page, 'GET', '/servicios', json(200, SERVICIOS));
    await simular(page, 'GET', '/especialistas', f.r);
    await page.goto('/app/tarifas');
    await expect(page.locator('[data-salida] .aviso')).toContainText(f.texto);
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(f.reintentar ? 1 : 0);
    await sinViolaciones(page);
  });
}

test('nueva: sin JavaScript explica qué pasa', async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false });
  const page = await contexto.newPage();
  await page.goto('/app/tarifas/especialista/nueva');
  expect(await page.content()).toContain('Actívalo en tu navegador y recarga la página.');
  await expect(page.locator('noscript .aviso-informacion').first()).toBeVisible();
  await contexto.close();
});

// --- Editar: SE COBRA AL CLIENTE ---
test('editar: la casilla de cobro va primero y al desmarcarla oculta montos y avisa', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/especialista?id=e1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar función');
  await expect(page.getByText('Si se cobra y cuánto suma Ingeniero de sonido a cada reserva.')).toBeVisible();
  await expect(page.getByLabel('Se cobra al cliente')).toBeChecked();
  await expect(page.getByLabel('Monto variable (S/)')).toHaveValue('25,00');
  await page.getByLabel('Se cobra al cliente').uncheck();
  await expect(page.getByLabel('Monto variable (S/)')).toBeHidden();
  await expect(page.getByText('Si deja de cobrarse, ya no se ofrece al reservar. Las reservas ya hechas guardan su precio.')).toBeVisible();
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-funcion-editar-sin-cobro-1440.png', fullPage: true });
  await page.goto('/app/tarifas/especialista?id=e3');
  await expect(page.getByLabel('Se cobra al cliente')).not.toBeChecked();
  await expect(page.getByLabel('Monto fijo (S/)')).toBeHidden();
});

test('editar: dejar de cobrar es un cambio sensible y pasa por la revisión', async ({ page }) => {
  await base(page);
  const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, { ...previa([{ campo: 'cobrable', anterior: 'true', nuevo: 'false' }]), id_recurso: 'e1', nombre_recurso: 'Ingeniero de sonido' }));
  const confirmaciones = await simular(page, 'POST', '/cambios-sensibles/confirmar', json(200, { recurso: 'especialista', id_recurso: 'e1', valor: FUNCIONES[0], cambios: [] }));
  await page.goto('/app/tarifas/especialista?id=e1');
  await page.getByLabel('Se cobra al cliente').uncheck();
  await page.getByRole('button', { name: 'Guardar función' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  expect(previas[0].cuerpo).toEqual({ recurso: 'especialista', id_recurso: 'e1', cambios: { cobrable: false } });
  await expect(page.getByRole('table', { name: 'Qué cambia' })).toContainText('SE COBRA AL CLIENTE');
  await expect(page.getByRole('table', { name: 'Qué cambia' })).toContainText('Sí');
  await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await page.getByRole('button', { name: 'Aplicar cambio' }).click();
  await expect(page).toHaveURL(/\/app\/tarifas\?aviso=especialista-actualizado|\/app\/tarifas$/);
  expect(confirmaciones).toHaveLength(1);
});

test('editar: 428 al guardar abre la revisión; 409 funcion_por_defecto explica', async ({ page }) => {
  await base(page);
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, { ...previa([{ campo: 'cobrable', anterior: 'true', nuevo: 'false' }]), id_recurso: 'e1' }));
  await simular(page, 'PATCH', '/especialistas/e1', (r) => r.fulfill(json(428, { error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles: { campos: ['monto_fijo'] } } })));
  await page.goto('/app/tarifas/especialista?id=e1');
  await page.getByLabel('Monto fijo (S/)').fill('0');
  await page.getByLabel('Activo').uncheck();
  await page.getByRole('button', { name: 'Guardar función' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', (r) => r.fulfill(errorApi(409, 'funcion_por_defecto')));
  await page.getByLabel('Se cobra al cliente').uncheck();
  await page.getByRole('button', { name: 'Guardar función' }).click();
  await dice(page, 'Esta función va incluida por defecto en un servicio. Quítala de ese servicio en Tarifas antes de dejar de cobrarla.');
  await sinViolaciones(page);
});

test('editar: id desconocido dice "función"', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/especialista?id=nada');
  await expect(page.locator('[data-salida] .aviso')).toContainText('No encontramos esta función.');
});
