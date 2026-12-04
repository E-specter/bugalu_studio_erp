// RF-07 etapa B (CA-07): adicional por excelencia del tecnico en la lista y en F3, con la revision de cambios sensibles (recurso "tecnico").
import { test, expect } from '@playwright/test';
import { sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular, comoAdministrador, json, errorApi } from './ayudas-admin.js';

const T1 = '11111111-1111-4111-8111-111111111111';
const F = (id, nombre) => ({ id, nombre });
const T = (extra = {}) => ({ id: T1, nombre: 'Luis Mora', rol: 'personal', funciones: [F('e1', 'Ingeniería de grabación')], adicional: { monto_fijo: '0.00', monto_30: '0.00' }, ...extra });
const FUNCIONES = [{ id: 'e1', nombre: 'Ingeniería de grabación', cobrable: true, monto_fijo: '0.00', monto_variable: '25.00', unidad: 'hora', activo: true }];
const previa = (cambios) => ({ token: 't9', expira_en: '2026-11-15T15:10:00Z', palabra: 'CONFIRMAR', recurso: 'tecnico', id_recurso: T1, nombre_recurso: 'Luis Mora', cambios, impacto: { ejemplos: [], operaciones_vigentes: 0 } });
const pagina = (page) => page.goto(`/app/usuarios/funciones?id=${T1}`);

async function base(page, tecnicos = [T()]) {
  await comoAdministrador(page);
  await simular(page, 'GET', '/tecnicos', json(200, tecnicos));
  await simular(page, 'GET', '/especialistas', json(200, FUNCIONES));
}

test('lista: columna ADICIONAL con sus formas y Editar ficha', async ({ page }) => {
  const consola = vigilarConsola(page);
  await base(page, [T({ adicional: { monto_fijo: '50.00', monto_30: '10.00' } }), T({ id: 'b', nombre: 'Ana', adicional: { monto_fijo: '0.00', monto_30: '10.00' } }), T({ id: 'c', nombre: 'Beto', adicional: { monto_fijo: '50.00', monto_30: '0.00' } }), T({ id: 'd', nombre: 'Cari' })]);
  await page.goto('/app/usuarios/tecnicos');
  const filas = page.getByRole('table', { name: 'Técnicos' }).getByRole('row');
  await expect(filas.filter({ hasText: 'Luis Mora' })).toContainText('S/ 50,00 + S/ 10,00 por media hora');
  await expect(filas.filter({ hasText: 'Ana' })).toContainText('S/ 10,00 por media hora');
  await expect(filas.filter({ hasText: 'Beto' }).getByRole('cell').nth(1)).toHaveText('S/ 50,00');
  await expect(filas.filter({ hasText: 'Cari' }).getByRole('cell').nth(1)).toHaveText('—');
  await expect(page.getByRole('link', { name: 'Editar ficha de Luis Mora' })).toHaveAttribute('href', `/app/ficha-tecnico/?id=${T1}`);
  await page.screenshot({ path: 'pruebas/capturas/rf07-adicional-lista-1440.png', fullPage: true });
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

for (const t of tamanos) {
  test(`F3: con adicional pide los montos, revisa y aplica a ${t.nombre}`, async ({ page }) => {
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await base(page);
    const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, previa([{ campo: 'monto_fijo', anterior: null, nuevo: '50.00' }, { campo: 'monto_30', anterior: null, nuevo: '10.00' }])));
    const confirmaciones = await simular(page, 'POST', '/cambios-sensibles/confirmar', json(200, { recurso: 'tecnico', id_recurso: T1, valor: T({ adicional: { monto_fijo: '50.00', monto_30: '10.00' } }), cambios: [] }));
    await pagina(page);
    await expect(page.getByText('Lo paga el cliente que elige a Luis Mora al reservar, además del precio de la función.')).toBeVisible();
    await expect(page.getByLabel('Sin adicional')).toBeChecked();
    await expect(page.getByLabel('Monto inicial (S/)')).toBeHidden();
    await page.screenshot({ path: `pruebas/capturas/rf07-adicional-f3-${t.nombre}.png`, fullPage: true });
    await sinViolaciones(page);
    await page.getByLabel('Con adicional').check();
    await page.getByRole('button', { name: 'Revisar adicional' }).click();
    await expect(page.getByText('Escribe el monto inicial.')).toBeVisible();
    await expect(page.getByText('Escribe el monto por cada 30 min.')).toBeVisible();
    await page.getByLabel('Monto inicial (S/)').fill('0');
    await page.getByLabel('Por cada 30 min (S/)').fill('0');
    await page.getByRole('button', { name: 'Revisar adicional' }).click();
    await expect(page.getByText('Si no cobra adicional, elige Sin adicional.')).toBeVisible();
    await page.getByLabel('Monto inicial (S/)').fill('50');
    await page.getByLabel('Por cada 30 min (S/)').fill('10');
    await page.getByRole('button', { name: 'Revisar adicional' }).click();
    await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
    expect(previas[0].cuerpo).toEqual({ recurso: 'tecnico', id_recurso: T1, cambios: { monto_fijo: '50.00', monto_30: '10.00' } });
    const c1 = page.getByRole('table', { name: 'Qué cambia' });
    await expect(c1).toContainText('MONTO FIJO');
    await expect(c1).toContainText('S/ 50,00');
    await sinViolaciones(page);
    await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
    await page.getByRole('button', { name: 'Aplicar cambio' }).click();
    expect(confirmaciones[0].cuerpo).toEqual({ token: 't9', palabra: 'CONFIRMAR' });
    await expect(page.getByText('Adicional de Luis Mora guardado')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver en el registro de cambios' })).toBeVisible();
  });
}

test('F3: sin cambios no abre la revision; quitar el adicional envia los dos montos en cero', async ({ page }) => {
  await base(page, [T({ adicional: { monto_fijo: '50.00', monto_30: '10.00' } })]);
  const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, previa([{ campo: 'monto_fijo', anterior: '50.00', nuevo: '0.00' }, { campo: 'monto_30', anterior: '10.00', nuevo: '0.00' }])));
  await pagina(page);
  await expect(page.getByLabel('Con adicional')).toBeChecked();
  await expect(page.getByLabel('Monto inicial (S/)')).toHaveValue('50.00');
  await page.getByRole('button', { name: 'Revisar adicional' }).click();
  await expect(page.getByText('Ya tiene ese adicional. No hay nada que cambiar.')).toBeVisible();
  expect(previas).toHaveLength(0);
  await page.getByLabel('Sin adicional').check();
  await page.getByRole('button', { name: 'Revisar adicional' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  expect(previas[0].cuerpo.cambios).toEqual({ monto_fijo: '0.00', monto_30: '0.00' });
  await expect(page.getByRole('table', { name: 'Qué cambia' })).toContainText('S/ 0,00');
});

test('F3: 503 al previsualizar conserva el formulario', async ({ page }) => {
  await base(page);
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')));
  await pagina(page);
  await page.getByLabel('Con adicional').check();
  await page.getByLabel('Monto inicial (S/)').fill('50');
  await page.getByLabel('Por cada 30 min (S/)').fill('10');
  await page.getByRole('button', { name: 'Revisar adicional' }).click();
  await expect(page.getByText('El servicio no responde. Inténtalo de nuevo en unos minutos.')).toBeVisible();
  await expect(page.getByLabel('Monto inicial (S/)')).toHaveValue('50');
});
