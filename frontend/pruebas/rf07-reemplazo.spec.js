// RF-07 etapa B: tecnico elegido por el cliente en D6 y reemplazo con 428 confirmacion_requerida.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { ID, AHORA, reserva } from './ayudas-rf18.js';

const P1 = '11111111-aaaa-4aaa-8aaa-111111111111';
const P2 = '22222222-aaaa-4aaa-8aaa-222222222222';
const F = (id, nombre) => ({ id, nombre });
const COBRADOS = [{ id: 'e1', nombre: 'Ingeniería de grabación' }];
const TECNICOS = [
  { id: P1, nombre: 'Luis Mora', rol: 'personal', libre: true, funciones: [F('e1', 'Ingeniería de grabación')] },
  { id: P2, nombre: 'Eva Soto', rol: 'personal', libre: true, funciones: [F('e1', 'Ingeniería de grabación')] },
];
const A1 = { id: 'a1', id_reserva: ID, persona: { id: P1, nombre: 'Luis Mora' }, funcion: F('e1', 'Ingeniería de grabación'), elegida_por_cliente: true };
const REEMPLAZOS = { reemplazos: [{ id_personal_anterior: P1, id_personal_nuevo: P2, credito: '20.00', rebaja_saldo: '0.00' }] };
const MIXTO = { reemplazos: [{ id_personal_anterior: P1, id_personal_nuevo: P2, credito: '5.00', rebaja_saldo: '15.00' }] };

async function montar(page, { rol = 'administrador', put, estado, asignaciones = [A1] } = {}) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol })));
  await simular(page, 'GET', `/reservas/${ID}`, json(200, reserva({ especialistas: COBRADOS, ...(estado && { estado }) })));
  await simular(page, 'GET', `/reservas/${ID}/asignaciones`, json(200, asignaciones));
  await simular(page, 'GET', '/tecnicos', json(200, TECNICOS));
  await simular(page, 'GET', '/especialistas', json(200, [{ id: 'e1', nombre: 'Ingeniería de grabación', cobrable: true, activo: true }]));
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, []));
  return put ? simular(page, 'PUT', `/reservas/${ID}/asignaciones`, put) : [];
}
const ver = (page) => page.goto(`/app/reservas/detalle?id=${ID}`);
const fila = (page) => page.getByRole('group', { name: /Ingeniería de grabación/ });

test('el elegido lleva ELEGIDO POR EL CLIENTE y cambiar a otra persona avisa en la fila', async ({ page }) => {
  const consola = vigilarConsola(page);
  await montar(page);
  await ver(page);
  await expect(fila(page).getByText('ELEGIDO POR EL CLIENTE')).toBeVisible();
  const select = fila(page).getByRole('combobox', { name: 'Técnico' });
  await expect(select).toHaveValue(P1);
  await select.selectOption(P2);
  const aviso = fila(page).locator('.aviso');
  await expect(aviso).toContainText('Reemplazas a Luis Mora, a quien eligió el cliente.');
  await expect(select).toHaveAttribute('aria-describedby', /reemplazo/);
  await select.selectOption(P1);
  await expect(aviso).toHaveCount(0);
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('428: panel CONFIRMAR REEMPLAZO con el credito del servidor y reenvio con confirmar_reemplazo', async ({ page }) => {
  const puts = await montar(page, { put: (r) => (r.request().postDataJSON().confirmar_reemplazo ? r.fulfill(json(200, [{ ...A1, persona: { id: P2, nombre: 'Eva Soto' }, elegida_por_cliente: false }])) : r.fulfill(json(428, { error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles: REEMPLAZOS } }))) });
  await ver(page);
  await fila(page).getByRole('combobox', { name: 'Técnico' }).selectOption(P2);
  await page.getByRole('button', { name: 'Guardar técnicos' }).click();
  const titulo = page.getByRole('heading', { name: 'CONFIRMAR REEMPLAZO' });
  await expect(titulo).toBeFocused();
  const panel = page.locator('[data-d6-confirmacion]');
  await expect(panel).toContainText('Luis Mora');
  await expect(panel).toContainText('Eva Soto');
  await expect(panel).toContainText('Recibe como crédito');
  await expect(panel).toContainText('S/ 20,00');
  await expect(panel.getByText('Se rebaja del saldo pendiente')).toBeHidden();
  await expect(panel).toContainText('Al confirmar: avisamos por correo al cliente');
  await page.screenshot({ path: 'pruebas/capturas/rf07-reemplazo-confirmar-1440.png', fullPage: true });
  await sinViolaciones(page);
  await page.getByRole('button', { name: 'Volver a los técnicos' }).click();
  await expect(page.getByRole('button', { name: 'Guardar técnicos' })).toBeFocused();
  await page.getByRole('button', { name: 'Guardar técnicos' }).click();
  await page.getByRole('button', { name: 'Confirmar reemplazo' }).click();
  await expect(page.locator('[data-d6-avisos] .aviso')).toContainText('Recibe como crédito: S/ 20,00.');
  expect(puts.map((p) => p.cuerpo.confirmar_reemplazo ?? false)).toEqual([false, false, true]);
});

test('409 personal_ocupado al confirmar el reemplazo: el panel se cierra y el error va a la fila', async ({ page }) => {
  await montar(page, { put: (r) => (r.request().postDataJSON().confirmar_reemplazo ? r.fulfill(json(409, { error: { codigo: 'personal_ocupado', mensaje: 'x', detalles: { choques: [{ id_personal: P2, persona: 'Eva Soto', tipo: 'reserva', folio: 'R-1', inicio: '2026-12-18T15:00:00-05:00', fin: '2026-12-18T17:00:00-05:00' }] } } })) : r.fulfill(json(428, { error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles: REEMPLAZOS } }))) });
  await ver(page);
  await fila(page).getByRole('combobox', { name: 'Técnico' }).selectOption(P2);
  await page.getByRole('button', { name: 'Guardar técnicos' }).click();
  await page.getByRole('button', { name: 'Confirmar reemplazo' }).click();
  await expect(page.locator('[data-d6-confirmacion]')).toBeHidden();
  await expect(fila(page)).toContainText('Eva Soto está ocupado');
});

test('el cliente ve ELEGIDO POR TI en la lectura', async ({ page }) => {
  await montar(page, { rol: 'cliente' });
  await ver(page);
  await expect(page.locator('[data-d6]')).toContainText('Luis Mora');
  await expect(page.locator('[data-d6]').getByText('ELEGIDO POR TI')).toBeVisible();
});

// --- D6 con elegidos: pre-reserva y ficha publica ---
test('Pre-reservada con elegidos: D6 en lectura con solo los elegidos y la ayuda al Administrador', async ({ page }) => {
  await montar(page, { estado: 'pre_reservada', asignaciones: [A1, { ...A1, id: 'a2', persona: { id: P2, nombre: 'Eva Soto' }, elegida_por_cliente: false }] });
  await ver(page);
  const tabla = page.getByRole('table', { name: 'Técnicos de la reserva' });
  await expect(tabla.getByRole('row')).toHaveCount(2);
  await expect(tabla.getByText('Luis Mora')).toBeVisible();
  await expect(tabla.getByText('ELEGIDO POR EL CLIENTE')).toBeVisible();
  await expect(page.getByText('Asignarás el resto cuando la reserva se confirme.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar técnicos' })).toHaveCount(0);
  await page.screenshot({ path: 'pruebas/capturas/rf07-d6-pre-reservada-admin.png', fullPage: true });
  await sinViolaciones(page);
});

test('Pre-reservada sin elegidos: el Administrador ve el texto de espera y el cliente no ve D6', async ({ page }) => {
  await montar(page, { estado: 'pre_reservada', asignaciones: [] });
  await ver(page);
  await expect(page.getByText('Asignarás técnicos cuando la reserva se confirme.')).toBeVisible();
  await montar(page, { rol: 'cliente', estado: 'pre_reservada', asignaciones: [] });
  await ver(page);
  await expect(page.getByRole('heading', { name: /D6/ })).toHaveCount(0);
});

test('Pre-reservada con elegidos: el cliente ve TU EQUIPO TÉCNICO y el nombre enlaza a la ficha publica', async ({ page }) => {
  await montar(page, { rol: 'cliente', estado: 'pre_reservada' });
  await ver(page);
  await expect(page.getByRole('heading', { name: /Tu equipo técnico/ })).toBeVisible();
  await expect(page.getByText('ELEGIDO POR TI')).toBeVisible();
  await expect(page.getByRole('link', { name: /Luis Mora/ })).toHaveAttribute('href', `/tecnicos/ficha/?id=${P1}`);
  await expect(page.getByText('Asignarás el resto')).toBeHidden();
  await page.screenshot({ path: 'pruebas/capturas/rf07-d6-pre-reservada-cliente.png', fullPage: true });
  await sinViolaciones(page);
});

test('Confirmada: el cliente enlaza solo a los elegidos; el personal no recibe enlace', async ({ page }) => {
  await montar(page, { rol: 'cliente', asignaciones: [A1, { ...A1, id: 'a2', persona: { id: P2, nombre: 'Eva Soto' }, elegida_por_cliente: false }] });
  await ver(page);
  await expect(page.getByRole('link', { name: /Luis Mora/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Eva Soto/ })).toHaveCount(0);
  await montar(page, { rol: 'personal' });
  await ver(page);
  await expect(page.getByRole('link', { name: /Luis Mora/ })).toHaveCount(0);
});

test('428 con rebaja y credito: las dos cifras por separado en el panel y en el aviso; el texto no promete cobro extra', async ({ page }) => {
  await montar(page, { put: (r) => (r.request().postDataJSON().confirmar_reemplazo ? r.fulfill(json(200, [{ ...A1, persona: { id: P2, nombre: 'Eva Soto' }, elegida_por_cliente: false }])) : r.fulfill(json(428, { error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles: MIXTO } }))) });
  await ver(page);
  await fila(page).getByRole('combobox', { name: 'Técnico' }).selectOption(P2);
  await expect(fila(page).locator('.aviso')).toContainText('rebaja primero lo que el cliente aún debe');
  await page.getByRole('button', { name: 'Guardar técnicos' }).click();
  const panel = page.locator('[data-d6-confirmacion]');
  await expect(panel).toContainText('Se rebaja del saldo pendiente');
  await expect(panel).toContainText('S/ 15,00');
  await expect(panel).toContainText('Recibe como crédito');
  await expect(panel).toContainText('S/ 5,00');
  await expect(panel).toContainText('El total de la reserva no sube');
  await page.getByRole('button', { name: 'Confirmar reemplazo' }).click();
  await expect(page.locator('[data-d6-avisos] .aviso')).toContainText('Se rebaja del saldo pendiente: S/ 15,00. Recibe como crédito: S/ 5,00.');
});

test('409 funcion_con_linea: el mensaje va en la fila de esa persona y el foco cae en su selector', async ({ page }) => {
  await montar(page, { put: (r) => r.fulfill(json(409, { error: { codigo: 'funcion_con_linea', mensaje: 'x', detalles: { id_personal: P2 } } })) });
  await ver(page);
  const select = fila(page).getByRole('combobox', { name: 'Técnico' });
  await select.selectOption(P2);
  await page.getByRole('button', { name: 'Guardar técnicos' }).click();
  await expect(fila(page)).toContainText('Quita a Eva Soto y vuelve a añadirlo para cambiar su función: tiene un adicional cobrado.');
  await expect(select).toBeFocused();
  await sinViolaciones(page);
});
