// RF-08: ficha de proyecto musical. Escrito por dev-audit (2026-12-04) desde el contrato y las specs de pantalla
// (RF-08-proyectos, RF-08-ficha, RF-08-editar y la ampliacion RF-08 de RF-04-reservar), nunca desde el codigo.
// La API se simula con page.route con la FORMA del contrato (las claves en null se omiten, como el backend); "hoy" es el
// domingo 15 nov 2026, 10:00 en Lima. Supuestos donde el contrato no fija algo:
//   - los campos de una vista previa de rondas se llaman `rondas_mezcla` y `rondas_master` (la isla los rotula RONDAS DE MEZCLA / MAESTRO);
//   - los grupos de fila de FASES y TEMAS se nombran "Fase {n}: {nombre}" y "Tema {n}: {nombre}" (accesibilidad de la spec de editar).
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { AHORA } from './ayudas-rf18.js';
import { sinNulos } from './ayudas-rf15b.js';

// --- datos ---------------------------------------------------------------------------------------------------------
const PID = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const P3 = '33333333-3333-4333-8333-333333333333';
const P4 = '44444444-4444-4444-8444-444444444444';
const P5 = '55555555-5555-4555-8555-555555555555';
const P6 = '66666666-6666-4666-8666-666666666666';
const RID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RID2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const U_CLI = 'c0000000-0000-4000-8000-000000000001';
const U_CLI2 = 'c0000000-0000-4000-8000-000000000002';
const U_ING = 'e0000000-0000-4000-8000-000000000001';
const U_ADM = 'ad000000-0000-4000-8000-000000000001';
const CLI = { id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat' };
const CLI2 = { id: U_CLI2, nombre: 'Beto Ríos', nombre_artistico: null };
const ING = { id: U_ING, nombre: 'Luis Mora' };
const USUARIOS = {
  cliente: [{ id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat', rol: 'cliente' }, { id: U_CLI2, nombre: 'Beto Ríos', nombre_artistico: null, rol: 'cliente' }],
  personal: [{ id: U_ING, nombre: 'Luis Mora', nombre_artistico: null, rol: 'personal' }],
  administrador: [{ id: U_ADM, nombre: 'Carla Soto', nombre_artistico: null, rol: 'administrador' }],
};
const FASES = ['Preproducción', 'Grabación', 'Edición', 'Mezcla', 'Máster', 'Entregado'];
const PLANTILLA = FASES;
const RESERVA = { id: RID, folio: 'R-2026-00007', inicio: '2026-12-18T15:00:00-05:00', fin: '2026-12-18T17:00:00-05:00', estado: 'confirmada' };
const D428 = (detalles = { campos: ['rondas_mezcla'] }) => ({ status: 428, contentType: 'application/json', body: JSON.stringify({ error: { codigo: 'confirmacion_requerida', mensaje: 'x', detalles } }) });
const errorCon = (estado, codigo, detalles) => json(estado, { error: { codigo, mensaje: 'x', ...(detalles ? { detalles } : {}) } });

const resumen = (extra = {}) => ({ id: PID, folio: 'P-2026-00012', estado: 'activo', nombre: 'Disco de salsa', genero: 'Salsa', cliente: CLI, ingeniero: ING, fecha_entrega: '2026-12-20', avance: { hechas: 3, total: 12 }, ...extra });
// Lista del Administrador: dos propuestos, tres activos (uno atrasado y uno sin fecha) y un rechazado, en desorden.
const A = resumen({ id: P2, folio: 'P-2026-00014', estado: 'propuesto', nombre: 'Disco de cumbia', genero: 'Cumbia', cliente: CLI2, ingeniero: null, fecha_entrega: null, avance: { hechas: 0, total: 0 } });
const B = resumen({ id: P3, folio: 'P-2026-00013', estado: 'propuesto', nombre: 'EP de rock', genero: 'Rock', ingeniero: null, fecha_entrega: '2026-12-30', avance: { hechas: 0, total: 0 } });
const C = resumen({ id: P4, folio: 'P-2026-00010', nombre: 'Single atrasado', genero: 'Pop', fecha_entrega: '2026-11-10', avance: { hechas: 2, total: 18 } });
const D = resumen();
const E = resumen({ id: P5, folio: 'P-2026-00011', nombre: 'Maqueta libre', genero: 'Folk', ingeniero: null, fecha_entrega: null, avance: { hechas: 0, total: 12 } });
const F = resumen({ id: P6, folio: 'P-2026-00009', estado: 'rechazado', nombre: 'Disco rechazado', genero: 'Jazz', cliente: CLI2, ingeniero: null, avance: { hechas: 0, total: 0 } });
const LISTA = [F, D, A, C, E, B];

const TEMAS = [
  { id: 't1', nombre: 'Intro', duracion: 225, avance: [{ id_fase: 'f1', estado: 'hecha' }, { id_fase: 'f2', estado: 'hecha' }, { id_fase: 'f3', estado: 'en_curso' }] },
  { id: 't2', nombre: 'Verso', duracion: null, avance: [{ id_fase: 'f1', estado: 'hecha' }, { id_fase: 'f2', estado: 'en_curso' }] },
];
const ESTADO_FASES = ['hecha', 'en_curso', 'en_curso', 'pendiente', 'pendiente', 'pendiente'];
const LIMITES = [null, '2026-11-10', '2026-12-01', null, null, null];
const fasesDe = () => FASES.map((nombre, i) => ({ id: `f${i + 1}`, nombre, orden: i + 1, fecha_limite: LIMITES[i], estado: ESTADO_FASES[i] }));
const proyecto = (extra = {}) =>
  sinNulos({
    ...resumen(), nota: 'Quiero un sonido cálido.', motivo_rechazo: null, notas: 'Micrófono U87, 24 bits.',
    rondas: { mezcla: { pactadas: 3, consumidas: 1 }, master: { pactadas: 3, consumidas: 0 } },
    fases: fasesDe(), temas: TEMAS, reservas: [RESERVA], creado_en: '2026-11-01T15:00:00-05:00', ...extra,
  });
const propuesto = (extra = {}) => proyecto({ estado: 'propuesto', ingeniero: null, fecha_entrega: '2026-12-30', fases: [], temas: TEMAS.map((t) => ({ ...t, avance: [] })), reservas: [], avance: { hechas: 0, total: 0 }, notas: '', ...extra });
const sinNotas = ({ notas, ...resto }) => resto; // la API no manda `notas` al cliente
// Para editar fases sin fechas limite ya vencidas (que pedirian cambiarlas antes de guardar).
const proyectoSinVencidas = () => proyecto({ fases: fasesDe().map((f) => ({ ...f, fecha_limite: f.fecha_limite && f.fecha_limite < '2026-11-15' ? null : f.fecha_limite })) });
// Marca una celda y recalcula como el backend: hecha si todas, en curso si alguna empezo, si no pendiente.
function conAvance(p, idTema, idFase, estado) {
  const temas = p.temas.map((t) => (t.id !== idTema ? t : { ...t, avance: [...t.avance.filter((a) => a.id_fase !== idFase), { id_fase: idFase, estado }] }));
  const celda = (t, f) => t.avance.find((a) => a.id_fase === f)?.estado ?? 'pendiente';
  const fases = p.fases.map((f) => {
    const es = temas.map((t) => celda(t, f.id));
    return { ...f, estado: es.every((e) => e === 'hecha') ? 'hecha' : es.some((e) => e !== 'pendiente') ? 'en_curso' : 'pendiente' };
  });
  const hechas = temas.flatMap((t) => t.avance).filter((a) => a.estado === 'hecha').length;
  return { ...p, temas, fases, avance: { hechas, total: temas.length * fases.length } };
}

// --- montaje ---------------------------------------------------------------------------------------------------------
async function sesion(page, rol = 'administrador') {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
}
async function usuarios(page) {
  await simular(page, 'GET', '/usuarios', (r) => r.fulfill(json(200, USUARIOS[new URL(r.request().url()).searchParams.get('rol')] ?? [])));
}
// Lista: `resp` responde GET /proyectos; devuelve las peticiones vistas.
async function montarLista(page, { rol = 'administrador', resp = json(200, LISTA) } = {}) {
  await sesion(page, rol);
  await usuarios(page);
  return simular(page, 'GET', '/proyectos', resp);
}
// Ficha: `e.p` es lo que responde GET /proyectos/{id}; las pruebas lo cambian para simular lo que pasa tras guardar.
async function montarFicha(page, { rol = 'administrador', p = proyecto() } = {}) {
  const e = { p };
  await sesion(page, rol);
  await usuarios(page);
  e.gets = await simular(page, 'GET', `/proyectos/${PID}`, (r) => r.fulfill(json(200, e.p)));
  return e;
}
const ficha = (page, consulta = '') => page.goto(`/app/proyectos/detalle?id=${PID}${consulta}`);
const matriz = (page) => page.getByRole('table', { name: 'Avance de cada tema por fase' });
const celdaSel = (page, tema, fase) => page.getByRole('combobox', { name: `${tema}, ${fase}` });
const panel = (page, titulo) => page.getByRole('region', { name: titulo });
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const filas = (page) => page.getByRole('table', { name: 'Proyectos' }).getByRole('row').filter({ hasText: /P-2026-\d{5}/ }); // solo las filas con folio
const EST = { hecha: /\bhecha\b/i, curso: /en curso/i, pend: /pendiente/i, activo: /activo/i, propuesto: /propuesto/i, rechazado: /rechazado/i };
const etiqueta = (s) => new RegExp(`^${s}$`, 'i');
// Fallos de carga comunes (spec de estados): 401, 503, red caida y respuesta que no es JSON.
const fallos = (para) => [
  { n: '401', r: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: `Tu sesión no es válida. Inicia sesión para ver ${para}.`, enlace: true },
  { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: 'El servicio no responde. Inténtalo de nuevo en unos minutos.', reintentar: true },
  { n: 'red', r: (r) => r.abort('connectionrefused'), texto: 'Sin conexión. Revisa tu red y vuelve a intentarlo.', reintentar: true },
  { n: 'no-json', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: 'Algo salió mal. Inténtalo de nuevo.', reintentar: true },
];

// =====================================================================================================================
// LISTA (RF-08-proyectos): administrador, ingeniero y cliente
// =====================================================================================================================
test.describe('lista de proyectos', () => {
  for (const t of tamanos) {
    test(`Administrador: propuestos primero, activos por entrega, rechazados al final, sus datos y su total a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      const vistas = await montarLista(page);
      await page.goto('/app/proyectos/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Proyectos');
      await expect(page.locator('.encabezado-indice')).toHaveText('[A19] PRODUCCIÓN / PROYECTOS');
      await expect(page.getByText('Todos los proyectos del estudio. Revisa las propuestas de los clientes y sigue el avance de cada tema.')).toBeVisible();
      expect(vistas[0].url.search).toBe('');
      const cuerpo = filas(page);
      await expect(cuerpo).toHaveCount(6);
      const folios = (await cuerpo.allInnerTexts()).map((x) => x.match(/P-2026-\d{5}/)[0]);
      expect(folios.slice(0, 2).sort()).toEqual(['P-2026-00013', 'P-2026-00014']); // propuestos
      expect(folios.slice(2)).toEqual(['P-2026-00010', 'P-2026-00012', 'P-2026-00011', 'P-2026-00009']); // activos por entrega (sin fecha al final), rechazado al final
      await expect(page.getByRole('status').filter({ hasText: '6 proyectos · 2 propuestos' })).toBeVisible();
      const c = page.getByRole('row', { name: /P-2026-00010/ });
      await expect(c).toContainText('Single atrasado');
      await expect(c).toContainText('Ana Beat');
      await expect(c).toContainText('Ana Pérez');
      await expect(c).toContainText('Luis Mora');
      await expect(c).toContainText(/10 nov\.? 2026/);
      await expect(c).toContainText('Atrasado');
      await expect(c).toContainText('2 de 18 tareas hechas');
      await expect(c).toContainText(EST.activo);
      await expect(c.getByRole('progressbar')).toHaveCount(1);
      await expect(page.getByRole('row', { name: /P-2026-00012/ })).not.toContainText('Atrasado'); // entrega futura
      await expect(page.getByRole('row', { name: /P-2026-00014/ })).toContainText(EST.propuesto);
      await expect(page.getByRole('row', { name: /P-2026-00014/ })).toContainText('Sin asignar');
      await expect(page.getByRole('row', { name: /P-2026-00014/ })).toContainText('Sin fecha');
      await expect(page.getByRole('row', { name: /P-2026-00014/ })).toContainText('Beto Ríos'); // sin nombre artistico, solo el nombre
      await expect(page.getByRole('row', { name: /P-2026-00009/ })).toContainText(EST.rechazado);
      await expect(page.getByRole('row', { name: /P-2026-00009/ })).not.toContainText('Atrasado'); // rechazado nunca se atrasa
      await expect(page.getByRole('link', { name: 'Revisar P-2026-00012' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
      await expect(page.getByRole('link', { name: 'Nuevo proyecto' })).toHaveAttribute('href', '/app/proyectos/nuevo');
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf08-lista-admin-${t.nombre}.png`, fullPage: true });
    });
  }

  test('la fecha de entrega con zona horaria se muestra en el dia correcto', async ({ page }) => {
    await montarLista(page, { resp: json(200, [resumen({ fecha_entrega: '2026-12-20T00:00:00-05:00' })]) });
    await page.goto('/app/proyectos/');
    await expect(filas(page)).toHaveCount(1); // un solo proyecto (antes nth(1): error de la prueba)
    await expect(filas(page).first()).toContainText(/20 dic\.? 2026/);
  });

  test('Administrador: filtros por estado, cliente e ingeniero llegan a la API y a la URL', async ({ page }) => {
    const vistas = await montarLista(page);
    await page.goto('/app/proyectos/');
    const cliente = page.getByLabel(/^cliente/i);
    const ingeniero = page.getByLabel(/^ingeniero/i);
    await expect(cliente.locator('option')).toHaveText(['Todos los clientes', 'Ana Beat (Ana Pérez)', 'Beto Ríos']);
    await expect(ingeniero.locator('option')).toHaveText(['Todos', 'Sin ingeniero', 'Luis Mora', 'Carla Soto']);
    await expect(page.getByRole('link', { name: /^todos$/i })).toHaveAttribute('aria-current', 'true');
    // cambiar un selector no filtra solo (WCAG 3.2.2): se aplica con "Filtrar"
    await cliente.selectOption(U_CLI);
    await ingeniero.selectOption('ninguno');
    expect(vistas).toHaveLength(1);
    // La siguiente GET /proyectos tras cada accion (sin suponer sus parametros): antes se leia la ultima vista y habia carrera.
    const siguienteLista = () => page.waitForRequest((q) => q.method() === 'GET' && new URL(q.url()).pathname === '/api/v1/proyectos').then((q) => new URL(q.url()));
    let pedida = siguienteLista();
    await page.getByRole('button', { name: 'Filtrar' }).click();
    await page.waitForURL(/cliente=/);
    const u = new URL(page.url());
    expect([u.searchParams.get('cliente'), u.searchParams.get('ingeniero')]).toEqual([U_CLI, 'ninguno']);
    const api = (await pedida).searchParams;
    expect([api.get('id_cliente'), api.get('id_ingeniero')]).toEqual([U_CLI, 'ninguno']); // `ninguno` pasa tal cual
    pedida = siguienteLista();
    await page.getByRole('link', { name: /^activos$/i }).click();
    await page.waitForURL(/estado=activo/);
    expect((await pedida).searchParams.get('estado')).toBe('activo');
    await expect(page.getByRole('link', { name: /^activos$/i })).toHaveAttribute('aria-current', 'true');
    await expect(cliente).toHaveValue(U_CLI); // el estado conserva los selectores
    pedida = siguienteLista();
    await page.getByRole('link', { name: 'Quitar filtros' }).click();
    await page.waitForURL((x) => x.search === '');
    expect((await pedida).search).toBe('');
    await expect(page.getByRole('link', { name: 'Quitar filtros' })).toHaveCount(0);
  });

  test('un valor de la URL que no esta en las listas se descarta y no llega a la API', async ({ page }) => {
    const vistas = await montarLista(page);
    await page.goto('/app/proyectos/?cliente=no-existe&ingeniero=otro&estado=basura');
    await expect(filas(page)).toHaveCount(6);
    expect(vistas[0].url.search).toBe('');
    await expect.poll(() => new URL(page.url()).search).toBe(''); // replaceState
  });

  test('ingeniero: los filtros de cliente e ingeniero de la URL se ignoran', async ({ page }) => {
    const vistas = await montarLista(page, { rol: 'personal', resp: json(200, [D]) });
    await page.goto(`/app/proyectos/?cliente=${U_CLI}&ingeniero=ninguno`);
    await expect(filas(page)).toHaveCount(1);
    expect(vistas[0].url.searchParams.has('id_cliente') || vistas[0].url.searchParams.has('id_ingeniero')).toBe(false);
  });

  test('sin resultados con filtros: lo que no hay, con "Quitar filtros" y los controles a la vista', async ({ page }) => {
    await montarLista(page, { resp: json(200, []) });
    await page.goto(`/app/proyectos/?estado=activo&ingeniero=ninguno`);
    await expect(page.getByText('No hay proyectos activos sin ingeniero.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Quitar filtros' }).or(page.getByRole('link', { name: 'Quitar filtros' })).first()).toBeVisible();
    await expect(page.getByLabel(/^cliente/i)).toBeVisible();
    await page.goto(`/app/proyectos/?estado=propuesto&cliente=${U_CLI}`);
    await expect(page.getByText(/No hay proyectos propuestos de Ana Beat/)).toBeVisible();
  });

  test('vacio por rol: texto y accion propios', async ({ page }) => {
    await montarLista(page, { resp: json(200, []) });
    await page.goto('/app/proyectos/');
    await expect(page.getByText('Aún no hay proyectos')).toBeVisible();
    await expect(page.getByText('Abre el primero para un cliente o espera sus propuestas: te avisaremos por correo.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Nuevo proyecto' })).toHaveCount(1); // solo la del estado vacio, no la del encabezado
    await expect(page.getByLabel(/^cliente/i)).toHaveCount(0); // sin controles
    await sinViolaciones(page);
    const otra = await page.context().newPage();
    await montarLista(otra, { rol: 'personal', resp: json(200, []) });
    await otra.goto('/app/proyectos/');
    await expect(otra.getByText('No tienes proyectos asignados')).toBeVisible();
    await expect(otra.getByText('Cuando el Administrador te asigne uno, aparecerá aquí y te avisaremos por correo.')).toBeVisible();
    await expect(otra.getByRole('link', { name: /nuevo proyecto|proponer proyecto/i })).toHaveCount(0);
    const cli = await page.context().newPage();
    await montarLista(cli, { rol: 'cliente', resp: json(200, []) });
    await cli.goto('/app/proyectos/');
    await expect(cli.getByText('Aún no tienes proyectos')).toBeVisible();
    await expect(cli.getByText('Propón tu proyecto con sus temas y el estudio lo revisará. También puede abrirlo el estudio por ti.')).toBeVisible();
    await expect(cli.getByRole('link', { name: 'Proponer proyecto' })).toHaveCount(1);
    await sinViolaciones(cli);
  });

  test('ingeniero: MIS PROYECTOS, sin selectores ni "Nuevo proyecto", filtro de estado sin PROPUESTOS', async ({ page }) => {
    await montarLista(page, { rol: 'personal', resp: json(200, [D, C]) });
    await page.goto('/app/proyectos/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mis proyectos');
    await expect(page.locator('.encabezado-indice')).toHaveText('[R4] PRODUCCIÓN / MIS PROYECTOS');
    await expect(page.getByText('Los proyectos que tienes asignados. Marca el avance de cada tema por fase y deja tus notas técnicas.')).toBeVisible();
    expect((await page.getByRole('columnheader').allInnerTexts()).join('|')).not.toMatch(/ingeniero/i);
    await expect(page.getByLabel(/^cliente/i)).toHaveCount(0);
    await expect(page.getByLabel(/^ingeniero/i)).toHaveCount(0);
    await expect(page.getByRole('link', { name: /nuevo proyecto|proponer proyecto/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^propuestos$/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^activos$/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /^rechazados$/i })).toBeVisible();
    await sinViolaciones(page);
  });

  for (const t of tamanos) {
    test(`cliente: MIS PROYECTOS en tarjetas, con "Proponer proyecto" y sin filtros a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarLista(page, { rol: 'cliente', resp: json(200, [resumen(), resumen({ id: P2, folio: 'P-2026-00014', estado: 'propuesto', nombre: 'Disco de cumbia', ingeniero: null, fecha_entrega: null })]) });
      await page.goto('/app/proyectos/');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mis proyectos');
      await expect(page.locator('.encabezado-indice')).toHaveText('[P6] PRODUCCIÓN / MIS PROYECTOS');
      await expect(page.getByText('Tus proyectos con el estudio: sus temas, en qué fase va cada uno y la fecha de entrega.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Proponer proyecto' })).toHaveAttribute('href', '/app/proyectos/proponer');
      const tarjeta = page.getByRole('article').filter({ hasText: 'P-2026-00012' });
      await expect(tarjeta.getByRole('link', { name: /Disco de salsa/ })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
      await expect(tarjeta).toContainText('Salsa');
      await expect(tarjeta).toContainText('Luis Mora');
      await expect(tarjeta).toContainText(/Entrega 20 dic\.? 2026/);
      await expect(page.getByRole('article').filter({ hasText: 'P-2026-00014' })).toContainText('Por asignar');
      await expect(page.getByRole('article').filter({ hasText: 'P-2026-00014' })).toContainText(EST.propuesto);
      await expect(page.getByLabel(/^cliente/i)).toHaveCount(0);
      await expect(page.getByRole('table')).toHaveCount(0); // el portal nunca usa tabla
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf08-lista-cliente-${t.nombre}.png`, fullPage: true });
    });
  }

  test('a 320 px la tabla del Administrador pasa a tarjetas: el folio no se parte y no hay desplazamiento lateral', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await montarLista(page);
    await page.goto('/app/proyectos/');
    await expect(page.getByRole('link', { name: 'Revisar P-2026-00012' })).toBeVisible();
    expect(await sinDesborde(page)).toBe(true);
    const folio = page.getByText('P-2026-00012').first();
    const caja = await folio.boundingBox();
    expect(caja.height).toBeLessThan(40); // una sola linea
    await sinViolaciones(page);
  });

  test('422 de un filtro: aviso y recarga sin filtro', async ({ page }) => {
    const vistas = await montarLista(page, { resp: (r) => r.fulfill(new URL(r.request().url()).searchParams.has('id_cliente') ? errorApi(422, 'datos_invalidos') : json(200, LISTA)) });
    await page.goto(`/app/proyectos/?cliente=${U_CLI}`);
    await expect(page.getByText('Ese filtro no es válido. Lo quitamos para mostrarte todos los proyectos.')).toBeVisible();
    await expect(filas(page)).toHaveCount(6);
    expect(vistas.at(-1).url.search).toBe('');
    expect(new URL(page.url()).searchParams.has('cliente')).toBe(false);
  });

  test('las listas de filtros no cargan: aviso con "Reintentar", selectores deshabilitados y la lista sigue', async ({ page }) => {
    await sesion(page);
    let cargar = false;
    await simular(page, 'GET', '/usuarios', (r) => r.fulfill(cargar ? json(200, USUARIOS[new URL(r.request().url()).searchParams.get('rol')]) : errorApi(503, 'x')));
    await simular(page, 'GET', '/proyectos', json(200, LISTA));
    await page.goto('/app/proyectos/');
    await expect(page.getByText('No pudimos cargar los clientes y el personal para filtrar. La lista sigue disponible.')).toBeVisible();
    await expect(page.getByLabel(/^cliente/i)).toBeDisabled();
    await expect(filas(page)).toHaveCount(6);
    cargar = true;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByLabel(/^cliente/i)).toBeEnabled();
  });

  for (const f of fallos('tus proyectos')) {
    test(`fallo de carga ${f.n}: texto propio${f.reintentar ? ' y "Reintentar"' : ' y "Ir al acceso"'}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      let cae = true;
      await sesion(page);
      await usuarios(page);
      const vistas = await simular(page, 'GET', '/proyectos', (r) => (cae ? f.r(r) : r.fulfill(json(200, [D]))));
      await page.goto('/app/proyectos/');
      await expect(page.getByText(f.texto)).toBeVisible();
      if (f.enlace) await expect(page.getByRole('link', { name: 'Ir al acceso' })).toHaveAttribute('href', /volver=%2Fapp%2Fproyectos%2F/);
      await sinViolaciones(page);
      if (f.reintentar) {
        cae = false;
        await page.getByRole('button', { name: 'Reintentar' }).click();
        await expect(filas(page)).toHaveCount(1);
        expect(vistas.length).toBeGreaterThanOrEqual(2);
      }
      expect(consola.filter((c) => !/Failed to load resource|net::ERR/.test(c))).toEqual([]);
    });
  }

  test('mientras carga: "Cargando proyectos…" con aria-busy', async ({ page }) => {
    await montarLista(page, { resp: async (r) => { await new Promise((x) => setTimeout(x, 600)); await r.fulfill(json(200, LISTA)); } });
    await page.goto('/app/proyectos/');
    await expect(page.getByText('Cargando proyectos…')).toBeVisible();
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(filas(page)).toHaveCount(6);
  });

  test.describe('sin JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('<noscript> en la lista', async ({ page }) => {
      await page.goto('/app/proyectos/');
      await expect(page.getByText('Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página.')).toBeVisible();
    });
  });
});

// =====================================================================================================================
// NAVEGACION
// =====================================================================================================================
test.describe('destino PROYECTOS en la navegacion', () => {
  for (const rol of ['cliente', 'personal', 'administrador']) {
    test(`${rol} ve PROYECTOS`, async ({ page }) => {
      await sesion(page, rol);
      await simular(page, 'GET', '/proyectos', json(200, []));
      await page.goto('/app/proyectos/');
      await expect(page.getByRole('navigation').getByRole('link', { name: /^proyectos$/i }).first()).toBeVisible();
    });
  }
  test('un profesional no ve PROYECTOS (no puede ser ingeniero)', async ({ page }) => {
    await sesion(page, 'profesional');
    await page.goto('/app/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation').getByRole('link', { name: /^proyectos$|^mis proyectos$/i })).toHaveCount(0);
  });
});

// =====================================================================================================================
// FICHA (RF-08-ficha)
// =====================================================================================================================
test.describe('ficha: propuesta (F0)', () => {
  test('Administrador: lee la propuesta y decide; F2 solo lista temas y F3 explica por que no hay fases', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarFicha(page, { p: propuesto({ nota: 'Quiero guitarras limpias.\nSin reverb.' }) });
    await ficha(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Proyecto P-2026-00012');
    await expect(page.locator('.encabezado-descripcion')).toContainText('Disco de salsa · Ana Beat (Ana Pérez) · Salsa');
    await expect(page.locator('.encabezado-indice')).toHaveText('[A19] PRODUCCIÓN / PROYECTOS');
    const f0 = panel(page, /F0 Propuesta del cliente/i);
    await expect(f0).toContainText('Quiero guitarras limpias.');
    await expect(f0).toContainText('Al aceptarlo pasa a activo con la plantilla de fases y podrás asignarle un ingeniero.');
    await expect(f0.getByRole('button', { name: 'Aceptar proyecto' })).toBeVisible();
    await expect(f0.getByRole('button', { name: 'Rechazar propuesta' })).toBeVisible();
    await expect(panel(page, /F1 Proyecto/i)).toContainText(EST.propuesto);
    const f2 = panel(page, /F2 Avance por tema/i);
    await expect(f2.getByRole('combobox')).toHaveCount(0); // los selectores solo existen en `activo`
    await expect(f2.getByRole('row')).toHaveCount(3); // cabecera + 2 temas
    await expect(f2).toContainText('Intro');
    await expect(panel(page, /F3 Fases/i)).toContainText('Las fases se definen cuando el estudio acepte el proyecto.');
    await expect(page.getByRole('heading', { name: /N1 Notas técnicas/i })).toBeVisible();
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: 'pruebas/capturas/rf08-ficha-propuesto-1440.png', fullPage: true });
  });

  test('sin nota: "Sin nota."', async ({ page }) => {
    await montarFicha(page, { p: propuesto({ nota: undefined }) });
    await ficha(page);
    await expect(panel(page, /F0 Propuesta del cliente/i)).toContainText('Sin nota.');
  });

  test('aceptar: POST, "Aceptando…", la otra accion deshabilitada y vuelve a la ficha con su aviso', async ({ page }) => {
    const e = await montarFicha(page, { p: propuesto() });
    const aceptar = await simular(page, 'POST', `/proyectos/${PID}/aceptar`, async (r) => { await new Promise((x) => setTimeout(x, 300)); e.p = proyecto({ ingeniero: null }); await r.fulfill(json(200, e.p)); });
    await ficha(page);
    const boton = page.getByRole('button', { name: 'Aceptar proyecto' });
    await boton.click();
    await expect(page.getByRole('button', { name: 'Aceptando…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Rechazar propuesta' })).toBeDisabled();
    await expect(page.getByText(/Proyecto aceptado: ya está activo con las fases de la plantilla\. Avisamos a .+ por correo\./)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Asignar ingeniero' })).toHaveAttribute('href', `/app/proyectos/editar?id=${PID}&parte=datos`);
    expect(aceptar).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Aceptar proyecto' })).toHaveCount(0);
    await expect(matriz(page).getByRole('combobox')).not.toHaveCount(0); // ya activo: hay selectores
  });

  test('rechazar: panel con motivo, validacion local, POST {motivo} y aviso', async ({ page }) => {
    const e = await montarFicha(page, { p: propuesto() });
    const rechazar = await simular(page, 'POST', `/proyectos/${PID}/rechazar`, (r) => { e.p = propuesto({ estado: 'rechazado', motivo_rechazo: 'No grabamos ese género.' }); return r.fulfill(json(200, e.p)); });
    await ficha(page);
    const abrir = page.getByRole('button', { name: 'Rechazar propuesta' });
    await abrir.click();
    await expect(page.getByRole('heading', { name: /Rechazar propuesta/i, level: 2 })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Aceptar proyecto' })).toHaveCount(0); // un solo panel de accion a la vez
    await expect(page.getByText(/El proyecto queda rechazado y en solo lectura\. Enviamos este motivo a .+ por correo\./)).toBeVisible();
    const motivo = page.getByLabel(/motivo/i);
    await expect(motivo).toHaveAttribute('maxlength', '300');
    await sinViolaciones(page);
    // volver devuelve el foco al boton que abrio el panel
    await page.getByRole('button', { name: 'Volver a la ficha' }).click();
    await expect(abrir).toBeFocused();
    await abrir.click();
    await page.getByRole('button', { name: 'Rechazar propuesta' }).last().click();
    await expect(page.getByText('Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.')).toBeVisible();
    expect(rechazar).toHaveLength(0);
    // maxlength fijo (spec): el navegador no deja pasar de 300; un > 300 solo llega como 422 de la API ("local o 422").
    await motivo.fill('x'.repeat(301));
    await expect(motivo).toHaveValue('x'.repeat(300));
    await motivo.fill('No grabamos ese género.');
    await page.getByRole('button', { name: 'Rechazar propuesta' }).last().click();
    await expect(page.getByText(/Propuesta rechazada\. Enviamos el motivo a .+ por correo\./)).toBeVisible();
    expect(rechazar[0].cuerpo).toEqual({ motivo: 'No grabamos ese género.' });
    await expect(page.getByText('Motivo: No grabamos ese género.')).toBeVisible();
  });

  test('rechazar: un 422 de la API sobre el motivo da el error del campo y no cierra el panel', async ({ page }) => {
    await montarFicha(page, { p: propuesto() });
    const rechazar = await simular(page, 'POST', `/proyectos/${PID}/rechazar`, errorCon(422, 'datos_invalidos', { campo: 'motivo' }));
    await ficha(page);
    await page.getByRole('button', { name: 'Rechazar propuesta' }).click();
    await page.getByLabel(/motivo/i).fill('Motivo que la API rechaza');
    await page.getByRole('button', { name: 'Rechazar propuesta' }).last().click();
    await expect.poll(() => rechazar.length).toBe(1);
    await expect(page.getByText('Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.')).toBeVisible();
    await expect(page.getByLabel(/motivo/i)).toHaveValue('Motivo que la API rechaza');
  });

  test('409 estado_no_valido al aceptar o rechazar: aviso y la ficha recargada', async ({ page }) => {
    const e = await montarFicha(page, { p: propuesto() });
    await simular(page, 'POST', `/proyectos/${PID}/aceptar`, (r) => { e.p = proyecto(); return r.fulfill(errorCon(409, 'estado_no_valido')); });
    await ficha(page);
    await page.getByRole('button', { name: 'Aceptar proyecto' }).click();
    await expect(page.getByText('Esta propuesta ya no está pendiente: está activo. Quizá la revisó otro administrador.')).toBeVisible();
    expect(e.gets.length).toBeGreaterThanOrEqual(2);
    await expect(page.getByRole('button', { name: 'Aceptar proyecto' })).toHaveCount(0);
  });

  test('403 al aceptar: aviso de que solo lo hace el Administrador y la accion desaparece', async ({ page }) => {
    await montarFicha(page, { p: propuesto() });
    await simular(page, 'POST', `/proyectos/${PID}/aceptar`, errorCon(403, 'sin_permiso'));
    await ficha(page);
    await page.getByRole('button', { name: 'Aceptar proyecto' }).click();
    await expect(page.getByText('Esto solo lo cambia el Administrador.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aceptar proyecto' })).toHaveCount(0);
  });

  test('cliente con propuesta: aviso de revision, "Editar propuesta", sin acciones ni notas', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', p: sinNotas(propuesto()) });
    await ficha(page);
    await expect(page.locator('.encabezado-descripcion')).toContainText('Disco de salsa · Salsa'); // sin el nombre del cliente
    await expect(page.getByText('Tu propuesta está en revisión. Puedes editarla hasta que el estudio la acepte.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Editar propuesta' })).toHaveAttribute('href', `/app/proyectos/editar?id=${PID}&parte=datos`);
    await expect(page.getByRole('button', { name: /aceptar|rechazar/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /editar (datos|fases|temas)/i })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /notas técnicas/i })).toHaveCount(0);
    await expect(page.locator('.encabezado-indice')).toHaveText('[P6] PRODUCCIÓN / MIS PROYECTOS');
    await sinViolaciones(page);
  });

  test('rechazado: todos ven que no se acepto y el motivo, en solo lectura', async ({ page }) => {
    for (const rol of ['cliente', 'administrador']) {
      const p = propuesto({ estado: 'rechazado', motivo_rechazo: 'No grabamos ese género por ahora.' });
      const pag = await page.context().newPage();
      await montarFicha(pag, { rol, p: rol === 'cliente' ? sinNotas(p) : p });
      await ficha(pag);
      await expect(pag.getByText('El estudio no aceptó esta propuesta.')).toBeVisible();
      await expect(pag.getByText('Motivo: No grabamos ese género por ahora.')).toBeVisible();
      await expect(pag.getByRole('button', { name: /aceptar proyecto|rechazar propuesta/i })).toHaveCount(0);
      await expect(pag.getByRole('link', { name: /editar/i })).toHaveCount(0);
      await sinViolaciones(pag);
    }
  });
});

test.describe('ficha: avance por tema y fase (F2, F3)', () => {
  for (const t of [...tamanos, { nombre: '320', ancho: 320, alto: 700 }]) {
    test(`Administrador: matriz, fases derivadas, rondas y reservas a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarFicha(page);
      await ficha(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Proyecto P-2026-00012');
      await expect(panel(page, /F1 Proyecto/i)).toContainText(EST.activo);
      await expect(panel(page, /F1 Proyecto/i)).toContainText('Luis Mora');
      await expect(panel(page, /F1 Proyecto/i)).toContainText('3 de 12 tareas hechas');
      // matriz: un tema por fila y una fase por columna; cada celda editable lleva el estado elegido
      await expect(matriz(page)).toBeVisible();
      await expect(celdaSel(page, 'Intro', 'Grabación')).toHaveValue(/hecha/);
      await expect(celdaSel(page, 'Intro', 'Edición')).toHaveValue(/en_curso|en curso/);
      await expect(celdaSel(page, 'Verso', 'Mezcla')).toHaveValue(/pendiente/); // sin entrada en `avance`: pendiente
      await expect(celdaSel(page, 'Verso', 'Grabación').locator('option')).toHaveText(['Pendiente', 'En curso', 'Hecha']);
      await expect(page.getByText('≈ 3:45').first()).toBeVisible();
      if (t.ancho >= 1024) {
        await expect(matriz(page).getByRole('columnheader')).toHaveText(['TEMA', ...FASES].map((x) => new RegExp(x, 'i')));
        await expect(matriz(page).getByRole('rowheader')).toHaveCount(2);
      } else {
        // por debajo del punto de quiebre: cada tema es una tarjeta con sus fases, legible sin desplazamiento lateral
        expect(await sinDesborde(page)).toBe(true);
        const caja = await celdaSel(page, 'Intro', 'Grabación').boundingBox();
        expect(caja.height).toBeGreaterThanOrEqual(44); // medida de control tactil
        expect(caja.width).toBeGreaterThan(t.ancho * 0.5);
      }
      // F3: el estado de la fase se deriva de sus temas
      const f3 = panel(page, /F3 Fases/i);
      await expect(f3).toContainText('El estado de cada fase sale de sus temas: hecha si todos la terminaron, en curso si alguno empezó.');
      await expect(f3.getByRole('row', { name: /Preproducción/ })).toContainText(EST.hecha);
      await expect(f3.getByRole('row', { name: /Preproducción/ })).toContainText('2 de 2 temas');
      await expect(f3.getByRole('row', { name: /Grabación/ })).toContainText(EST.curso);
      await expect(f3.getByRole('row', { name: /Grabación/ })).toContainText('1 de 2 temas');
      await expect(f3.getByRole('row', { name: /Mezcla/ })).toContainText(EST.pend);
      await expect(f3.getByRole('row', { name: /Grabación/ })).toContainText(/Venció el 10 nov\.? 2026/); // fecha pasada y no hecha
      await expect(f3.getByRole('row', { name: /Edición/ })).toContainText(/1 dic\.? 2026/);
      await expect(f3.getByRole('row', { name: /Edición/ })).not.toContainText('Venció');
      await expect(f3.getByRole('row', { name: /Preproducción/ })).not.toContainText('Venció');
      // F4 rondas
      const f4 = panel(page, /F4 Rondas de corrección/i);
      await expect(f4).toContainText('1 / 3');
      await expect(f4).toContainText('Quedan 2');
      await expect(f4).toContainText('0 / 3');
      await expect(f4).toContainText('Quedan 3');
      await expect(f4).toContainText('Por defecto, 3 de mezcla y 3 de máster. Se consumen con las observaciones a las versiones. Cambiarlas pide confirmación escrita y queda en el registro de cambios.');
      // F5 reservas
      const f5 = panel(page, /F5 Reservas de sala/i);
      await expect(f5.getByRole('link', { name: 'R-2026-00007' })).toHaveAttribute('href', `/app/reservas/detalle?id=${RID}`);
      await expect(f5).toContainText(/18 dic\.? 2026, 15:00–17:00/);
      await expect(f5.getByRole('button', { name: 'Desvincular R-2026-00007' })).toBeVisible();
      await expect(f5.getByRole('button', { name: 'Vincular reserva' })).toBeVisible();
      await expect(page.getByLabel('Notas', { exact: true })).toHaveValue('Micrófono U87, 24 bits.');
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf08-ficha-admin-${t.nombre}.png`, fullPage: true });
    });
  }

  test('en 320 px las tablas F3 y F5 tambien pasan a tarjetas sin desplazamiento y el orden es F1 antes que F0', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await montarFicha(page, { p: propuesto() });
    await ficha(page);
    await expect(panel(page, /F0 Propuesta del cliente/i)).toBeVisible();
    const f1 = await panel(page, /F1 Proyecto/i).boundingBox().catch(async () => page.locator('aside').first().boundingBox());
    const f0 = await panel(page, /F0 Propuesta del cliente/i).boundingBox();
    expect(f1.y).toBeLessThan(f0.y);
    expect(await sinDesborde(page)).toBe(true);
  });

  test('con mas fases de las que caben, el contenedor de la matriz se desplaza con teclado y nombre accesible', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    const fases = Array.from({ length: 12 }, (_, i) => ({ id: `f${i + 1}`, nombre: `Fase número ${i + 1}`, orden: i + 1, fecha_limite: null, estado: 'pendiente' }));
    await montarFicha(page, { p: proyecto({ fases, temas: TEMAS.map((t) => ({ ...t, avance: [] })), avance: { hechas: 0, total: 24 } }) });
    await ficha(page);
    const cont = page.locator('[tabindex="0"][aria-label]').filter({ has: matriz(page) });
    await expect(cont.first()).toBeVisible();
    expect(await sinDesborde(page)).toBe(true); // el desborde queda dentro del contenedor, no en la pagina
  });

  test('ver una fase: el filtro ?fase= deja solo esa columna y "Todas las fases" lo quita', async ({ page }) => {
    await montarFicha(page);
    await ficha(page);
    await expect(page.getByRole('link', { name: /^todas las fases$/i })).toHaveAttribute('aria-current', 'true');
    await page.getByRole('link', { name: /^mezcla$/i }).click();
    await page.waitForURL(/fase=f4/);
    await expect(matriz(page).getByRole('columnheader')).toHaveCount(2); // tema + Mezcla
    await expect(celdaSel(page, 'Intro', 'Mezcla')).toBeVisible();
    await expect(celdaSel(page, 'Intro', 'Grabación')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^mezcla$/i })).toHaveAttribute('aria-current', 'true');
    await page.getByRole('link', { name: /^todas las fases$/i }).click();
    await page.waitForURL((u) => !u.searchParams.has('fase'));
    await expect(matriz(page).getByRole('columnheader')).toHaveCount(7);
    await ficha(page, '&fase=no-existe');
    await expect(matriz(page).getByRole('columnheader')).toHaveCount(7); // una fase que no existe se descarta
  });

  test('cambiar una celda: PUT {id_fase, estado}, "Guardando…", el foco no se pierde y F3 y el avance se recalculan', async ({ page }) => {
    const e = await montarFicha(page);
    const puts = await simular(page, 'PUT', `/proyectos/${PID}/temas/t2/avance`, async (r) => {
      await new Promise((x) => setTimeout(x, 400));
      const { id_fase, estado } = r.request().postDataJSON();
      e.p = conAvance(e.p, 't2', id_fase, estado);
      await r.fulfill(json(200, e.p));
    });
    await ficha(page);
    const sel = celdaSel(page, 'Verso', 'Edición');
    await sel.focus();
    await sel.selectOption({ label: 'Hecha' });
    await expect(sel).toBeFocused();
    await expect(page.getByText('Guardando…').first()).toBeVisible();
    await expect(page.getByText(etiqueta('guardando'))).toBeVisible();
    await expect(page.getByText(etiqueta('guardado'))).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Verso, Edición: Hecha. Guardado.' })).toBeVisible();
    expect(puts[0].cuerpo).toEqual({ id_fase: 'f3', estado: 'hecha' });
    await expect(sel).toBeFocused(); // la matriz no se repinta entera
    await expect(sel).toHaveValue(/hecha/);
    await expect(panel(page, /F3 Fases/i).getByRole('row', { name: /Edición/ })).toContainText('1 de 2 temas');
    await expect(panel(page, /F1 Proyecto/i)).toContainText('4 de 12 tareas hechas');
    // el estado de la fase pasa de EN CURSO a HECHA cuando todos sus temas la terminan
    const otra = celdaSel(page, 'Intro', 'Edición');
    e.p = conAvance(e.p, 't1', 'f3', 'hecha');
    await simular(page, 'PUT', `/proyectos/${PID}/temas/t1/avance`, (r) => r.fulfill(json(200, e.p)));
    await otra.selectOption({ label: 'Hecha' });
    await expect(panel(page, /F3 Fases/i).getByRole('row', { name: /Edición/ })).toContainText(EST.hecha);
    await sinViolaciones(page);
  });

  test('dos cambios seguidos se envian en orden y gana el ultimo', async ({ page }) => {
    const e = await montarFicha(page);
    const orden = [];
    await simular(page, 'PUT', `/proyectos/${PID}/temas/t2/avance`, async (r) => {
      const c = r.request().postDataJSON();
      orden.push(c.estado);
      if (c.estado === 'en_curso') await new Promise((x) => setTimeout(x, 400)); // el primero tarda mas que el segundo
      e.p = conAvance(e.p, 't2', c.id_fase, c.estado);
      await r.fulfill(json(200, e.p));
    });
    await ficha(page);
    const sel = celdaSel(page, 'Verso', 'Mezcla');
    await sel.selectOption({ label: 'En curso' });
    await sel.selectOption({ label: 'Hecha' });
    await expect(page.getByText(etiqueta('guardado'))).toBeVisible();
    await expect(sel).toHaveValue(/hecha/);
    expect(orden).toEqual(['en_curso', 'hecha']);
  });

  for (const f of [
    { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')) },
    { n: 'red caida', r: (r) => r.abort('connectionrefused') },
    { n: 'no JSON', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }) },
  ]) {
    test(`falla al guardar la celda (${f.n}): vuelve a su valor, "No se guardó. Inténtalo de nuevo." y ERROR AL GUARDAR`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await montarFicha(page);
      await simular(page, 'PUT', `/proyectos/${PID}/temas/t2/avance`, f.r);
      await ficha(page);
      const sel = celdaSel(page, 'Verso', 'Mezcla');
      await sel.selectOption({ label: 'Hecha' });
      await expect(page.getByText('No se guardó. Inténtalo de nuevo.')).toBeVisible();
      await expect(page.getByText(etiqueta('error al guardar'))).toBeVisible();
      await expect(sel).toHaveValue(/pendiente/);
      await sinViolaciones(page);
      expect(consola.filter((c) => !/Failed to load resource|net::ERR/.test(c))).toEqual([]);
    });
  }

  test('409 estado_no_valido al marcar: la matriz queda en lectura con el aviso y la ficha recargada', async ({ page }) => {
    const e = await montarFicha(page);
    await simular(page, 'PUT', `/proyectos/${PID}/temas/t2/avance`, (r) => { e.p = proyecto({ estado: 'rechazado' }); return r.fulfill(errorCon(409, 'estado_no_valido')); });
    await ficha(page);
    await celdaSel(page, 'Verso', 'Mezcla').selectOption({ label: 'Hecha' });
    await expect(page.getByText('El avance solo se marca en proyectos activos. Este está rechazado.')).toBeVisible();
    await expect(matriz(page).getByRole('combobox')).toHaveCount(0);
    expect(e.gets.length).toBeGreaterThanOrEqual(2);
  });

  for (const estado of [422, 404]) {
    test(`${estado} al marcar (el tema o la fase ya no existe): aviso y recarga`, async ({ page }) => {
      const e = await montarFicha(page);
      await simular(page, 'PUT', `/proyectos/${PID}/temas/t2/avance`, errorApi(estado, estado === 422 ? 'datos_invalidos' : 'no_encontrado'));
      await ficha(page);
      await celdaSel(page, 'Verso', 'Mezcla').selectOption({ label: 'Hecha' });
      await expect(page.getByText('Ese tema o esa fase cambió mientras trabajabas. Recargamos la ficha.')).toBeVisible();
      expect(e.gets.length).toBeGreaterThanOrEqual(2);
    });
  }

  test('403 al marcar (el perfil cambio): aviso de error y los selectores desaparecen', async ({ page }) => {
    await montarFicha(page, { rol: 'personal' });
    await simular(page, 'PUT', `/proyectos/${PID}/temas/t2/avance`, errorApi(403, 'sin_permiso'));
    await ficha(page);
    await celdaSel(page, 'Verso', 'Mezcla').selectOption({ label: 'Hecha' });
    await expect(page.getByText('Esto solo lo cambia el Administrador.')).toBeVisible();
    await expect(matriz(page).getByRole('combobox')).toHaveCount(0);
  });

  test('el cliente ve el avance en texto (nunca solo color) y no tiene selectores ni notas', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarFicha(page, { rol: 'cliente', p: sinNotas(proyecto({ notas: 'NOTA-TECNICA-SECRETA' })) });
    await ficha(page);
    await expect(matriz(page).getByRole('combobox')).toHaveCount(0);
    const celdas = await matriz(page).locator('td').allInnerTexts();
    expect(celdas.length).toBeGreaterThan(0);
    expect(celdas.every((x) => /pendiente|en curso|hecha/i.test(x))).toBe(true); // el estado siempre es texto
    await expect(matriz(page).getByRole('row', { name: /Intro/ })).toContainText(EST.hecha);
    await expect(matriz(page).getByRole('row', { name: /Intro/ })).toContainText(EST.curso);
    await expect(matriz(page).getByRole('row', { name: /Verso/ })).toContainText(EST.pend);
    await expect(page.getByRole('heading', { name: /notas técnicas/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /guardar notas|cambiar rondas|vincular|desvincular/i })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('NOTA-TECNICA-SECRETA');
    await expect(page.getByRole('link', { name: 'Reservar sala para este proyecto' })).toHaveAttribute('href', `/reservar?proy=${PID}`);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.screenshot({ path: 'pruebas/capturas/rf08-ficha-cliente-1440.png', fullPage: true });
  });

  test('aunque la respuesta trajera `notas`, el cliente nunca las ve (defensa en profundidad de CA-08)', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', p: proyecto({ notas: 'NOTA-TECNICA-SECRETA' }) });
    await ficha(page);
    await expect(page.getByRole('heading', { name: /F2 Avance por tema/i })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('NOTA-TECNICA-SECRETA');
    await expect(page.getByLabel('Notas', { exact: true })).toHaveCount(0);
  });

  test('ingeniero: marca avance y escribe notas; ve rondas y reservas en lectura y no tiene acciones de edicion', async ({ page }) => {
    await montarFicha(page, { rol: 'personal' });
    await ficha(page);
    await expect(page.locator('.encabezado-indice')).toHaveText('[R4] PRODUCCIÓN / MIS PROYECTOS');
    await expect(celdaSel(page, 'Verso', 'Mezcla')).toBeEnabled();
    await expect(page.getByLabel('Notas', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /cambiar rondas|vincular reserva|desvincular|aceptar|rechazar/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /editar (datos|fases|temas)/i })).toHaveCount(0);
    await expect(panel(page, /F4 Rondas/i)).toContainText('Quedan 2');
    await expect(panel(page, /F5 Reservas/i)).toContainText('R-2026-00007');
    await sinViolaciones(page);
  });

  test('Administrador: enlaces de edicion de la ficha', async ({ page }) => {
    await montarFicha(page);
    await ficha(page);
    await expect(page.getByRole('link', { name: 'Editar datos' })).toHaveAttribute('href', `/app/proyectos/editar?id=${PID}&parte=datos`);
    await expect(page.getByRole('link', { name: 'Editar fases' })).toHaveAttribute('href', `/app/proyectos/editar?id=${PID}&parte=fases`);
    await expect(page.getByRole('link', { name: 'Editar temas' })).toHaveAttribute('href', `/app/proyectos/editar?id=${PID}&parte=temas`);
  });
});

test.describe('ficha: notas (N1)', () => {
  test('guardar: PUT {texto}, "Guardando…" y "Notas guardadas."', async ({ page }) => {
    const e = await montarFicha(page, { rol: 'personal' });
    const puts = await simular(page, 'PUT', `/proyectos/${PID}/notas`, async (r) => { await new Promise((x) => setTimeout(x, 300)); e.p = { ...e.p, notas: r.request().postDataJSON().texto }; await r.fulfill(json(200, e.p)); });
    await ficha(page);
    const notas = page.getByLabel('Notas', { exact: true });
    await expect(notas).toHaveAttribute('maxlength', '5000');
    await expect(page.getByText('Solo las ven el estudio y el ingeniero. El cliente no las ve.')).toBeVisible();
    await notas.fill('Cambiar el cable del micro.\nRevisar fase.');
    await page.getByRole('button', { name: 'Guardar notas' }).click();
    await expect(page.getByText('Guardando…').first()).toBeVisible();
    await expect(page.getByText('Notas guardadas.')).toBeVisible();
    expect(puts[0].cuerpo).toEqual({ texto: 'Cambiar el cable del micro.\nRevisar fase.' });
    await notas.fill('');
    await page.getByRole('button', { name: 'Guardar notas' }).click(); // vaciar es valido (0 a 5000)
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1].cuerpo).toEqual({ texto: '' });
  });

  test('mas de 5000 caracteres: maxlength fijo y, si la API responde 422, el error y el texto se conserva', async ({ page }) => {
    await montarFicha(page);
    const puts = await simular(page, 'PUT', `/proyectos/${PID}/notas`, errorCon(422, 'datos_invalidos', { campo: 'texto' }));
    await ficha(page);
    const notas = page.getByLabel('Notas', { exact: true });
    await expect(notas).toHaveAttribute('maxlength', '5000');
    await notas.fill('x'.repeat(5001));
    await expect(notas).toHaveValue('x'.repeat(5000)); // el navegador corta en 5000 (antes la prueba esperaba el error local: error de la prueba)
    await page.getByRole('button', { name: 'Guardar notas' }).click();
    await expect.poll(() => puts.length).toBe(1);
    // La spec de N1 no fija el texto de un 422 (solo "> 5000" local, inalcanzable con maxlength): basta un error visible y lo escrito intacto.
    await expect(page.getByText(/Las notas admiten hasta 5000 caracteres\.|Algo salió mal\./).first()).toBeVisible();
    await expect(notas).toHaveValue('x'.repeat(5000));
  });

  for (const f of fallos('este proyecto').filter((x) => !x.enlace)) {
    test(`al guardar notas (${f.n}): el texto escrito se conserva y no hay "Reintentar"`, async ({ page }) => {
      await montarFicha(page);
      await simular(page, 'PUT', `/proyectos/${PID}/notas`, f.r);
      await ficha(page);
      await page.getByLabel('Notas', { exact: true }).fill('Lo que escribí');
      await page.getByRole('button', { name: 'Guardar notas' }).click();
      await expect(page.getByText(f.texto)).toBeVisible();
      await expect(page.getByLabel('Notas', { exact: true })).toHaveValue('Lo que escribí');
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    });
  }
});

test.describe('ficha: rondas de correccion (F4, RF-20)', () => {
  const PREVIA = (extra = {}) => ({
    token: 't1', expira_en: '2026-11-15T15:10:00Z', palabra: 'CONFIRMAR', recurso: 'proyecto', id_recurso: PID, nombre_recurso: 'Disco de salsa',
    cambios: [{ campo: 'rondas_mezcla', anterior: '3', nuevo: '5' }, { campo: 'rondas_master', anterior: '3', nuevo: '3' }], ...extra,
  });
  const montarRondas = async (page, { patch = D428(), previa = json(200, PREVIA()) } = {}) => {
    const e = await montarFicha(page);
    const patches = await simular(page, 'PATCH', `/proyectos/${PID}`, patch);
    const previas = await simular(page, 'POST', '/cambios-sensibles/previsualizar', previa);
    const confirmaciones = await simular(page, 'POST', '/cambios-sensibles/confirmar', (r) => {
      e.p = proyecto({ rondas: { mezcla: { pactadas: 5, consumidas: 1 }, master: { pactadas: 3, consumidas: 0 } } });
      return r.fulfill(json(200, { recurso: 'proyecto', id_recurso: PID, valor: {}, cambios: [] }));
    });
    await ficha(page);
    await page.getByRole('button', { name: 'Cambiar rondas' }).click();
    return { e, patches, previas, confirmaciones };
  };
  const campos = (page) => ({ mezcla: page.getByLabel(/rondas de mezcla/i), master: page.getByLabel(/rondas de m[aá]ster/i) });

  test('el panel parte de las rondas actuales con min = consumidas y max = 10', async ({ page }) => {
    await montarRondas(page);
    await expect(page.getByRole('heading', { name: /Cambiar rondas/i, level: 2 })).toBeFocused();
    const { mezcla, master } = campos(page);
    await expect(mezcla).toHaveValue('3');
    await expect(mezcla).toHaveAttribute('min', '1'); // consumidas
    await expect(master).toHaveAttribute('min', '0');
    for (const c of [mezcla, master]) { await expect(c).toHaveAttribute('max', '10'); await expect(c).toHaveAttribute('step', '1'); await expect(c).toHaveAttribute('required'); }
    await sinViolaciones(page);
  });

  test('validacion local: sin cambios, menos que las consumidas, mas de 10 y vacio; nada se envia', async ({ page }) => {
    const { patches } = await montarRondas(page);
    const { mezcla, master } = campos(page);
    const revisar = page.getByRole('button', { name: 'Revisar cambio' });
    await revisar.click();
    await expect(page.getByText('Ya tiene esas rondas. No hay nada que cambiar.')).toBeVisible();
    await mezcla.fill('0');
    await revisar.click();
    await expect(page.getByText('No puede ser menor que las ya consumidas (1).')).toBeVisible();
    await mezcla.fill('11');
    await revisar.click();
    await expect(page.getByText('El máximo es 10 rondas.')).toBeVisible();
    await mezcla.fill('');
    await revisar.click();
    await expect(page.getByText('Escribe un número de 0 a 10.')).toBeVisible();
    await expect(mezcla).toHaveAttribute('aria-invalid', 'true');
    await master.fill('-1');
    await revisar.click();
    await expect(page.locator('body')).toContainText(/Escribe un número de 0 a 10\.|No puede ser menor/);
    expect(patches).toHaveLength(0);
  });

  test('flujo con barreras: PATCH 428, vista previa C1, CONFIRMAR, aplicar, aviso de exito y enlace al registro', async ({ page }) => {
    const consola = vigilarConsola(page);
    const { patches, previas, confirmaciones } = await montarRondas(page);
    const { mezcla } = campos(page);
    await mezcla.fill('5');
    await page.getByRole('button', { name: 'Revisar cambio' }).click();
    await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
    expect(patches[0].cuerpo).toMatchObject({ rondas: { mezcla: 5, master: 3 } });
    expect(previas[0].cuerpo).toEqual({ recurso: 'proyecto', id_recurso: PID, cambios: { rondas: { mezcla: 5, master: 3 } } });
    await expect(page.getByRole('heading', { name: /Cambiar rondas/i })).toHaveCount(0); // los paneles se ocultan
    const c1 = panel(page, /C1 Qué cambia/i);
    await expect(c1).toContainText('P-2026-00012 · Disco de salsa');
    await expect(c1.getByRole('row', { name: /mezcla/i })).toContainText('3');
    await expect(c1.getByRole('row', { name: /mezcla/i })).toContainText('5');
    await expect(page.getByRole('heading', { name: /C2 Impacto/i })).toHaveCount(0); // sin `impacto` no hay C2
    await expect(panel(page, /C3 Confirmar/i)).toBeVisible();
    await sinViolaciones(page);
    await page.screenshot({ path: 'pruebas/capturas/rf08-rondas-revision-1440.png', fullPage: true });
    await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
    await page.getByRole('button', { name: 'Aplicar cambio' }).click();
    await expect(page.getByText('Rondas actualizadas: 5 de mezcla y 3 de máster.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver en el registro de cambios' })).toHaveAttribute('href', '/app/cambios?recurso=proyecto');
    expect(confirmaciones[0].cuerpo).toEqual({ token: 't1', palabra: 'CONFIRMAR' });
    await expect(panel(page, /F4 Rondas/i)).toContainText('Quedan 4'); // la ficha se recargo: 5 pactadas, 1 consumida
    expect(consola).toEqual([]);
  });

  test('C2 IMPACTO solo aparece si la vista previa lo trae', async ({ page }) => {
    await montarRondas(page, { previa: json(200, PREVIA({ impacto: { operaciones_vigentes: 2, ejemplos: [] } })) });
    await campos(page).mezcla.fill('5');
    await page.getByRole('button', { name: 'Revisar cambio' }).click();
    await expect(page.getByRole('heading', { name: /C2 Impacto/i })).toBeVisible();
  });

  test('cancelar la revision no aplica nada', async ({ page }) => {
    const { confirmaciones } = await montarRondas(page);
    await campos(page).mezcla.fill('5');
    await page.getByRole('button', { name: 'Revisar cambio' }).click();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByText('No se aplicó ningún cambio.')).toBeVisible();
    expect(confirmaciones).toHaveLength(0);
  });

  test('la palabra distinta de CONFIRMAR no aplica el cambio', async ({ page }) => {
    const { confirmaciones } = await montarRondas(page);
    await campos(page).mezcla.fill('5');
    await page.getByRole('button', { name: 'Revisar cambio' }).click();
    await page.getByLabel('Escribe CONFIRMAR').fill('confirmo');
    const aplicar = page.getByRole('button', { name: 'Aplicar cambio' });
    if (await aplicar.isEnabled()) await aplicar.click();
    expect(confirmaciones).toHaveLength(0);
  });

  test('422 rondas_insuficientes del servidor: el mensaje va bajo el campo', async ({ page }) => {
    await montarRondas(page, { patch: errorCon(422, 'rondas_insuficientes', { campo: 'rondas' }) });
    await campos(page).mezcla.fill('5');
    await page.getByRole('button', { name: 'Revisar cambio' }).click();
    await expect(page.getByText(/No puede ser menor que las ya consumidas \(\d+\)\./)).toBeVisible();
  });

  for (const f of fallos('este proyecto').filter((x) => !x.enlace)) {
    test(`al revisar rondas (${f.n}): el aviso aparece y lo escrito se conserva`, async ({ page }) => {
      await montarRondas(page, { patch: f.r });
      await campos(page).mezcla.fill('5');
      await page.getByRole('button', { name: 'Revisar cambio' }).click();
      await expect(page.getByText(f.texto)).toBeVisible();
      await expect(campos(page).mezcla).toHaveValue('5');
    });
  }
});

test.describe('ficha: reservas de sala (F5)', () => {
  const VINCULABLE = (extra = {}) => ({ id: RID2, folio: 'R-2026-00008', estado: 'confirmada', inicio: '2026-12-19T15:00:00-05:00', fin: '2026-12-19T17:00:00-05:00', ...extra });

  test('vincular: lista las reservas del cliente sin proyecto, POST {id_reserva} y aviso', async ({ page }) => {
    const e = await montarFicha(page, { p: proyecto({ reservas: [] }) });
    const listadas = await simular(page, 'GET', '/reservas', json(200, [VINCULABLE(), VINCULABLE({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', folio: 'R-2026-00009', estado: 'pre_reservada', inicio: '2026-12-22T10:00:00-05:00', fin: '2026-12-22T12:00:00-05:00' })]));
    const posts = await simular(page, 'POST', `/proyectos/${PID}/reservas`, (r) => { e.p = proyecto({ reservas: [{ ...RESERVA, id: RID2, folio: 'R-2026-00008' }] }); return r.fulfill(json(200, e.p)); });
    await ficha(page);
    await expect(page.getByText('Sin reservas vinculadas.')).toBeVisible();
    await page.getByRole('button', { name: 'Vincular reserva' }).click();
    await expect(page.getByRole('heading', { name: /Vincular reserva/i, level: 2 })).toBeFocused();
    expect(listadas[0].url.searchParams.get('id_cliente')).toBe(U_CLI);
    expect(listadas[0].url.searchParams.get('sin_proyecto')).toBe('true');
    const sel = page.getByLabel('Reserva', { exact: true });
    await expect(sel.locator('option').first()).toContainText(/R-2026-00008 · 19 dic\.? 2026, 15:00–17:00 · /);
    await expect(page.getByText('Vincular no cambia el precio, las cuotas ni los pagos de la reserva.')).toBeVisible();
    await sinViolaciones(page);
    await sel.selectOption({ index: 0 });
    await page.getByRole('button', { name: 'Vincular reserva' }).last().click();
    await expect(page.getByText('Reserva R-2026-00008 vinculada al proyecto.')).toBeVisible();
    expect(posts[0].cuerpo).toEqual({ id_reserva: RID2 });
    await expect(panel(page, /F5 Reservas de sala/i)).toContainText('R-2026-00008');
  });

  test('sin reservas vinculables: el aviso toma el lugar del campo y no hay Primario', async ({ page }) => {
    await montarFicha(page, { p: proyecto({ reservas: [] }) });
    await simular(page, 'GET', '/reservas', json(200, []));
    await ficha(page);
    await page.getByRole('button', { name: 'Vincular reserva' }).click();
    await expect(page.getByText('Este cliente no tiene reservas sin proyecto para vincular.')).toBeVisible();
    await expect(page.getByLabel('Reserva', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Vincular reserva' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Volver a la ficha' })).toBeVisible();
  });

  test('409 reserva_no_vinculable: mensaje en el panel', async ({ page }) => {
    await montarFicha(page, { p: proyecto({ reservas: [] }) });
    await simular(page, 'GET', '/reservas', json(200, [VINCULABLE()]));
    await simular(page, 'POST', `/proyectos/${PID}/reservas`, errorCon(409, 'reserva_no_vinculable'));
    await ficha(page);
    await page.getByRole('button', { name: 'Vincular reserva' }).click();
    await page.getByRole('button', { name: 'Vincular reserva' }).last().click();
    await expect(page.getByText('Esa reserva no se puede vincular: es de otro cliente, está cancelada o ya pertenece a otro proyecto. Elige otra.')).toBeVisible();
  });

  test('desvincular: DELETE, "Desvinculando…" y aviso de que el precio y los pagos no cambian', async ({ page }) => {
    const e = await montarFicha(page);
    const borrados = await simular(page, 'DELETE', `/proyectos/${PID}/reservas/${RID}`, async (r) => { await new Promise((x) => setTimeout(x, 300)); e.p = proyecto({ reservas: [] }); await r.fulfill(json(200, e.p)); });
    await ficha(page);
    await page.getByRole('button', { name: 'Desvincular R-2026-00007' }).click();
    await expect(page.getByText('Desvinculando…')).toBeVisible();
    await expect(page.getByText('Reserva R-2026-00007 desvinculada. Su precio y sus pagos no cambian.')).toBeVisible();
    await expect(page.getByText('Sin reservas vinculadas.')).toBeVisible();
    expect(borrados).toHaveLength(1);
  });

  test('cliente con proyecto activo: "Reservar sala para este proyecto" lleva a /reservar?proy=', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', p: sinNotas(proyecto()) });
    await ficha(page);
    await expect(page.getByRole('link', { name: 'Reservar sala para este proyecto' })).toHaveAttribute('href', `/reservar?proy=${PID}`);
    await expect(page.getByRole('button', { name: /desvincular|vincular reserva/i })).toHaveCount(0);
  });

  test('cliente sin reservas vinculadas: "Sin reservas vinculadas." mas su enlace', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', p: sinNotas(proyecto({ reservas: [] })) });
    await ficha(page);
    await expect(page.getByText('Sin reservas vinculadas.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reservar sala para este proyecto' })).toBeVisible();
  });
});

test.describe('ficha: avisos, errores de carga y sin JS', () => {
  test('?aviso= acepta solo las claves de la lista cerrada', async ({ page }) => {
    await montarFicha(page);
    await ficha(page, '&aviso=proyecto-creado');
    await expect(page.getByText(/Proyecto P-2026-00012 creado\. Avisamos a .+ y a Luis Mora por correo\./)).toBeVisible();
    await ficha(page, '&aviso=proyecto-propuesto');
    await expect(page.getByText('Propuesta enviada. El estudio la revisará y te avisaremos por correo.')).toBeVisible();
    for (const clave of ['datos-guardados', 'fases-guardadas', 'temas-guardados']) {
      await ficha(page, `&aviso=${clave}`);
      await expect(page.getByText('Cambios guardados.')).toBeVisible();
    }
    await ficha(page, '&aviso=<b>hackeo</b>');
    await expect(page.locator('b', { hasText: 'hackeo' })).toHaveCount(0);
    await ficha(page, '&aviso=inventado');
    await expect(page.locator('body')).not.toContainText('inventado');
  });

  test('proyecto-creado sin ingeniero avisa solo al cliente', async ({ page }) => {
    await montarFicha(page, { p: proyecto({ ingeniero: null }) });
    await ficha(page, '&aviso=proyecto-creado');
    await expect(page.getByText(/Proyecto P-2026-00012 creado\. Avisamos a .+ por correo\./)).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/Avisamos a .+ y a .+ por correo/);
  });

  test('404 (ajeno, inexistente o tecnico no asignado): proyecto no encontrado con su salida', async ({ page }) => {
    await sesion(page, 'personal');
    await simular(page, 'GET', `/proyectos/${PID}`, errorApi(404, 'no_encontrado'));
    await ficha(page);
    await expect(page.getByText('[404] PROYECTO NO ENCONTRADO')).toBeVisible();
    await expect(page.getByText('No encontramos este proyecto.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a proyectos' }).first()).toHaveAttribute('href', '/app/proyectos/');
    await sinViolaciones(page);
    await page.goto('/app/proyectos/detalle');
    await expect(page.getByText('[404] PROYECTO NO ENCONTRADO')).toBeVisible(); // sin id tambien
  });

  for (const f of fallos('este proyecto')) {
    test(`fallo de carga ${f.n}`, async ({ page }) => {
      let cae = true;
      await sesion(page);
      await simular(page, 'GET', `/proyectos/${PID}`, (r) => (cae ? f.r(r) : r.fulfill(json(200, proyecto()))));
      await ficha(page);
      await expect(page.getByText(f.texto)).toBeVisible();
      if (f.enlace) await expect(page.getByRole('link', { name: 'Ir al acceso' })).toHaveAttribute('href', /volver=%2Fapp%2Fproyectos%2Fdetalle/);
      await sinViolaciones(page);
      if (f.reintentar) {
        cae = false;
        await page.getByRole('button', { name: 'Reintentar' }).click();
        await expect(page.getByRole('heading', { level: 1 })).toContainText('Proyecto P-2026-00012');
      }
    });
  }

  test('mientras carga: "Cargando proyecto…" con aria-busy', async ({ page }) => {
    await sesion(page);
    await simular(page, 'GET', `/proyectos/${PID}`, async (r) => { await new Promise((x) => setTimeout(x, 600)); await r.fulfill(json(200, proyecto())); });
    await ficha(page);
    await expect(page.getByText('Cargando proyecto…').first()).toBeVisible();
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Proyecto P-2026-00012');
  });

  test('con `null` explicito en lugar de claves omitidas la ficha tambien se pinta', async ({ page }) => {
    await montarFicha(page, { p: { ...proyecto(), ingeniero: null, nota: null, motivo_rechazo: null, fecha_entrega: null } });
    await ficha(page);
    await expect(panel(page, /F1 Proyecto/i)).toContainText('Sin asignar');
    await expect(panel(page, /F1 Proyecto/i)).toContainText('Sin fecha');
  });

  test.describe('sin JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('<noscript> en la ficha', async ({ page }) => {
      await page.goto(`/app/proyectos/detalle?id=${PID}`);
      await expect(page.getByText('Esta ficha necesita JavaScript. Actívalo en tu navegador y recarga la página.')).toBeVisible();
    });
  });
});

// =====================================================================================================================
// ALTA, PROPUESTA Y EDICION (RF-08-editar)
// =====================================================================================================================
const nombreFase = (page, n) => page.getByRole('group', { name: new RegExp(`^Fase ${n}:`) });
const nombreTema = (page, n) => page.getByRole('group', { name: new RegExp(`^Tema ${n}:`) });
const campoFase = (page, n, etiqueta = 'Nombre') => nombreFase(page, n).getByLabel(etiqueta, { exact: true });
const campoTema = (page, n, etiqueta = 'Nombre') => nombreTema(page, n).getByLabel(etiqueta, { exact: true });
async function montarForm(page, { rol = 'administrador', p = proyecto(), post, patch, putFases, putTemas } = {}) {
  const e = await montarFicha(page, { rol, p });
  const r = {};
  if (post) r.post = await simular(page, 'POST', '/proyectos', post);
  if (patch) r.patch = await simular(page, 'PATCH', `/proyectos/${PID}`, patch);
  if (putFases) r.fases = await simular(page, 'PUT', `/proyectos/${PID}/fases`, putFases);
  if (putTemas) r.temas = await simular(page, 'PUT', `/proyectos/${PID}/temas`, putTemas);
  return { e, ...r };
}
const rellenarAlta = async (page) => {
  await page.getByLabel(/^cliente/i).selectOption(U_CLI);
  await page.getByLabel('Nombre del proyecto').fill('  Disco de salsa  ');
  await page.getByLabel('Género').fill('Salsa');
  await campoTema(page, 1).fill('Intro');
  await campoTema(page, 1, 'Duración').fill('3:45');
};

test.describe('alta del Administrador (/app/proyectos/nuevo)', () => {
  for (const t of tamanos) {
    test(`formulario: plantilla de fases cargada, sin tema por defecto vacio y reglas de los campos a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarForm(page);
      await page.goto('/app/proyectos/nuevo');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nuevo proyecto');
      await expect(page.getByText('Ábrelo para un cliente con sus fases y sus temas. Queda activo al crearlo.')).toBeVisible();
      await expect(page.locator('.encabezado-indice')).toHaveText('[A19] PRODUCCIÓN / PROYECTOS');
      await expect(page.getByLabel(/^cliente/i)).toContainText('Ana Beat (Ana Pérez)');
      await expect(page.getByLabel(/^cliente/i)).toContainText('Beto Ríos');
      await expect(page.getByLabel('Nombre del proyecto')).toHaveAttribute('maxlength', '120');
      await expect(page.getByLabel('Género')).toHaveAttribute('maxlength', '60');
      await expect(page.getByLabel(/^fecha de entrega/i)).toHaveAttribute('type', 'date');
      await expect(page.getByLabel(/^fecha de entrega/i)).toHaveAttribute('min', '2026-11-15'); // hoy: no puede ser pasada
      await expect(page.getByLabel(/^ingeniero/i).locator('option').first()).toHaveText('Sin asignar');
      await expect(page.getByText('Le avisaremos por correo al asignarlo.')).toBeVisible();
      await expect(page.getByText('Te proponemos la plantilla del estudio. Cámbiala como necesites: el orden de la lista es el orden de trabajo.')).toBeVisible();
      for (const [i, nombre] of PLANTILLA.entries()) await expect(campoFase(page, i + 1)).toHaveValue(nombre);
      await expect(nombreFase(page, 1).getByLabel('Fecha límite')).toHaveAttribute('type', 'date');
      await expect(page.getByText('Opcional. No puede pasar de la fecha de entrega.').first()).toBeVisible();
      await expect(campoTema(page, 1)).toHaveValue('');
      await expect(campoTema(page, 1, 'Duración')).toHaveAttribute('inputmode', 'numeric');
      await expect(page.getByText('Aproximada, opcional. Por ejemplo 3:45.').first()).toBeVisible();
      await expect(page.getByText('Los temas (canciones) del proyecto. El avance se marca por tema en cada fase.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Crear proyecto' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', '/app/proyectos/');
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf08-alta-${t.nombre}.png`, fullPage: true });
    });
  }

  test('crear con la plantilla intacta omite `fases`; quita espacios, convierte m:ss a segundos y va a la ficha con su aviso', async ({ page }) => {
    const { post } = await montarForm(page, { post: json(201, proyecto({ ingeniero: null })) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Proyecto P-2026-00012');
    await expect(page.getByText(/Proyecto P-2026-00012 creado\. Avisamos a .+ por correo\./)).toBeVisible();
    expect(page.url()).toContain(`/app/proyectos/detalle?id=${PID}`);
    expect(post).toHaveLength(1);
    const c = post[0].cuerpo;
    expect(c).toMatchObject({ id_cliente: U_CLI, nombre: 'Disco de salsa', genero: 'Salsa' });
    expect(c.temas.map((x) => ({ nombre: x.nombre, duracion: x.duracion ?? null }))).toEqual([{ nombre: 'Intro', duracion: 225 }]);
    expect(c.fases).toBeUndefined(); // la plantilla es la de la API (precision 2)
    expect(c.fecha_entrega ?? null).toBeNull();
    expect(c.id_ingeniero ?? null).toBeNull();
  });

  test('con fases editadas, entrega e ingeniero: el cuerpo lleva fases en orden con su fecha limite', async ({ page }) => {
    const { post } = await montarForm(page, { post: json(201, proyecto()) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    await page.getByLabel(/^fecha de entrega/i).fill('2026-12-20');
    await expect(nombreFase(page, 1).getByLabel('Fecha límite')).toHaveAttribute('max', '2026-12-20');
    await expect(nombreFase(page, 1).getByLabel('Fecha límite')).toHaveAttribute('min', '2026-11-15');
    await page.getByLabel(/^ingeniero/i).selectOption(U_ING);
    await campoFase(page, 2).fill('Voces');
    await nombreFase(page, 2).getByLabel('Fecha límite').fill('2026-12-01');
    await page.getByRole('button', { name: 'Quitar Entregado' }).click();
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect.poll(() => post.length).toBe(1);
    const c = post[0].cuerpo;
    expect(c.fecha_entrega.slice(0, 10)).toBe('2026-12-20');
    expect(c.id_ingeniero).toBe(U_ING);
    expect(c.fases.map((f) => f.nombre)).toEqual(['Preproducción', 'Voces', 'Edición', 'Mezcla', 'Máster']);
    expect(c.fases[1].fecha_limite.slice(0, 10)).toBe('2026-12-01');
    expect(c.fases[0].fecha_limite ?? null).toBeNull();
  });

  test('validacion local: cliente, nombre, genero y tema vacios; no se envia nada', async ({ page }) => {
    const { post } = await montarForm(page, { post: json(201, proyecto()) });
    await page.goto('/app/proyectos/nuevo');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByText('Elige el cliente del proyecto.')).toBeVisible();
    await expect(page.getByText('Escribe el nombre del proyecto.')).toBeVisible();
    await expect(page.getByText('Escribe el género, por ejemplo «Salsa» o «Rock alternativo».')).toBeVisible();
    await expect(page.getByText('Escribe el nombre del tema.')).toBeVisible();
    await expect(page.getByLabel('Nombre del proyecto')).toHaveAttribute('aria-invalid', 'true');
    await sinViolaciones(page);
    expect(post).toHaveLength(0);
    // maxlength fijo (spec): el navegador corta en 120 y 60 (antes la prueba esperaba el error local: error de la prueba).
    await expect(page.getByLabel('Nombre del proyecto')).toHaveAttribute('maxlength', '120');
    await expect(page.getByLabel('Género')).toHaveAttribute('maxlength', '60');
    await page.getByLabel('Nombre del proyecto').fill('x'.repeat(121));
    await page.getByLabel('Género').fill('y'.repeat(61));
    await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('x'.repeat(120));
    await expect(page.getByLabel('Género')).toHaveValue('y'.repeat(60));
  });

  test('un 422 datos_invalidos de la API con detalles.campo marca el campo y da el aviso resumen', async ({ page }) => {
    const { post } = await montarForm(page, { post: errorCon(422, 'datos_invalidos', { campo: 'nombre' }) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect.poll(() => post.length).toBe(1);
    await expect(page.getByText('Revisa los datos marcados.')).toBeVisible();
    await expect(page.getByLabel('Nombre del proyecto')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Nombre del proyecto')).toHaveValue(/Disco de salsa/) // lo escrito se conserva;
  });

  test('nombres repetidos sin distinguir mayusculas en fases y temas; fase sin nombre o de mas de 60', async ({ page }) => {
    const { post } = await montarForm(page, { post: json(201, proyecto()) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    await campoFase(page, 3).fill('mezcla'); // ya hay «Mezcla»
    await page.getByRole('button', { name: 'Añadir tema' }).click();
    await campoTema(page, 2).fill('INTRO'); // ya hay «Intro»
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByText(/Ya hay una fase llamada «(mezcla|Mezcla)»\. Usa otro nombre\./).first()).toBeVisible();
    await expect(page.getByText(/Ya hay un tema llamado «(INTRO|Intro)»\. Usa otro nombre\./).first()).toBeVisible();
    await campoFase(page, 3).fill('');
    await campoFase(page, 4).fill('z'.repeat(61));
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByText('Escribe el nombre de la fase.')).toBeVisible();
    await expect(page.getByText('El nombre admite hasta 60 caracteres.').first()).toBeVisible();
    expect(post).toHaveLength(0);
  });

  test('duracion: formato m:ss, de 0:01 a 60:00', async ({ page }) => {
    const { post } = await montarForm(page, { post: json(201, proyecto()) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    const d = campoTema(page, 1, 'Duración');
    for (const malo of ['abc', '3:75', '-1:00', '1:2:3']) {
      await d.fill(malo);
      await page.getByRole('button', { name: 'Crear proyecto' }).click();
      await expect(page.getByText('Escribe la duración en minutos y segundos, por ejemplo 3:45.'), malo).toBeVisible();
    }
    for (const fuera of ['0:00', '60:01', '61:00']) {
      await d.fill(fuera);
      await page.getByRole('button', { name: 'Crear proyecto' }).click();
      await expect(page.getByText('La duración va de 0:01 a 60:00.'), fuera).toBeVisible();
    }
    expect(post).toHaveLength(0);
    for (const [txt, seg] of [['0:01', 1], ['60:00', 3600], ['3:45', 225], ['', null]]) {
      const antes = post.length;
      await d.fill(txt);
      await page.getByRole('button', { name: 'Crear proyecto' }).click();
      await expect.poll(() => post.length, txt).toBe(antes + 1);
      expect(post.at(-1).cuerpo.temas[0].duracion ?? null, txt).toBe(seg); // vacia: opcional
      await page.waitForURL(/\/app\/proyectos\/detalle\?id=/); // la isla navega tras el 201; antes el goto chocaba con esa navegacion
      await page.goto('/app/proyectos/nuevo');
      await rellenarAlta(page);
    }
  });

  test('fecha pasada: "Elige una fecha de hoy en adelante." bajo la entrega y bajo la fecha limite', async ({ page }) => {
    const { post } = await montarForm(page, { post: json(201, proyecto()) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    await page.getByLabel(/^fecha de entrega/i).fill('2026-11-14');
    await nombreFase(page, 2).getByLabel('Fecha límite').fill('2026-11-01');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByText('Elige una fecha de hoy en adelante.')).toHaveCount(2);
    expect(post).toHaveLength(0);
  });

  test('reordenar sin arrastrar: Subir/Bajar con foco estable, limites aria-disabled y aviso de posicion', async ({ page }) => {
    await montarForm(page);
    await page.goto('/app/proyectos/nuevo');
    await expect(nombreFase(page, 1).getByRole('button', { name: 'Subir Preproducción' })).toHaveAttribute('aria-disabled', 'true');
    await expect(nombreFase(page, 6).getByRole('button', { name: 'Bajar Entregado' })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('01', { exact: true }).first()).toBeVisible();
    const bajar = page.getByRole('button', { name: 'Bajar Preproducción' });
    await bajar.focus();
    await page.keyboard.press('Enter');
    await expect(campoFase(page, 1)).toHaveValue('Grabación');
    await expect(campoFase(page, 2)).toHaveValue('Preproducción');
    await expect(bajar).toBeFocused(); // el foco sigue en el mismo boton de esa fila
    await expect(page.getByRole('status').filter({ hasText: 'Preproducción pasó a la posición 2 de 6.' })).toBeVisible();
    await page.getByRole('button', { name: 'Subir Preproducción' }).click();
    await expect(campoFase(page, 1)).toHaveValue('Preproducción');
    await sinViolaciones(page);
  });

  test('anadir y quitar filas: foco, minimo de uno y maximo de 12 fases', async ({ page }) => {
    await montarForm(page);
    await page.goto('/app/proyectos/nuevo');
    await page.getByRole('button', { name: 'Añadir fase' }).click();
    await expect(campoFase(page, 7)).toBeFocused(); // foco al NOMBRE de la fila nueva
    for (let i = 8; i <= 12; i++) await page.getByRole('button', { name: 'Añadir fase' }).click();
    await expect(page.getByRole('button', { name: 'Añadir fase' })).toHaveCount(0);
    await expect(page.getByText('Máximo 12 fases.')).toBeVisible();
    await page.getByRole('button', { name: /^Quitar / }).first().click();
    await expect(page.getByRole('button', { name: 'Añadir fase' })).toBeFocused(); // al quitar, foco a "Añadir"
    while ((await page.getByRole('group', { name: /^Fase \d+:/ }).count()) > 1) await page.getByRole('button', { name: /^Quitar / }).first().click();
    await expect(page.getByRole('group', { name: /^Fase \d+:/ })).toHaveCount(1);
    await expect(page.getByText('Al menos una fase.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Quitar / })).toHaveCount(0); // con una sola fila no se muestra Quitar
    await expect(page.getByText('Al menos un tema.')).toBeVisible();
  });

  test('errores del servidor: 404 del cliente, 422 ingeniero, fecha y fila con fecha fuera de la entrega', async ({ page }) => {
    let respuesta;
    await montarForm(page, { post: (r) => r.fulfill(respuesta) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    await page.getByLabel(/^fecha de entrega/i).fill('2026-12-20');
    await nombreFase(page, 2).getByLabel('Fecha límite').fill('2026-12-10');
    const enviar = () => page.getByRole('button', { name: 'Crear proyecto' }).click();
    respuesta = errorCon(404, 'no_encontrado');
    await enviar();
    await expect(page.getByText('No encontramos a ese cliente. Elige otro de la lista.')).toBeVisible();
    respuesta = errorCon(422, 'ingeniero_no_valido', { campo: 'id_ingeniero' });
    await enviar();
    await expect(page.getByText('Esa persona ya no puede ser ingeniero: elige a alguien del personal o un administrador, o deja el proyecto sin asignar.')).toBeVisible();
    respuesta = errorCon(422, 'fecha_invalida', { campo: 'fecha_entrega' });
    await enviar();
    await expect(page.getByText('Elige una fecha de hoy en adelante.')).toBeVisible();
    respuesta = errorCon(422, 'fecha_fuera_de_entrega', { campo: 'fases', indice: 1 });
    await enviar();
    await expect(nombreFase(page, 2).getByText(/La fecha límite no puede ser posterior a la entrega \(.+\)\./)).toBeVisible();
    await expect(nombreFase(page, 2).getByLabel('Fecha límite')).toHaveAttribute('aria-invalid', 'true');
    await sinViolaciones(page);
  });

  test('422 sin codigo propio: resumen "Revisa los datos marcados." con enlace al campo, o el generico', async ({ page }) => {
    let respuesta;
    await montarForm(page, { post: (r) => r.fulfill(respuesta) });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    respuesta = errorCon(422, 'datos_invalidos', { campo: 'temas', indice: 0 });
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByText('Revisa los datos marcados.')).toBeVisible();
    await expect(page.locator(':focus')).toContainText('Revisa los datos marcados.'); // el foco va al resumen
    await expect(page.getByRole('link', { name: /tema|nombre/i }).first()).toBeVisible();
    respuesta = errorCon(422, 'datos_invalidos');
    await page.getByRole('button', { name: 'Crear proyecto' }).click();
    await expect(page.getByText('Algo en el proyecto no es válido. Revisa los datos.')).toBeVisible();
  });

  for (const f of fallos('tus proyectos')) {
    test(`al crear (${f.n}): "Tu proyecto no se guardó", lo escrito se conserva y no hay "Reintentar"`, async ({ page }) => {
      await montarForm(page, { post: f.r });
      await page.goto('/app/proyectos/nuevo');
      await rellenarAlta(page);
      await page.getByRole('button', { name: 'Crear proyecto' }).click();
      await expect(page.getByText(/Tu proyecto no se guardó/)).toBeVisible();
      await expect(page.getByLabel('Género')).toHaveValue('Salsa');
      await expect(campoTema(page, 1)).toHaveValue('Intro');
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
      if (f.enlace) await expect(page.getByRole('link', { name: 'Ir al acceso' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Crear proyecto' })).toBeEnabled();
    });
  }

  test('enviando: el Primario en carga y "Cancelar" deshabilitado; una sola peticion con doble clic', async ({ page }) => {
    const { post } = await montarForm(page, { post: async (r) => { await new Promise((x) => setTimeout(x, 500)); await r.fulfill(json(201, proyecto())); } });
    await page.goto('/app/proyectos/nuevo');
    await rellenarAlta(page);
    await page.getByRole('button', { name: 'Crear proyecto' }).dblclick();
    await expect(page.getByRole('button', { name: 'Creando…' })).toBeDisabled();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Proyecto P-2026-00012');
    expect(post).toHaveLength(1);
  });

  test('listas que no cargan o sin clientes', async ({ page }) => {
    await sesion(page);
    await simular(page, 'GET', '/usuarios', (r) => r.fulfill(new URL(r.request().url()).searchParams.get('rol') === 'cliente' ? errorApi(503, 'x') : json(200, [])));
    await page.goto('/app/proyectos/nuevo');
    await expect(page.getByText('No pudimos cargar los clientes.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Crear proyecto' })).toBeDisabled();
    const sin = await page.context().newPage();
    await sesion(sin);
    await simular(sin, 'GET', '/usuarios', json(200, []));
    await sin.goto('/app/proyectos/nuevo');
    await expect(sin.getByText('Aún no hay clientes registrados. El cliente necesita una cuenta para tener proyectos.')).toBeVisible();
  });

  test('un ingeniero o un cliente no entran al alta: 403', async ({ page }) => {
    for (const rol of ['personal', 'cliente']) {
      const pag = await page.context().newPage();
      await montarForm(pag, { rol });
      await pag.goto('/app/proyectos/nuevo');
      await expect(pag.getByText('[403]')).toBeVisible();
      await expect(pag.getByRole('button', { name: 'Crear proyecto' })).toHaveCount(0);
    }
  });

  test.describe('sin JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('<noscript> en el alta, la propuesta y la edicion', async ({ page }) => {
      for (const ruta of ['/app/proyectos/nuevo', '/app/proyectos/proponer', `/app/proyectos/editar?id=${PID}&parte=datos`]) {
        await page.goto(ruta);
        await expect(page.getByText('Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página.'), ruta).toBeVisible();
      }
    });
  });
});

test.describe('propuesta del cliente (/app/proyectos/proponer)', () => {
  test('formulario del cliente: sin cliente, ingeniero ni fases; NOTA y fecha deseada; envia y va a la ficha', async ({ page }) => {
    const consola = vigilarConsola(page);
    const { post } = await montarForm(page, { rol: 'cliente', post: json(201, sinNotas(propuesto())) });
    await page.goto('/app/proyectos/proponer');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Propón tu proyecto');
    await expect(page.getByText('Cuéntanos qué quieres grabar. El estudio revisará tu propuesta y te avisará por correo.')).toBeVisible();
    await expect(page.locator('.encabezado-indice')).toHaveText('[P6] PRODUCCIÓN / MIS PROYECTOS');
    await expect(page.getByLabel(/^cliente/i)).toHaveCount(0);
    await expect(page.getByLabel(/^ingeniero/i)).toHaveCount(0);
    await expect(page.getByRole('group', { name: /^Fase \d+:/ })).toHaveCount(0);
    await expect(page.getByLabel(/fecha de entrega deseada/i)).toBeVisible();
    await expect(page.getByLabel('Nota', { exact: true })).toHaveAttribute('maxlength', '1000');
    await expect(page.getByText('Opcional. Referencias, formato o lo que el estudio deba saber.')).toBeVisible();
    await sinViolaciones(page);
    await page.getByLabel('Nombre del proyecto').fill('Disco de salsa');
    await page.getByLabel('Género').fill('Salsa');
    await campoTema(page, 1).fill('Intro');
    await page.getByLabel('Nota', { exact: true }).fill('Quiero guitarras limpias.');
    await page.getByRole('button', { name: 'Enviar propuesta' }).click();
    await expect(page.getByText('Propuesta enviada. El estudio la revisará y te avisaremos por correo.')).toBeVisible();
    expect(page.url()).toContain(`/app/proyectos/detalle?id=${PID}`);
    expect(post[0].cuerpo.id_cliente).toBeUndefined();
    expect(post[0].cuerpo.id_ingeniero).toBeUndefined();
    expect(post[0].cuerpo.fases).toBeUndefined();
    expect(post[0].cuerpo).toMatchObject({ nombre: 'Disco de salsa', genero: 'Salsa', nota: 'Quiero guitarras limpias.' });
    expect(post[0].cuerpo.temas.map((x) => x.nombre)).toEqual(['Intro']);
    expect(consola).toEqual([]);
    await page.screenshot({ path: 'pruebas/capturas/rf08-propuesta-1440.png', fullPage: true });
  });

  test('la nota de mas de 1000: maxlength fijo y un 422 de la API marca la nota', async ({ page }) => {
    const { post } = await montarForm(page, { rol: 'cliente', post: errorCon(422, 'datos_invalidos', { campo: 'nota' }) });
    await page.goto('/app/proyectos/proponer');
    await page.getByLabel('Nombre del proyecto').fill('Disco');
    await page.getByLabel('Género').fill('Rock');
    await campoTema(page, 1).fill('Tema');
    const nota = page.getByLabel('Nota', { exact: true });
    await expect(nota).toHaveAttribute('maxlength', '1000');
    await nota.fill('x'.repeat(1001));
    await expect(nota).toHaveValue('x'.repeat(1000)); // el navegador corta (antes la prueba esperaba el error local: error de la prueba)
    await page.getByRole('button', { name: 'Enviar propuesta' }).click();
    await expect.poll(() => post.length).toBe(1);
    await expect(page.getByText('Revisa los datos marcados.')).toBeVisible();
    await expect(nota).toHaveAttribute('aria-invalid', 'true');
    await expect(nota).toHaveValue('x'.repeat(1000));
  });

  test('un Administrador no propone: 403', async ({ page }) => {
    await montarForm(page);
    await page.goto('/app/proyectos/proponer');
    await expect(page.getByText('[403]')).toBeVisible();
  });
});

test.describe('edicion (/app/proyectos/editar?id=&parte=)', () => {
  const editar = (page, parte) => page.goto(`/app/proyectos/editar?id=${PID}&parte=${parte}`);

  test('datos: llega prellenado; solo envia lo cambiado, la entrega solo si cambio, e ingeniero null con "Sin asignar"', async ({ page }) => {
    const { patch } = await montarForm(page, { patch: json(200, proyecto()) });
    await editar(page, 'datos');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar datos');
    await expect(page.locator('.encabezado-descripcion')).toContainText('Disco de salsa · Ana Beat (Ana Pérez)');
    await expect(page.getByLabel('Nombre del proyecto')).toHaveValue('Disco de salsa');
    await expect(page.getByLabel('Género')).toHaveValue('Salsa');
    await expect(page.getByLabel(/^fecha de entrega/i)).toHaveValue('2026-12-20');
    await expect(page.getByLabel(/^ingeniero/i)).toHaveValue(U_ING);
    await expect(page.getByLabel('Nota', { exact: true })).toHaveValue('Quiero un sonido cálido.');
    await expect(page.getByLabel(/^cliente/i)).toHaveCount(0); // no se cambia despues
    await sinViolaciones(page);
    await page.getByLabel('Nombre del proyecto').fill('Disco de salsa II');
    await page.getByLabel(/^ingeniero/i).selectOption({ label: 'Sin asignar' });
    await page.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(patch[0].cuerpo.nombre).toBe('Disco de salsa II');
    expect(patch[0].cuerpo.id_ingeniero).toBeNull();
    expect(patch[0].cuerpo.fecha_entrega).toBeUndefined(); // no cambio: no se envia
  });

  test('datos: "Cancelar" vuelve a la ficha sin guardar', async ({ page }) => {
    const { patch } = await montarForm(page, { patch: json(200, proyecto()) });
    await editar(page, 'datos');
    await page.getByLabel('Nombre del proyecto').fill('Otro');
    await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
    expect(patch).toHaveLength(0);
  });

  test('datos: 422 fecha_fuera_de_entrega va bajo FECHA DE ENTREGA con la explicacion', async ({ page }) => {
    await montarForm(page, { patch: errorCon(422, 'fecha_fuera_de_entrega', { campo: 'fecha_entrega' }) });
    await editar(page, 'datos');
    await page.getByLabel(/^fecha de entrega/i).fill('2026-11-20');
    await page.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(page.getByText('Hay fases con fecha límite posterior a esta entrega. Cambia primero esas fechas o elige una entrega más tardía.')).toBeVisible();
    await expect(page.getByLabel(/^fecha de entrega/i)).toHaveAttribute('aria-invalid', 'true');
  });

  test('datos: 422 ingeniero_no_valido recarga la lista y avisa bajo INGENIERO', async ({ page }) => {
    await montarForm(page, { patch: errorCon(422, 'ingeniero_no_valido', { campo: 'id_ingeniero' }) });
    await editar(page, 'datos');
    await page.getByLabel(/^ingeniero/i).selectOption({ label: 'Carla Soto' });
    await page.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(page.getByText('Esa persona ya no puede ser ingeniero: elige a alguien del personal o un administrador, o deja el proyecto sin asignar.')).toBeVisible();
  });

  test('cliente con su propuesta: edita datos y temas; sin ingeniero; 409 deja el formulario en lectura', async ({ page }) => {
    const m = await montarForm(page, { rol: 'cliente', p: sinNotas(propuesto()), patch: (r) => r.fulfill(errorCon(409, 'estado_no_valido')) });
    await editar(page, 'datos');
    await expect(page.getByLabel(/^ingeniero/i)).toHaveCount(0);
    await expect(page.getByLabel(/fecha de entrega deseada/i)).toBeVisible();
    await page.getByLabel('Nombre del proyecto').fill('Mi disco');
    m.e.p = sinNotas(proyecto()); // mientras tanto el estudio la acepto
    await page.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(page.getByText('Tu propuesta ya no se puede editar: el estudio la aceptó.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver mi proyecto' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
    await expect(page.getByRole('button', { name: 'Guardar datos' })).toHaveCount(0);
    await sinViolaciones(page);
  });

  test('un ingeniero no edita: 403 con su texto; un cliente con proyecto activo tampoco', async ({ page }) => {
    await montarForm(page, { rol: 'personal' });
    await editar(page, 'datos');
    await expect(page.getByText('[403] SIN PERMISO')).toBeVisible();
    await expect(page.getByText('Solo el Administrador edita los datos, las fases y los temas.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a proyectos' }).first()).toBeVisible();
    await sinViolaciones(page);
    const cli = await page.context().newPage();
    await montarForm(cli, { rol: 'cliente', p: sinNotas(proyecto()) });
    await editar(cli, 'datos');
    await expect(cli.getByText('[403] SIN PERMISO')).toBeVisible();
    await expect(cli.getByText('Esta propuesta ya no se puede editar.')).toBeVisible();
    const fases = await page.context().newPage();
    await montarForm(fases, { rol: 'cliente', p: sinNotas(propuesto()) });
    await editar(fases, 'fases');
    await expect(fases.getByText('[403]')).toBeVisible(); // `parte=fases` solo es del Administrador
  });

  test('404: proyecto ajeno o inexistente', async ({ page }) => {
    await sesion(page);
    await simular(page, 'GET', `/proyectos/${PID}`, errorApi(404, 'no_encontrado'));
    await editar(page, 'datos');
    await expect(page.getByText('[404] PROYECTO NO ENCONTRADO')).toBeVisible();
    await expect(page.getByText('No encontramos este proyecto.')).toBeVisible();
  });

  test('fases: filas con su id, renombrar y mover conservan el id y el PUT lleva el orden', async ({ page }) => {
    const { fases } = await montarForm(page, { p: proyectoSinVencidas(), putFases: json(200, proyecto()) });
    await editar(page, 'fases');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar fases');
    await expect(campoFase(page, 2)).toHaveValue('Grabación');
    await expect(nombreFase(page, 3).getByLabel('Fecha límite')).toHaveValue('2026-12-01');
    await campoFase(page, 1).fill('Pre-producción');
    await page.getByRole('button', { name: 'Bajar Pre-producción' }).click();
    await campoFase(page, 6).fill('Entrega'); // la ultima; la 6 sigue siendo Entregado -> Entrega
    await page.getByRole('button', { name: 'Añadir fase' }).click();
    await campoFase(page, 7).fill('Bonus');
    await sinViolaciones(page);
    await page.getByRole('button', { name: 'Guardar fases' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    const cuerpo = fases[0].cuerpo.fases;
    expect(cuerpo.map((f) => f.nombre)).toEqual(['Grabación', 'Pre-producción', 'Edición', 'Mezcla', 'Máster', 'Entrega', 'Bonus']);
    expect(cuerpo.map((f) => f.id)).toEqual(['f2', 'f1', 'f3', 'f4', 'f5', 'f6', undefined]);
    expect(cuerpo[2].fecha_limite.slice(0, 10)).toBe('2026-12-01');
  });

  test('fases con avance: "Quitar" aria-disabled con su ayuda y se pueden renombrar o mover', async ({ page }) => {
    await montarForm(page);
    await editar(page, 'fases');
    for (const [n, nombre] of [[1, 'Preproducción'], [2, 'Grabación'], [3, 'Edición']]) {
      await expect(nombreFase(page, n).getByRole('button', { name: `Quitar ${nombre}` })).toHaveAttribute('aria-disabled', 'true');
      await expect(nombreFase(page, n)).toContainText('Tiene avance: no se puede quitar. Puedes renombrarla o moverla.');
    }
    await expect(nombreFase(page, 4).getByRole('button', { name: 'Quitar Mezcla' })).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('button', { name: 'Quitar Preproducción' }).click({ force: true }); // aria-disabled: no hace nada
    await expect(campoFase(page, 1)).toHaveValue('Preproducción');
    await page.getByRole('button', { name: 'Quitar Mezcla' }).click();
    await expect(page.getByRole('group', { name: /^Fase \d+:/ })).toHaveCount(5);
  });

  test('fases: 409 fase_con_avance devuelve la fila a su sitio con "Quitar" deshabilitado', async ({ page }) => {
    await montarForm(page, { p: proyectoSinVencidas(), putFases: errorCon(409, 'fase_con_avance') });
    await editar(page, 'fases');
    await page.getByRole('button', { name: 'Quitar Mezcla' }).click();
    await page.getByRole('button', { name: 'Guardar fases' }).click();
    await expect(page.getByText(/Mezcla ya tiene avance: no se puede quitar\. Lo volvimos a poner en la lista\./)).toBeVisible();
    await expect(campoFase(page, 4)).toHaveValue('Mezcla');
    await expect(nombreFase(page, 4).getByRole('button', { name: 'Quitar Mezcla' })).toHaveAttribute('aria-disabled', 'true');
  });

  test('fases: 422 fecha_fuera_de_entrega y fecha_invalida bajo la fila', async ({ page }) => {
    let respuesta;
    await montarForm(page, { p: proyectoSinVencidas(), putFases: (r) => r.fulfill(respuesta) });
    await editar(page, 'fases');
    respuesta = errorCon(422, 'fecha_fuera_de_entrega', { campo: 'fases', indice: 2 });
    await page.getByRole('button', { name: 'Guardar fases' }).click();
    await expect(nombreFase(page, 3).getByText(/La fecha límite no puede ser posterior a la entrega \(.+\)\./)).toBeVisible();
    respuesta = errorCon(422, 'fecha_invalida', { campo: 'fases', indice: 2 });
    await page.getByRole('button', { name: 'Guardar fases' }).click();
    await expect(nombreFase(page, 3).getByText('Elige una fecha de hoy en adelante.')).toBeVisible();
  });

  test('temas: duracion en m:ss con sus segundos, ids conservados y aviso al volver', async ({ page }) => {
    const { temas } = await montarForm(page, { putTemas: json(200, proyecto()) });
    await editar(page, 'temas');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar temas');
    await expect(campoTema(page, 1, 'Duración')).toHaveValue('3:45');
    await expect(campoTema(page, 2, 'Duración')).toHaveValue('');
    await campoTema(page, 2).fill('Verso 1');
    await campoTema(page, 2, 'Duración').fill('2:10');
    await page.getByRole('button', { name: 'Añadir tema' }).click();
    await expect(campoTema(page, 3)).toBeFocused();
    await campoTema(page, 3).fill('Puente');
    await page.getByRole('button', { name: 'Guardar temas' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
    expect(temas[0].cuerpo.temas.map((t) => ({ id: t.id, nombre: t.nombre, duracion: t.duracion ?? null }))).toEqual([
      { id: 't1', nombre: 'Intro', duracion: 225 },
      { id: 't2', nombre: 'Verso 1', duracion: 130 },
      { id: undefined, nombre: 'Puente', duracion: null },
    ]);
  });

  test('temas con avance: "Quitar" aria-disabled con "renombrarlo"; 409 tema_con_avance; 50 temas son el maximo', async ({ page }) => {
    await montarForm(page, { putTemas: errorCon(409, 'tema_con_avance') });
    await editar(page, 'temas');
    await expect(nombreTema(page, 1).getByRole('button', { name: 'Quitar Intro' })).toHaveAttribute('aria-disabled', 'true');
    await expect(nombreTema(page, 1)).toContainText('Tiene avance: no se puede quitar. Puedes renombrarlo o moverlo.');
    await page.getByRole('button', { name: 'Añadir tema' }).click();
    await campoTema(page, 3).fill('Nuevo');
    await page.getByRole('button', { name: 'Quitar Nuevo' }).click();
    await page.getByRole('button', { name: 'Guardar temas' }).click();
    await expect(page.getByText(/ya tiene avance: no se puede quitar\. Lo volvimos a poner en la lista\./)).toBeVisible();
    const muchos = await page.context().newPage();
    const temas = Array.from({ length: 50 }, (_, i) => ({ id: `t${i + 1}`, nombre: `Tema ${i + 1}`, duracion: null, avance: [] }));
    await montarForm(muchos, { p: proyecto({ temas, avance: { hechas: 0, total: 300 } }) });
    await editar(muchos, 'temas');
    await expect(muchos.getByRole('button', { name: 'Añadir tema' })).toHaveCount(0);
    await expect(muchos.getByText('Máximo 50 temas.')).toBeVisible();
  });

  test('temas: 422 por fila (indice) bajo su fila y 401/503/red/no JSON conservan lo escrito', async ({ page }) => {
    let respuesta;
    await montarForm(page, { putTemas: (r) => (typeof respuesta === 'function' ? respuesta(r) : r.fulfill(respuesta)) });
    await editar(page, 'temas');
    respuesta = errorCon(422, 'datos_invalidos', { campo: 'temas', indice: 1 });
    await page.getByRole('button', { name: 'Guardar temas' }).click();
    await expect(page.getByText('Revisa los datos marcados.')).toBeVisible();
    for (const f of fallos('tus proyectos')) {
      respuesta = f.r;
      await campoTema(page, 2).fill(`Verso ${f.n}`);
      await page.getByRole('button', { name: 'Guardar temas' }).click();
      await expect(page.getByText(/Tu proyecto no se guardó/), f.n).toBeVisible();
      await expect(campoTema(page, 2)).toHaveValue(`Verso ${f.n}`);
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    }
  });

  test('409 del cliente al editar los temas de una propuesta que ya no lo es', async ({ page }) => {
    const { e } = await montarForm(page, { rol: 'cliente', p: sinNotas(propuesto()), putTemas: errorCon(409, 'estado_no_valido') });
    await editar(page, 'temas');
    await expect(campoTema(page, 1)).toHaveValue('Intro'); // el formulario ya cargo la propuesta; antes el cambio de e.p corria contra la carga
    e.p = sinNotas(propuesto({ estado: 'rechazado', motivo_rechazo: 'No.' }));
    await page.getByRole('button', { name: 'Guardar temas' }).click();
    await expect(page.getByText('Tu propuesta ya no se puede editar: el estudio la rechazó.')).toBeVisible();
  });

  test('a 390 px: una columna, botones de icono en una linea debajo y sin desborde', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await montarForm(page);
    await editar(page, 'fases');
    expect(await sinDesborde(page)).toBe(true);
    const nombre = await campoFase(page, 1).boundingBox();
    const subir = await nombreFase(page, 1).getByRole('button', { name: 'Subir Preproducción' }).boundingBox();
    expect(subir.y).toBeGreaterThan(nombre.y + nombre.height - 1); // el boton va debajo, no al lado
    expect(subir.height).toBeGreaterThanOrEqual(44);
    await sinViolaciones(page);
    await page.screenshot({ path: 'pruebas/capturas/rf08-editar-fases-390.png', fullPage: true });
  });
});

// =====================================================================================================================
// RESERVAR CON PROYECTO (ampliacion RF-08 de RF-04-reservar)
// =====================================================================================================================
test.describe('reservar: selector de proyecto', () => {
  const R1 = '99999999-9999-4999-8999-999999999999';
  const INI = '2026-11-19T10:00:00-05:00';
  const FIN_RESERVA = '2026-11-19T12:00:00-05:00';
  const SERV = [{ id: 's1', nombre: 'Grabación', categoria: 'grabacion', ocupa_sala: true, tarifa_hora: '120.00', monto_fijo: '0.00', especialistas_por_defecto: [], activo: true }];
  const SIM = { lineas: [{ concepto: 'Grabación', cantidad: '2.0', unidad: 'hora', monto: '240.00' }], recargos: [], total: '240.00', anticipo: '120.00', porcentaje_adelanto: 50 };
  const RESERVA_CREADA = (extra = {}) => ({ id: R1, folio: 'R-2026-00013', estado: 'pre_reservada', motivo_cancelacion: null, inicio: INI, fin: FIN_RESERVA, fin_buffer: '2026-11-19T12:30:00-05:00', sala: 'La Molina', servicio: 'Grabación', especialistas: [], precio: SIM, cuotas: [], vence_pago: '2026-11-17T10:00:00-05:00', ...extra });
  const PASO4 = (extra = '') => `/reservar/confirmar/?inicio=${encodeURIComponent(INI)}&duracion=120&sala=sala-1&servicio=s1${extra}`;
  const ACTIVOS = [resumen(), resumen({ id: P2, folio: 'P-2026-00020', nombre: 'Single de verano', ingeniero: null })];

  const CON_PROYECTO = { proyecto: { id: PID, folio: 'P-2026-00012', nombre: 'Disco de salsa' } };
  async function montarReserva(page, { proyectos = json(200, ACTIVOS), listo = RESERVA_CREADA(CON_PROYECTO), crear = (r) => r.fulfill(json(201, listo)) } = {}) {
    await page.clock.setFixedTime(AHORA);
    await conSesion(page);
    await silenciarApi(page);
    await page.route(`${API}/perfil`, (r) => r.fulfill(perfil()));
    await page.route(`${API}/salas`, (r) => r.fulfill(json(200, [{ id: 'sala-1', nombre: 'La Molina' }])));
    await page.route(`${API}/disponibilidad?**`, (r) => r.fulfill(json(200, { limites: { desde: '2026-11-16T10:00:00-05:00', hasta: '2026-12-15T10:00:00-05:00' }, franjas: [{ id: 'f1', inicio: '2026-11-19T10:00:00-05:00', fin: '2026-11-19T14:00:00-05:00' }], ocupados: [], cierres: [], dias: ['16', '17', '18', '19', '20', '21', '22'].map((d) => ({ fecha: `2026-11-${d}`, minutos_libres: d === '19' ? 240 : 0 })) })));
    await page.route(`${API}/impuestos`, (r) => r.fulfill(json(200, { porcentaje_igv: '18.00', precios_incluyen_igv: true })));
    await page.route(`${API}/servicios`, (r) => r.fulfill(json(200, SERV)));
    await page.route(`${API}/especialistas`, (r) => r.fulfill(json(200, [])));
    await page.route(`${API}/equipos/disponibles?**`, (r) => r.fulfill(json(200, [])));
    await page.route(`${API}/tecnicos/disponibles?**`, (r) => r.fulfill(json(200, [])));
    await page.route(`${API}/simulaciones`, (r) => r.fulfill(json(200, SIM)));
    await page.route(`${API}/textos-legales`, (r) => r.fulfill(json(200, [{ tipo: 'condiciones_contratacion', version: '1.0.0', tipo_cambio: 'mayor', vigente_desde: '2026-11-01T00:00:00-05:00', resumenes: { reserva: 'Pagas el adelanto para confirmar.' }, programada: false }])));
    const consultas = await simular(page, 'GET', '/proyectos', proyectos);
    const envios = [];
    await page.route(`${API}/reservas`, (r) => { envios.push(r.request().postDataJSON()); return crear(r); });
    await page.route(`${API}/reservas/${R1}`, (r) => r.fulfill(json(200, listo)));
    return { consultas, envios };
  }
  const campo = (page) => page.getByLabel('Proyecto', { exact: true });
  const confirmar = async (page) => {
    await page.getByRole('checkbox', { name: /Acepto las Condiciones de contratación/ }).check();
    await page.getByRole('button', { name: 'Confirmar reserva' }).click();
  };

  for (const t of tamanos) {
    test(`04: PROYECTO opcional con "Sin proyecto" y "{folio} · {nombre}" por cada activo a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      const { consultas } = await montarReserva(page);
      await page.goto(PASO4());
      await expect(campo(page).locator('option')).toHaveText(['Sin proyecto', 'P-2026-00012 · Disco de salsa', 'P-2026-00020 · Single de verano']);
      await expect(campo(page)).toHaveValue('');
      expect(consultas[0].url.searchParams.get('estado')).toBe('activo');
      await expect(page.getByText('Opcional. Vincula esta sesión a uno de tus proyectos activos. No cambia el precio.')).toBeVisible();
      // va antes de QUÉ NECESITAS
      const y1 = (await campo(page).boundingBox()).y;
      const y2 = (await page.getByLabel('Qué necesitas (opcional)').boundingBox()).y;
      expect(y1).toBeLessThan(y2);
      if (t.ancho < 600) expect((await campo(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/rf08-reservar-proyecto-${t.nombre}.png`, fullPage: true });
    });
  }

  test('elegir uno lo manda como `id_proyecto`, reescribe `proy` en la URL y Listo lo muestra como enlace', async ({ page }) => {
    const { envios } = await montarReserva(page);
    await page.goto(PASO4());
    await campo(page).selectOption({ label: 'P-2026-00012 · Disco de salsa' });
    await expect.poll(() => new URL(page.url()).searchParams.get('proy')).toBe(PID);
    await confirmar(page);
    await expect(page).toHaveURL(new RegExp(`/reservar/listo/\\?id=${R1}`));
    expect(envios[0].id_proyecto).toBe(PID);
    await expect(page.getByRole('link', { name: /P-2026-00012 · Disco de salsa/ })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
    await sinViolaciones(page);
  });

  test('con "Sin proyecto" no se envia `id_proyecto` y `proy` sale de la URL', async ({ page }) => {
    const { envios } = await montarReserva(page, { listo: RESERVA_CREADA() });
    await page.goto(PASO4(`&proy=${PID}`));
    await expect(campo(page)).toHaveValue(PID);
    await campo(page).selectOption({ label: 'Sin proyecto' });
    await expect.poll(() => new URL(page.url()).searchParams.has('proy')).toBe(false);
    await confirmar(page);
    await expect(page).toHaveURL(/listo/);
    expect(envios[0].id_proyecto).toBeUndefined();
    await expect(page.getByRole('link', { name: /Disco de salsa/ })).toHaveCount(0);
  });

  test('`proy` valido llega marcado y el resumen de los pasos 01 y 02 lo muestra', async ({ page }) => {
    await montarReserva(page);
    await page.goto(`/reservar/servicio/?inicio=${encodeURIComponent(INI)}&duracion=120&sala=sala-1&proy=${PID}`);
    await expect(page.getByText('P-2026-00012 · Disco de salsa').first()).toBeVisible();
    await page.goto(PASO4(`&proy=${PID}`));
    await expect(campo(page)).toHaveValue(PID);
  });

  test('`proy` que no esta entre los activos se descarta y avisa bajo el campo', async ({ page }) => {
    await montarReserva(page);
    await page.goto(PASO4(`&proy=${P3}`));
    await expect(campo(page)).toHaveValue('');
    await expect(page.getByText('Ese proyecto ya no está activo. Elige otro o reserva sin proyecto.')).toBeVisible();
    expect(new URL(page.url()).searchParams.has('proy')).toBe(false);
    await page.goto(PASO4('&proy=%3Cb%3E'));
    await expect(campo(page)).toHaveValue('');
  });

  test('sin proyectos activos el campo no se pinta', async ({ page }) => {
    await montarReserva(page, { proyectos: json(200, []) });
    await page.goto(PASO4());
    await expect(page.getByRole('button', { name: 'Confirmar reserva' })).toBeVisible();
    await expect(campo(page)).toHaveCount(0);
    await expect(page.getByText('Opcional. Vincula esta sesión a uno de tus proyectos activos.')).toHaveCount(0);
  });

  test('cargando: "Cargando tus proyectos…"', async ({ page }) => {
    await montarReserva(page, { proyectos: async (r) => { await new Promise((x) => setTimeout(x, 600)); await r.fulfill(json(200, ACTIVOS)); } });
    await page.goto(PASO4());
    await expect(page.getByText('Cargando tus proyectos…')).toBeVisible();
    await expect(campo(page)).toBeVisible();
  });

  for (const f of fallos('tus proyectos').filter((x) => x.n !== '401')) {
    test(`si la lista falla (${f.n}): aviso bajo el campo y confirmar no se bloquea`, async ({ page }) => {
      const { envios } = await montarReserva(page, { proyectos: f.r, listo: RESERVA_CREADA() });
      await page.goto(PASO4());
      await expect(page.getByText('No pudimos cargar tus proyectos. Puedes confirmar sin proyecto; el estudio puede vincularla después.')).toBeVisible();
      await confirmar(page);
      await expect(page).toHaveURL(/listo/);
      expect(envios).toHaveLength(1);
      expect(envios[0].id_proyecto).toBeUndefined();
    });
  }

  test('422 proyecto_no_valido al confirmar: aviso con el foco, la lista se recarga y el campo vuelve a "Sin proyecto"', async ({ page }) => {
    const e = { proyectos: ACTIVOS };
    const { consultas } = await montarReserva(page, {
      proyectos: (r) => r.fulfill(json(200, e.proyectos)),
      crear: (r) => { e.proyectos = [ACTIVOS[1]]; return r.fulfill(errorCon(422, 'proyecto_no_valido')); },
    });
    await page.goto(PASO4(`&proy=${PID}`));
    await expect(campo(page)).toHaveValue(PID);
    await confirmar(page);
    const aviso = page.getByText('Ese proyecto ya no está activo. Elige otro o reserva sin proyecto; lo demás se conserva.');
    await expect(aviso).toBeVisible();
    await expect(page.locator('[role="alert"], [role="status"]').filter({ hasText: 'Ese proyecto ya no está activo' }).first()).toBeFocused();
    await expect(campo(page)).toHaveValue('');
    await expect(campo(page).locator('option')).toHaveText(['Sin proyecto', 'P-2026-00020 · Single de verano']);
    expect(consultas.length).toBeGreaterThanOrEqual(2);
    await expect(page.getByRole('button', { name: 'Confirmar reserva' })).toBeEnabled();
    await sinViolaciones(page);
  });

  test('la ficha del proyecto enlaza a /reservar?proy= y el calendario conserva `proy` hasta el paso 04', async ({ page }) => {
    await montarReserva(page);
    await page.goto(`/reservar/?fecha=2026-11-19&proy=${PID}`);
    await page.getByRole('button', { name: /jueves 19 de noviembre, 10:00/ }).click();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page).toHaveURL(/\/reservar\/servicio\//);
    expect(new URL(page.url()).searchParams.get('proy')).toBe(PID);
  });
});

// =====================================================================================================================
// ACCESIBILIDAD GLOBAL DE LAS VISTAS (axe en las que no tienen su propia comprobacion)
// =====================================================================================================================
test.describe('axe en las demas vistas y tamanos', () => {
  for (const t of tamanos) {
    test(`edicion de datos y de temas, y ficha del cliente, a ${t.nombre}`, async ({ page }) => {
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await montarForm(page);
      await page.goto(`/app/proyectos/editar?id=${PID}&parte=datos`);
      await expect(page.getByLabel('Nombre del proyecto')).toBeVisible();
      await sinViolaciones(page);
      await page.goto(`/app/proyectos/editar?id=${PID}&parte=temas`);
      await expect(page.getByRole('group', { name: /^Tema 1:/ })).toBeVisible();
      await sinViolaciones(page);
      expect(await sinDesborde(page)).toBe(true);
    });
  }
});

// --- Diseno V2 ronda 3 (dev-audit, 2026-12-07): EtiquetaTecnica con overflow-wrap: normal; en la ficha (F2 matriz y F3) ninguna etiqueta
// parte una palabra ni se sale de su celda, a 320, 1024 y 1440 px, para el Administrador (con selectores) y el cliente (en lectura) ---
for (const rol of ['administrador', 'cliente']) {
  for (const ancho of [320, 1024, 1440]) {
    test(`F2 ${rol} a ${ancho} px: ninguna etiqueta parte palabras ni se sale de su celda; sin desborde de pagina`, async ({ page }) => {
      const { palabrasPartidas, etiquetasFuera, desbordeDocumento } = await import('./ayudas-v2.js');
      await page.setViewportSize({ width: ancho, height: 900 });
      await montarFicha(page, { rol, p: rol === 'cliente' ? sinNotas(proyecto()) : proyecto() });
      await ficha(page);
      await expect(page.getByRole('region', { name: /F2 Avance por tema/i })).toBeVisible();
      await expect(page.locator('.etiqueta:visible').first()).toBeVisible();
      await page.screenshot({ path: `pruebas/capturas/v2-ronda3-f2-${rol}-${ancho}.png`, fullPage: true });
      expect(await palabrasPartidas(page)).toEqual([]);
      expect(await etiquetasFuera(page)).toEqual([]);
      expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
    });
  }
}

// --- Diseno V2 ronda 4 (dev-audit, 2026-12-07): Boton con white-space: normal; «Revisar» sigue en una sola linea en la lista de proyectos ---
for (const ancho of [1024, 1440]) {
  test(`lista de proyectos a ${ancho} px: «Revisar» en una linea y dentro de su boton y su celda en todas las filas`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await montarLista(page);
    await page.goto('/app/proyectos/');
    await expect(filas(page)).toHaveCount(6);
    const r = await page.evaluate(() => [...document.querySelectorAll('[data-revisar]')].filter((b) => b.checkVisibility()).map((b) => {
      const rg = document.createRange();
      rg.selectNodeContents(b.firstChild);
      const lineas = new Set([...rg.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
      const celda = b.closest('td').getBoundingClientRect();
      const bb = b.getBoundingClientRect();
      return { lineas, cabe: b.scrollWidth <= b.clientWidth + 1, enCelda: bb.right <= celda.right + 1 && bb.left >= celda.left - 1, alto: Math.round(bb.height) };
    }));
    expect(r.length).toBe(6);
    expect(r.filter((x) => x.lineas !== 1 || !x.cabe || !x.enCelda)).toEqual([]);
    expect(new Set(r.map((x) => x.alto)).size, 'todos los botones Revisar con la misma altura').toBe(1);
  });
}
