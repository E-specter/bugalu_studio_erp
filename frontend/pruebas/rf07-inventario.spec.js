// RF-07 etapa C1 (CA-10, CA-13): inventario de equipos del Administrador (spec RF-07-inventario). La API se simula con page.route.
import { test, expect } from '@playwright/test';
import { sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular, comoAdministrador, fallos, json, errorApi } from './ayudas-admin.js';

const Q1 = '11111111-1111-4111-8111-111111111111';
const Q2 = '22222222-2222-4222-8222-222222222222';
const Q3 = '33333333-3333-4333-8333-333333333333';
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SALAS = [{ id: S1, nombre: 'La Molina' }, { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', nombre: 'Miraflores' }];
const E = (extra) => ({ id: Q1, nombre: 'Shure SM7B', tipo: 'microfono', marca: 'Shure', modelo: 'SM7B', serie: 'SN-1', id_sala: S1, estado: 'disponible', fecha_compra: '2025-03-04', precio_compra: '1250.00', foto_url: null, reservable: true, alquiler: { monto_fijo: '30.00', monto_30: '10.00' }, reservas_por_resolver: 0, ...extra });
const EQUIPOS = [
  E(),
  E({ id: Q2, nombre: 'Neumann U87', modelo: 'U87', marca: 'Neumann', id_sala: null, alquiler: null, estado: 'en_reparacion', reservas_por_resolver: 2 }),
  E({ id: Q3, nombre: 'Pie de micrófono', tipo: 'accesorio', marca: null, modelo: null, alquiler: null, reservable: false, estado: 'baja' }),
];
const previa = (cambios, id = Q1) => ({ token: 't9', expira_en: '2026-11-15T15:10:00Z', palabra: 'CONFIRMAR', recurso: 'equipo', id_recurso: id, nombre_recurso: 'Shure SM7B', cambios, impacto: { ejemplos: [], operaciones_vigentes: 0 } });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function base(page, { equipos = json(200, EQUIPOS) } = {}) {
  await comoAdministrador(page);
  await simular(page, 'GET', '/equipos', equipos);
  await simular(page, 'GET', '/salas', json(200, SALAS));
}
const filas = (page) => page.getByRole('table', { name: 'Equipos' }).getByRole('row');

// --- Lista ---
for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
  test(`lista: por tipo y nombre, ubicacion, estado, alquiler y reservable a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await base(page);
    await page.goto('/app/tarifas/equipos');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Equipos');
    await expect(page.locator('.encabezado')).toContainText('[A18] CATÁLOGO / EQUIPOS');
    await expect(page.getByRole('status').filter({ hasText: '3 equipos' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Añadir equipo' })).toHaveAttribute('href', '/app/tarifas/equipo/nuevo');
    await expect(filas(page)).toHaveCount(4);
    await expect(filas(page).nth(1)).toContainText('Pie de micrófono'); // accesorio antes que micrófono
    await expect(filas(page).nth(1)).toContainText('DE BAJA');
    await expect(filas(page).nth(1)).toContainText('No (solo inventario)');
    await expect(filas(page).nth(2)).toContainText('Neumann U87');
    await expect(filas(page).nth(2)).toContainText('Neumann U87');
    await expect(filas(page).nth(2)).toContainText('MÓVIL');
    await expect(filas(page).nth(2)).toContainText('EN REPARACIÓN');
    await expect(filas(page).nth(2)).toContainText('POR RESOLVER');
    await expect(filas(page).nth(2)).toContainText('2 reservas');
    await expect(filas(page).nth(2)).toContainText('Incluido');
    await expect(filas(page).nth(3)).toContainText('La Molina');
    await expect(filas(page).nth(3)).toContainText('DISPONIBLE');
    await expect(filas(page).nth(3)).toContainText('S/ 30,00 + S/ 10,00 por media hora');
    await expect(page.getByRole('link', { name: 'Editar Shure SM7B' })).toHaveAttribute('href', `/app/tarifas/equipo?id=${Q1}`);
    await expect(page.getByText('1 equipo no disponible sigue en reservas futuras. Resuélvelas para avisar a los clientes.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver en reparación' })).toHaveAttribute('href', '/app/tarifas/equipos?estado=en_reparacion');
    await expect(page.locator('[aria-busy]')).toHaveCount(0);
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-inventario-lista-${t.nombre}.png`, fullPage: true });
  });
}

test('lista: los filtros viven en la URL y el total dice "n de N equipos"', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/equipos?tipo=microfono&ubicacion=movil&estado=en_reparacion');
  await expect(filas(page)).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: '1 de 3 equipos' })).toHaveCount(1);
  await expect(page.getByLabel('Tipo')).toHaveValue('microfono');
  await expect(page.getByLabel('Ubicación')).toHaveValue('movil');
  await expect(page.getByLabel('Estado')).toHaveValue('en_reparacion');
  await page.getByLabel('Ubicación').selectOption(S1);
  await page.getByLabel('Tipo').selectOption('');
  await page.getByLabel('Estado').selectOption('');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page).toHaveURL(new RegExp(`ubicacion=${S1}`));
  await expect(filas(page)).toHaveCount(3);
  await expect(filas(page).nth(2)).toContainText('Shure SM7B');
});

test('lista: sin resultados ofrece Ver todos', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/equipos?tipo=monitor');
  await expect(page.getByText('No hay equipos con estos filtros.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver todos' })).toHaveAttribute('href', '/app/tarifas/equipos');
  await sinViolaciones(page);
});

test('lista: un filtro desconocido se ignora y avisa', async ({ page }) => {
  await base(page);
  await page.goto('/app/tarifas/equipos?tipo=nave');
  await expect(page.getByText('El enlace traía un filtro no válido. Te mostramos todos los equipos.')).toBeVisible();
  await expect(filas(page)).toHaveCount(4);
});

test('lista: vacia explica y ofrece Añadir equipo', async ({ page }) => {
  await base(page, { equipos: json(200, []) });
  await page.goto('/app/tarifas/equipos');
  await expect(page.locator('.gestion-vacio-titulo')).toHaveText('Aún no hay equipos en el inventario');
  await expect(page.getByText('Añade los equipos de cada sala y los móviles.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Añadir equipo' })).toHaveCount(2);
  await sinViolaciones(page);
});

for (const f of fallos) {
  test(`lista: ${f.n} al cargar`, async ({ page }) => {
    await comoAdministrador(page);
    await simular(page, 'GET', '/equipos', f.r);
    await simular(page, 'GET', '/salas', json(200, SALAS));
    await page.goto('/app/tarifas/equipos');
    await expect(page.locator('[data-salida] .aviso')).toContainText(f.texto);
    if (f.enlace) await expect(page.getByRole('link', { name: f.enlace[0] })).toHaveAttribute('href', f.enlace[1]('/app/tarifas/equipos'));
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(f.reintentar ? 1 : 0);
    await sinViolaciones(page);
  });
}

test('lista: Tarifas ofrece el enlace Equipos', async ({ page }) => {
  await comoAdministrador(page);
  await page.goto('/app/tarifas');
  await expect(page.getByRole('link', { name: 'Equipos', exact: true }).first()).toHaveAttribute('href', '/app/tarifas/equipos');
});

// --- Alta ---
const rellenar = async (page) => {
  await page.getByLabel('Nombre', { exact: false }).first().fill('Rode NT1');
  await page.getByLabel('Tipo').selectOption('microfono');
  await page.getByLabel('Ubicación').selectOption(S1);
};

for (const t of tamanos) {
  test(`alta: validacion, sin alquiler guarda en un paso y lleva a la ficha a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await base(page);
    const altas = await simular(page, 'POST', '/equipos', json(201, E({ id: Q3, nombre: 'Rode NT1' })));
    await page.goto('/app/tarifas/equipo/nuevo');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Añadir equipo');
    await expect(page.getByLabel('Incluido en la tarifa')).toBeChecked();
    await expect(page.getByLabel('Monto inicial (S/)')).toBeHidden();
    await page.screenshot({ path: `pruebas/capturas/rf07-inventario-nuevo-${t.nombre}.png`, fullPage: true });
    await sinViolaciones(page);
    await page.getByRole('button', { name: 'Añadir equipo' }).click();
    await expect(page.getByText('Escribe el nombre del equipo.').first()).toBeVisible();
    await expect(page.getByText('Elige el tipo.').first()).toBeVisible();
    await expect(page.getByText('Elige dónde está.').first()).toBeVisible();
    await expect(page.locator('[data-avisos] .aviso-error')).toBeFocused();
    await sinViolaciones(page);
    await rellenar(page);
    await page.getByLabel('Fecha de compra').fill('2999-01-01');
    await page.getByLabel('Precio de compra (S/)').fill('abc');
    await page.getByRole('button', { name: 'Añadir equipo' }).click();
    await expect(page.getByText('La fecha de compra no puede ser futura.').first()).toBeVisible();
    await expect(page.getByText('Escribe un importe de 0 o más').first()).toBeVisible();
    await page.getByLabel('Fecha de compra').fill('2025-03-04');
    await page.getByLabel('Precio de compra (S/)').fill('890,5');
    await page.getByRole('button', { name: 'Añadir equipo' }).click();
    await expect(page).toHaveURL(new RegExp(`/app/tarifas/equipo\\?id=${Q3}&aviso=equipo-creado`));
    expect(altas[0].cuerpo).toEqual({ nombre: 'Rode NT1', tipo: 'microfono', marca: null, modelo: null, serie: null, id_sala: S1, fecha_compra: '2025-03-04', precio_compra: '890.50', reservable: true });
    expect(consola).toEqual([]);
  });
}

test('alta: movil viaja con id_sala nulo; con alquiler pide montos y pasa por la revision sensible (ANTES "—")', async ({ page }) => {
  await base(page);
  const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, { ...previa([{ campo: 'monto_fijo', anterior: null, nuevo: '30.00' }, { campo: 'monto_30', anterior: null, nuevo: '10.00' }], null), nombre_recurso: 'Rode NT1' }));
  const confirmaciones = await simular(page, 'POST', '/cambios-sensibles/confirmar', json(200, E({ id: Q3, nombre: 'Rode NT1' })));
  await page.goto('/app/tarifas/equipo/nuevo');
  await rellenar(page);
  await page.getByLabel('Ubicación').selectOption('movil');
  await page.getByLabel('Con alquiler').check();
  await expect(page.getByText('Con alquiler, te mostraremos el impacto y te pediremos confirmarlo.')).toBeVisible();
  await page.getByRole('button', { name: 'Añadir equipo' }).click();
  await expect(page.getByText('Escribe el monto inicial.')).toBeVisible();
  await page.getByLabel('Monto inicial (S/)').fill('0');
  await page.getByLabel('Por cada 30 min (S/)').fill('0');
  await page.getByRole('button', { name: 'Añadir equipo' }).click();
  await expect(page.getByText('Si no se alquila, elige Incluido en la tarifa.')).toBeVisible();
  await page.getByLabel('Monto inicial (S/)').fill('30');
  await page.getByLabel('Por cada 30 min (S/)').fill('10');
  await page.getByRole('button', { name: 'Añadir equipo' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  expect(previas[0].cuerpo.recurso).toBe('equipo');
  expect(previas[0].cuerpo.id_recurso).toBeUndefined();
  expect(previas[0].cuerpo.cambios).toMatchObject({ nombre: 'Rode NT1', id_sala: null, alquiler: { monto_fijo: '30.00', monto_30: '10.00' } });
  expect(previas[0].cuerpo.cambios.monto_fijo).toBeUndefined();
  const c1 = page.getByRole('table', { name: 'Qué cambia' });
  await expect(c1).toContainText('ALQUILER · MONTO INICIAL');
  await expect(c1).toContainText('ALQUILER · POR 30 MIN');
  await expect(c1).toContainText('—');
  await sinViolaciones(page);
  await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await page.getByRole('button', { name: 'Aplicar cambio' }).click();
  expect(confirmaciones[0].cuerpo).toEqual({ token: 't9', palabra: 'CONFIRMAR' });
  await expect(page).toHaveURL(new RegExp(`id=${Q3}&aviso=equipo-creado`));
});

test('alta: 428 del POST abre la misma revision (red de seguridad) con el alquiler anidado', async ({ page }) => {
  await base(page);
  await simular(page, 'POST', '/equipos', errorApi(428, 'confirmacion_requerida'));
  const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, previa([{ campo: 'monto_fijo', anterior: null, nuevo: '30.00' }], null)));
  await page.goto('/app/tarifas/equipo/nuevo');
  await rellenar(page);
  await page.getByRole('button', { name: 'Añadir equipo' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  expect(previas[0].cuerpo.cambios.alquiler).toEqual({ monto_fijo: '0.00', monto_30: '0.00' });
  expect(previas[0].cuerpo.cambios.monto_fijo).toBeUndefined();
});

test('alta: un nombre que termina en " (2)" se rechaza junto al campo y no envia', async ({ page }) => {
  await base(page);
  const altas = await simular(page, 'POST', '/equipos', json(201, E()));
  await page.goto('/app/tarifas/equipo/nuevo');
  await rellenar(page);
  await page.getByLabel('Nombre').first().fill('Shure SM7B (2)');
  await page.getByRole('button', { name: 'Añadir equipo' }).click();
  await expect(page.getByText('El nombre no puede terminar en un número entre paréntesis.').first()).toBeVisible();
  expect(altas).toHaveLength(0);
  await page.getByLabel('Nombre').first().fill('Shure SM7B (nuevo)');
  await page.getByRole('button', { name: 'Añadir equipo' }).click();
  await expect.poll(() => altas.length).toBe(1);
});

// --- Ficha ---
async function ficha(page, extra = {}) {
  await base(page, { equipos: json(200, extra.equipos ?? EQUIPOS) });
  await page.goto(`/app/tarifas/equipo?id=${extra.id ?? Q1}`);
}

for (const t of tamanos) {
  test(`ficha: E1 datos, E3 estado, E2 alquiler y E4 foto a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await ficha(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Equipo Shure SM7B');
    await expect(page.locator('.encabezado')).toContainText('Micrófono · La Molina');
    await expect(page.getByLabel('Nombre')).toHaveValue('Shure SM7B');
    await expect(page.getByLabel('Tipo')).toHaveValue('microfono');
    await expect(page.getByLabel('Ubicación')).toHaveValue(S1);
    await expect(page.getByLabel('Precio de compra (S/)')).toHaveValue('1250,00');
    await expect(page.getByLabel('Reservable')).toBeChecked();
    await expect(page.getByLabel('Con alquiler')).toBeChecked();
    await expect(page.getByLabel('Monto inicial (S/)')).toHaveValue('30.00');
    await expect(page.getByLabel('Disponible', { exact: true })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Guardar equipo' })).toBeVisible();
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-inventario-equipo-${t.nombre}.png`, fullPage: true });
  });
}

test('ficha: el orden en 390 es E1, E3, E2, E4', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ficha(page);
  const titulos = await page.locator('[data-salida] .panel-codigo').allTextContents();
  expect(titulos).toEqual(['E1', 'E3', 'E2', 'E4']);
});

test('ficha: tras crear llega con el aviso de la foto', async ({ page }) => {
  await base(page);
  await page.goto(`/app/tarifas/equipo?id=${Q1}&aviso=equipo-creado`);
  await expect(page.getByText('Equipo añadido. Sube su foto: sirve de prueba de su estado si algo se daña.')).toBeVisible();
  await expect(page.locator('.aviso-exito')).toBeFocused();
  await expect(page).not.toHaveURL(/aviso/);
});

test('ficha: E1 guarda con PATCH y avisa; 422 va bajo el campo', async ({ page }) => {
  await base(page);
  let n = 0;
  const parches = await simular(page, 'PATCH', `/equipos/${Q1}`, (r) => r.fulfill([json(200, E({ nombre: 'Shure SM7B II' })), json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'id_sala' } } })][n++]));
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  await page.getByLabel('Nombre').fill('Shure SM7B II');
  await page.getByLabel('Número de serie').fill('');
  await page.getByRole('button', { name: 'Guardar equipo' }).click();
  await expect(page.getByText('Equipo guardado.')).toBeVisible();
  expect(parches[0].cuerpo).toMatchObject({ nombre: 'Shure SM7B II', serie: null, id_sala: S1, precio_compra: '1250.00', reservable: true });
  expect(parches[0].cuerpo.monto_fijo).toBeUndefined();
  await page.getByRole('button', { name: 'Guardar equipo' }).click();
  await expect(page.getByText('Elige dónde está.').first()).toBeVisible();
});

test('ficha: nombre con " (3)" se rechaza en el cliente y el 422 del servidor va bajo el nombre', async ({ page }) => {
  await base(page);
  const parches = await simular(page, 'PATCH', `/equipos/${Q1}`, json(422, { error: { codigo: 'datos_invalidos', mensaje: 'El nombre no puede terminar en un número entre paréntesis.', detalles: { campo: 'nombre' } } }));
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  await page.getByLabel('Nombre').fill('Shure SM7B (3)');
  await page.getByRole('button', { name: 'Guardar equipo' }).click();
  await expect(page.getByText('El nombre no puede terminar en un número entre paréntesis.').first()).toBeVisible();
  expect(parches).toHaveLength(0);
  await page.getByLabel('Nombre').fill('Shure SM7B nuevo');
  await page.getByRole('button', { name: 'Guardar equipo' }).click();
  await expect(page.getByText('El nombre no puede terminar en un número entre paréntesis.').first()).toBeVisible();
  expect(parches).toHaveLength(1);
});

test('ficha: desmarcar Reservable explica que las reservas lo conservan', async ({ page }) => {
  await ficha(page);
  await expect(page.getByText('Si desmarcas, las reservas que ya lo llevan lo conservan.')).toBeVisible();
});

test('ficha: id desconocido o 404 dice que no lo encuentra', async ({ page }) => {
  await ficha(page, { id: 'zzzz' });
  await expect(page.locator('.aviso-titulo', { hasText: 'No encontramos este equipo.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver a equipos' })).toHaveAttribute('href', '/app/tarifas/equipos');
  await sinViolaciones(page);
});

test('E2: sin cambios no abre la revision; con cambios revisa y aplica con el aviso y el enlace al registro', async ({ page }) => {
  await base(page);
  const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, previa([{ campo: 'monto_fijo', anterior: '30.00', nuevo: '50.00' }, { campo: 'monto_30', anterior: '10.00', nuevo: '10.00' }])));
  const confirmaciones = await simular(page, 'POST', '/cambios-sensibles/confirmar', json(200, { recurso: 'equipo', id_recurso: Q1, valor: {}, cambios: [] }));
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  await page.getByRole('button', { name: 'Revisar alquiler' }).click();
  await expect(page.getByText('Ya tiene ese alquiler. No hay nada que cambiar.')).toBeVisible();
  expect(previas).toHaveLength(0);
  await page.getByLabel('Monto inicial (S/)').fill('50');
  await page.getByRole('button', { name: 'Revisar alquiler' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  expect(previas[0].cuerpo).toEqual({ recurso: 'equipo', id_recurso: Q1, cambios: { monto_fijo: '50.00', monto_30: '10.00' } });
  await expect(page.getByRole('table', { name: 'Qué cambia' })).toContainText('ALQUILER · MONTO INICIAL');
  await sinViolaciones(page);
  await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await page.getByRole('button', { name: 'Aplicar cambio' }).click();
  expect(confirmaciones[0].cuerpo).toEqual({ token: 't9', palabra: 'CONFIRMAR' });
  await expect(page.getByText('Alquiler de Shure SM7B guardado.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver en el registro de cambios' })).toHaveAttribute('href', '/app/cambios?recurso=equipo');
});

test('E2: quitar el alquiler envia los dos montos en cero', async ({ page }) => {
  await base(page);
  const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(503, { error: { codigo: 'servicio_no_disponible', mensaje: 'x' } }));
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  await page.getByLabel('Incluido en la tarifa').check();
  await expect(page.getByLabel('Monto inicial (S/)')).toBeHidden();
  await page.getByRole('button', { name: 'Revisar alquiler' }).click();
  await expect.poll(() => previas.length).toBe(1);
  expect(previas[0].cuerpo.cambios).toEqual({ monto_fijo: '0.00', monto_30: '0.00' });
  await expect(page.getByText('El servicio no responde')).toBeVisible();
});

const RESERVAS = [{ id: '11111111-1111-4111-8111-111111111111', folio: 'BG-2026-0112', inicio: '2026-12-18T15:00:00-05:00', cliente: { nombre: 'Ana Pérez' }, alquiler: { monto: '30.00' } }, { id: '22222222-2222-4222-8222-222222222222', folio: 'BG-2026-0120', inicio: '2026-12-20T10:00:00-05:00', cliente: 'Luis Mora', alquiler: null }];

test('E3 (C2): cambia el estado; el 428 abre CONFIRMAR CAMBIO DE ESTADO; Volver; reenvía con confirmar_estado y lista "Resolver en"', async ({ page }) => {
  const consola = vigilarConsola(page);
  await base(page);
  const parches = await simular(page, 'PATCH', `/equipos/${Q1}`, (r) => r.fulfill(r.request().postDataJSON().confirmar_estado ? json(200, E({ estado: 'en_reparacion', reservas_por_resolver: 2 })) : json(428, { error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles: { reservas: RESERVAS } } })));
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(page.getByText('Ya está en ese estado. No hay nada que cambiar.')).toBeVisible();
  expect(parches).toHaveLength(0);
  await page.getByLabel('En reparación').check();
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(page.getByRole('heading', { name: 'CONFIRMAR CAMBIO DE ESTADO' })).toBeFocused();
  const panel = page.locator('[data-estado-confirmacion]');
  await expect(panel.getByRole('row', { name: /BG-2026-0112/ })).toContainText('Ana Pérez');
  await expect(panel.getByRole('row', { name: /BG-2026-0112/ })).toContainText('S/ 30,00');
  await expect(panel.getByRole('row', { name: /BG-2026-0120/ })).toContainText('Incluido');
  await expect(panel.getByRole('button', { name: 'Pasar a en reparación' })).toBeVisible();
  await page.screenshot({ path: 'pruebas/capturas/rf07-estado-confirmar-1440.png', fullPage: true });
  await sinViolaciones(page);
  await panel.getByRole('button', { name: 'Volver' }).click();
  await expect(page.getByRole('button', { name: 'Cambiar estado' })).toBeFocused();
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await panel.getByRole('button', { name: 'Pasar a en reparación' }).click();
  await expect(page.getByText('Shure SM7B pasó a en reparación.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Resolver en BG-2026-0112' })).toHaveAttribute('href', `/app/reservas/stack?id=${RESERVAS[0].id}#no-disponibles`);
  await expect(page.getByRole('link', { name: 'Resolver en BG-2026-0120' })).toBeVisible();
  expect(parches.map((p) => p.cuerpo)).toEqual([{ estado: 'en_reparacion' }, { estado: 'en_reparacion' }, { estado: 'en_reparacion', confirmar_estado: true }]);
  expect(consola).toEqual([]);
});

test('E3: sin reservas que lo lleven guarda en un paso', async ({ page }) => {
  await base(page);
  await simular(page, 'PATCH', `/equipos/${Q1}`, json(200, E({ estado: 'baja' })));
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  await page.getByLabel('De baja').check();
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  await expect(page.getByText('Shure SM7B pasó a de baja.')).toBeVisible();
});

test('E4: foto subida, quitada y errores 413 y 422', async ({ page }) => {
  await base(page);
  let n = 0;
  await simular(page, 'PUT', `/equipos/${Q1}/foto`, (r) => r.fulfill([errorApi(413, 'archivo_muy_grande'), errorApi(422, 'formato_no_admitido'), json(200, E({ foto_url: 'http://api.prueba/f.png' }))][n++]));
  const quitadas = await simular(page, 'DELETE', `/equipos/${Q1}/foto`, { status: 204 });
  await page.route('http://api.prueba/f.png', (r) => r.abort());
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  const entrada = page.locator('input[type=file]');
  await entrada.setInputFiles({ name: 'grande.png', mimeType: 'image/png', buffer: Buffer.alloc(2 * 1048576 + 10) });
  await expect(page.getByText('La foto pesa más de 2 MB. Elige una más liviana.').first()).toBeVisible();
  await entrada.setInputFiles({ name: 'x.gif', mimeType: 'image/gif', buffer: Buffer.alloc(10) });
  await expect(page.getByText('Elige una foto JPG, PNG o WebP.').first()).toBeVisible();
  for (const texto of ['La foto pesa más de 2 MB. Elige una más liviana.', 'Elige una foto JPG, PNG o WebP.']) {
    await entrada.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
    await page.getByRole('button', { name: 'Subir foto' }).click();
    await expect(page.getByText(texto).first()).toBeVisible();
  }
  await entrada.setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('img', { name: 'Vista previa de la foto elegida' })).toBeAttached();
  await sinViolaciones(page);
  await page.getByRole('button', { name: 'Subir foto' }).click();
  await expect(page.getByText('Foto actualizada.')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar foto' }).click();
  await expect.poll(() => quitadas.length).toBe(1);
});

for (const f of fallos) {
  test(`ficha: ${f.n} al cargar`, async ({ page }) => {
    await comoAdministrador(page);
    await simular(page, 'GET', '/equipos', f.r);
    await simular(page, 'GET', '/salas', json(200, SALAS));
    await page.goto(`/app/tarifas/equipo?id=${Q1}`);
    await expect(page.locator('[data-salida] .aviso')).toContainText(f.texto);
    await sinViolaciones(page);
  });
}

test('sin JS: lista, alta y ficha explican que hace falta', async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false });
  const page = await contexto.newPage();
  for (const ruta of ['/app/tarifas/equipos', '/app/tarifas/equipo/nuevo', `/app/tarifas/equipo?id=${Q1}`]) {
    await page.goto(ruta);
    expect(await page.content()).toContain('Actívalo en tu navegador y recarga la página.');
    await expect(page.locator('noscript .aviso-informacion').first()).toBeVisible();
    await expect(page.locator('[data-salida]')).toBeHidden();
  }
  await contexto.close();
});
