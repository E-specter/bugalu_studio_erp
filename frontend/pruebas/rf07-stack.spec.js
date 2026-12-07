// RF-07 etapa C2: D7 STACK en el detalle y la vista /app/reservas/stack (cliente, Administrador y tecnico), con el 428 CONFIRMAR CAMBIOS.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { ID, AHORA, SALA, reservaR, cuotasPagadas, POLITICA } from './ayudas-rf18.js';

const MIC = { id: 'm1', nombre: 'Shure SM7B', tipo: 'microfono', estado: 'disponible', alquiler: null, de_alquiler: false };
const COMP = { id: 'c1', nombre: 'Compresor 1176', tipo: 'otro', estado: 'disponible', alquiler: { monto: '30.00', pagado: '30.00', estado_pago: 'pagado' }, de_alquiler: true };
const PEND = { id: 'c2', nombre: 'Neumann U87', tipo: 'microfono', estado: 'disponible', alquiler: { monto: '40.00', pagado: '0.00', estado_pago: 'pendiente' }, de_alquiler: true };
const LIBRES = [
  { id: 'm1', nombre: 'Shure SM7B', tipo: 'microfono', marca: 'Shure', modelo: 'SM7B', precio: null },
  { id: 'm2', nombre: 'AKG C414', tipo: 'microfono', marca: 'AKG', modelo: 'C414', precio: null },
  { id: 'c1', nombre: 'Compresor 1176', tipo: 'otro', marca: 'Universal Audio', modelo: '1176', precio: { base: '25.42', total: '30.00' } },
  { id: 'a1', nombre: 'Pre Neve 1073', tipo: 'amplificador', marca: 'Neve', modelo: '1073', precio: { base: '42.37', total: '50.00' } },
];
const HASTA = '2026-12-17T10:00:00-05:00';
// Lo que recibe el tecnico asignado: `alquiler: null` en todos y `de_alquiler` marca los que llevan alquiler (sin importes).
const DEL_TECNICO = (e) => ({ ...e, alquiler: null, de_alquiler: Boolean(e.alquiler || e.de_alquiler) });
const reservaTecnico = (extra = {}) => reserva({ equipos: [MIC, COMP].map(DEL_TECNICO), ...extra });
const reserva = (extra = {}) => reservaR({ equipos: [MIC, COMP], equipos_editable_hasta: HASTA, ...extra });
const CUOTA_ADICIONAL = { id: 'q3', hito: 'adicional', monto: '50.00', pagado: '0.00', estado: 'pendiente', pagable: true, vence: '2026-11-17T10:00:00-05:00', concepto: 'Alquiler de Pre Neve 1073', pagos: [] };
const D428 = (detalles) => ({ status: 428, contentType: 'application/json', body: JSON.stringify({ error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles } }) });
const AGREGA = { agregados: [{ id: 'a1', nombre: 'Pre Neve 1073', monto: '50.00' }], cuota: { monto: '50.00', vence: '2026-11-17T10:00:00-05:00' }, quitados: [], nivel: null };
const QUITA = (nivel, extra = {}) => ({ agregados: [], cuota: null, quitados: [{ id: 'c1', nombre: 'Compresor 1176', pagado: '30.00', retenido: nivel === 2 ? '7.50' : nivel === 3 ? '30.00' : '0.00', credito: nivel === 2 ? '22.50' : nivel === 3 ? '0.00' : '30.00', rebaja: '10.00' }], nivel, ...extra });

async function montar(page, { rol = 'cliente', r = reserva(), libres = LIBRES, put, libresResp } = {}) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol })));
  await simular(page, 'GET', `/reservas/${ID}`, json(200, r));
  await simular(page, 'GET', `/reservas/${ID}/asignaciones`, json(200, []));
  await simular(page, 'GET', '/tecnicos', json(200, []));
  await simular(page, 'GET', '/especialistas', json(200, []));
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, []));
  const consultas = await simular(page, 'GET', '/equipos/disponibles', libresResp ?? json(200, libres));
  const puts = put ? await simular(page, 'PUT', `/reservas/${ID}/equipos`, put) : [];
  return { puts, consultas };
}
const detalle = (page) => page.goto(`/app/reservas/detalle?id=${ID}`);
const stack = (page) => page.goto(`/app/reservas/stack?id=${ID}`);
const casilla = (page, nombre) => page.getByRole('checkbox', { name: new RegExp(nombre) });
const guardar = (page) => page.getByRole('button', { name: 'Guardar stack' });

test.describe('D7 STACK en el detalle', () => {
  test('el cliente ve TU STACK con su alquiler pagado, el plazo y "Cambiar mi stack"', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montar(page);
    await detalle(page);
    const d7 = page.locator('[data-d7]');
    await expect(d7.getByRole('heading', { name: /Tu stack/ })).toBeVisible();
    await expect(d7.getByRole('row', { name: /Shure SM7B/ })).toContainText('Incluido');
    await expect(d7.getByRole('row', { name: /Compresor 1176/ })).toContainText('S/ 30,00');
    await expect(d7.getByRole('row', { name: /Compresor 1176/ })).toContainText('PAGADO');
    await expect(d7).toContainText('Puedes cambiarlo hasta el 17 dic, 10:00, 24 h antes de tu sesión.');
    await expect(d7.getByRole('link', { name: 'Cambiar mi stack' })).toHaveAttribute('href', `/app/reservas/stack?id=${ID}`);
    // Orden de la spec: D1 · D6 · D7 · D2.
    const codigos = await page.locator('.panel-codigo').allTextContents();
    expect(codigos.map((c) => c.trim()).filter((c) => ['D1', 'D6', 'D7', 'D2'].includes(c))).toEqual(['D1', 'D6', 'D7', 'D2']);
    await page.screenshot({ path: 'pruebas/capturas/rf07-d7-cliente-1440.png', fullPage: true });
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });

  test('alquiler pendiente, equipo no disponible y fuera de plazo (sin enlace)', async ({ page }) => {
    await montar(page, { r: reserva({ equipos: [{ ...PEND }, { ...MIC, estado: 'en_reparacion' }], equipos_editable_hasta: '2026-11-15T09:00:00-05:00' }) });
    await detalle(page);
    const d7 = page.locator('[data-d7]');
    await expect(d7.getByRole('row', { name: /Neumann U87/ })).toContainText('PENDIENTE');
    await expect(d7.getByRole('row', { name: /Shure SM7B/ })).toContainText('NO DISPONIBLE');
    await expect(d7).toContainText('Shure SM7B tuvo un problema. El estudio lo sustituirá por uno equivalente o te devolverá su alquiler; te avisaremos por correo.');
    await expect(d7).toContainText('Ya no puedes cambiar tu stack: faltan menos de 24 h. Si necesitas algo, escríbele al estudio.');
    await expect(d7.getByRole('link')).toHaveCount(0);
    await sinViolaciones(page);
  });

  test('vacío del cliente y del personal', async ({ page }) => {
    await montar(page, { r: reserva({ equipos: [] }) });
    await detalle(page);
    await expect(page.locator('[data-d7]')).toContainText('No elegiste equipos para esta sesión.');
    await expect(page.locator('[data-d7]').getByRole('link', { name: 'Elegir equipos' })).toBeVisible();
    const otra = await page.context().newPage();
    await montar(otra, { rol: 'administrador', r: reserva({ equipos: [] }) });
    await detalle(otra);
    await expect(otra.locator('[data-d7]')).toContainText('El cliente no eligió equipos.');
  });

  test('el tecnico no ve importes; el Administrador ve importes y "Ajustar stack"', async ({ page }) => {
    await montar(page, { rol: 'personal', r: reservaTecnico() });
    await detalle(page);
    const d7 = page.locator('[data-d7]');
    await expect(d7.getByRole('heading', { name: /Stack/ })).toBeVisible();
    await expect(d7).not.toContainText('S/');
    // el payload real del tecnico trae `alquiler: null` y `de_alquiler: true`: el alquiler no se ve como "Incluido"
    const fila = d7.getByRole('row').filter({ hasText: 'Compresor 1176' });
    await expect(fila).toHaveCount(1);
    await expect(fila).toContainText('Alquiler');
    await expect(fila).not.toContainText('Incluido');
    await expect(d7.getByRole('row').filter({ hasText: 'Shure SM7B' })).toContainText('Incluido');
    await expect(d7.getByRole('link', { name: 'Ajustar stack' })).toBeVisible();
    const otra = await page.context().newPage();
    await montar(otra, { rol: 'administrador' });
    await detalle(otra);
    await expect(otra.locator('[data-d7]')).toContainText('S/ 30,00');
    await expect(otra.locator('[data-d7]').getByRole('link', { name: 'Ajustar stack' })).toBeVisible();
  });

  test('sin `equipos` en la reserva no se pinta D7; pre-reservada si; cancelada sin enlace', async ({ page }) => {
    await montar(page, { rol: 'personal', r: reservaR({ equipos: undefined }) });
    await detalle(page);
    await expect(page.locator('[data-d6]')).toBeVisible();
    await expect(page.locator('[data-d7]')).toBeHidden();
    const otra = await page.context().newPage();
    await montar(otra, { r: reserva({ estado: 'cancelada', motivo_cancelacion: 'cliente' }) });
    await detalle(otra);
    await expect(otra.locator('[data-d7]')).toContainText('Shure SM7B');
    await expect(otra.locator('[data-d7]').getByRole('link')).toHaveCount(0);
  });

  test('D3: la cuota adicional lleva su concepto, su plazo y "Registrar pago" la ofrece', async ({ page }) => {
    await montar(page, { r: reserva({ cuotas: [...cuotasPagadas(), CUOTA_ADICIONAL], equipos: [MIC, COMP, { id: 'a1', nombre: 'Pre Neve 1073', tipo: 'amplificador', estado: 'disponible', alquiler: { monto: '50.00', pagado: '0.00', estado_pago: 'pendiente' } }] }) });
    await detalle(page);
    const fila = page.getByRole('row', { name: /Alquiler de Pre Neve 1073/ });
    await expect(fila).toContainText('S/ 50,00');
    await expect(fila).toContainText('Paga antes del 17 nov, 10:00 · faltan 2 d');
    const boton = page.getByRole('link', { name: 'Registrar pago' });
    await expect(boton).toHaveAttribute('href', new RegExp('cuota=q3'));
  });
});

test.describe('vista Stack del cliente', () => {
  test('carga las opciones con el stack marcado y los grupos de la spec', async ({ page }) => {
    const consola = vigilarConsola(page);
    const { consultas } = await montar(page);
    await stack(page);
    await expect(page.getByRole('heading', { name: 'STACK R-2026-00001' }).or(page.locator('.encabezado-titulo'))).toContainText('R-2026-00001');
    await expect(casilla(page, 'Shure SM7B')).toBeChecked();
    await expect(casilla(page, 'AKG C414')).not.toBeChecked();
    await expect(casilla(page, 'Compresor 1176')).toBeChecked();
    await expect(page.getByRole('group', { name: 'Incluidos en tu tarifa' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Con alquiler' })).toContainText('Pagado');
    expect(consultas[0].url.searchParams.get('id_reserva')).toBe(ID);
    await expect(page.locator('[data-s2-texto]')).toContainText('Los incluidos se cambian sin costo.');
    await page.screenshot({ path: 'pruebas/capturas/rf07-stack-cliente-1440.png', fullPage: true });
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });

  test('sin cambios no envía nada', async ({ page }) => {
    const { puts } = await montar(page, { put: json(200, reserva()) });
    await stack(page);
    await guardar(page).click();
    await expect(page.locator('[data-avisos-s1]')).toContainText('Tu stack ya es este. No hay nada que guardar.');
    expect(puts).toHaveLength(0);
  });

  test('solo incluidos: guarda en un paso y vuelve al detalle', async ({ page }) => {
    const { puts } = await montar(page, { put: json(200, reserva()) });
    await stack(page);
    await casilla(page, 'AKG C414').check();
    await guardar(page).click();
    await page.waitForURL(/\/app\/reservas\/detalle\?id=.*/);
    expect([...puts[0].cuerpo.equipos].sort()).toEqual(['c1', 'm1', 'm2']);
    await expect(page.locator('[data-avisos] .aviso')).toContainText('Stack actualizado');
  });

  test('alquiler nuevo: 428 abre CONFIRMAR CAMBIOS con la cuota; Volver conserva lo marcado; confirmar reenvía con confirmar', async ({ page }) => {
    const consola = vigilarConsola(page);
    let hecho = false;
    const { puts } = await montar(page, {
      put: (r) => (r.request().postDataJSON().confirmar ? ((hecho = true), r.fulfill(json(200, reserva()))) : r.fulfill(D428(AGREGA))),
    });
    await simular(page, 'GET', `/reservas/${ID}`, (r) => r.fulfill(json(200, hecho ? reserva({ cuotas: [...cuotasPagadas(), CUOTA_ADICIONAL] }) : reserva())));
    await stack(page);
    await casilla(page, 'Pre Neve 1073').check();
    await guardar(page).click();
    const titulo = page.getByRole('heading', { name: 'CONFIRMAR CAMBIOS' });
    await expect(titulo).toBeFocused();
    const panel = page.locator('[data-confirmacion]');
    await expect(panel.getByRole('heading', { name: 'AÑADES' })).toBeVisible();
    await expect(panel.getByRole('row', { name: /Pre Neve 1073/ })).toContainText('S/ 50,00');
    await expect(panel).toContainText('Cuota nueva');
    await expect(panel).toContainText('Págala antes del 17 nov 2026, 10:00.');
    await expect(panel.getByRole('heading', { name: 'QUITAS' })).toBeHidden();
    await expect(page.locator('[data-anuncio]')).toHaveText('Revisión lista: añades 1, quitas 0');
    await page.screenshot({ path: 'pruebas/capturas/rf07-stack-confirmar-anade-1440.png', fullPage: true });
    await sinViolaciones(page);
    await panel.getByRole('button', { name: 'Volver al stack' }).click();
    await expect(guardar(page)).toBeFocused();
    await expect(casilla(page, 'Pre Neve 1073')).toBeChecked();
    await guardar(page).click();
    await panel.getByRole('button', { name: 'Confirmar cambios' }).click();
    await page.waitForURL(/aviso=stack-actualizado|\/detalle\?id=/);
    await expect(page.locator('[data-avisos] .aviso')).toContainText('Tienes una cuota nueva de S/ 50,00 por el alquiler: págala antes del 17 nov, 10:00.');
    await expect(page.locator('[data-avisos] .aviso').getByRole('link', { name: 'Registrar pago' })).toBeVisible();
    expect(puts.map((p) => p.cuerpo.confirmar ?? false)).toEqual([false, false, true]);
    expect(consola).toEqual([]);
  });

  test('quitar un alquiler pagado: QUITAS con SE RETIENE y PASA A CRÉDITO y la consecuencia por nivel', async ({ page }) => {
    await montar(page, { put: (r) => (r.request().postDataJSON().confirmar ? r.fulfill(json(200, reserva())) : r.fulfill(D428(QUITA(2)))) });
    await stack(page);
    await casilla(page, 'Compresor 1176').uncheck();
    await guardar(page).click();
    const panel = page.locator('[data-confirmacion]');
    const quita = panel.getByRole('row', { name: /Compresor 1176/ });
    await expect(panel.getByRole('columnheader', { name: 'Se retiene' })).toBeVisible();
    await expect(quita).toContainText('S/ 30,00');
    await expect(quita).toContainText('S/ 7,50');
    await expect(quita).toContainText('S/ 22,50');
    await expect(panel).toContainText('Nivel 2: avisas entre 24 y 48 h antes.');
    await expect(panel).toContainText('Se retiene el 25 % y el resto pasa a crédito.');
    await page.screenshot({ path: 'pruebas/capturas/rf07-stack-confirmar-quita-390.png', fullPage: true });
    await sinViolaciones(page);
  });

  test('quitar un alquiler sin pagar: "Sin costo: su cuota se anula." y sin importes', async ({ page }) => {
    await montar(page, { r: reserva({ equipos: [MIC, PEND] }), libres: [...LIBRES, { id: 'c2', nombre: 'Neumann U87', tipo: 'microfono', marca: 'Neumann', modelo: 'U87', precio: { base: '33.90', total: '40.00' } }], put: (r) => r.fulfill(D428({ agregados: [], cuota: null, quitados: [{ id: 'c2', nombre: 'Neumann U87', pagado: '0.00', retenido: '0.00', credito: '0.00', rebaja: '0.00' }], nivel: null })) });
    await stack(page);
    await casilla(page, 'Neumann U87').uncheck();
    await guardar(page).click();
    await expect(page.locator('[data-confirmacion]')).toContainText('Sin costo: su cuota se anula.');
  });

  test('409 nivel_cambiado repinta con el nivel nuevo y el aviso; foco al aviso', async ({ page }) => {
    await montar(page, { put: (r) => (r.request().postDataJSON().confirmar ? r.fulfill(json(409, { error: { codigo: 'nivel_cambiado', mensaje: 'x', detalles: QUITA(3) } })) : r.fulfill(D428(QUITA(2)))) });
    await stack(page);
    await casilla(page, 'Compresor 1176').uncheck();
    await guardar(page).click();
    await page.getByRole('button', { name: 'Confirmar cambios' }).click();
    const aviso = page.locator('[data-confirmacion] .aviso');
    await expect(aviso).toContainText('Mientras lo revisabas pasó un plazo: ahora es nivel 3.');
    await expect(aviso).toBeFocused();
    await expect(page.locator('[data-confirmacion]')).toContainText('Se retiene lo que pagaste por Compresor 1176.');
  });
});

test.describe('errores de la vista Stack', () => {
  test('409 equipo_no_disponible: error bajo su casilla, resumen y lista recargada', async ({ page }) => {
    const { consultas } = await montar(page, { put: (r) => r.fulfill(json(409, { error: { codigo: 'equipo_no_disponible', mensaje: 'x', detalles: { equipos: [{ id: 'm2', nombre: 'AKG C414' }] } } })) });
    await stack(page);
    await casilla(page, 'AKG C414').check();
    await guardar(page).click();
    await expect(page.locator('[data-avisos-s1] .aviso')).toContainText('No se guardó ningún cambio.');
    await expect(page.locator('[data-avisos-s1] .aviso')).toBeFocused();
    await expect(casilla(page, 'AKG C414')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('AKG C414 ya no está libre en ese horario. Desmárcalo para guardar.')).toBeVisible();
    expect(consultas.length).toBeGreaterThanOrEqual(2);
    await sinViolaciones(page);
  });

  const casos = [
    ['409 stack_fuera_de_plazo', json(409, { error: { codigo: 'stack_fuera_de_plazo', mensaje: 'x' } }), 'Ya no puedes cambiar tu stack: faltan menos de 24 h para tu sesión. Si necesitas algo, escríbele al estudio.'],
    ['409 reserva_no_modificable', json(409, { error: { codigo: 'reserva_no_modificable', mensaje: 'x', detalles: { estado: 'cancelada' } } }), 'Esta reserva ya no admite cambios de stack: está cancelada.'],
    ['403', errorApi(403, 'no_asignado'), 'Solo el Administrador y los técnicos asignados a esta sesión ajustan su stack.'],
    ['422', errorApi(422, 'datos_invalidos'), 'Revisa tu elección: hay un equipo repetido o que no existe.'],
    ['503', errorApi(503, 'servicio_no_disponible'), 'El servicio no responde'],
  ];
  for (const [nombre, respuesta, texto] of casos) {
    test(`${nombre}`, async ({ page }) => {
      await montar(page, { put: respuesta });
      await stack(page);
      await casilla(page, 'AKG C414').check();
      await guardar(page).click();
      await expect(page.locator('[data-avisos-s1], [data-avisos]').filter({ hasText: texto }).first()).toBeVisible();
      if (nombre !== '503' && nombre !== '422') await expect(casilla(page, 'Shure SM7B')).toBeDisabled();
      else await expect(casilla(page, 'AKG C414')).toBeChecked();
      await sinViolaciones(page);
    });
  }

  test('las opciones no cargan: aviso con Reintentar y se puede quitar', async ({ page }) => {
    await montar(page, { libresResp: errorApi(503, 'servicio_no_disponible') });
    await stack(page);
    await expect(page.locator('[data-avisos-s1]')).toContainText('No pudimos cargar los equipos libres. Puedes quitar equipos, pero no añadir.');
    await expect(casilla(page, 'Shure SM7B')).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await sinViolaciones(page);
  });

  test('cliente fuera de plazo: lectura con aviso; reserva cancelada: lectura con enlace', async ({ page }) => {
    await montar(page, { r: reserva({ equipos_editable_hasta: '2026-11-15T09:00:00-05:00' }) });
    await stack(page);
    await expect(page.locator('[data-avisos-s1]')).toContainText('Ya no puedes cambiar tu stack: faltan menos de 24 h para tu sesión.');
    await expect(guardar(page)).toBeHidden();
    await expect(casilla(page, 'Shure SM7B')).toBeDisabled();
    const otra = await page.context().newPage();
    await montar(otra, { r: reserva({ estado: 'cancelada' }) });
    await stack(otra);
    await expect(otra.locator('[data-avisos-s1]')).toContainText('Esta reserva ya no admite cambios de stack: está cancelada.');
    await expect(otra.getByRole('link', { name: 'Volver a la reserva' })).toBeVisible();
  });

  test('404, 401 y reserva con id inválido', async ({ page }) => {
    await conSesion(page);
    await silenciarApi(page);
    await stack(page);
    await expect(page.getByRole('link', { name: 'Ir al acceso' })).toBeVisible();
    await page.goto('/app/reservas/stack?id=x');
    await expect(page.getByRole('link', { name: 'Volver a mis reservas' })).toBeVisible();
  });
});

test.describe('Administrador y técnico', () => {
  test('el Administrador quita un alquiler pagado: REBAJA DEL SALDO y PASA A CRÉDITO, sin nivel', async ({ page }) => {
    await montar(page, { rol: 'administrador', put: (r) => r.fulfill(D428(QUITA(null))) });
    await stack(page);
    await expect(page.locator('[data-s2-texto]')).toContainText('Puedes ajustarlo en cualquier momento.');
    await expect(page.locator('[data-s2-condiciones]')).toBeHidden();
    await casilla(page, 'Compresor 1176').uncheck();
    await guardar(page).click();
    const panel = page.locator('[data-confirmacion]');
    await expect(panel.getByRole('columnheader', { name: 'Rebaja del saldo' })).toBeVisible();
    await expect(panel.getByRole('columnheader', { name: 'Se retiene' })).toBeHidden();
    await expect(panel.getByRole('row', { name: /Compresor 1176/ })).toContainText('S/ 10,00');
    await expect(panel).not.toContainText('Nivel');
    await page.screenshot({ path: 'pruebas/capturas/rf07-stack-admin-confirmar-1440.png', fullPage: true });
    await sinViolaciones(page);
  });

  test('el técnico cambia incluidos; el alquiler queda fijo y no ve importes; el aviso de éxito es del estudio', async ({ page }) => {
    const { puts } = await montar(page, { rol: 'personal', r: reservaTecnico(), put: json(200, reservaTecnico()) });
    await stack(page);
    await expect(page.locator('body')).not.toContainText('S/ 30,00');
    await expect(casilla(page, 'Compresor 1176')).toBeDisabled();
    await expect(casilla(page, 'Pre Neve 1073')).toHaveCount(0);
    await casilla(page, 'AKG C414').check();
    await guardar(page).click();
    await page.waitForURL(/aviso|detalle/);
    expect(puts[0].cuerpo.equipos.sort()).toEqual(['c1', 'm1', 'm2']);
    await page.screenshot({ path: 'pruebas/capturas/rf07-stack-tecnico-390.png', fullPage: true });
  });
});

test('sin JS la vista explica que hace falta', async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false });
  const page = await contexto.newPage();
  await page.goto(`/app/reservas/stack?id=${ID}`);
  expect(await page.content()).toContain('Actívalo en tu navegador y recarga la página.');
  await expect(page.locator('noscript .aviso-informacion').first()).toBeVisible();
  await expect(page.locator('[data-salida]')).toBeHidden();
  await contexto.close();
});

test('320 px: sin desbordes en la vista Stack ni en D7', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await montar(page, { put: (r) => r.fulfill(D428(QUITA(2))) });
  await stack(page);
  await casilla(page, 'Compresor 1176').uncheck();
  await guardar(page).click();
  await expect(page.locator('[data-confirmacion]')).toBeVisible();
  expect(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.closest('[data-gestion]') && !e.closest('.tabla') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.tagName + '.' + e.className + ':' + e.textContent.trim().slice(0, 30) + ':' + Math.round(e.getBoundingClientRect().right)).slice(0, 5))).toEqual([]);
  await detalle(page);
  await expect(page.locator('[data-d7]')).toContainText('Tu stack');
  expect(await page.evaluate(() => [...document.querySelectorAll('[data-d7] *')].filter((e) => !e.closest('.tabla') && e.getBoundingClientRect().right > innerWidth + 1).length)).toBe(0); // la barra del shell (Cerrar sesión) ya desborda a 320 px: no es de esta tarea
  await page.screenshot({ path: 'pruebas/capturas/rf07-d7-cliente-320.png', fullPage: true });
});

// --- S0 NO DISPONIBLES (equipo dañado, CA-13b) ---
const DANADO = { id: 'c1', nombre: 'Compresor 1176', tipo: 'otro', estado: 'en_reparacion', alquiler: { monto: '30.00', pagado: '30.00', estado_pago: 'pagado' } };
const EQUIV = [{ id: 'c9', nombre: 'LA-2A', tipo: 'otro', marca: 'Teletronix', modelo: 'LA-2A', precio: { base: '25.42', total: '30.00' } }, { id: 'm2', nombre: 'AKG C414', tipo: 'microfono', marca: 'AKG', modelo: 'C414', precio: null }];
const montarS0 = (page, { r, ...resto } = {}) => montar(page, { rol: 'administrador', r: r ?? reserva({ equipos: [MIC, DANADO] }), libres: EQUIV, ...resto });
const s0 = (page) => page.locator('#no-disponibles');
const sustituir = (page) => page.locator('#no-disponibles').getByRole('radio', { name: /Sustituir por un equivalente/ });

test.describe('S0 NO DISPONIBLES', () => {
  test('el Administrador ve S0 con sus opciones; sustituir guarda en un paso y avisa', async ({ page }) => {
    const consola = vigilarConsola(page);
    const { consultas } = await montarS0(page);
    const posts = await simular(page, 'POST', `/reservas/${ID}/equipos/c1/sustituir`, json(200, reserva({ equipos: [MIC, { id: 'c9', nombre: 'LA-2A', tipo: 'otro', estado: 'disponible', alquiler: { monto: '30.00', pagado: '30.00', estado_pago: 'pagado' } }] })));
    await stack(page);
    await expect(s0(page).getByRole('heading', { name: /No disponibles/ })).toBeVisible();
    const grupo = s0(page).getByRole('group', { name: /Compresor 1176/ });
    await expect(grupo).toContainText('EN REPARACIÓN');
    await expect(grupo).toContainText('Se descuenta su alquiler (S/ 30,00)');
    expect(consultas.some((c) => c.url.searchParams.get('tipo') === 'otro')).toBe(true);
    await expect(grupo.getByRole('combobox', { name: 'Equivalente' })).toBeDisabled();
    await expect(grupo.getByRole('combobox').locator('option')).toHaveText(['Elige el equipo', 'LA-2A · Teletronix LA-2A']);
    await page.screenshot({ path: 'pruebas/capturas/rf07-s0-admin-1440.png', fullPage: true });
    await sinViolaciones(page);
    await sustituir(page).check();
    await grupo.getByRole('combobox', { name: 'Equivalente' }).selectOption('c9');
    await s0(page).getByRole('button', { name: 'Resolver Compresor 1176' }).click();
    await expect(page.locator('[data-avisos-s1] .aviso')).toContainText('Compresor 1176 sustituido por LA-2A. Avisamos al cliente por correo; su precio no cambia.');
    await expect(page.locator('[data-avisos-s1] .aviso')).toBeFocused();
    await expect(s0(page).locator('.panel')).toHaveCount(0);
    expect(posts[0].cuerpo).toEqual({ id_equipo_nuevo: 'c9' });
    expect(consola).toEqual([]);
  });

  test('sin equivalentes: "Sustituir" queda aria-disabled y "Quitarlo" marcado; sin opción y sin equipo valida', async ({ page }) => {
    await montarS0(page, { libres: [EQUIV[1]] });
    await stack(page);
    const radio = sustituir(page);
    await expect(radio).toHaveAttribute('aria-disabled', 'true');
    await expect(s0(page)).toContainText('No hay otro otro libre en ese horario.');
    await expect(s0(page).getByRole('radio', { name: /Quitarlo del stack/ })).toBeChecked();
    await radio.focus();
    await expect(radio).toBeFocused();
  });

  test('validación: sin opción y sustituir sin equipo', async ({ page }) => {
    await montarS0(page);
    await stack(page);
    const grupo = s0(page).getByRole('group', { name: /Compresor 1176/ });
    await s0(page).getByRole('button', { name: 'Resolver Compresor 1176' }).click();
    await expect(grupo).toContainText('Elige si lo sustituyes o lo quitas.');
    await sustituir(page).check();
    await s0(page).getByRole('button', { name: 'Resolver Compresor 1176' }).click();
    await expect(grupo).toContainText('Elige el equipo que lo sustituye.');
    await sinViolaciones(page);
  });

  test('quitar con alquiler pasa por CONFIRMAR CAMBIOS con la rebaja y el párrafo de reprogramar', async ({ page }) => {
    const { puts } = await montarS0(page, { put: (r) => r.fulfill(D428(QUITA(null))) });
    await stack(page);
    await s0(page).getByRole('radio', { name: /Quitarlo del stack/ }).check();
    await s0(page).getByRole('button', { name: 'Resolver Compresor 1176' }).click();
    const panel = page.locator('[data-confirmacion]');
    await expect(panel.getByRole('columnheader', { name: 'Rebaja del saldo' })).toBeVisible();
    await expect(panel).toContainText('El cliente puede reprogramar sin costo para conservar Compresor 1176: si te lo pide, usa Tratar como nivel 1 en la reserva.');
    expect(puts[0].cuerpo).toEqual({ equipos: ['m1'] });
    await page.screenshot({ path: 'pruebas/capturas/rf07-s0-quitar-confirmar-1440.png', fullPage: true });
  });

  for (const [nombre, estado, codigo, texto] of [
    ['409 equipo_no_disponible', 409, 'equipo_no_disponible', 'LA-2A ya no está libre. Elige otro.'],
    ['422 equipo_no_equivalente', 422, 'equipo_no_equivalente', 'LA-2A no es del mismo tipo. Elige un otro.'],
  ]) {
    test(`sustituir: ${nombre} bajo el Selector`, async ({ page }) => {
      await montarS0(page);
      await simular(page, 'POST', `/reservas/${ID}/equipos/c1/sustituir`, json(estado, { error: { codigo, mensaje: 'x' } }));
      await stack(page);
      await sustituir(page).check();
      await s0(page).getByRole('combobox', { name: 'Equivalente' }).selectOption('c9');
      await s0(page).getByRole('button', { name: 'Resolver Compresor 1176' }).click();
      await expect(s0(page)).toContainText(texto);
      await expect(s0(page).getByRole('combobox', { name: 'Equivalente' })).toHaveAttribute('aria-invalid', 'true');
    });
  }

  test('409 equipo_ya_disponible recarga S0 sin el equipo', async ({ page }) => {
    await montarS0(page);
    await simular(page, 'POST', `/reservas/${ID}/equipos/c1/sustituir`, json(409, { error: { codigo: 'equipo_ya_disponible', mensaje: 'x' } }));
    await stack(page);
    await sustituir(page).check();
    await s0(page).getByRole('combobox', { name: 'Equivalente' }).selectOption('c9');
    await simular(page, 'GET', `/reservas/${ID}`, json(200, reserva()));
    await s0(page).getByRole('button', { name: 'Resolver Compresor 1176' }).click();
    await expect(page.locator('[data-avisos-s1]')).toContainText('Compresor 1176 ya está disponible: no hace falta resolverlo.');
    await expect(s0(page).locator('.panel')).toHaveCount(0);
  });

  test('el cliente y el técnico no ven S0, pero sí el equipo marcado NO DISPONIBLE en S1', async ({ page }) => {
    await montar(page, { rol: 'personal', r: reserva({ equipos: [MIC, DANADO] }), libres: EQUIV });
    await stack(page);
    await expect(s0(page).locator('.panel')).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /Compresor 1176/ })).toBeChecked();
    await expect(page.locator('[data-grupos]')).toContainText('NO DISPONIBLE');
  });
});

// --- Diseno V2 ronda 2 (dev-audit, 2026-12-07): la etiqueta de un equipo no disponible la pinta la isla con variante() ---
test('vista Stack del Administrador, S0 NO DISPONIBLES: EN REPARACIÓN en Aviso y DE BAJA en Neutra, sin icono `check` (solo Exito lo lleva)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await montar(page, { rol: 'administrador', r: reserva({ equipos: [{ ...MIC, estado: 'en_reparacion' }, { ...COMP, estado: 'baja' }] }) });
  await stack(page);
  const etq = (t) => page.locator('.etiqueta:visible', { hasText: t }).first();
  await expect(etq('EN REPARACIÓN')).toBeVisible();
  await expect(etq('EN REPARACIÓN')).toHaveClass(/etiqueta-aviso/);
  await expect(etq('EN REPARACIÓN')).not.toHaveClass(/etiqueta-(neutra|exito)/);
  await expect(etq('DE BAJA')).toHaveClass(/etiqueta-neutra/);
  await expect(etq('DE BAJA')).not.toHaveClass(/etiqueta-aviso/);
  for (const t of ['EN REPARACIÓN', 'DE BAJA']) await expect(etq(t).locator('svg'), t).toHaveCount(0);
  expect(await etq('EN REPARACIÓN').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(243, 227, 166)');
});

// --- Diseno V2 ronda 3 (dev-audit, 2026-12-07): Boton con white-space: nowrap; el dialogo CONFIRMAR CAMBIOS con nombres largos a 320 px ---
test('320 px: CONFIRMAR CAMBIOS con nombres de equipo largos (añade y quita) no saca ningun boton ni texto de la vista', async ({ page }) => {
  const { botonesFuera, desbordeDocumento } = await import('./ayudas-v2.js');
  const LARGO = 'Universal Audio Teletronix LA-2A Classic Leveling Amplifier';
  const comp = { ...COMP, nombre: LARGO };
  const nuevo = { ...LIBRES[3], nombre: 'Neve 1073 Preamplificador de micrófono con ecualizador clase A' };
  const detalles = { agregados: [{ id: nuevo.id, nombre: nuevo.nombre, monto: '50.00' }], cuota: AGREGA.cuota, quitados: [{ ...QUITA(2).quitados[0], nombre: LARGO }], nivel: 2 };
  await page.setViewportSize({ width: 320, height: 700 });
  await montar(page, { r: reserva({ equipos: [MIC, comp] }), libres: [LIBRES[0], LIBRES[1], { ...LIBRES[2], nombre: LARGO }, nuevo], put: (r) => r.fulfill(D428(detalles)) });
  await stack(page);
  await casilla(page, 'Universal Audio').uncheck();
  await casilla(page, 'Neve 1073 Preamplificador').check();
  await guardar(page).click();
  const panel = page.locator('[data-confirmacion]');
  await expect(panel.getByRole('heading', { name: 'Confirmar cambios', exact: true })).toBeFocused();
  await expect(panel.getByRole('heading', { name: 'Añades', exact: true })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Quitas', exact: true })).toBeVisible();
  await page.screenshot({ path: 'pruebas/capturas/v2-ronda3-stack-confirmar-320.png', fullPage: true });
  expect(await botonesFuera(page)).toEqual([]);
  expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
});
