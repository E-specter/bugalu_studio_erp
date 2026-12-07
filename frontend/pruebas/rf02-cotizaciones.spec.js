// RF-02: cotizacion a medida. Escrito por dev-audit (2026-12-04) desde el contrato y las specs de pantalla RF-02-cotizaciones,
// RF-02-cotizacion, RF-02-editar-cotizacion, RF-02-reservar-a-cuenta y la ampliacion RF-02 de RF-15-gestion, antes de que exista
// el codigo. La API se simula con page.route con la FORMA del contrato (las claves en null se omiten, como el backend); "hoy" es el
// domingo 15 nov 2026, 10:00 en Lima. Supuestos donde el contrato o la spec no fijan algo:
//   - rutas: /app/cotizaciones/ (lista), /detalle?id=, /nueva[?asesoria=], /editar?id=; reservar con horas: /reservar/servicio/?...&linea=;
//   - mensajes y avisos: `[data-avisos] .aviso` (como RF-15); region `role="status"` estable para los resultados;
//   - paneles (regiones): "C0 Tu respuesta", "C1 Cotización", "C2 Líneas", "C3 Desglose", "C4 Plan de pagos", "C5 Horas de sala", "C6 Nota";
//     del editor: "E1 Cliente y título", "E2 Líneas", "E3 Precio", "E4 Plan de pagos", "E5 Vigencia y nota". Tablas por su <caption>:
//     "Cotizaciones", "Líneas", "Plan de pagos", "Horas de sala". Paneles de accion: region con el titulo del boton que los abre;
//   - campos del editor (por <label>): Cliente, Título, Servicio, Sala, Horas, Concepto, Cantidad, "Precio unitario (S/)", Cuándo, Fecha,
//     "Monto (S/)", Vigencia, Nota; grupos "Línea {n}: {servicio o concepto}" y "Cuota {n}"; botones "Subir/Bajar/Quitar línea {n}",
//     "Quitar cuota {n}", "Añadir horas de sala", "Añadir partida libre", "Añadir cuota"; radios "Plantilla: …" y "Plan a medida";
//     el IMPORTE de cada fila es su <output>; los importes se comparan por texto "S/ 820,00" (totales < 1000: sin separador de miles);
//   - el borrador de la plantilla no envia `cuotas`; `vigencia_dias` solo se envia si no es 15; la fila libre envia `cantidad` y
//     `precio_unitario` como texto ("4", "150.00") y la de horas `cantidad` como texto con punto ("2.5");
//   - la reserva con horas: radios "Pagar esta sesión aparte" y "Usar horas de {folio}" en el fieldset "Horas cotizadas".
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { AHORA } from './ayudas-rf18.js';
import { sinNulos } from './ayudas-rf15b.js';

// --- datos ---------------------------------------------------------------------------------------------------------
const CID = '11111111-1111-4111-8111-111111111111';
const AID = '22222222-2222-4222-8222-222222222222';
const PROY = '33333333-3333-4333-8333-333333333333';
const LID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LID2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const Q1 = 'c1111111-1111-4111-8111-111111111111';
const Q2 = 'c2222222-2222-4222-8222-222222222222';
const U_CLI = 'c0000000-0000-4000-8000-000000000001';
const U_CLI2 = 'c0000000-0000-4000-8000-000000000002';
const U_PRO = 'e0000000-0000-4000-8000-000000000001';
const SALA = { id: 'sala-1', nombre: 'Sala principal' };
const CLI = { id: U_CLI, nombre: 'Ana Pérez' };
const CLI2 = { id: U_CLI2, nombre: 'Beto Ríos' };
const PRO = { id: U_PRO, nombre: 'Luis Mora' };
const TAMANOS = [...tamanos, { nombre: '320', ancho: 320, alto: 700 }];
const SERV = [
  { id: 's1', nombre: 'Grabación de voces', categoria: 'grabacion', ocupa_sala: true, tarifa_hora: '80.00', monto_fijo: '0.00', especialistas_por_defecto: ['e1'], activo: true },
  { id: 's2', nombre: 'Grabación de instrumentos', categoria: 'grabacion', ocupa_sala: true, tarifa_hora: '90.00', monto_fijo: '0.00', especialistas_por_defecto: ['e1'], activo: true },
  { id: 's3', nombre: 'Mezcla', categoria: 'posproduccion', ocupa_sala: false, tarifa_hora: '0.00', monto_fijo: '0.00', especialistas_por_defecto: [], activo: true },
];
const ESP = [
  { id: 'e1', nombre: 'Ingeniero de sonido', monto_fijo: '30.00', monto_variable: '25.00', unidad: 'lapso_30', activo: true },
  { id: 'e2', nombre: 'Ejecutante', monto_fijo: '50.00', monto_variable: '40.00', unidad: 'hora', activo: true },
];
const IGV = (total) => ({ nombre: 'IGV', porcentaje: '18.00', incluido: true, base: (total / 1.18).toFixed(2), monto: (total - total / 1.18).toFixed(2) });
const DETALLE = [{ concepto: 'Grabación de voces', cantidad: '4.0', unidad: 'hora', monto: '320.00' }, { concepto: 'Ingeniero de sonido', cantidad: '8.0', unidad: 'lapso_30', monto: '200.00' }];
const L_CAT = { id: LID, tipo: 'catalogo', concepto: 'Grabación de voces · Sala principal · 4 h', cantidad: '4.0', unidad: 'hora', precio_unitario: '130.00', monto: '520.00', id_sala: SALA.id, id_servicio: 's1', especialistas: ['e1'], horas_usadas: '0.0', horas_restantes: '4.0', detalle: DETALLE };
const L_LIBRE = { id: LID2, tipo: 'libre', concepto: 'Mezcla por tema', cantidad: '2', unidad: 'unidad', precio_unitario: '150.00', monto: '300.00' };
const CUOTAS = [{ id: Q1, orden: 1, monto: '410.00', hito: 'al_aceptar', estado: 'pendiente', pagado: '0.00' }, { id: Q2, orden: 2, monto: '410.00', hito: 'al_aprobar_version', estado: 'pendiente', pagado: '0.00' }];

const resumen = (extra = {}) => ({ id: CID, folio: 'COT-2026-0002', estado: 'emitida', titulo: 'EP de cinco temas', cliente: CLI, profesional: PRO, total: '820.00', fecha_vigencia: '2026-11-27', emitida_en: '2026-11-12T15:00:00-05:00', ...extra });
const R_BORR = resumen({ id: 'r3', folio: 'COT-2026-0003', estado: 'borrador', titulo: 'Maqueta', fecha_vigencia: null, emitida_en: null });
const R_REV = resumen({ id: 'r4', folio: 'COT-2026-0004', estado: 'en_revision', titulo: 'Single', cliente: CLI2, fecha_vigencia: null, emitida_en: null });
const R_EMIT = resumen();
const R_ACEP = resumen({ id: 'r1', folio: 'COT-2026-0001', estado: 'aceptada', titulo: 'Disco de salsa', profesional: null, fecha_vigencia: '2026-11-20' });
const R_RECH = resumen({ id: 'r5', folio: 'COT-2026-0005', estado: 'rechazada', titulo: 'Rechazada', cliente: CLI2 });
const R_VENC = resumen({ id: 'r6', folio: 'COT-2026-0006', estado: 'vencida', titulo: 'Vencida', fecha_vigencia: '2026-11-01' });
const R_ANUL = resumen({ id: 'r7', folio: 'COT-2026-0007', estado: 'anulada', titulo: 'Anulada' });
const R_CADU = resumen({ id: 'r8', folio: 'COT-2026-0008', estado: 'caducada', titulo: 'Caducada' });
const LISTA_ADMIN = [R_ACEP, R_EMIT, R_VENC, R_BORR, R_ANUL, R_REV, R_CADU, R_RECH]; // en desorden

// Cotizacion tal como la ve el Administrador; `para*` recortan como la API.
const cotizacion = (extra = {}) => sinNulos({
  ...resumen(), nota: 'Incluye una revisión.', id_asesoria: AID, lineas: [L_CAT, L_LIBRE], subtotal: '694.92', impuesto: IGV(820), cuotas: CUOTAS.map(({ id, estado, pagado, ...q }) => ({ ...q })), proyecto: null,
  vigencia_dias: 15, horas_habilitadas_en: null, horas_vencen: null, motivo_rechazo: null, motivo_anulacion: null, ...extra,
});
const paraCliente = (c) => ({ ...c, lineas: c.lineas.map(({ detalle, ...l }) => l) });
const paraProfesional = (c) => ({ ...c, cuotas: c.cuotas.map(({ estado, pagado, ...q }) => q) });
const emitidaAdmin = () => cotizacion();
const aceptadaCon = (extra = {}) => cotizacion({ estado: 'aceptada', proyecto: { id: PROY, folio: 'P-2026-00012', nombre: 'EP de cinco temas' }, cuotas: [{ ...CUOTAS[0], vence: '2026-11-18T10:00:00-05:00' }, CUOTAS[1]], ...extra });
const habilitadas = (extra = {}) => aceptadaCon({ horas_habilitadas_en: '2026-11-16T10:00:00-05:00', horas_vencen: '2027-11-16T10:00:00-05:00', cuotas: [{ ...CUOTAS[0], estado: 'pagada', pagado: '410.00', vence: '2026-11-18T10:00:00-05:00' }, CUOTAS[1]], ...extra });

// --- montaje ---------------------------------------------------------------------------------------------------------
const USUARIOS = [{ id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat', rol: 'cliente' }, { id: U_CLI2, nombre: 'Beto Ríos', nombre_artistico: null, rol: 'cliente' }];
async function sesion(page, rol = 'administrador') {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol, telefono: '999111222', documento: { tipo: 'dni', numero: '12345678' }, datos_para_reservar: true, pendientes: [] })));
}
async function catalogos(page) {
  await simular(page, 'GET', '/usuarios', (r) => r.fulfill(json(200, USUARIOS)));
  await simular(page, 'GET', '/servicios', json(200, SERV));
  await simular(page, 'GET', '/especialistas', json(200, ESP));
  await simular(page, 'GET', '/salas', json(200, [SALA]));
}
async function montarLista(page, { rol = 'administrador', resp = json(200, LISTA_ADMIN) } = {}) {
  await sesion(page, rol);
  await catalogos(page);
  return simular(page, 'GET', '/cotizaciones', resp);
}
// Ficha: `e.c` es lo que responde GET /cotizaciones/{id}; las pruebas lo cambian para simular lo que pasa tras actuar.
async function montarFicha(page, { rol = 'administrador', c = emitidaAdmin() } = {}) {
  const e = { c };
  await sesion(page, rol);
  await catalogos(page);
  await simular(page, 'GET', `/cotizaciones/${CID}`, (r) => r.fulfill(json(200, e.c)));
  return e;
}
const ficha = (page, consulta = '') => page.goto(`/app/cotizaciones/detalle?id=${CID}${consulta}`);
const aviso = (page) => page.locator('[data-avisos] .aviso');
const panel = (page, nombre) => page.getByRole('region', { name: nombre });
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const soles = (x) => new RegExp(`S/\\s*${x}`);
const filas = (page) => page.getByRole('table', { name: 'Cotizaciones' }).getByRole('row').filter({ hasText: /COT-2026-\d{4}/ });
const fallos = (para) => [
  { n: '401', r: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: `Tu sesión no es válida. Inicia sesión para ${para}.`, enlace: true },
  { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: 'El servicio no responde. Inténtalo de nuevo en unos minutos.', reintentar: true },
  { n: 'red', r: (r) => r.abort('connectionrefused'), texto: 'Sin conexión. Revisa tu red y vuelve a intentarlo.', reintentar: true },
  { n: 'no-json', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: 'Algo salió mal. Inténtalo de nuevo.', reintentar: true },
];
const errorCon = (estado, codigo, detalles) => json(estado, { error: { codigo, mensaje: 'x', ...(detalles ? { detalles } : {}) } });

// =====================================================================================================================
// LISTA
// =====================================================================================================================
test.describe('lista de cotizaciones por rol', () => {
  for (const t of TAMANOS) {
    test(`Administrador: en revision primero, luego borrador, emitida, aceptada y el resto; sus datos y su total a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      const vistas = await montarLista(page);
      await page.goto('/app/cotizaciones/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('COTIZACIONES');
      await expect(page.locator('.encabezado-indice')).toHaveText('[A20] PRODUCCIÓN / COTIZACIONES');
      await expect(page.getByText('Las cotizaciones a medida del estudio. Revisa los borradores de los profesionales, emítelas y sigue la respuesta de cada cliente.')).toBeVisible();
      expect(vistas[0].url.search).toBe('');
      await expect(filas(page)).toHaveCount(8);
      const folios = (await filas(page).allInnerTexts()).map((x) => x.match(/COT-2026-\d{4}/)[0]);
      expect(folios.slice(0, 3)).toEqual(['COT-2026-0004', 'COT-2026-0003', 'COT-2026-0002']); // en_revision, borrador, emitida
      expect(folios[3]).toBe('COT-2026-0001'); // aceptada
      await expect(page.getByRole('status').filter({ hasText: '8 cotizaciones · 1 en revisión' })).toBeVisible();
      const e = page.getByRole('row', { name: /COT-2026-0002/ });
      await expect(e).toContainText('EP de cinco temas');
      await expect(e).toContainText('Ana Pérez');
      await expect(e).toContainText('Luis Mora');
      await expect(e).toContainText(soles('820,00'));
      await expect(e).toContainText(/27 nov\.? 2026 · faltan 12 d/);
      await expect(e).toContainText(/emitida/i);
      await expect(page.getByRole('row', { name: /COT-2026-0004/ })).toContainText(/en revisión/i);
      await expect(page.getByRole('row', { name: /COT-2026-0003/ })).toContainText('Al emitirla');
      await expect(page.getByRole('row', { name: /COT-2026-0001/ })).toContainText('Sin asesoría');
      for (const [folio, estado] of [['0005', /rechazada/i], ['0006', /vencida/i], ['0007', /anulada/i], ['0008', /caducada/i]]) await expect(page.getByRole('row', { name: new RegExp(`COT-2026-${folio}`) })).toContainText(estado);
      await expect(page.getByRole('link', { name: 'Revisar COT-2026-0002' })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
      await expect(page.getByRole('link', { name: 'Nueva cotización' })).toHaveAttribute('href', '/app/cotizaciones/nueva');
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf02-lista-admin-${t.nombre}.png`, fullPage: true });
    });
  }

  test('Administrador: filtros por estado y cliente llegan a la API y a la URL; un valor ajeno de la URL se descarta', async ({ page }) => {
    const vistas = await montarLista(page);
    await page.goto('/app/cotizaciones/');
    await expect(page.getByLabel(/^cliente/i).locator('option')).toHaveText(['Todos los clientes', 'Ana Beat (Ana Pérez)', 'Beto Ríos']);
    await page.getByLabel(/^estado/i).selectOption('emitida');
    await page.getByLabel(/^cliente/i).selectOption(U_CLI);
    expect(vistas).toHaveLength(1); // cambiar un selector no filtra solo (WCAG 3.2.2)
    const siguiente = page.waitForRequest((q) => q.method() === 'GET' && new URL(q.url()).pathname === '/api/v1/cotizaciones');
    await page.getByRole('button', { name: 'Filtrar' }).click();
    const api = new URL((await siguiente).url()).searchParams;
    expect([api.get('estado'), api.get('id_cliente')]).toEqual(['emitida', U_CLI]);
    await page.waitForURL(/estado=emitida/);
    expect(new URL(page.url()).searchParams.get('cliente')).toBe(U_CLI);
    await page.getByRole('link', { name: 'Quitar filtros' }).click();
    await page.waitForURL((x) => x.search === '');
    await page.goto('/app/cotizaciones/?cliente=no-existe&estado=basura');
    await expect(filas(page)).toHaveCount(8);
    await expect.poll(() => new URL(page.url()).search).toBe('');
  });

  test('sin resultados con filtros: el texto, "Quitar filtros" y los controles se conservan', async ({ page }) => {
    await montarLista(page, { resp: json(200, []) });
    await page.goto(`/app/cotizaciones/?estado=en_revision&cliente=${U_CLI}`);
    await expect(page.getByText(/No hay cotizaciones en revisión de Ana/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Quitar filtros' }).or(page.getByRole('button', { name: 'Quitar filtros' })).first()).toBeVisible();
    await expect(page.getByLabel(/^estado/i)).toBeVisible();
  });

  test('Profesional: MIS COTIZACIONES, sin columna PROFESIONAL, solo el filtro de estado y sin "Nueva cotización"', async ({ page }) => {
    await montarLista(page, { rol: 'profesional', resp: json(200, [R_BORR, R_REV]) });
    await page.goto('/app/cotizaciones/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('MIS COTIZACIONES');
    await expect(page.locator('.encabezado-indice')).toHaveText('[E4] ASESORÍAS / COTIZACIONES');
    await expect(page.getByText('Las cotizaciones que armaste tras tus asesorías. El Administrador las revisa y las envía al cliente.')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /cliente/i })).toHaveCount(1);
    await expect(page.getByRole('columnheader', { name: /vigencia/i })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: /profesional/i })).toHaveCount(0);
    await expect(page.getByLabel(/^cliente/i)).toHaveCount(0);
    await expect(page.getByLabel(/^estado/i)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Nueva cotización' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Revisar COT-2026-0003' })).toBeVisible();
    await sinViolaciones(page);
  });

  for (const t of TAMANOS) {
    test(`Cliente: MIS COTIZACIONES, las emitidas por responder primero, sin filtros ni columna PROFESIONAL a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarLista(page, { rol: 'cliente', resp: json(200, [R_ACEP, R_EMIT]) });
      await page.goto('/app/cotizaciones/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('MIS COTIZACIONES');
      await expect(page.locator('.encabezado-indice')).toHaveText('[P7] PRODUCCIÓN / MIS COTIZACIONES');
      await expect(page.getByText('Las propuestas de precio que te hizo el estudio. Al aceptar una, nace tu proyecto y sus horas de sala.')).toBeVisible();
      const folios = (await filas(page).allInnerTexts()).map((x) => x.match(/COT-2026-\d{4}/)[0]);
      expect(folios).toEqual(['COT-2026-0002', 'COT-2026-0001']);
      await expect(page.getByRole('row', { name: /COT-2026-0002/ })).toContainText(/por responder/i);
      await expect(page.getByRole('link', { name: 'Ver COT-2026-0002' })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
      await expect(page.getByLabel(/^estado/i)).toHaveCount(0);
      await expect(page.getByText('Luis Mora')).toHaveCount(0);
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf02-lista-cliente-${t.nombre}.png`, fullPage: true });
    });
  }

  test('vacio por rol: texto y accion propios', async ({ page }) => {
    await montarLista(page, { resp: json(200, []) });
    await page.goto('/app/cotizaciones/');
    await expect(page.getByText('Aún no hay cotizaciones')).toBeVisible();
    await expect(page.getByText('Crea una para un cliente o espera los borradores de los profesionales: te avisaremos por correo.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Nueva cotización' })).toHaveCount(1);
    const pro = await page.context().newPage();
    await montarLista(pro, { rol: 'profesional', resp: json(200, []) });
    await pro.goto('/app/cotizaciones/');
    await expect(pro.getByText('Aún no tienes cotizaciones')).toBeVisible();
    await expect(pro.getByRole('link', { name: 'Ver mis asesorías' })).toHaveAttribute('href', '/app/asesorias/agenda?ver=historial');
    const cli = await page.context().newPage();
    await montarLista(cli, { rol: 'cliente', resp: json(200, []) });
    await cli.goto('/app/cotizaciones/');
    await expect(cli.getByText('Tras una asesoría, el estudio puede enviarte una cotización con el precio de tu proyecto y su plan de pagos. Te avisaremos por correo.')).toBeVisible();
    await expect(cli.getByRole('link')).not.toContainText(['Nueva cotización']);
    await sinViolaciones(cli);
  });

  test('personal: 403 SIN PERMISO con su texto y "Volver al inicio"', async ({ page }) => {
    await montarLista(page, { rol: 'personal', resp: errorApi(403, 'sin_permiso') });
    await page.goto('/app/cotizaciones/');
    await expect(page.getByText('[403]')).toBeVisible();
    await expect(page.getByText('Las cotizaciones las ven el Administrador, los profesionales de asesoría y sus clientes.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/app/');
    await sinViolaciones(page);
  });

  test('422 de un filtro: aviso Error y se recarga sin el filtro', async ({ page }) => {
    let primera = true;
    await montarLista(page, { resp: (r) => { if (primera) { primera = false; return r.fulfill(errorApi(422, 'datos_invalidos')); } return r.fulfill(json(200, LISTA_ADMIN)); } });
    await page.goto('/app/cotizaciones/?estado=vencida');
    await expect(page.getByText('Ese filtro no es válido. Lo quitamos para mostrarte todas las cotizaciones.')).toBeVisible();
    await expect(filas(page)).toHaveCount(8);
  });

  test('los clientes no cargan: aviso con "Reintentar", CLIENTE deshabilitado y la lista sigue', async ({ page }) => {
    await montarLista(page);
    await simular(page, 'GET', '/usuarios', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')));
    await page.goto('/app/cotizaciones/');
    await expect(page.getByText('No pudimos cargar los clientes para filtrar. La lista sigue disponible.')).toBeVisible();
    await expect(page.getByLabel(/^cliente/i)).toBeDisabled();
    await expect(filas(page)).toHaveCount(8);
  });

  for (const f of fallos('ver tus cotizaciones')) {
    test(`fallo de carga ${f.n}: su texto${f.reintentar ? ' y "Reintentar"' : ' y "Ir al acceso"'}`, async ({ page }) => {
      await montarLista(page, { resp: f.r });
      await page.goto('/app/cotizaciones/');
      await expect(page.getByText(f.texto)).toBeVisible();
      if (f.reintentar) await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
      if (f.enlace) await expect(page.getByRole('link', { name: 'Ir al acceso' })).toHaveAttribute('href', /volver=/);
      await sinViolaciones(page);
    });
  }
});

// =====================================================================================================================
// FICHA
// =====================================================================================================================
test.describe('ficha de la cotizacion por rol y estado', () => {
  for (const t of TAMANOS) {
    test(`Administrador, en revision: paneles, desglose, plan con estado y acciones del estudio a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarFicha(page, { c: cotizacion({ estado: 'en_revision', fecha_vigencia: null, emitida_en: null }) });
      await ficha(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('COTIZACIÓN COT-2026-0002');
      await expect(page.locator('.encabezado-descripcion')).toContainText('EP de cinco temas · Ana Pérez');
      await expect(page.locator('.encabezado-indice')).toHaveText('[A20] PRODUCCIÓN / COTIZACIONES');
      const c1 = panel(page, /C1 Cotización/);
      for (const dt of ['Estado', 'Cliente', 'Profesional', 'Asesoría', 'Total']) await expect(c1.locator('dt', { hasText: dt })).toBeVisible();
      await expect(c1.getByRole('link', { name: 'Ver la asesoría' })).toHaveAttribute('href', `/app/asesorias/detalle?id=${AID}`);
      const lineas = page.getByRole('table', { name: 'Líneas' });
      await expect(lineas).toContainText('Grabación de voces · Sala principal · 4 h');
      await expect(lineas).toContainText('S/ 130,00 por hora');
      await expect(lineas).toContainText('S/ 150,00 por unidad');
      await expect(lineas).toContainText(soles('820,00'));
      await expect(lineas).toContainText(/Incluye IGV \(18 %\)/);
      await expect(panel(page, /C3 Desglose/).locator('details')).toHaveCount(1); // una por linea catalogo, cerrada
      await expect(panel(page, /C3 Desglose/).locator('details[open]')).toHaveCount(0);
      await expect(panel(page, /C3 Desglose/).getByText('Lo ven el estudio y el profesional. El cliente ve solo el importe de cada línea.')).toBeVisible();
      const plan = page.getByRole('table', { name: 'Plan de pagos' });
      await expect(plan).toContainText('1.ª · Al aceptar');
      await expect(plan).toContainText('2.ª · Al aprobar la versión final');
      await expect(plan).toContainText(/pendiente/i);
      await expect(panel(page, /C6 Nota/)).toContainText('Incluye una revisión.');
      await expect(page.getByRole('link', { name: 'Editar cotización' })).toHaveAttribute('href', `/app/cotizaciones/editar?id=${CID}`);
      await expect(page.getByRole('button', { name: 'Emitir cotización' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Anular cotización' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Enviar a revisión' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Aceptar cotización|Rechazar cotización/ })).toHaveCount(0);
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf02-ficha-admin-${t.nombre}.png`, fullPage: true });
    });
  }

  test('Profesional, borrador propio: "Enviar a revisión" es el Primario, ve el desglose y no ve el estado del plan ni Emitir/Anular', async ({ page }) => {
    await montarFicha(page, { rol: 'profesional', c: paraProfesional(cotizacion({ estado: 'borrador', fecha_vigencia: null, emitida_en: null })) });
    await ficha(page);
    await expect(page.locator('.encabezado-indice')).toHaveText('[E4] ASESORÍAS / COTIZACIONES');
    await expect(page.getByRole('button', { name: 'Enviar a revisión' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Editar cotización' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Emitir cotización|Anular cotización/ })).toHaveCount(0);
    await expect(panel(page, /C3 Desglose/)).toBeVisible();
    await expect(page.getByRole('table', { name: 'Plan de pagos' }).getByRole('columnheader', { name: /estado/i })).toHaveCount(0); // RF-15 CA-08
    await expect(panel(page, /C1 Cotización/).locator('dt', { hasText: 'Profesional' })).toHaveCount(0);
    await sinViolaciones(page);
  });

  test('Profesional, en revision: solo lectura con su aviso y sin acciones', async ({ page }) => {
    await montarFicha(page, { rol: 'profesional', c: paraProfesional(cotizacion({ estado: 'en_revision', fecha_vigencia: null, emitida_en: null })) });
    await ficha(page);
    await expect(page.getByText('Enviada a revisión. El Administrador la revisa y la envía al cliente.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Editar cotización' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Enviar a revisión|Emitir cotización|Anular cotización/ })).toHaveCount(0);
  });

  for (const t of TAMANOS) {
    test(`Cliente, emitida: C0 TU RESPUESTA con las consecuencias, sin desglose ni PROFESIONAL a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarFicha(page, { rol: 'cliente', c: paraCliente(cotizacion()) });
      await ficha(page);
      await expect(page.locator('.encabezado-indice')).toHaveText('[P7] PRODUCCIÓN / MIS COTIZACIONES');
      await expect(page.locator('.encabezado-descripcion')).toHaveText('EP de cinco temas');
      const c0 = panel(page, /C0 Tu respuesta/);
      await expect(c0).toContainText('Tienes hasta el 27 nov 2026 para responder.');
      await expect(c0).toContainText('Al aceptar, nace tu proyecto con este plan de pagos. Paga la primera cuota en el plazo que te indicamos; si no, la aceptación caduca y el proyecto se borra. Tus horas de sala se habilitan cuando validemos ese pago y vencen 12 meses después; no se devuelven en dinero.');
      await expect(c0.getByRole('button', { name: 'Aceptar cotización' })).toBeVisible();
      await expect(c0.getByRole('button', { name: 'Rechazar cotización' })).toBeVisible();
      await expect(panel(page, /C3 Desglose/)).toHaveCount(0); // la API no manda `detalle`: la vista no lo inventa
      await expect(page.locator('bugalu-cotizaciones details')).toHaveCount(0); // el menu del shell usa <details>
      await expect(page.getByText('Ingeniero de sonido')).toHaveCount(0);
      await expect(panel(page, /C1 Cotización/).locator('dt', { hasText: /Cliente|Profesional|Asesoría/ })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Editar cotización' })).toHaveCount(0);
      await expect(panel(page, /C6 Nota/)).toContainText('Incluye una revisión.'); // el cliente lee la nota
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf02-ficha-cliente-${t.nombre}.png`, fullPage: true });
    });
  }

  test('Cliente acepta: el panel prellena el nombre con el titulo, envia `aceptar`, repinta y avisa', async ({ page }) => {
    const consola = vigilarConsola(page);
    const e = await montarFicha(page, { rol: 'cliente', c: paraCliente(cotizacion()) });
    const envios = await simular(page, 'POST', `/cotizaciones/${CID}/aceptar`, (r) => { e.c = paraCliente(aceptadaCon()); return r.fulfill(json(200, e.c)); });
    await ficha(page);
    await page.getByRole('button', { name: 'Aceptar cotización' }).click();
    await expect(page.getByRole('heading', { name: 'ACEPTAR COTIZACIÓN' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: /nombre del proyecto/i })).toHaveValue('EP de cinco temas');
    await expect(page.getByRole('textbox', { name: /nombre del proyecto/i })).toHaveAttribute('maxlength', '120');
    await expect(page.getByRole('button', { name: 'Rechazar cotización' })).toBeHidden(); // un panel de accion a la vez
    await page.getByRole('textbox', { name: /nombre del proyecto/i }).fill('Mi disco');
    await page.getByRole('button', { name: 'Aceptar y crear proyecto' }).click();
    await expect(aviso(page)).toContainText('Aceptaste la cotización y nació tu proyecto P-2026-00012. Paga la primera cuota para habilitar tus horas de sala.');
    expect(envios).toHaveLength(1);
    expect(envios[0].cuerpo?.nombre_proyecto).toBe('Mi disco');
    await expect(page.getByRole('link', { name: 'Ver proyecto' }).first()).toHaveAttribute('href', `/app/proyectos/detalle?id=${PROY}`);
    await expect(page.getByRole('button', { name: 'Aceptar cotización' })).toHaveCount(0);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });

  test('Cliente acepta: Escape o "Volver a la cotización" devuelve el foco al boton y nombre largo es error local', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', c: paraCliente(cotizacion()) });
    const envios = await simular(page, 'POST', `/cotizaciones/${CID}/aceptar`, json(200, paraCliente(aceptadaCon())));
    await ficha(page);
    await page.getByRole('button', { name: 'Aceptar cotización' }).click();
    await page.getByRole('button', { name: 'Volver a la cotización' }).click();
    await expect(page.getByRole('button', { name: 'Aceptar cotización' })).toBeFocused();
    await page.getByRole('button', { name: 'Aceptar cotización' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Aceptar cotización' })).toBeFocused();
    await page.getByRole('button', { name: 'Aceptar cotización' }).click();
    await page.getByRole('textbox', { name: /nombre del proyecto/i }).evaluate((x) => x.removeAttribute('maxlength'));
    await page.getByRole('textbox', { name: /nombre del proyecto/i }).fill('x'.repeat(121));
    await page.getByRole('button', { name: 'Aceptar y crear proyecto' }).click();
    await expect(page.getByText('El nombre admite hasta 120 caracteres. Si lo dejas vacío, usamos el título de la cotización.').first()).toBeVisible();
    expect(envios).toHaveLength(0);
  });

  test('Cliente rechaza con motivo opcional de hasta 300: envia `motivo` y avisa', async ({ page }) => {
    const e = await montarFicha(page, { rol: 'cliente', c: paraCliente(cotizacion()) });
    const envios = await simular(page, 'POST', `/cotizaciones/${CID}/rechazar`, (r) => { e.c = paraCliente(cotizacion({ estado: 'rechazada', motivo_rechazo: 'Muy caro' })); return r.fulfill(json(200, e.c)); });
    await ficha(page);
    await page.getByRole('button', { name: 'Rechazar cotización' }).click();
    await expect(page.getByRole('heading', { name: 'RECHAZAR COTIZACIÓN' })).toBeFocused();
    await expect(page.getByText('La cotización queda rechazada y ya no podrás aceptarla. Avisamos al estudio; tu motivo lo ayuda a mejorar su propuesta.')).toBeVisible();
    await page.getByRole('textbox', { name: /motivo/i }).evaluate((x) => x.removeAttribute('maxlength'));
    await page.getByRole('textbox', { name: /motivo/i }).fill('x'.repeat(301));
    await panel(page, /Rechazar cotización/).getByRole('button', { name: 'Rechazar cotización' }).click();
    await expect(page.getByText('El motivo admite hasta 300 caracteres.').first()).toBeVisible();
    expect(envios).toHaveLength(0);
    await page.getByRole('textbox', { name: /motivo/i }).fill('Muy caro');
    await panel(page, /Rechazar cotización/).getByRole('button', { name: 'Rechazar cotización' }).click();
    await expect(aviso(page)).toContainText('Rechazaste la cotización. Avisamos al estudio.');
    expect(envios[0].cuerpo).toEqual({ motivo: 'Muy caro' });
    await expect(page.getByText('Rechazaste esta cotización.')).toBeVisible();
    await expect(page.getByText('Motivo: Muy caro')).toBeVisible();
  });

  test('Profesional envia a revision: panel con consecuencias, `enviar` y aviso', async ({ page }) => {
    const e = await montarFicha(page, { rol: 'profesional', c: paraProfesional(cotizacion({ estado: 'borrador', fecha_vigencia: null, emitida_en: null })) });
    const envios = await simular(page, 'POST', `/cotizaciones/${CID}/enviar`, (r) => { e.c = paraProfesional(cotizacion({ estado: 'en_revision', fecha_vigencia: null, emitida_en: null })); return r.fulfill(json(200, e.c)); });
    await ficha(page);
    await page.getByRole('button', { name: 'Enviar a revisión' }).click();
    await expect(page.getByRole('heading', { name: 'ENVIAR A REVISIÓN' })).toBeFocused();
    await expect(page.getByText('El Administrador la revisa, puede ajustarla y la envía a Ana Pérez. Desde ahora ya no podrás editarla.')).toBeVisible();
    await page.getByRole('region', { name: /Enviar a revisión/i }).getByRole('button', { name: 'Enviar a revisión' }).click();
    await expect(aviso(page)).toContainText('Enviada a revisión. Avisamos al Administrador por correo.');
    expect(envios).toHaveLength(1);
    await expect(page.getByRole('link', { name: 'Editar cotización' })).toHaveCount(0);
  });

  test('Administrador emite: consecuencias con los dias de vigencia, `emitir` y aviso con la fecha', async ({ page }) => {
    const e = await montarFicha(page, { c: cotizacion({ estado: 'borrador', fecha_vigencia: null, emitida_en: null }) });
    const envios = await simular(page, 'POST', `/cotizaciones/${CID}/emitir`, (r) => { e.c = emitidaAdmin(); return r.fulfill(json(200, e.c)); });
    await ficha(page);
    await expect(page.getByRole('button', { name: 'Emitir cotización' })).toBeVisible(); // desde borrador tambien (precision 10)
    await page.getByRole('button', { name: 'Emitir cotización' }).click();
    await expect(page.getByText('Enviamos la cotización a Ana Pérez por correo. Desde ahora no se edita y tiene 15 días para responder.')).toBeVisible();
    await page.getByRole('button', { name: 'Emitir y enviar' }).click();
    await expect(aviso(page)).toContainText('Cotización emitida. Avisamos a Ana Pérez por correo; tiene hasta el 27 nov 2026 para responder.');
    expect(envios).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Emitir cotización' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Anular cotización' })).toBeVisible(); // emitida: solo anular
  });

  test('Administrador anula: el motivo es obligatorio (1-300), `anular` lo envia y el aviso depende del estado previo', async ({ page }) => {
    const e = await montarFicha(page);
    const envios = await simular(page, 'POST', `/cotizaciones/${CID}/anular`, (r) => { e.c = cotizacion({ estado: 'anulada', motivo_anulacion: 'Error de precio' }); return r.fulfill(json(200, e.c)); });
    await ficha(page);
    await page.getByRole('button', { name: 'Anular cotización' }).click();
    await expect(page.getByText('La cotización queda anulada y en solo lectura; el cliente ya no podrá aceptarla. Si ya estaba emitida, le avisamos por correo con este motivo.')).toBeVisible();
    await panel(page, /Anular cotización/).getByRole('button', { name: 'Anular cotización' }).click();
    await expect(page.getByText('Escribe el motivo, hasta 300 caracteres.').first()).toBeVisible();
    expect(envios).toHaveLength(0);
    await page.getByRole('textbox', { name: /motivo/i }).fill('Error de precio');
    await panel(page, /Anular cotización/).getByRole('button', { name: 'Anular cotización' }).click();
    await expect(aviso(page)).toContainText('Cotización anulada. Avisamos a Ana Pérez por correo.'); // estaba emitida
    expect(envios[0].cuerpo).toEqual({ motivo: 'Error de precio' });
    await expect(page.getByText('El estudio anuló esta cotización.')).toBeVisible();
    await expect(page.getByText('Motivo: Error de precio')).toBeVisible();
    await expect(page.getByRole('button', { name: /Anular|Emitir/ })).toHaveCount(0);
  });

  test('Cliente, aceptada con la primera cuota pendiente: plan con estado, plazo, "Registrar pago" y horas por habilitar', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', c: paraCliente(aceptadaCon()) });
    await ficha(page);
    await expect(page.getByRole('table', { name: 'Plan de pagos' })).toContainText(/pendiente/i);
    await expect(panel(page, /C4 Plan de pagos/)).toContainText(/Paga antes del 18 nov\.? 2026: si no, la aceptación caduca\./);
    await expect(panel(page, /C4 Plan de pagos/).getByRole('link', { name: 'Registrar pago' })).toHaveAttribute('href', `/app/cotizaciones/pagar?id=${CID}&cuota=${Q1}`);
    await expect(panel(page, /C5 Horas de sala/)).toContainText('Tus horas se habilitan cuando validemos el pago de tu primera cuota.');
    await expect(panel(page, /C5 Horas de sala/).getByRole('link')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Ver proyecto' }).first()).toHaveAttribute('href', `/app/proyectos/detalle?id=${PROY}`);
    await sinViolaciones(page);
  });

  test('Administrador y profesional, aceptada sin pago: el texto de horas es el del personal', async ({ page }) => {
    await montarFicha(page, { c: aceptadaCon() });
    await ficha(page);
    await expect(panel(page, /C5 Horas de sala/)).toContainText('Se habilitan al validar el pago de la primera cuota.');
  });

  for (const t of TAMANOS) {
    test(`Cliente, horas habilitadas: tabla de saldo y "Reservar con {concepto}" hacia /reservar a ${t.nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarFicha(page, { rol: 'cliente', c: paraCliente(habilitadas()) });
      await ficha(page);
      const c5 = panel(page, /C5 Horas de sala/);
      await expect(c5).toContainText(/Habilitadas el 16 nov\.? 2026\. Vencen el 16 nov\.? 2027 · faltan \d+ d\./);
      await expect(c5).toContainText('Reserva fechas con estas horas sin volver a pagarlas.');
      await expect(c5).toContainText(/4 h/); // cotizadas y quedan
      await expect(c5).toContainText(/0 h/); // usadas
      await expect(c5.getByRole('link', { name: 'Reservar con Grabación de voces · Sala principal · 4 h' })).toHaveAttribute('href', `/reservar?linea=${LID}&proy=${PROY}`);
      await expect(page.getByRole('table', { name: 'Plan de pagos' })).toContainText(/pagada/i);
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
    });
  }

  test('horas vencidas o sin saldo: texto propio y sin accion', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', c: paraCliente(habilitadas({ horas_vencen: '2026-11-01T10:00:00-05:00' })) });
    await ficha(page);
    await expect(panel(page, /C5 Horas de sala/)).toContainText('Tus horas vencieron el 1 nov 2026. No se devuelven en dinero.');
    await expect(panel(page, /C5 Horas de sala/).getByRole('link')).toHaveCount(0);
    const otra = await page.context().newPage();
    const sinSaldo = habilitadas({ lineas: [{ ...L_CAT, horas_usadas: '4.0', horas_restantes: '0.0' }, L_LIBRE] });
    await montarFicha(otra, { rol: 'cliente', c: paraCliente(sinSaldo) });
    await ficha(otra);
    await expect(panel(otra, /C5 Horas de sala/)).toContainText('0 h');
    await expect(panel(otra, /C5 Horas de sala/).getByRole('link', { name: /Reservar con/ })).toHaveCount(0);
  });

  for (const [estado, extra, texto] of [
    ['vencida', {}, 'Esta cotización venció el 1 nov 2026 sin respuesta.'],
    ['caducada', { proyecto: null }, 'La aceptación caducó: la primera cuota no se pagó a tiempo. El proyecto se borró y el plan de pagos se anuló.'],
    ['rechazada', { motivo_rechazo: 'Muy caro' }, 'El cliente rechazó esta cotización.'],
  ]) {
    test(`estado ${estado}: aviso de estado y solo lectura para el Administrador`, async ({ page }) => {
      await montarFicha(page, { c: cotizacion({ estado, fecha_vigencia: '2026-11-01', cuotas: CUOTAS.map((q) => ({ ...q, estado: estado === 'caducada' ? 'anulada' : 'pendiente' })), ...extra }) });
      await ficha(page);
      await expect(page.getByText(texto)).toBeVisible();
      await expect(page.getByRole('button', { name: /Emitir|Anular|Aceptar|Rechazar|Enviar/ })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Editar cotización' })).toHaveCount(0);
      await sinViolaciones(page);
    });
  }

  test('409 estado_no_valido: panel cerrado, ficha recargada y aviso Informacion; 409 cotizacion_vencida al aceptar', async ({ page }) => {
    const e = await montarFicha(page, { rol: 'cliente', c: paraCliente(cotizacion()) });
    await simular(page, 'POST', `/cotizaciones/${CID}/aceptar`, (r) => { e.c = paraCliente(cotizacion({ estado: 'anulada', motivo_anulacion: 'x' })); return r.fulfill(errorCon(409, 'estado_no_valido')); });
    await ficha(page);
    await page.getByRole('button', { name: 'Aceptar cotización' }).click();
    await page.getByRole('button', { name: 'Aceptar y crear proyecto' }).click();
    await expect(page.getByText(/Esta cotización ya no está emitida: ahora está anulada\. Quizá la cambió otra persona\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aceptar y crear proyecto' })).toHaveCount(0);
    const otra = await page.context().newPage();
    const f = await montarFicha(otra, { rol: 'cliente', c: paraCliente(cotizacion()) });
    await simular(otra, 'POST', `/cotizaciones/${CID}/aceptar`, (r) => { f.c = paraCliente(cotizacion({ estado: 'vencida', fecha_vigencia: '2026-11-14' })); return r.fulfill(errorCon(409, 'cotizacion_vencida')); });
    await ficha(otra);
    await otra.getByRole('button', { name: 'Aceptar cotización' }).click();
    await otra.getByRole('button', { name: 'Aceptar y crear proyecto' }).click();
    await expect(otra.getByText('Esta cotización venció el 14 nov 2026 y ya no se puede aceptar. Si aún te interesa, escríbele al estudio.')).toBeVisible();
  });

  test('403 al actuar: aviso Error y la accion desaparece', async ({ page }) => {
    await montarFicha(page, { c: cotizacion({ estado: 'en_revision' }) }); // en `emitida` no se emite
    await simular(page, 'POST', `/cotizaciones/${CID}/emitir`, (r) => r.fulfill(errorApi(403, 'sin_permiso')));
    await ficha(page);
    await page.getByRole('button', { name: 'Emitir cotización' }).click();
    await page.getByRole('button', { name: 'Emitir y enviar' }).click();
    await expect(page.getByText('Esto solo lo hace el Administrador.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Emitir y enviar' })).toHaveCount(0);
  });

  test('422 sin codigo propio y fallos al enviar conservan lo escrito y no ofrecen Reintentar', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', c: paraCliente(cotizacion()) });
    let n = 0;
    await simular(page, 'POST', `/cotizaciones/${CID}/rechazar`, (r) => { n += 1; return n === 1 ? r.fulfill(errorCon(422, 'datos_invalidos', { campo: 'otro' })) : n === 2 ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : r.abort('connectionrefused'); });
    await ficha(page);
    await page.getByRole('button', { name: 'Rechazar cotización' }).click();
    await page.getByRole('textbox', { name: /motivo/i }).fill('Mi motivo');
    const enviar = panel(page, /Rechazar cotización/).getByRole('button', { name: 'Rechazar cotización' });
    await enviar.click();
    await expect(page.getByText('Algo en la cotización no es válido. Recarga la ficha y vuelve a intentarlo.')).toBeVisible();
    await enviar.click();
    await expect(page.getByText('El servicio no responde. Inténtalo de nuevo en unos minutos.')).toBeVisible();
    await enviar.click();
    await expect(page.getByText('Sin conexión. Revisa tu red y vuelve a intentarlo.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: /motivo/i })).toHaveValue('Mi motivo');
    await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(aviso(page).first()).toBeFocused();
  });

  test('404: ajena, inexistente o borrador para el cliente', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente' });
    await simular(page, 'GET', `/cotizaciones/${CID}`, (r) => r.fulfill(errorApi(404, 'no_encontrado')));
    await ficha(page);
    await expect(page.getByText('[404]')).toBeVisible();
    await expect(page.getByText('No encontramos esta cotización.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a cotizaciones' })).toHaveAttribute('href', '/app/cotizaciones/');
    await sinViolaciones(page);
  });

  for (const f of fallos('ver esta cotización')) {
    test(`fallo de carga ${f.n}: su texto${f.reintentar ? ' y "Reintentar"' : ''}`, async ({ page }) => {
      await montarFicha(page);
      await simular(page, 'GET', `/cotizaciones/${CID}`, f.r);
      await ficha(page);
      await expect(page.getByText(f.texto)).toBeVisible();
      if (f.reintentar) await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
      await sinViolaciones(page);
    });
  }
});

// =====================================================================================================================
// EDITOR
// =====================================================================================================================
// Calculo falso del contrato: catalogo 130 por hora (voces 80 + ingeniero 50), libre cantidad x precio, IGV incluido, plantilla 50/50 con el resto a la ultima.
function calcularFalso(cuerpo) {
  const lineas = cuerpo.lineas.map((l) => {
    const cantidad = Number(l.cantidad);
    return l.tipo === 'catalogo'
      ? { tipo: 'catalogo', concepto: `Grabación de voces · Sala principal · ${cantidad} h`, cantidad: String(cantidad), unidad: 'hora', precio_unitario: '130.00', monto: (cantidad * 130).toFixed(2) }
      : { tipo: 'libre', concepto: l.concepto, cantidad: String(cantidad), unidad: 'unidad', precio_unitario: Number(l.precio_unitario).toFixed(2), monto: (cantidad * Number(l.precio_unitario)).toFixed(2) };
  });
  const total = lineas.reduce((s, l) => s + Number(l.monto), 0);
  const primera = Math.round((total / 2) * 100) / 100;
  const cuotas = cuerpo.cuotas ?? [{ orden: 1, monto: primera.toFixed(2), hito: 'al_aceptar' }, { orden: 2, monto: (total - primera).toFixed(2), hito: 'al_aprobar_version' }];
  return { lineas, subtotal: (total / 1.18).toFixed(2), impuesto: IGV(total), total: total.toFixed(2), cuotas };
}
async function montarEditor(page, { rol = 'administrador', calcular = (r) => r.fulfill(json(200, calcularFalso(r.request().postDataJSON()))), guardar = (r) => r.fulfill(json(201, cotizacion({ estado: 'borrador', fecha_vigencia: null, emitida_en: null }))) } = {}) {
  await sesion(page, rol);
  await catalogos(page);
  await simular(page, 'GET', `/asesorias/${AID}`, json(200, { id: AID, folio: 'A-2026-00001', estado: 'realizada', inicio: '2026-11-10T15:00:00-05:00', cliente: { ...CLI, nombre_artistico: null } }));
  const calculos = await simular(page, 'POST', '/cotizaciones/calcular', (r) => calcular(r));
  const guardados = await simular(page, 'POST', '/cotizaciones', (r) => guardar(r));
  return { calculos, guardados };
}
const fila = (page, n) => page.getByRole('group', { name: new RegExp(`^Línea ${n}`) });
async function llenarHoras(page, n, { servicio = 'Grabación de voces', horas = '2' } = {}) {
  const f = fila(page, n);
  await f.getByLabel('Servicio').selectOption({ label: servicio });
  await f.getByLabel('Horas').fill(horas);
}
async function llenarLibre(page, n, concepto = 'Mezcla por tema', cantidad = '4', precio = '150') {
  const f = fila(page, n);
  await f.getByLabel('Concepto').fill(concepto);
  await f.getByLabel('Cantidad').fill(cantidad);
  await f.getByLabel(/Precio unitario/).fill(precio);
}
// Deja solo una partida libre completa (quita la fila de horas vacia con la que nace el formulario).
async function soloLibre(page, concepto = 'Produccion', cantidad = '1', precio = '600') {
  await page.getByRole('button', { name: 'Añadir partida libre' }).click();
  await llenarLibre(page, 2, concepto, cantidad, precio);
  await page.getByRole('button', { name: 'Quitar línea 1' }).click();
}
const esperarCalculo = (page) => page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/cotizaciones/calcular');

test.describe('editor de la cotizacion', () => {
  for (const t of TAMANOS) {
    test(`Administrador: nueva cotizacion, filas de horas y partida libre, calculo en vivo y total a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      const { calculos, guardados } = await montarEditor(page);
      await page.goto('/app/cotizaciones/nueva');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('NUEVA COTIZACIÓN');
      await expect(page.locator('.encabezado-indice')).toHaveText('[A20] PRODUCCIÓN / COTIZACIONES');
      await expect(page.getByText('Arma el precio del proyecto con horas de sala y partidas libres. Se guarda como borrador.')).toBeVisible();
      await expect(fila(page, 1)).toContainText('HORAS DE SALA'); // la nueva empieza con una fila de horas vacia
      await expect(page.getByText('Completa las líneas para ver el total.')).toBeVisible();
      expect(calculos).toHaveLength(0); // sin filas completas, sin llamada
      await page.getByLabel('Cliente').selectOption(U_CLI);
      await page.getByLabel('Título').fill('EP de cinco temas');
      await expect(fila(page, 1).getByText('Sala principal')).toBeVisible(); // una sola sala: <dl>, se envia sola
      await expect(fila(page, 1).getByRole('group', { name: /especialistas/i }).getByRole('checkbox', { name: /Ingeniero de sonido/ })).toBeChecked(); // por defecto del servicio
      const respuesta = esperarCalculo(page);
      await llenarHoras(page, 1, { horas: '2' });
      await respuesta;
      await expect(fila(page, 1).locator('output')).toHaveText(soles('260,00'));
      await page.getByRole('button', { name: 'Añadir partida libre' }).click();
      await expect(fila(page, 2)).toContainText('PARTIDA LIBRE');
      await expect(fila(page, 2).getByLabel('Cantidad')).toHaveAttribute('step', '1');
      await expect(fila(page, 2).getByLabel(/Precio unitario/)).toHaveAttribute('min', '0.01');
      await expect(fila(page, 2).getByLabel(/Precio unitario/)).toHaveAttribute('max', '99999.99');
      await llenarLibre(page, 2);
      await expect(panel(page, /E3 Precio/)).toContainText(soles('860,00'), { timeout: 5000 });
      await expect(panel(page, /E3 Precio/)).toContainText('Incluye IGV (18 %)');
      await expect(panel(page, /E3 Precio/)).toContainText('Horas a tarifa normal, sin recargos de horario. El cliente ve el importe de cada línea, no su desglose.');
      await expect(page.getByRole('status').filter({ hasText: /Total S\/\s*860,00/ })).toBeVisible();
      const ultimo = calculos.at(-1).cuerpo;
      expect(ultimo.lineas[0]).toEqual({ tipo: 'catalogo', id_sala: SALA.id, id_servicio: 's1', cantidad: '2', especialistas: ['e1'] });
      expect(ultimo.lineas[1]).toEqual({ tipo: 'libre', concepto: 'Mezcla por tema', cantidad: '4', precio_unitario: '150.00' });
      expect(ultimo.cuotas).toBeUndefined(); // plantilla: no se envian cuotas
      await expect(panel(page, /E4 Plan de pagos/).getByRole('radio', { name: /Plantilla: 50 % al aceptar y 50 % al aprobar la versión final/ })).toBeChecked();
      await page.getByRole('button', { name: 'Guardar borrador' }).click();
      await expect(page).toHaveURL(new RegExp(`/app/cotizaciones/detalle\\?id=${CID}&aviso=cotizacion-creada`));
      expect(guardados).toHaveLength(1);
      expect(guardados[0].cuerpo.id_cliente).toBe(U_CLI);
      expect(guardados[0].cuerpo.titulo).toBe('EP de cinco temas');
      expect(guardados[0].cuerpo.lineas).toEqual(ultimo.lineas);
      expect('cuotas' in guardados[0].cuerpo).toBe(false);
      expect('vigencia_dias' in guardados[0].cuerpo).toBe(false); // 15 por defecto: no se envia
      expect(consola).toEqual([]);
    });
  }

  test('el calculo espera 400 ms tras el ultimo cambio y no el navegador: los importes salen de la API', async ({ page }) => {
    const { calculos } = await montarEditor(page, { calcular: (r) => r.fulfill(json(200, { ...calcularFalso(r.request().postDataJSON()), total: '999.00' })) });
    await page.goto('/app/cotizaciones/nueva');
    await llenarHoras(page, 1, { horas: '2' });
    await page.getByLabel('Horas').first().fill('2.5');
    await expect(panel(page, /E3 Precio/)).toContainText(soles('999,00'), { timeout: 5000 }); // el total es el de la respuesta
    expect(calculos.length).toBeLessThanOrEqual(2); // el ultimo cambio gano al debounce
    expect(calculos.at(-1).cuerpo.lineas[0].cantidad).toBe('2.5');
  });

  test('filas que suben y bajan: el orden va a la API, los botones nombran la fila y el primero no sube ni el ultimo baja', async ({ page }) => {
    const { calculos } = await montarEditor(page);
    await page.goto('/app/cotizaciones/nueva');
    await llenarHoras(page, 1);
    await page.getByRole('button', { name: 'Añadir partida libre' }).click();
    await llenarLibre(page, 2, 'Arreglo', '1', '500');
    await page.getByRole('button', { name: 'Añadir horas de sala' }).click();
    await llenarHoras(page, 3, { servicio: 'Grabación de instrumentos', horas: '1' });
    await expect(page.getByRole('button', { name: 'Subir línea 1' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Bajar línea 3' })).toBeDisabled();
    await page.getByRole('button', { name: 'Subir línea 2' }).click();
    await expect(page.getByRole('status').filter({ hasText: /línea/i }).first()).toBeVisible(); // anuncia el movimiento
    await expect(fila(page, 1)).toContainText('PARTIDA LIBRE');
    await expect(fila(page, 1).getByLabel('Concepto')).toHaveValue('Arreglo');
    await page.getByRole('button', { name: 'Bajar línea 1' }).click();
    await page.getByRole('button', { name: 'Bajar línea 2' }).click();
    await expect(fila(page, 3).getByLabel('Concepto')).toHaveValue('Arreglo');
    await expect(page.getByRole('button', { name: 'Bajar línea 3' })).toBeFocused(); // el foco sigue al boton movido
    await expect.poll(() => calculos.at(-1)?.cuerpo.lineas.map((l) => l.tipo)).toEqual(['catalogo', 'catalogo', 'libre']);
  });

  test('limites de filas: al menos una linea, maximo 30 y quitar devuelve el foco al "Añadir" de su tipo', async ({ page }) => {
    await montarEditor(page);
    await page.goto('/app/cotizaciones/nueva');
    await page.getByRole('button', { name: 'Quitar línea 1' }).click();
    await expect(page.getByText('Al menos una línea.')).toBeVisible();
    await expect(fila(page, 1)).toBeVisible();
    await page.getByRole('button', { name: 'Añadir partida libre' }).click();
    await page.getByRole('button', { name: 'Quitar línea 2' }).click();
    await expect(page.getByRole('button', { name: 'Añadir partida libre' })).toBeFocused();
    for (let i = 2; i <= 30; i += 1) await page.getByRole('button', { name: 'Añadir partida libre' }).click();
    await expect(page.getByRole('group', { name: /^Línea \d+/ })).toHaveCount(30);
    await page.getByRole('button', { name: 'Añadir partida libre' }).click();
    await expect(page.getByText('Máximo 30 líneas.')).toBeVisible();
    await expect(page.getByRole('group', { name: /^Línea \d+/ })).toHaveCount(30);
  });

  test('limites de los campos: mensajes locales por campo, resumen "Revisa n campos" y nada se envia', async ({ page }) => {
    const { guardados } = await montarEditor(page);
    await page.goto('/app/cotizaciones/nueva');
    await page.getByRole('button', { name: 'Añadir partida libre' }).click();
    await page.getByLabel('Título').fill('x'.repeat(130));
    await expect(page.getByLabel('Título')).toHaveAttribute('maxlength', '120');
    await expect(page.getByLabel('Título')).toHaveValue('x'.repeat(120)); // el navegador corta; vacio para ver su mensaje
    await page.getByLabel('Título').fill('');
    await expect(page.getByLabel('Nota')).toHaveAttribute('maxlength', '2000');
    await fila(page, 1).getByLabel('Horas').fill('0,3');
    await fila(page, 2).getByLabel('Cantidad').fill('1000');
    await fila(page, 2).getByLabel(/Precio unitario/).fill('0');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    for (const texto of ['Elige el cliente.', 'Escribe el título, hasta 120 caracteres.', 'Elige el servicio.', 'Escribe las horas, de 0,5 a 200 en pasos de media hora.', 'Escribe el concepto, hasta 120 caracteres.', 'La cantidad va de 1 a 999.', 'El precio unitario va de S/ 0,01 a S/ 99 999,99.']) await expect(page.getByText(texto).first()).toBeVisible();
    await expect(page.getByText(/Revisa \d+ campos/)).toBeVisible();
    await expect(fila(page, 1).getByLabel('Horas')).toHaveAttribute('aria-invalid', 'true');
    expect(guardados).toHaveLength(0);
    await sinViolaciones(page);
  });

  test('plan a medida: precarga dos cuotas con la plantilla, muestra la suma, limita a 6 y envia hito o fecha con su orden', async ({ page }) => {
    const { guardados } = await montarEditor(page);
    await page.goto('/app/cotizaciones/nueva');
    await page.getByLabel('Cliente').selectOption(U_CLI);
    await page.getByLabel('Título').fill('EP');
    await soloLibre(page);
    await expect(panel(page, /E3 Precio/)).toContainText(soles('600,00'), { timeout: 5000 });
    await panel(page, /E4 Plan de pagos/).getByRole('radio', { name: 'Plan a medida' }).check();
    const cuotas = page.getByRole('group', { name: /^Cuota \d+/ });
    await expect(cuotas).toHaveCount(2);
    await expect(cuotas.nth(0).getByLabel(/Monto/)).toHaveValue(/300[,.]00/);
    await expect(panel(page, /E4 Plan de pagos/)).toContainText('Suman S/ 600,00 de S/ 600,00.');
    await cuotas.nth(1).getByLabel(/Monto/).fill('250');
    await cuotas.nth(1).getByLabel(/Monto/).blur();
    await expect(panel(page, /E4 Plan de pagos/)).toContainText('Faltan S/ 50,00.');
    await cuotas.nth(1).getByLabel(/Monto/).fill('350');
    await cuotas.nth(1).getByLabel(/Monto/).blur();
    await expect(panel(page, /E4 Plan de pagos/)).toContainText('Sobran S/ 50,00.');
    await cuotas.nth(1).getByLabel(/Monto/).fill('300');
    await cuotas.nth(1).getByLabel('Cuándo').selectOption({ label: 'En una fecha' });
    const fecha = cuotas.nth(1).getByLabel('Fecha');
    await expect(fecha).toHaveAttribute('min', '2026-11-15'); // hoy en Lima
    await expect(fecha).toHaveAttribute('max', '2027-11-30'); // precision 6: hoy + vigencia (15 d) + 12 meses
    await fecha.fill('2026-12-15');
    for (let i = 3; i <= 6; i += 1) await page.getByRole('button', { name: 'Añadir cuota' }).click();
    await page.getByRole('button', { name: 'Añadir cuota' }).click();
    await expect(page.getByText('Máximo 6 cuotas.')).toBeVisible();
    for (let i = 6; i >= 3; i -= 1) await page.getByRole('button', { name: `Quitar cuota ${i}` }).click();
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page).toHaveURL(/aviso=cotizacion-creada/);
    expect(guardados[0].cuerpo.cuotas).toEqual([{ orden: 1, monto: '300.00', hito: 'al_aceptar' }, { orden: 2, monto: '300.00', vence: '2026-12-15' }]);
  });

  test('plan a medida: sin cuotas es error local, y volver a Plantilla descarta las filas y no envia `cuotas`', async ({ page }) => {
    const { guardados } = await montarEditor(page);
    await page.goto('/app/cotizaciones/nueva');
    await page.getByLabel('Cliente').selectOption(U_CLI);
    await page.getByLabel('Título').fill('EP');
    await soloLibre(page);
    await panel(page, /E4 Plan de pagos/).getByRole('radio', { name: 'Plan a medida' }).check();
    await page.getByRole('button', { name: 'Quitar cuota 2' }).click();
    await page.getByRole('button', { name: 'Quitar cuota 1' }).click();
    await expect(page.getByText('Al menos una cuota.')).toBeVisible();
    await panel(page, /E4 Plan de pagos/).getByRole('radio', { name: /Plantilla/ }).check();
    await expect(page.getByRole('group', { name: /^Cuota \d+/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page).toHaveURL(/aviso=cotizacion-creada/);
    expect('cuotas' in guardados[0].cuerpo).toBe(false);
  });

  test('vigencia: por defecto 15 y no se envia; otro valor si; fuera de 1-60 es error local', async ({ page }) => {
    const { guardados } = await montarEditor(page);
    await page.goto('/app/cotizaciones/nueva');
    await expect(page.getByLabel('Vigencia')).toHaveValue('15');
    await page.getByLabel('Cliente').selectOption(U_CLI);
    await page.getByLabel('Título').fill('EP');
    await soloLibre(page);
    await page.getByLabel('Vigencia').fill('61');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('La vigencia va de 1 a 60 días.').first()).toBeVisible();
    expect(guardados).toHaveLength(0);
    await page.getByLabel('Vigencia').fill('30');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page).toHaveURL(/aviso=cotizacion-creada/);
    expect(guardados[0].cuerpo.vigencia_dias).toBe(30);
  });

  test('Profesional: con ?asesoria= el cliente es fijo, no ve plan a medida ni vigencia editable, el ingeniero no se quita y envia `id_asesoria`', async ({ page }) => {
    const consola = vigilarConsola(page);
    const { guardados } = await montarEditor(page, { rol: 'profesional' });
    await page.goto(`/app/cotizaciones/nueva?asesoria=${AID}`);
    await expect(page.locator('.encabezado-indice')).toHaveText('[E4] ASESORÍAS / COTIZACIONES');
    await expect(page.getByLabel('Cliente')).toHaveCount(0); // <dl>, no selector
    await expect(panel(page, /E1 Cliente y título/)).toContainText('Ana Pérez');
    await expect(panel(page, /E1 Cliente y título/)).toContainText('A-2026-00001');
    const ingeniero = fila(page, 1).getByRole('checkbox', { name: /Ingeniero de sonido/ });
    await expect(ingeniero).toHaveAttribute('aria-disabled', 'true'); // solo el Administrador lo quita (CA-02)
    await expect(fila(page, 1)).toContainText('Incluido con este servicio');
    await expect(panel(page, /E4 Plan de pagos/).getByRole('radio')).toHaveCount(0);
    await expect(panel(page, /E4 Plan de pagos/)).toContainText('El Administrador puede cambiarlo al revisarla.');
    await expect(page.getByLabel('Vigencia')).toHaveCount(0);
    await expect(panel(page, /E5 Vigencia y nota/)).toContainText('15 días desde que se emite. La fija el Administrador.');
    await page.getByLabel('Título').fill('EP de cinco temas');
    const r = esperarCalculo(page);
    await llenarHoras(page, 1);
    await r;
    await expect(panel(page, /E4 Plan de pagos/)).toContainText(/1\.ª · Al aceptar · S\/ 130,00/);
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page).toHaveURL(/aviso=cotizacion-creada/);
    expect(guardados[0].cuerpo.id_asesoria).toBe(AID);
    expect('id_cliente' in guardados[0].cuerpo).toBe(false);
    expect(consola).toEqual([]);
  });

  test('edicion: prellena con la cotizacion, marca "Plan a medida" si las cuotas no son la plantilla y guarda con PUT', async ({ page }) => {
    const { guardados } = await montarEditor(page);
    const medida = cotizacion({ estado: 'borrador', fecha_vigencia: null, emitida_en: null, vigencia_dias: 30, cuotas: [{ id: Q1, orden: 1, monto: '300.00', hito: 'al_aceptar' }, { id: Q2, orden: 2, monto: '520.00', vence: '2026-12-20' }] });
    await simular(page, 'GET', `/cotizaciones/${CID}`, json(200, medida));
    const puts = await simular(page, 'PUT', `/cotizaciones/${CID}`, json(200, medida));
    await page.goto(`/app/cotizaciones/editar?id=${CID}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('EDITAR COTIZACIÓN');
    await expect(page.locator('.encabezado-descripcion')).toHaveText('EP de cinco temas · Ana Pérez');
    await expect(page.getByLabel('Título')).toHaveValue('EP de cinco temas');
    await expect(page.getByLabel('Vigencia')).toHaveValue('30');
    await expect(fila(page, 1).getByLabel('Horas')).toHaveValue(/^4([.,]0+)?$/);
    await expect(fila(page, 2).getByLabel('Concepto')).toHaveValue('Mezcla por tema');
    await expect(panel(page, /E4 Plan de pagos/).getByRole('radio', { name: 'Plan a medida' })).toBeChecked();
    await expect(panel(page, /E1 Cliente y título/).getByLabel('Cliente')).toHaveCount(0); // el cliente no cambia
    await page.getByLabel('Nota').fill('Nota nueva');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page).toHaveURL(new RegExp(`/app/cotizaciones/detalle\\?id=${CID}&aviso=cotizacion-guardada`));
    expect(puts).toHaveLength(1);
    expect(puts[0].cuerpo.nota).toBe('Nota nueva');
    expect('id_cliente' in puts[0].cuerpo || 'id_asesoria' in puts[0].cuerpo).toBe(false);
    expect(guardados).toHaveLength(0);
  });

  test('edicion del profesional sobre un plan a medida: aviso de que vuelve a la plantilla', async ({ page }) => {
    await montarEditor(page, { rol: 'profesional' });
    await simular(page, 'GET', `/cotizaciones/${CID}`, json(200, paraProfesional(cotizacion({ estado: 'borrador', cuotas: [{ id: Q1, orden: 1, monto: '300.00', hito: 'al_aceptar' }, { id: Q2, orden: 2, monto: '520.00', vence: '2026-12-20' }] }))));
    await page.goto(`/app/cotizaciones/editar?id=${CID}`);
    await expect(page.getByText('Esta cotización tiene un plan de pagos a medida. Al guardar vuelve a la plantilla 50/50; el Administrador puede rehacerlo.')).toBeVisible();
  });

  test('calculo con 422 de fila, 503 o red: error en E3 y guardar no se bloquea', async ({ page }) => {
    let n = 0;
    const { guardados } = await montarEditor(page, { calcular: (r) => { n += 1; return n === 1 ? r.fulfill(errorCon(422, 'datos_invalidos', { campo: 'cantidad', indice: 0 })) : n === 2 ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : r.abort('connectionrefused'); } });
    await page.goto('/app/cotizaciones/nueva');
    await page.getByLabel('Cliente').selectOption(U_CLI);
    await page.getByLabel('Título').fill('EP');
    await llenarHoras(page, 1);
    await expect(fila(page, 1).getByText('Escribe las horas, de 0,5 a 200 en pasos de media hora.')).toBeVisible();
    await fila(page, 1).getByLabel('Horas').fill('3');
    await expect(panel(page, /E3 Precio/)).toContainText('No pudimos calcular el total ahora.');
    await expect(panel(page, /E3 Precio/).getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await fila(page, 1).getByLabel('Horas').fill('4');
    await expect(panel(page, /E3 Precio/)).toContainText('No pudimos calcular el total ahora.');
    await page.getByRole('button', { name: 'Guardar borrador' }).click(); // la API recalcula al guardar
    await expect(page).toHaveURL(/aviso=cotizacion-creada/);
    expect(guardados).toHaveLength(1);
  });

  test('422 al guardar: cuotas_no_suman, servicio_no_reservable con indice, asesoria_no_valida y datos_invalidos con {campo, indice}', async ({ page }) => {
    const casos = [
      [errorCon(422, 'cuotas_no_suman'), 'Las cuotas deben sumar exactamente el total (S/ 860,00). Ajusta un monto.'],
      [errorCon(422, 'servicio_no_reservable', { campo: 'id_servicio', indice: 0 }), 'Ese servicio ya no se reserva en sala. Elige otro.'],
      [errorCon(422, 'asesoria_no_valida'), 'Esa asesoría no admite cotización: debe estar realizada y ser tuya.'],
      [errorCon(422, 'datos_invalidos', { campo: 'concepto', indice: 1 }), 'Escribe el concepto, hasta 120 caracteres.'],
    ];
    let i = 0;
    await montarEditor(page, { guardar: (r) => r.fulfill(casos[i++][0]) });
    await page.goto('/app/cotizaciones/nueva');
    await page.getByLabel('Cliente').selectOption(U_CLI);
    await page.getByLabel('Título').fill('EP');
    await llenarHoras(page, 1);
    await page.getByRole('button', { name: 'Añadir partida libre' }).click();
    await llenarLibre(page, 2);
    await expect(panel(page, /E3 Precio/)).toContainText(soles('860,00'), { timeout: 5000 });
    for (const [, texto] of casos) {
      await page.getByRole('button', { name: 'Guardar borrador' }).click();
      await expect(page.getByText(texto).first()).toBeVisible();
      await expect(page.getByLabel('Título')).toHaveValue('EP'); // lo escrito se conserva
    }
    await expect(page.getByRole('link', { name: 'Volver a la asesoría' })).toBeVisible();
  });

  test('409 estado_no_valido al editar: formulario en lectura y aviso con enlace a la cotizacion; 403 y 404 de las pantallas', async ({ page }) => {
    await montarEditor(page);
    await simular(page, 'GET', `/cotizaciones/${CID}`, json(200, cotizacion({ estado: 'borrador', fecha_vigencia: null, emitida_en: null })));
    await simular(page, 'PUT', `/cotizaciones/${CID}`, (r) => r.fulfill(errorCon(409, 'estado_no_valido')));
    await page.goto(`/app/cotizaciones/editar?id=${CID}`);
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText(/Esta cotización ya no se puede editar: está/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver la cotización' })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
    await expect(page.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0);
    const cli = await page.context().newPage();
    await montarEditor(cli, { rol: 'cliente' });
    await simular(cli, 'GET', `/cotizaciones/${CID}`, (r) => r.fulfill(errorApi(403, 'sin_permiso')));
    await cli.goto(`/app/cotizaciones/editar?id=${CID}`);
    await expect(cli.getByText('[403]')).toBeVisible();
    await expect(cli.getByText('Esta sección es del estudio.')).toBeVisible();
    const otra = await page.context().newPage();
    await montarEditor(otra);
    await simular(otra, 'GET', `/cotizaciones/${CID}`, (r) => r.fulfill(errorApi(404, 'no_encontrado')));
    await otra.goto(`/app/cotizaciones/editar?id=${CID}`);
    await expect(otra.getByText('[404]')).toBeVisible();
    await expect(otra.getByRole('link', { name: 'Volver a cotizaciones' })).toBeVisible();
  });

  for (const f of fallos('guardar tu cotización').slice(0, 4)) {
    test(`guardar con ${f.n}: su texto con "Tu cotización no se guardó", sin Reintentar y con lo escrito`, async ({ page }) => {
      await montarEditor(page, { guardar: f.r });
      await page.goto('/app/cotizaciones/nueva');
      await page.getByLabel('Cliente').selectOption(U_CLI);
      await page.getByLabel('Título').fill('EP');
      await soloLibre(page, 'Mezcla por tema', '4', '150');
      await page.getByRole('button', { name: 'Guardar borrador' }).click();
      await expect(page.getByText(/Tu cotización no se guardó/)).toBeVisible();
      await expect(page.getByLabel('Título')).toHaveValue('EP');
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    });
  }

  test('catalogos que no cargan: aviso con "Reintentar" y "Añadir horas de sala" y el Primario deshabilitados', async ({ page }) => {
    await montarEditor(page);
    await simular(page, 'GET', '/servicios', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')));
    await page.goto('/app/cotizaciones/nueva');
    await expect(page.getByText('No pudimos cargar los servicios.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Añadir horas de sala' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled();
  });

  for (const t of TAMANOS) {
    test(`editor sin desborde, con foco al primer campo de la fila nueva y accesible a ${t.nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarEditor(page);
      await page.goto('/app/cotizaciones/nueva');
      await page.getByRole('button', { name: 'Añadir partida libre' }).click();
      await expect(fila(page, 2).getByLabel('Concepto')).toBeFocused();
      await page.getByRole('button', { name: 'Añadir horas de sala' }).click();
      await expect(fila(page, 3).getByLabel('Servicio')).toBeFocused();
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      await page.screenshot({ path: `pruebas/capturas/rf02-editor-${t.nombre}.png`, fullPage: true });
    });
  }
});

// =====================================================================================================================
// ENTRADA DESDE LA ASESORIA (ampliacion RF-02 de RF-15-gestion)
// =====================================================================================================================
test.describe('asesoria realizada: bloque COTIZACIONES', () => {
  const asesoria = (extra = {}) => sinNulos({
    id: AID, tipo: 'asesoria', folio: 'A-2026-00001', estado: 'realizada', motivo_cancelacion: null, nota_cancelacion: null, inicio: '2026-11-10T15:00:00-05:00', fin: '2026-11-10T16:00:00-05:00', duracion: 60,
    modalidad: 'virtual', enlace: 'https://meet.google.com/abc-defg-hij', profesional: { id: U_PRO, nombre: 'Luis Mora', nombre_artistico: null }, cliente: { id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat', telefono: '999 111 222', correo: 'ana@correo.com' },
    realizada_en: '2026-11-10T16:05:00-05:00', constancia_disponible: true, vence_pago: null, ...extra,
  });
  async function montar(page, { rol = 'profesional', a = asesoria(), cotizaciones = json(200, [resumen({ id: 'r3', folio: 'COT-2026-0003', estado: 'borrador', titulo: 'Maqueta', fecha_vigencia: null, emitida_en: null }), R_EMIT]) } = {}) {
    await sesion(page, rol);
    const peticiones = await simular(page, 'GET', '/cotizaciones', cotizaciones);
    await simular(page, 'GET', `/asesorias/${AID}`, json(200, a));
    return peticiones;
  }

  for (const t of TAMANOS) {
    test(`profesional: lista las cotizaciones de la asesoria con su estado y "Crear cotización" a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      const vistas = await montar(page);
      await page.goto(`/app/asesorias/detalle?id=${AID}`);
      const bloque = panel(page, /Cotizaciones/i).first();
      await expect(bloque).toContainText('COT-2026-0003 · Maqueta');
      await expect(bloque).toContainText(/borrador/i);
      await expect(bloque.getByRole('link', { name: /COT-2026-0002 · EP de cinco temas/ })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
      await expect(bloque.getByRole('link', { name: 'Crear cotización' })).toHaveAttribute('href', `/app/cotizaciones/nueva?asesoria=${AID}`);
      await expect(bloque).toContainText('Arma el precio de lo que conversaron. El Administrador la revisa antes de enviarla a Ana Beat.');
      expect(vistas.at(-1).url.searchParams.get('id_asesoria')).toBe(AID);
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
    });
  }

  test('Administrador: la ayuda dice que se guarda como borrador y la emite desde su ficha', async ({ page }) => {
    await montar(page, { rol: 'administrador' });
    await page.goto(`/app/asesorias/detalle?id=${AID}`);
    await expect(page.getByText('Se guarda como borrador; la emites desde su ficha.')).toBeVisible();
  });

  test('en otros estados el bloque no se pinta y no se pide la lista', async ({ page }) => {
    const vistas = await montar(page, { a: asesoria({ estado: 'confirmada', realizada_en: null, constancia_disponible: false }) });
    await page.goto(`/app/asesorias/detalle?id=${AID}`);
    await expect(page.getByRole('heading', { name: /^Cotizaciones$/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Crear cotización' })).toHaveCount(0);
    expect(vistas).toHaveLength(0);
  });

  test('vacio, carga con error: textos propios y "Crear cotización" sigue disponible', async ({ page }) => {
    await montar(page, { cotizaciones: json(200, []) });
    await page.goto(`/app/asesorias/detalle?id=${AID}`);
    await expect(page.getByText('Aún no hay cotizaciones de esta asesoría.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Crear cotización' })).toBeVisible();
    const otra = await page.context().newPage();
    await montar(otra, { cotizaciones: errorApi(503, 'servicio_no_disponible') });
    await otra.goto(`/app/asesorias/detalle?id=${AID}`);
    await expect(otra.getByText('No pudimos cargar las cotizaciones.')).toBeVisible();
    await expect(otra.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(otra.getByRole('link', { name: 'Crear cotización' })).toBeVisible();
  });
});

// =====================================================================================================================
// RESERVAR A CUENTA (RF-02-reservar-a-cuenta)
// =====================================================================================================================
test.describe('reservar con horas de una cotizacion', () => {
  const INI = '2026-12-18T10:00:00-05:00';
  const R1 = '44444444-4444-4444-8444-444444444444';
  const PASO2 = (extra = '') => `/reservar/servicio/?inicio=${encodeURIComponent(INI)}&duracion=120&sala=sala-1${extra}`;
  const PASO4 = (extra = '') => `/reservar/confirmar/?inicio=${encodeURIComponent(INI)}&duracion=120&sala=sala-1&servicio=s1${extra}`;
  const HORAS = [{ id_linea: LID, folio: 'COT-2026-0002', concepto: 'Grabación de voces · Sala principal · 4 h', id_servicio: 's1', horas_restantes: '4.0', horas_vencen: '2027-11-16T10:00:00-05:00' }];
  const SIM = { lineas: [{ concepto: 'Grabación de voces', cantidad: '2.0', unidad: 'hora', monto: '160.00' }, { concepto: 'Ingeniero de sonido', cantidad: '4.0', unidad: 'lapso_30', monto: '100.00' }], recargos: [], total: '260.00', anticipo: '130.00', porcentaje_adelanto: 50, impuesto: IGV(260) };
  const SIM_CUENTA = { ...SIM, a_cuenta: { folio: 'COT-2026-0002', horas: '2.0', monto: '260.00' }, por_pagar: '0.00', anticipo: '0.00' };
  const SIM_PARCIAL = { ...SIM, recargos: [{ tipo: 'fin_de_semana', bloques: 4, monto: '39.00' }], total: '299.00', a_cuenta: { folio: 'COT-2026-0002', horas: '2.0', monto: '260.00' }, por_pagar: '39.00', anticipo: '19.50' };
  // Forma real de Reserva.precio: sin `a_cuenta` ni `por_pagar` (van arriba de la reserva) y con la linea "A cuenta de {folio}" en negativo.
  const PRECIO_RESERVA = ({ a_cuenta, por_pagar, ...resto }) => ({ ...resto, lineas: [...resto.lineas, { concepto: `A cuenta de ${a_cuenta.folio} (2 h)`, cantidad: '1', unidad: 'fijo', monto: `-${a_cuenta.monto}` }] });
  const RESERVA = (extra = {}) => ({ id: R1, folio: 'R-2026-00020', estado: 'confirmada', motivo_cancelacion: null, inicio: INI, fin: '2026-12-18T12:00:00-05:00', fin_buffer: '2026-12-18T12:30:00-05:00', sala: SALA, servicio: { id: 's1', nombre: 'Grabación de voces', categoria: 'grabacion' }, especialistas: [{ id: 'e1', nombre: 'Ingeniero de sonido' }], precio: PRECIO_RESERVA(SIM_CUENTA), cuotas: [], pago_por_validar: false, vence_pago: null, a_cuenta: { id_linea: LID, id_cotizacion: CID, folio: 'COT-2026-0002', horas: '2.0', monto: '260.00' }, por_pagar: '0.00', ...extra });

  async function montar(page, { horas = json(200, HORAS), sim = (r) => r.fulfill(json(200, r.request().postDataJSON().id_linea_cotizacion ? SIM_CUENTA : SIM)), crear = (r) => r.fulfill(json(201, RESERVA())) } = {}) {
    await page.clock.setFixedTime(AHORA);
    await conSesion(page);
    await silenciarApi(page);
    const envios = { sim: [], crear: [] };
    await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ telefono: '999111222', documento: { tipo: 'dni', numero: '12345678' }, datos_para_reservar: true, pendientes: [] })));
    await page.route(`${API}/salas`, (r) => r.fulfill(json(200, [{ id: 'sala-1', nombre: 'Sala principal' }])));
    await page.route(`${API}/impuestos`, (r) => r.fulfill(json(200, { porcentaje_igv: '18.00', precios_incluyen_igv: true })));
    await page.route(`${API}/servicios`, (r) => r.fulfill(json(200, SERV)));
    await page.route(`${API}/especialistas`, (r) => r.fulfill(json(200, ESP)));
    await page.route(`${API}/equipos/disponibles?**`, (r) => r.fulfill(json(200, [])));
    await page.route(`${API}/tecnicos/disponibles?**`, (r) => r.fulfill(json(200, [])));
    await page.route(`${API}/textos-legales`, (r) => r.fulfill(json(200, [{ tipo: 'condiciones_contratacion', version: '1.0.0', tipo_cambio: 'mayor', vigente_desde: '2026-11-01T00:00:00-05:00', resumenes: { reserva: 'Pagas el adelanto para confirmar.' }, programada: false }])));
    await page.route(`${API}/cotizaciones/horas`, (r) => (typeof horas === 'function' ? horas(r) : r.fulfill(horas)));
    await page.route(`${API}/simulaciones`, (r) => { envios.sim.push(r.request().postDataJSON()); return sim(r); });
    await page.route(`${API}/reservas`, (r) => { envios.crear.push(r.request().postDataJSON()); return crear(r); });
    await page.route(`${API}/reservas/${R1}`, (r) => r.fulfill(json(200, RESERVA())));
    return envios;
  }
  const horasFieldset = (page) => page.getByRole('group', { name: /Horas cotizadas/i });

  for (const t of TAMANOS) {
    test(`paso 02: ofrece "Usar horas de {folio}" para el servicio de la linea, "Pagar aparte" por defecto y la simulacion lleva la linea a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      const envios = await montar(page);
      await page.goto(PASO2());
      await page.getByRole('radio', { name: /Grabación de voces/ }).check();
      await expect(horasFieldset(page).getByRole('radio', { name: 'Pagar esta sesión aparte' })).toBeChecked(); // nunca se activa solo
      await expect(horasFieldset(page)).toContainText('Si la sesión dura más que tus horas, o cae en horario con recargo, pagas solo la diferencia.');
      const usar = horasFieldset(page).getByRole('radio', { name: /Usar horas de COT-2026-0002/ });
      await expect(usar).toBeVisible();
      await expect(horasFieldset(page)).toContainText(/quedan 4 h · vencen el 16 nov\.? 2027/);
      const sim = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/simulaciones');
      await usar.check();
      await sim;
      expect(envios.sim.at(-1).id_linea_cotizacion).toBe(LID);
      await expect(page.getByText(/A cuenta de COT-2026-0002 \(2 h\)/)).toBeVisible();
      await expect(page.getByText(/[−-]\s*S\/\s*260,00/)).toBeVisible();
      await expect(page.getByText(/Por pagar/i).first()).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: 'Tus horas cubren toda la sesión' }).or(page.getByRole('status').filter({ hasText: /A cuenta 2 h/ }))).toBeVisible();
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf02-reservar-a-cuenta-${t.nombre}.png`, fullPage: true });
    });
  }

  test('otro servicio: en lugar de las opciones, "Tus horas de {folio} son para {servicio}"; sin lineas el fieldset no existe', async ({ page }) => {
    await montar(page);
    await page.goto(PASO2());
    await page.getByRole('radio', { name: /Grabación de instrumentos/ }).check();
    await expect(horasFieldset(page)).toContainText('Tus horas de COT-2026-0002 son para Grabación de voces. Elige ese servicio para usarlas.');
    await expect(horasFieldset(page).getByRole('radio', { name: /Usar horas/ })).toHaveCount(0);
    const otra = await page.context().newPage();
    await montar(otra, { horas: json(200, []) });
    await otra.goto(PASO2());
    await expect(otra.getByRole('group', { name: /Horas cotizadas/i })).toHaveCount(0);
  });

  test('llegar desde la cotizacion con `linea`: el servicio de la linea llega marcado y las horas elegidas; el paso 04 la conserva y confirma con `id_linea_cotizacion`', async ({ page }) => {
    const envios = await montar(page);
    await page.goto(PASO2(`&linea=${LID}&proy=${PROY}`));
    await expect(page.getByRole('radio', { name: /Grabación de voces/ })).toBeChecked();
    await expect(horasFieldset(page).getByRole('radio', { name: /Usar horas de COT-2026-0002/ })).toBeChecked();
    await page.goto(PASO4(`&linea=${LID}&proy=${PROY}`));
    await expect(page.getByText(/COT-2026-0002/).first()).toBeVisible(); // R1: fila A CUENTA
    await expect(page.getByText('Tus horas cubren toda la sesión: la reserva queda confirmada al momento, sin pagos.')).toBeVisible();
    await expect(page.getByText(/Anticipo/i)).toHaveCount(0); // por pagar 0: sin anticipo
    await expect(page.getByText('Esta sesión usa horas de tu cotización COT-2026-0002. Si la cancelas, aplicamos la política por niveles sobre el valor de esas horas: en el nivel 1 vuelven todas a tu saldo; en el nivel 2 vuelven menos la penalización, redondeadas a la media hora; en el nivel 3 se pierden. Lo que pagues aparte sigue la política de siempre.')).toBeVisible();
    await page.getByRole('checkbox', { name: /Acepto las Condiciones de contratación/ }).check();
    await page.getByRole('button', { name: 'Confirmar reserva' }).click();
    await expect(page).toHaveURL(new RegExp(`/reservar/listo/\\?id=${R1}`));
    expect(envios.crear[0].id_linea_cotizacion).toBe(LID);
    expect(envios.crear[0].id_proyecto).toBe(PROY);
    await expect(page.getByText('Reserva confirmada con tus horas de COT-2026-0002.')).toBeVisible();
    await expect(page.getByText('Tus horas cubren la sesión: no tienes nada que pagar.')).toBeVisible();
    await expect(page.getByText(/CONFIRMADA/)).toBeVisible();
    await expect(page.getByText(/Sin cuotas|Pagar/).first()).toBeVisible();
  });

  test('con algo por pagar (recargo): POR PAGAR y anticipo salen de la API y la reserva queda como siempre sobre ese resto', async ({ page }) => {
    await montar(page, { sim: (r) => r.fulfill(json(200, SIM_PARCIAL)), crear: (r) => r.fulfill(json(201, RESERVA({ estado: 'pre_reservada', precio: PRECIO_RESERVA(SIM_PARCIAL), por_pagar: '39.00', cuotas: [{ id: Q1, hito: 'al_reservar', monto: '19.50', estado: 'pendiente', pagable: true, pagado: '0.00', pagos: [] }, { id: Q2, hito: 'al_terminar', monto: '19.50', estado: 'pendiente', pagable: false, pagado: '0.00', pagos: [] }], vence_pago: '2026-12-15T10:00:00-05:00' })) ) });
    await page.goto(PASO4(`&linea=${LID}`));
    await expect(page.getByText(/S\/\s*39,00/).first()).toBeVisible();
    await expect(page.getByText(/S\/\s*19,50/).first()).toBeVisible();
    await expect(page.getByText('Tus horas cubren toda la sesión: la reserva queda confirmada al momento, sin pagos.')).toHaveCount(0);
  });

  test('422 linea_no_valida al simular o confirmar: aviso Error, horas recargadas y la opcion vuelve a "Pagar aparte"', async ({ page }) => {
    let horas = 0;
    await montar(page, { horas: (r) => { horas += 1; return r.fulfill(json(200, horas === 1 ? HORAS : [])); }, sim: (r) => r.fulfill(r.request().postDataJSON().id_linea_cotizacion ? errorCon(422, 'linea_no_valida') : json(200, SIM)) });
    await page.goto(PASO2(`&linea=${LID}`));
    await expect(page.getByText('Ya no puedes usar esas horas: se agotaron, vencieron o aún no se habilitan. Elige otra opción; lo demás se conserva.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cambiar servicio' }).or(page.getByRole('link', { name: 'Cambiar servicio' })).first()).toBeVisible();
    await expect(horasFieldset(page)).toHaveCount(0); // ya no quedan horas
    await sinViolaciones(page);
  });

  test('una `linea` de la URL que no es valida se descarta y la ayuda lo dice', async ({ page }) => {
    await montar(page, { horas: json(200, []) });
    await page.goto(PASO2(`&linea=${LID2}`));
    await expect(page.getByText('Esas horas ya no están disponibles. Elige otra opción.')).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.has('linea')).toBe(false);
  });

  test('las horas no cargan (503, red, no JSON): "Reintentar" y se puede reservar pagando aparte', async ({ page }) => {
    for (const [n, f] of [['503', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'))], ['red', (r) => r.abort('connectionrefused')], ['no-json', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>x</h1>' })]]) {
      const p = await page.context().newPage();
      await montar(p, { horas: f });
      await p.goto(PASO2());
      await p.getByRole('radio', { name: /Grabación de voces/ }).check();
      await expect(p.getByText('No pudimos cargar tus horas cotizadas. Puedes reservar pagando aparte o volver a intentarlo.'), n).toBeVisible();
      await expect(p.getByRole('button', { name: 'Reintentar' })).toBeVisible();
      await expect(p.getByRole('button', { name: /continuar|siguiente/i })).toBeEnabled();
    }
  });
});

// --- Diseno V2 ronda 2 (dev-audit, 2026-12-07): las etiquetas de estado de la lista las pinta sello(); `check` solo en Exito ---
test('lista: Aceptada en Exito con un `check`; las demas (Emitida, Vencida, Borrador, En revision...) sin icono y con su tono', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await montarLista(page);
  await page.goto('/app/cotizaciones/');
  const aceptada = page.locator('.etiqueta:visible', { hasText: /^\s*Aceptada\s*$/ }).first();
  await expect(aceptada).toHaveClass(/etiqueta-exito/);
  await expect(aceptada.locator('svg')).toHaveCount(1);
  expect(await aceptada.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(199, 232, 208)');
  const malas = await page.locator('.etiqueta').evaluateAll((es) => es.filter((e) => e.checkVisibility() && !e.classList.contains('etiqueta-aplicada'))
    .map((e) => ({ t: e.textContent.trim(), clases: [...e.classList].filter((c) => /^etiqueta-/.test(c)), n: e.querySelectorAll('svg').length }))
    .filter((x) => x.clases.length !== 1 || x.n !== (x.clases[0] === 'etiqueta-exito' ? 1 : 0)));
  expect(malas).toEqual([]);
  for (const [t, fondo] of [['Vencida', 'rgb(255, 184, 153)'], ['En revisión', 'rgb(243, 227, 166)']]) {
    expect(await page.locator('.etiqueta:visible', { hasText: t }).first().evaluate((e) => getComputedStyle(e).backgroundColor), t).toBe(fondo);
  }
});

// --- Diseno V2 ronda 2 (dev-audit, 2026-12-07): titulos en tipo oracion (figma-v2/resumen-cambios.md); el h1 lo pinta la isla ---
for (const [rol, ruta] of [['administrador', '/app/cotizaciones/'], ['administrador', '/app/cotizaciones/nueva'], ['cliente', '/app/cotizaciones/']]) {
  test(`tipo oracion: el h1 de ${ruta} (${rol}) no va en mayusculas`, async ({ page }) => {
    await montarLista(page, { rol });
    await page.goto(ruta);
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).not.toHaveText('');
    await expect(h1).not.toHaveText(/^\s*\[?$/);
    const texto = (await h1.textContent()).replace(/COT-[\d-]+/, '').trim();
    expect(texto.length).toBeGreaterThan(3);
    expect(texto, texto).not.toBe(texto.toUpperCase());
  });
}
