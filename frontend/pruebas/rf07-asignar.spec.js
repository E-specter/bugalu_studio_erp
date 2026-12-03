// RF-07 etapa A (CA-03, CA-04, CA-06, CA-13): D6 TÉCNICOS en el detalle de una reserva. La API se simula con page.route.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { ID, AHORA, reserva } from './ayudas-rf18.js';

const P1 = '11111111-aaaa-4aaa-8aaa-111111111111';
const P2 = '22222222-aaaa-4aaa-8aaa-222222222222';
const P3 = '33333333-aaaa-4aaa-8aaa-333333333333';
const COBRADOS = [{ id: 'e1', nombre: 'Ingeniería de grabación' }, { id: 'e2', nombre: 'Producción' }];
const F = (id, nombre) => ({ id, nombre });
const TECNICOS = [
  { id: P1, nombre: 'Luis Mora', rol: 'personal', libre: true, funciones: [F('e1', 'Ingeniería de grabación'), F('e3', 'Asistente de cabina')] },
  { id: P2, nombre: 'Eva Soto', rol: 'personal', libre: false, funciones: [F('e1', 'Ingeniería de grabación'), F('e2', 'Producción')] },
  { id: P3, nombre: 'Ana Pérez', rol: 'administrador', libre: true, funciones: [F('e2', 'Producción'), F('e3', 'Asistente de cabina')] },
];
const FUNCIONES = [
  { id: 'e1', nombre: 'Ingeniería de grabación', cobrable: true, activo: true },
  { id: 'e2', nombre: 'Producción', cobrable: true, activo: true },
  { id: 'e3', nombre: 'Asistente de cabina', cobrable: false, activo: true },
];
const asig = (id, persona, nombre, funcion, nombreFuncion) => ({ id, id_reserva: ID, persona: { id: persona, nombre }, funcion: F(funcion, nombreFuncion) });
const A1 = asig('a1', P1, 'Luis Mora', 'e1', 'Ingeniería de grabación');
const A3 = asig('a3', P3, 'Ana Pérez', 'e3', 'Asistente de cabina');
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const aviso = (page) => page.locator('[data-d6-avisos] .aviso');
const d6 = (page) => page.locator('[data-d6]');
const fila = (page, nombre) => page.getByRole('group', { name: new RegExp(nombre) });
const guardar = (page) => page.getByRole('button', { name: 'Guardar técnicos' });

async function montar(page, { rol = 'administrador', r = {}, asignaciones = [A1, A3], tecnicos = json(200, TECNICOS), asignacionesRespuesta } = {}) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol })));
  const v = {};
  v.reserva = await simular(page, 'GET', `/reservas/${ID}`, json(200, reserva({ especialistas: COBRADOS, ...r })));
  v.asignaciones = await simular(page, 'GET', `/reservas/${ID}/asignaciones`, asignacionesRespuesta ?? json(200, asignaciones));
  v.tecnicos = await simular(page, 'GET', '/tecnicos', tecnicos);
  v.funciones = await simular(page, 'GET', '/especialistas', json(200, FUNCIONES));
  v.pendientes = await simular(page, 'GET', '/asignaciones/pendientes', json(200, []));
  return v;
}
const ver = (page, query = '') => page.goto(`/app/reservas/detalle?id=${ID}${query}`);

// --- Administrador: editable ---
for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
  test(`admin confirmada: una fila por cobrado, SIN ASIGNAR, extra con Quitar y disponibilidad a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    const v = await montar(page);
    await ver(page);
    await expect(d6(page).getByRole('heading', { name: /D6 Técnicos/ })).toBeVisible();
    expect(new URL(v.tecnicos[0].url).searchParams.get('inicio')).toBe('2026-12-18T15:00:00-05:00');
    expect(new URL(v.tecnicos[0].url).searchParams.get('fin')).toBe('2026-12-18T17:00:00-05:00');
    expect(v.funciones[0].url.searchParams.get('todas')).toBe('true');
    // Orden del principal: D1 · D6 · D2.
    const titulos = await page.locator('.gestion-principal .panel-titulo').allTextContents();
    expect(titulos.map((x) => x.trim()).filter((x) => /^D\d/.test(x)).slice(0, 4)).toEqual(['D1 Reserva', 'D6 Técnicos', 'D2 Precio', 'D3 Cuotas']);
    await expect(page.getByText('Quién hace cada función en la sesión. Las cobradas son las que pagó el cliente.')).toBeVisible();
    await expect(page.getByText('Faltan técnicos para 1 función cobrada. La sesión aparece como pendiente hasta que las asignes.')).toBeVisible();
    const e1 = fila(page, 'Ingeniería de grabación');
    await expect(e1).toContainText('COBRADO');
    await expect(e1.locator('[data-d6-sin-asignar]')).toBeHidden();
    await expect(e1.getByLabel('Técnico')).toHaveValue(P1);
    const e2 = fila(page, 'Producción');
    await expect(e2.locator('[data-d6-sin-asignar]')).toBeVisible();
    await expect(e2.getByLabel('Técnico')).toHaveValue('');
    // Disponibilidad: libres y ocupados en grupos; sin la ayuda de "te lo diremos al guardar".
    await expect(e2.locator('optgroup')).toHaveCount(2);
    await expect(e2.locator('optgroup[label="Libres en este horario"] option')).toHaveText(['Ana Pérez']);
    await expect(e2.locator('optgroup[label="Ocupados en este horario"] option')).toHaveText(['Eva Soto']);
    await expect(page.getByText('Si alguien ya tiene otra sesión o una asesoría a esa hora, te lo diremos al guardar.')).toBeHidden();
    // Función extra ya asignada: selector de función + técnico y Quitar.
    const extra = fila(page, 'Función adicional: Asistente de cabina');
    await expect(extra.getByLabel('Función')).toHaveValue('e3');
    await expect(extra.getByLabel('Técnico')).toHaveValue(P3);
    await expect(extra.getByRole('button', { name: 'Quitar Asistente de cabina' })).toBeVisible();
    await expect(guardar(page)).toBeVisible();
    await expect(page.getByText('Al guardar, avisamos por correo a cada técnico que entra, cambia o sale, con el evento para su calendario.')).toBeVisible();
    // El título del detalle (folio sin partir) ya desborda 1 px a 320 sin esta tarea: se mide D6.
    expect(await page.evaluate(() => [...document.querySelectorAll('[data-d6], [data-d6] *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).length)).toBe(0);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-d6-admin-${t.nombre}.png`, fullPage: true });
  });
}

test('admin: sin datos de disponibilidad el selector va plano y avisa que el choque se dirá al guardar', async ({ page }) => {
  await montar(page, { tecnicos: json(200, TECNICOS.map(({ libre, ...t }) => t)) });
  await ver(page);
  await expect(fila(page, 'Producción').locator('optgroup')).toHaveCount(0);
  await expect(page.getByText('Si alguien ya tiene otra sesión o una asesoría a esa hora, te lo diremos al guardar.')).toBeVisible();
});

test('admin: elige técnico, añade una función y guarda el conjunto completo con PUT', async ({ page }) => {
  const v = await montar(page, { asignaciones: [A1] });
  const nuevas = [A1, asig('a2', P3, 'Ana Pérez', 'e2', 'Producción'), asig('a4', P1, 'Luis Mora', 'e3', 'Asistente de cabina')].map((a, i) => (i === 2 ? asig('a4', P3, 'Ana Pérez', 'e3', 'Asistente de cabina') : a));
  nuevas[1] = asig('a2', P2, 'Eva Soto', 'e2', 'Producción');
  const puts = await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, json(200, nuevas));
  await ver(page);
  await fila(page, 'Producción').getByLabel('Técnico').selectOption(P2);
  await page.getByRole('button', { name: 'Añadir función' }).click();
  const extra = page.locator('[data-d6-fila]:not([data-fija])');
  await expect(extra.getByLabel('Función')).toBeFocused();
  await expect(extra.getByLabel('Técnico')).toBeDisabled();
  await extra.getByLabel('Función').selectOption('e3');
  await expect(extra.getByLabel('Técnico')).toBeEnabled();
  await extra.getByLabel('Técnico').selectOption(P3);
  await guardar(page).click();
  await expect(aviso(page)).toContainText('Técnicos guardados. Avisamos por correo a quienes entran, cambian o salen.');
  expect(puts[0].cuerpo).toEqual({ asignaciones: [{ id_personal: P1, id_especialista: 'e1' }, { id_personal: P2, id_especialista: 'e2' }, { id_personal: P3, id_especialista: 'e3' }] });
  await expect(page.getByText(/Faltan técnicos/)).toBeHidden();
  await expect(fila(page, 'Producción').locator('[data-d6-sin-asignar]')).toBeHidden();
  await expect(guardar(page)).toBeEnabled();
  expect(v.pendientes.length).toBeGreaterThan(0); // el contador de AGENDA se corrige tras guardar
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-d6-guardado-1440.png', fullPage: true });
});

test('admin: sin cambios no envía nada', async ({ page }) => {
  await montar(page);
  const puts = await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, json(200, []));
  await ver(page);
  await guardar(page).click();
  await expect(aviso(page)).toContainText('No hay cambios que guardar.');
  expect(puts).toHaveLength(0);
});

test('admin: "Sin asignar" no se envía y Quitar devuelve el foco con su anuncio', async ({ page }) => {
  await montar(page);
  const puts = await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, json(200, [A1]));
  await ver(page);
  await page.getByRole('button', { name: 'Quitar Asistente de cabina' }).click();
  await expect(page.getByRole('button', { name: 'Añadir función' })).toBeFocused();
  await expect(page.locator('bugalu-reservas [data-anuncio]')).toHaveText('Fila de Asistente de cabina quitada');
  await guardar(page).click();
  await expect(aviso(page)).toContainText('Técnicos guardados');
  expect(puts[0].cuerpo).toEqual({ asignaciones: [{ id_personal: P1, id_especialista: 'e1' }] });
});

test('admin: validación local de persona repetida y filas extra incompletas, con resumen', async ({ page }) => {
  await montar(page);
  const puts = await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, json(200, []));
  await ver(page);
  await fila(page, 'Producción').getByLabel('Técnico').selectOption(P3); // Ana ya va como Asistente de cabina
  await page.getByRole('button', { name: 'Añadir función' }).click();
  await page.getByRole('button', { name: 'Añadir función' }).click();
  const nuevas = page.locator('[data-d6-fila]:not([data-fija])');
  await nuevas.nth(1).getByLabel('Función').selectOption('e2');
  await guardar(page).click();
  await expect(page.getByText('Ana Pérez ya va como Producción. Una persona va con una sola función.')).toBeVisible();
  await expect(page.getByText('Elige la función o quita la fila.')).toBeVisible();
  await expect(page.getByText('Elige quién hace Producción o quita la fila.')).toBeVisible();
  await expect(aviso(page)).toContainText('Revisa 3 campos');
  await expect(aviso(page)).toBeFocused();
  expect(puts).toHaveLength(0);
  await expect(fila(page, 'Función adicional: Asistente de cabina').getByLabel('Técnico')).toHaveAttribute('aria-invalid', 'true');
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-d6-validacion-1440.png', fullPage: true });
});

test('admin: 409 personal_ocupado marca a cada persona con su choque y no guarda', async ({ page }) => {
  await montar(page);
  await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, (r) => r.fulfill(json(409, { error: { codigo: 'personal_ocupado', mensaje: 'x', detalles: { choques: [
    { id_personal: P2, persona: 'Eva Soto', tipo: 'reserva', id_reserva: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', folio: 'R-2026-00009', inicio: '2026-12-18T14:30:00-05:00', fin: '2026-12-18T16:00:00-05:00' },
    { id_personal: P3, persona: 'Ana Pérez', tipo: 'asesoria', id_reserva: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', folio: 'A-2026-00002', inicio: '2026-12-18T16:30:00-05:00', fin: '2026-12-18T17:30:00-05:00' },
  ] } } })));
  await ver(page);
  await fila(page, 'Producción').getByLabel('Técnico').selectOption(P2);
  await guardar(page).click();
  await expect(page.getByText('Eva Soto está ocupado el 18 dic, 14:30–16:00 (otra sesión R-2026-00009). Elige a otra persona.')).toBeVisible();
  await expect(page.getByText('Ana Pérez está ocupado el 18 dic, 16:30–17:30 (una asesoría). Elige a otra persona.')).toBeVisible();
  await expect(aviso(page)).toContainText('No se guardó ningún cambio: 2 personas tienen otra sesión a esa hora.');
  await expect(aviso(page)).toBeFocused();
  await expect(fila(page, 'Producción').getByLabel('Técnico')).toHaveValue(P2); // lo elegido se conserva
  await sinViolaciones(page);
  await page.screenshot({ path: 'pruebas/capturas/rf07-d6-409-ocupado-1440.png', fullPage: true });
});

test('admin: 422 funcion_no_admitida recarga candidatos y explica bajo el selector', async ({ page }) => {
  const v = await montar(page);
  await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, (r) => r.fulfill(json(422, { error: { codigo: 'funcion_no_admitida', mensaje: 'x', detalles: { id_personal: P2, id_especialista: 'e2' } } })));
  await ver(page);
  await fila(page, 'Producción').getByLabel('Técnico').selectOption(P2);
  const antes = v.tecnicos.length;
  await guardar(page).click();
  await expect(page.getByText('Eva Soto ya no tiene la función Producción. Elige a otra persona o dale la función en Técnicos.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a técnicos' })).toHaveAttribute('href', '/app/usuarios/tecnicos');
  expect(v.tecnicos.length).toBe(antes + 1);
  await sinViolaciones(page);
});

test('admin: 409 reserva_no_confirmada pasa D6 a lectura y recarga el detalle', async ({ page }) => {
  await montar(page);
  await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, (r) => r.fulfill(errorApi(409, 'reserva_no_confirmada')));
  await ver(page);
  await fila(page, 'Producción').getByLabel('Técnico').selectOption(P2);
  // El detalle recargado ya viene finalizado.
  await simular(page, 'GET', `/reservas/${ID}`, json(200, reserva({ especialistas: COBRADOS, estado: 'finalizada' })));
  await guardar(page).click();
  await expect(page.locator('[data-avisos] .aviso')).toContainText('Esta reserva ya no está confirmada (está finalizada). Sus técnicos no se pueden cambiar.');
  await expect(page.getByRole('table', { name: 'Técnicos de la reserva' })).toBeVisible();
  await expect(guardar(page)).toHaveCount(0);
  await expect(page.getByText('Solo se cambian técnicos en reservas confirmadas o en curso.')).toBeVisible();
  await sinViolaciones(page);
});

for (const [n, r, texto, extra] of [
  ['422 datos_invalidos', errorApi(422, 'datos_invalidos'), 'Revisa las filas. Falta la función o la persona en alguna.'],
  ['503', errorApi(503, 'servicio_no_disponible'), 'El servicio no responde. Inténtalo de nuevo en unos minutos.'],
  ['no JSON', { status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }, 'Algo salió mal. Inténtalo de nuevo.'],
  ['403', errorApi(403, 'sin_permiso'), 'Solo el Administrador asigna técnicos.', 'lectura'],
  ['401', errorApi(401, 'no_autenticado'), 'Tu sesión no es válida. Inicia sesión para continuar.', 'enlace'],
]) {
  test(`admin: ${n} al guardar muestra su aviso y conserva lo elegido`, async ({ page }) => {
    await montar(page);
    await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, (x) => x.fulfill(r));
    await ver(page);
    await fila(page, 'Producción').getByLabel('Técnico').selectOption(P2);
    await guardar(page).click();
    await expect(aviso(page)).toContainText(texto);
    await expect(aviso(page)).toBeFocused();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    if (extra === 'lectura') await expect(page.getByRole('table', { name: 'Técnicos de la reserva' })).toBeVisible();
    else if (extra === 'enlace') await expect(aviso(page).getByRole('link', { name: 'Ir al acceso interno' })).toHaveAttribute('href', /\/acceso\/interno\?volver=/);
    else {
      await expect(fila(page, 'Producción').getByLabel('Técnico')).toHaveValue(P2);
      await expect(guardar(page)).toBeEnabled();
    }
    await sinViolaciones(page);
  });
}

test('admin: red caída y 404 al guardar', async ({ page }) => {
  await montar(page);
  await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, (r) => r.abort('connectionrefused'));
  await ver(page);
  await fila(page, 'Producción').getByLabel('Técnico').selectOption(P2);
  await guardar(page).click();
  await expect(aviso(page)).toContainText('Sin conexión. Revisa tu red y vuelve a intentarlo.');
  await expect(fila(page, 'Producción').getByLabel('Técnico')).toHaveValue(P2);
  await simular(page, 'PUT', `/reservas/${ID}/asignaciones`, (r) => r.fulfill(errorApi(404, 'no_encontrado')));
  await guardar(page).click();
  await expect(page.locator('[data-salida] .aviso').filter({ hasText: 'No encontramos esta reserva.' })).toHaveCount(1);
});

// --- Otros estados y roles ---
test('admin en curso: editable; finalizada: solo lectura con ayuda; pre-reservada: texto de espera', async ({ page }) => {
  await montar(page, { r: { estado: 'en_curso' } });
  await ver(page);
  await expect(guardar(page)).toBeVisible();
  await montar(page, { r: { estado: 'finalizada' } });
  await ver(page);
  await expect(guardar(page)).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Técnicos de la reserva' }).getByRole('row')).toHaveCount(3);
  await expect(page.getByText('Solo se cambian técnicos en reservas confirmadas o en curso.')).toBeVisible();
  await sinViolaciones(page);
  await montar(page, { r: { estado: 'pre_reservada' } });
  await ver(page);
  await expect(page.getByText('Asignarás técnicos cuando la reserva se confirme.')).toBeVisible();
  await expect(guardar(page)).toHaveCount(0);
  await montar(page, { r: { estado: 'cancelada' } });
  await ver(page);
  await expect(page.getByRole('heading', { name: /D6/ })).toHaveCount(0);
});

test('?accion=asignar lleva el foco al título de D6 si es editable y se ignora si no', async ({ page }) => {
  await montar(page);
  await ver(page, '&accion=asignar');
  await expect(page.getByRole('heading', { name: /D6 Técnicos/ })).toBeFocused();
  await expect(page).not.toHaveURL(/accion/);
  await montar(page, { r: { estado: 'finalizada' } });
  await ver(page, '&accion=asignar');
  await expect(page.getByRole('table', { name: 'Técnicos de la reserva' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /D6 Técnicos/ })).not.toBeFocused();
});

for (const t of tamanos) {
  test(`cliente: TU EQUIPO TÉCNICO con función y nombre, sin contacto a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    const v = await montar(page, { rol: 'cliente', asignaciones: [A1, A3] });
    await ver(page);
    await expect(page.getByRole('heading', { name: /D6 Tu equipo técnico/ })).toBeVisible();
    const tabla = page.getByRole('table', { name: 'Técnicos de la reserva' });
    await expect(tabla.getByRole('row')).toHaveCount(3);
    await expect(tabla).toContainText('Ingeniería de grabación');
    await expect(tabla).toContainText('Luis Mora');
    await expect(tabla).toContainText('Asistente de cabina');
    await expect(d6(page)).not.toContainText(/@|tel:|\d{9}/);
    await expect(guardar(page)).toHaveCount(0);
    expect(v.tecnicos).toHaveLength(0); // el cliente no pide la lista de técnicos
    expect(v.funciones).toHaveLength(0);
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: `pruebas/capturas/rf07-d6-cliente-${t.nombre}.png`, fullPage: true });
  });
}

test('cliente y personal sin asignaciones: textos de espera; cliente en pre-reservada no ve D6', async ({ page }) => {
  await montar(page, { rol: 'cliente', asignaciones: [] });
  await ver(page);
  await expect(page.getByText('Te diremos quién te atiende cuando el estudio lo asigne.')).toBeVisible();
  await sinViolaciones(page);
  await montar(page, { rol: 'personal', asignaciones: [] });
  await ver(page);
  await expect(page.getByText('Aún no hay técnicos asignados.')).toBeVisible();
  await montar(page, { rol: 'cliente', r: { estado: 'pre_reservada' } });
  await ver(page);
  await expect(page.getByRole('heading', { name: /D6/ })).toHaveCount(0);
});

test('personal: D6 en lectura con la lista, sin pedir técnicos ni funciones', async ({ page }) => {
  const v = await montar(page, { rol: 'personal' });
  await ver(page);
  await expect(page.getByRole('heading', { name: /D6 Técnicos/ })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Técnicos de la reserva' }).getByRole('row')).toHaveCount(3);
  await expect(guardar(page)).toHaveCount(0);
  expect(v.tecnicos).toHaveLength(0);
});

// --- Carga de D6: el resto del detalle sigue usable ---
for (const [n, r, texto, reintentar] of [
  ['503', (x) => x.fulfill(errorApi(503, 'servicio_no_disponible')), 'El servicio no responde. Inténtalo de nuevo en unos minutos.', true],
  ['red', (x) => x.abort('connectionrefused'), 'Sin conexión. Revisa tu red y vuelve a intentarlo.', true],
  ['no JSON', (x) => x.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), 'Algo salió mal. Inténtalo de nuevo.', true],
  ['401', (x) => x.fulfill(errorApi(401, 'no_autenticado')), 'Tu sesión no es válida. Inicia sesión para continuar.', false],
]) {
  test(`D6: ${n} al cargar da su error con Reintentar y el detalle sigue usable`, async ({ page }) => {
    await montar(page, { asignacionesRespuesta: undefined });
    await simular(page, 'GET', `/reservas/${ID}/asignaciones`, r);
    await ver(page);
    await expect(aviso(page)).toContainText(texto);
    await expect(page.getByRole('heading', { name: /D2 Precio/ })).toBeVisible(); // el resto del detalle no espera a D6
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(reintentar ? 1 : 0);
    await sinViolaciones(page);
    if (n === '503') {
      await simular(page, 'GET', `/reservas/${ID}/asignaciones`, json(200, [A1]));
      await page.getByRole('button', { name: 'Reintentar' }).click();
      await expect(guardar(page)).toBeVisible();
      await page.screenshot({ path: 'pruebas/capturas/rf07-d6-reintentar-1440.png', fullPage: true });
    }
  });
}

test('D6: 404 al cargar las asignaciones lleva al "no encontrada" del detalle; 403 de un cliente ajeno lo trata la reserva', async ({ page }) => {
  await montar(page);
  await simular(page, 'GET', `/reservas/${ID}/asignaciones`, (r) => r.fulfill(errorApi(404, 'no_encontrado')));
  await ver(page);
  await expect(page.locator('[data-salida] .aviso').filter({ hasText: 'No encontramos esta reserva.' })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: /D6/ })).toHaveCount(0);
});

test('D6: la carga muestra "Cargando técnicos…" con aria-busy', async ({ page }) => {
  await montar(page);
  await simular(page, 'GET', `/reservas/${ID}/asignaciones`, async (r) => {
    await new Promise((x) => setTimeout(x, 600));
    await r.fulfill(json(200, [A1]));
  });
  await ver(page);
  await expect(page.getByText('Cargando técnicos…')).toBeVisible();
  await expect(page.locator('.panel-cuerpo[aria-busy="true"]')).toHaveCount(1);
  await expect(guardar(page)).toBeVisible();
  await expect(page.locator('.panel-cuerpo[aria-busy="true"]')).toHaveCount(0);
});
