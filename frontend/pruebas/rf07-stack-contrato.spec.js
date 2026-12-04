// RF-07 C2, auditoria (dev-audit, 2026-12-04): la vista Stack, D7, E3 y registrar pago contra la FORMA REAL del contrato
// (precisiones 1, 2 y 6 de la etapa C; specs RF-07-stack, RF-07-inventario E3). La API se simula con page.route.
import { test, expect } from '@playwright/test';
import { API, json, perfil, conSesion, silenciarApi, sinViolaciones } from './ayudas-acceso.js';
import { simular, comoAdministrador } from './ayudas-admin.js';
import { ID, AHORA, reservaR, cuotasPagadas } from './ayudas-rf18.js';

const MIC = { id: 'm1', nombre: 'Shure SM7B', tipo: 'microfono', estado: 'disponible', alquiler: null, de_alquiler: false };
const COMP = { id: 'c1', nombre: 'Compresor 1176', tipo: 'otro', estado: 'disponible', alquiler: { monto: '30.00', pagado: '30.00', estado_pago: 'pagado' }, de_alquiler: true };
// Lo que el backend manda al tecnico asignado: sin importe, pero marcado como alquiler (precision 6).
const COMP_TECNICO = { ...COMP, alquiler: null };
const LIBRES = [
  { id: 'm1', nombre: 'Shure SM7B', tipo: 'microfono', marca: 'Shure', modelo: 'SM7B', precio: null },
  { id: 'm2', nombre: 'AKG C414', tipo: 'microfono', marca: 'AKG', modelo: 'C414', precio: null },
];
const HASTA = '2026-12-17T10:00:00-05:00';
const D428 = (detalles) => ({ status: 428, contentType: 'application/json', body: JSON.stringify({ error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles } }) });
const QUITA_N2 = { agregados: [], cuota: null, quitados: [{ id: 'c1', nombre: 'Compresor 1176', pagado: '30.00', retenido: '7.50', credito: '22.50', rebaja: '0.00' }], nivel: 2 };

async function montar(page, { rol, equipos, put }) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol })));
  const r = reservaR({ equipos, equipos_editable_hasta: HASTA });
  await simular(page, 'GET', `/reservas/${ID}`, json(200, r));
  await simular(page, 'GET', `/reservas/${ID}/asignaciones`, json(200, []));
  await simular(page, 'GET', '/tecnicos', json(200, []));
  await simular(page, 'GET', '/especialistas', json(200, []));
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, []));
  await simular(page, 'GET', '/equipos/disponibles', json(200, LIBRES));
  return put ? simular(page, 'PUT', `/reservas/${ID}/equipos`, put) : [];
}

test.describe('tecnico asignado con la forma real (`alquiler: null`, `de_alquiler: true`)', () => {
  test('D7 no presenta un alquiler como "Incluido"', async ({ page }) => {
    await montar(page, { rol: 'personal', equipos: [MIC, COMP_TECNICO] });
    await page.goto(`/app/reservas/detalle?id=${ID}`);
    const d7 = page.locator('[data-d7]');
    await expect(d7.getByRole('row', { name: /Shure SM7B/ })).toContainText('Incluido');
    await expect(d7.getByRole('row', { name: /Compresor 1176/ })).not.toContainText('Incluido');
    await expect(d7).not.toContainText('S/');
  });

  test('en la vista Stack el alquiler queda fijo (no lo puede quitar)', async ({ page }) => {
    await montar(page, { rol: 'personal', equipos: [MIC, COMP_TECNICO] });
    await page.goto(`/app/reservas/stack?id=${ID}`);
    await expect(page.getByRole('checkbox', { name: /Compresor 1176/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /Compresor 1176/ })).toBeDisabled();
    await expect(page.locator('body')).not.toContainText('S/ 30,00');
  });
});

test.describe('casilla "A pedido del cliente" (precision 6)', () => {
  test('el Administrador la marca: viaja en la revision y en la confirmacion con el nivel', async ({ page }) => {
    const puts = await montar(page, {
      rol: 'administrador',
      equipos: [MIC, COMP],
      put: (r) => (r.request().postDataJSON().confirmar ? r.fulfill(json(200, reservaR({ equipos: [MIC] }))) : r.fulfill(D428(QUITA_N2))),
    });
    await page.goto(`/app/reservas/stack?id=${ID}`);
    const pedido = page.getByRole('checkbox', { name: /A pedido del cliente/ });
    await expect(pedido).toBeVisible();
    await page.getByRole('checkbox', { name: /Compresor 1176/ }).uncheck();
    await pedido.check();
    await page.getByRole('button', { name: 'Guardar stack' }).click();
    await expect(page.locator('[data-confirmacion]')).toBeVisible();
    await sinViolaciones(page);
    await page.getByRole('button', { name: 'Confirmar cambios' }).click();
    await page.waitForURL(/detalle/);
    expect(puts.map((p) => p.cuerpo)).toEqual([
      { equipos: ['m1'], a_pedido_del_cliente: true },
      { equipos: ['m1'], confirmar: true, a_pedido_del_cliente: true, nivel_esperado: 2 },
    ]);
  });

  test('el cliente y el tecnico no la ven ni la envian', async ({ page }) => {
    const puts = await montar(page, { rol: 'cliente', equipos: [MIC, COMP], put: json(200, reservaR({ equipos: [MIC, COMP, { ...MIC, id: 'm2', nombre: 'AKG C414' }] })) });
    await page.goto(`/app/reservas/stack?id=${ID}`);
    await expect(page.getByRole('checkbox', { name: /A pedido del cliente/ })).toBeHidden();
    await page.getByRole('checkbox', { name: /AKG C414/ }).check();
    await page.getByRole('button', { name: 'Guardar stack' }).click();
    await page.waitForURL(/detalle/);
    expect(Object.keys(puts[0].cuerpo)).toEqual(['equipos']);
    const otra = await page.context().newPage();
    await montar(otra, { rol: 'personal', equipos: [MIC, COMP_TECNICO] });
    await otra.goto(`/app/reservas/stack?id=${ID}`);
    await expect(otra.getByRole('checkbox', { name: /A pedido del cliente/ })).toBeHidden();
  });
});

test('E3: el 428 del cambio de estado con `alquiler: {monto, pagado} | null` (spec inventario, Datos)', async ({ page }) => {
  const Q1 = '11111111-1111-4111-8111-111111111111';
  const equipo = { id: Q1, nombre: 'Shure SM7B', tipo: 'microfono', marca: 'Shure', modelo: 'SM7B', serie: null, id_sala: null, estado: 'disponible', fecha_compra: null, precio_compra: null, foto_url: null, reservable: true, alquiler: { monto_fijo: '45.00', monto_30: '0.00' }, reservas_por_resolver: 0 };
  const reservas = [
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', folio: 'R-2027-00001', inicio: '2026-12-18T15:00:00-05:00', fin: '2026-12-18T17:00:00-05:00', cliente: 'Ana Pérez', alquiler: { monto: '45.00', pagado: '22.50' } },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', folio: 'R-2027-00002', inicio: '2026-12-20T10:00:00-05:00', fin: '2026-12-20T12:00:00-05:00', cliente: 'Luis Mora', alquiler: null },
  ];
  await comoAdministrador(page);
  await simular(page, 'GET', '/equipos', json(200, [equipo]));
  await simular(page, 'GET', '/salas', json(200, []));
  await simular(page, 'PATCH', `/equipos/${Q1}`, json(428, { error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles: { reservas } } }));
  await page.goto(`/app/tarifas/equipo?id=${Q1}`);
  await page.getByLabel('De baja').check();
  await page.getByRole('button', { name: 'Cambiar estado' }).click();
  const panel = page.locator('[data-estado-confirmacion]');
  await expect(panel.getByRole('row', { name: /R-2027-00001/ })).toContainText('S/ 45,00 · pagado S/ 22,50');
  await expect(panel.getByRole('row', { name: /R-2027-00002/ })).toContainText('Incluido');
});

test('registrar pago: la cuota adicional de una reserva confirmada muestra su `vence`', async ({ page }) => {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol: 'cliente' })));
  const adicional = { id: 'cccccccc-0000-4000-8000-000000000003', hito: 'adicional', monto: '30.00', pagado: '0.00', estado: 'pendiente', pagable: true, vence: '2026-11-17T10:00:00-05:00', pagos: [] };
  await simular(page, 'GET', `/reservas/${ID}`, json(200, reservaR({ estado: 'confirmada', cuotas: [...cuotasPagadas(), adicional], equipos: [COMP] })));
  await simular(page, 'GET', '/instrucciones-pago', json(200, [{ metodo: 'yape', texto: 'Yape al 999 888 777', activo: true }]));
  await simular(page, 'GET', '/contacto', json(200, { texto: 'WhatsApp' }));
  await page.goto(`/app/reservas/pagar?id=${ID}&cuota=cccccccc-0000-4000-8000-000000000003`);
  await expect(page.locator('[data-fila="vence"]')).toContainText('17 nov, 10:00');
  await expect(page.getByText('Alquiler de equipos').first()).toBeVisible();
});
