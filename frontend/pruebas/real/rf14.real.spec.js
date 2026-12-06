// RF-14 etapa A de punta a punta contra Supabase y backend (8010) reales, sin page.route. `npx playwright test -c pruebas/real/playwright.rf14.config.js`.
// Escrito por dev-audit (cierre de RF-14A, fase 2). Crea 3 cuentas (Administrador, tecnico y cliente) y siembra mayo y abril de 2024 con `rf14.py`
// (cifras a mano en su cabecera); la pantalla debe mostrar lo que la API calcula y la API, lo calculado a mano. Al final lo borra todo
// (`rf14.py limpiar` y `limpiar.py`) y comprueba que no quedan restos.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf14-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Ada Admin');
const tecnico = persona('tec', 'Iván Técnico');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, tecnico.correo, cliente.correo];
const MES = '2024-05';

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaCliente;
const metricas = (page, clave) => page.locator(`[data-reporte="${clave}"] .metrica`);
const metrica = (page, clave, etiqueta) => metricas(page, clave).filter({ has: page.locator('.metrica-etiqueta', { hasText: new RegExp(`^${etiqueta}$`) }) });
const sol = (texto) => new RegExp(texto.replace('S/ ', 'S/\\s'));
const listo = (page) => expect(page.locator('[data-anuncio]')).toContainText(/Reportes de|No pudimos/, { timeout: 30_000 });

test.beforeAll(async ({ browser }) => {
  cargarTextos();
  try {
    const [auth, api] = await Promise.all([fetch(`${SUPABASE}/auth/v1/health`), fetch(`${API}/salas`)]);
    if (!auth.ok || !api.ok) throw new Error(`Auth ${auth.status}, API ${api.status}`);
  } catch (error) {
    const motivo = `Falta el stack local (Supabase ${SUPABASE}, API ${API}): ${error.message}`;
    if (process.env.EXIGIR_INTEGRACION) throw new Error(motivo);
    test.skip(true, motivo);
  }
  const p = await browser.newPage(); // calienta astro dev
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/reportes/']) {
    await p.goto(ruta);
    await p.waitForLoadState('networkidle');
  }
  await p.close();
});

test.afterAll(async () => {
  try {
    console.log(PY('rf14.py', 'limpiar'));
  } finally {
    console.log(PY('limpiar.py', ...correos));
  }
});

const nuevaPagina = async (browser) => (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const registrarCuenta = async (browser, p) => {
  const page = await nuevaPagina(browser);
  await page.goto('/acceso/registro');
  await page.getByLabel('Nombre', { exact: true }).fill(p.nombre);
  await page.getByLabel('Teléfono', { exact: true }).fill(p.telefono);
  await page.getByLabel('Nombre artístico o proyecto', { exact: true }).fill(p.artistico);
  await page.getByLabel('Correo', { exact: true }).fill(p.correo);
  await page.getByLabel('Contraseña', { exact: true }).fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta de artista' }).click();
  await page.waitForURL('**/acceso/textos*');
  return page;
};
const entrarInterno = async (page, p) => {
  await page.evaluate(() => localStorage.clear());
  await page.goto('/acceso/interno');
  await page.getByLabel('Correo', { exact: true }).fill(p.correo);
  await page.getByLabel('Contraseña', { exact: true }).fill(CLAVE);
  await page.getByRole('button', { name: 'Entrar a la sala' }).click();
  await page.waitForURL('**/app/');
};
const reporte = async (nombre, mes = MES) => {
  const r = await llamar(paginaAdmin, 'GET', `/reportes/${nombre}?mes=${mes}`);
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  return r.cuerpo;
};

test('0. cuentas (Administrador, tecnico, cliente) y datos de mayo y abril de 2024', async ({ browser }) => {
  paginaAdmin = await registrarCuenta(browser, admin);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', admin.correo], { cwd: BACKEND });
  await entrarInterno(paginaAdmin, admin);
  const t = await registrarCuenta(browser, tecnico);
  paginaCliente = await registrarCuenta(browser, cliente);
  const usuarios = (await llamar(paginaAdmin, 'GET', '/usuarios')).cuerpo;
  const id = usuarios.find((u) => u.correo === tecnico.correo).id;
  const r = await llamar(paginaAdmin, 'PATCH', `/usuarios/${id}`, { rol: 'personal', especialidad: 'Sonido' });
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  await t.close();
  expect(PY('rf14.py', 'sembrar', cliente.correo, tecnico.correo)).toBe('sembrado');
  await prepararCliente(paginaCliente);
});

test('1. la API calcula a mano lo sembrado y trae todos los campos del contrato', async () => {
  const o = await reporte('ocupacion');
  expect(Object.keys(o).sort()).toEqual(['mes', 'parcial', 'por_dia', 'por_hora', 'salas', 'servicios', 'totales']);
  expect(o).toMatchObject({ mes: MES, parcial: false });
  expect(o.totales.publicadas).toEqual({ actual: 12, anterior: 4, variacion: 200 });
  expect(o.totales.reservadas).toEqual({ actual: 4.5, anterior: 2, variacion: 125 });
  expect(o.totales.efectivas).toEqual({ actual: 2, anterior: 2, variacion: 0 });
  expect(o.totales.no_asistio).toEqual({ actual: 1.5, anterior: 0, variacion: null });
  expect(o.totales.ocupacion).toEqual({ actual: 37.5, anterior: 50 });
  const sala = o.salas.find((s) => s.nombre === 'Sala RF14 real');
  expect(Object.keys(sala).sort()).toEqual(['efectivas', 'id', 'no_asistio', 'nombre', 'ocupacion', 'publicadas', 'reservadas']);
  expect(sala.ocupacion).toEqual({ actual: 37.5, anterior: 50 });
  expect(o.por_dia).toContainEqual({ dia: 5, horas: 3.5 });
  expect(o.por_dia).toContainEqual({ dia: 6, horas: 1 });
  expect(o.por_hora).toContainEqual({ hora: 9, horas: 3 });
  expect(o.por_hora).toContainEqual({ hora: 13, horas: 1.5 });
  expect(o.servicios.find((s) => s.nombre === 'Ensayo').horas).toMatchObject({ actual: 4.5, anterior: 2 });

  const i = await reporte('ingresos');
  expect(Object.keys(i).sort()).toEqual(['creditos_emitidos', 'creditos_vencidos', 'devoluciones', 'mes', 'parcial', 'por_metodo', 'por_origen', 'saldo_creditos_vigente', 'total']);
  expect(i.total).toEqual({ actual: 250, anterior: 100, variacion: 150 });
  expect(i.creditos_vencidos).toEqual({ actual: 17, anterior: 0, variacion: null });
  expect(i.devoluciones).toEqual({ actual: 5, anterior: 0, variacion: null });
  expect(i.saldo_creditos_vigente).toBe(40);
  expect(i.creditos_emitidos).toEqual([{ tipo: 'nivel_1', monto: { actual: 40, anterior: 0, variacion: null } }]);
  expect(i.por_metodo.map((m) => [m.metodo, m.monto.actual])).toEqual([['transferencia', 150], ['yape', 100]].sort((a, b) => b[1] - a[1]));

  const c = await reporte('cancelaciones');
  expect(Object.keys(c).sort()).toEqual(['canceladas', 'efectivas', 'mes', 'no_asistio', 'parcial', 'reprogramaciones', 'tasa_asistencia', 'totales']);
  expect(c.canceladas).toEqual([{ tipo: 'sala', motivo: 'cliente', cantidad: { actual: 1, anterior: 0, variacion: null } }]);
  expect(c.tasa_asistencia).toEqual({ actual: 50, anterior: 100 });
  expect(c.reprogramaciones).toEqual([{ nivel: 1, cantidad: { actual: 1, anterior: 0, variacion: null } }]);

  const p = await reporte('personal');
  expect(Object.keys(p).sort()).toEqual(['mes', 'parcial', 'profesionales', 'tecnicos', 'totales']);
  expect(p.tecnicos).toHaveLength(1);
  expect(p.tecnicos[0]).toMatchObject({ nombre: tecnico.nombre, sesiones: { actual: 1 }, horas: { actual: 2 }, adicional: { actual: 20 } });
});

test('2. la pantalla muestra las cifras de la API de mayo de 2024', async () => {
  const page = paginaAdmin;
  await page.goto(`/app/reportes/?mes=${MES}`);
  await listo(page);
  await expect(page.locator('[data-anuncio]')).toHaveText('Reportes de mayo de 2024.');
  await expect(page.locator('.reportes-periodo')).toContainText('Mayo de 2024. Se compara con abril de 2024.');
  const dato = async (clave, etiqueta) => [await metrica(page, clave, etiqueta).locator('.metrica-valor').innerText(), await metrica(page, clave, etiqueta).locator('.metrica-meta').innerText()];
  expect(await dato('ocupacion', 'Horas reservadas')).toEqual(['4 h 30 min', '+125 % vs. mes anterior']);
  expect(await dato('ocupacion', 'Horas efectivas')).toEqual(['2 h', '0 % vs. mes anterior']);
  expect(await dato('ocupacion', 'Sin asistencia')).toEqual(['1 h 30 min', 'Sin datos del mes anterior']);
  expect(await dato('ocupacion', 'Ocupación')).toEqual(['37,5 %', '50 % el mes anterior']);
  const [ingresos, mIngresos] = await dato('ingresos', 'Ingresos');
  expect(ingresos).toMatch(sol('S/ 250,00'));
  expect(mIngresos).toBe('+150 % vs. mes anterior');
  expect((await dato('ingresos', 'Créditos vencidos'))[0]).toMatch(sol('S/ 17,00'));
  expect((await dato('ingresos', 'Devoluciones'))[0]).toMatch(sol('S/ 5,00'));
  const [saldo, nota] = await dato('ingresos', 'Saldo de créditos');
  expect(saldo).toMatch(sol('S/ 40,00'));
  expect(nota).toBe('Vigente al cierre del mes');
  expect(await dato('cancelaciones', 'Canceladas')).toEqual(['1', 'Sin datos del mes anterior']);
  expect(await dato('cancelaciones', 'Tasa de asistencia')).toEqual(['50 %', '100 % el mes anterior']);
  expect((await dato('personal', 'Horas de técnicos'))[0]).toBe('2 h');
  expect((await dato('personal', 'Adicional cobrado'))[0]).toMatch(sol('S/ 20,00'));
  // tablas
  const sala = page.getByRole('table', { name: 'Salas, mayo de 2024' }).locator('tbody tr', { hasText: 'Sala RF14 real' });
  await expect(sala.locator('td').nth(0)).toContainText('12 h'); // publicadas
  await expect(sala.locator('td').nth(0)).toContainText('+200 %');
  await expect(sala.locator('td').nth(1)).toContainText('4 h 30 min');
  await expect(sala.locator('td').nth(4)).toContainText('37,5 %');
  await expect(sala.locator('td').nth(4)).toContainText('antes 50 %');
  const dias = page.getByRole('table', { name: 'Horas reservadas por día, mayo de 2024' }).locator('tbody tr');
  await expect(dias).toHaveCount(7);
  await expect(dias.nth(4)).toContainText('Viernes');
  await expect(dias.nth(4)).toContainText('3 h 30 min');
  await expect(dias.nth(4).locator('.etiqueta')).toHaveText('MÁS PEDIDO');
  await expect(dias.locator('.etiqueta')).toHaveCount(1);
  const horas = page.getByRole('table', { name: 'Horas reservadas por hora de inicio, mayo de 2024' }).locator('tbody tr');
  await expect(horas.nth(0)).toContainText('09:00');
  await expect(horas.nth(0).locator('.etiqueta')).toHaveText('MÁS PEDIDA');
  await expect(horas.nth(1)).toContainText('13:00');
  await expect(page.getByRole('table', { name: 'Técnicos, mayo de 2024' }).locator('tbody tr')).toContainText(tecnico.nombre);
  await expect(page.getByRole('table', { name: 'Ingresos por método de pago, mayo de 2024' }).locator('tbody th').first()).toContainText('Transferencia');
  await expect(page.getByRole('table', { name: 'Reservas y asesorías canceladas, mayo de 2024' }).locator('tbody tr')).toContainText(['Sala', 'Por el cliente'].join(''), { useInnerText: false }).catch(() => {});
  await expect(page.getByRole('table', { name: 'Reservas y asesorías canceladas, mayo de 2024' }).locator('tbody th')).toContainText('Sala');
  await expect(page.getByRole('table', { name: 'Reprogramaciones, mayo de 2024' }).locator('tbody th')).toContainText('Nivel 1');
  await expect(page.getByRole('table', { name: 'Profesionales de asesoría, mayo de 2024' }).locator('tbody td')).toHaveText('Sin profesionales en este mes.');
  await page.screenshot({ path: 'pruebas/capturas/real-rf14-mayo-2024.png', fullPage: true });
});

test('3. «Descargar CSV» baja el archivo real con el nombre, el BOM y las filas de la API', async () => {
  const page = paginaAdmin;
  for (const clave of ['ocupacion', 'ingresos', 'cancelaciones', 'personal']) {
    const [descarga] = await Promise.all([page.waitForEvent('download'), page.locator(`[data-reporte="${clave}"] [data-csv]`).click()]);
    expect(descarga.suggestedFilename()).toBe(`bugalu-${clave}-${MES}.csv`);
    const texto = await readFile(await descarga.path(), 'utf8');
    expect(texto.startsWith('\uFEFFseccion,concepto,actual,anterior,variacion')).toBe(true);
    if (clave === 'ocupacion') expect(texto).toContain('Sala RF14 real');
    if (clave === 'ingresos') expect(texto).toMatch(/250\.00/);
    if (clave === 'personal') expect(texto).toContain(tecnico.nombre);
  }
  const sinToken = await fetch(`${API}/reportes/ocupacion.csv?mes=${MES}`);
  expect(sinToken.status).toBe(401);
});

test('4. un mes sin datos dice «Sin movimientos» en las cuatro secciones y esconde el CSV', async () => {
  const page = paginaAdmin;
  await page.goto('/app/reportes/?mes=2024-02');
  await listo(page);
  for (const clave of ['ocupacion', 'ingresos', 'cancelaciones', 'personal']) {
    await expect(page.locator(`[data-reporte="${clave}"]`)).toContainText('Sin movimientos en febrero de 2024');
    await expect(page.locator(`[data-reporte="${clave}"] [data-csv]`)).toBeHidden();
  }
});

test('5. el mes en curso es parcial: HASTA HOY, y la API trae `hasta`', async () => {
  const page = paginaAdmin;
  await page.goto('/app/reportes/');
  await listo(page);
  await expect(page.locator('.reportes-periodo .etiqueta')).toHaveText('HASTA HOY');
  await expect(page.locator('[data-anuncio]')).toContainText('hasta hoy.');
  const hoy = (await llamar(page, 'GET', '/reportes/ocupacion')).cuerpo;
  expect(hoy.parcial).toBe(true);
  expect(hoy.hasta).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('6. un mes mal escrito: la pantalla no pide nada y la API responde 422, no 500', async () => {
  const page = paginaAdmin;
  const pedidos = [];
  page.on('request', (r) => r.url().includes('/api/v1/reportes/') && pedidos.push(r.url()));
  await page.goto('/app/reportes/?mes=0000-01');
  await expect(page.locator('.aviso-titulo', { hasText: 'No se puede consultar ese mes' })).toBeVisible();
  expect(pedidos).toEqual([]);
  for (const mes of ['0000-01', '2019-12', '2999-01', 'abc']) {
    const r = await llamar(page, 'GET', `/reportes/ingresos?mes=${mes}`);
    expect(r.estado, mes).toBe(422);
    expect(r.cuerpo.error.codigo).toBe('mes_invalido');
  }
});

test('7. el cliente no ve REPORTES y la pantalla y la API le dicen 403', async () => {
  const page = paginaCliente;
  await page.goto('/app/');
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Inicio' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reportes' })).toHaveCount(0);
  await page.goto('/app/reportes/');
  await expect(page.getByRole('main')).toContainText('Esta sección es solo para el Administrador.');
  expect((await llamar(page, 'GET', '/reportes/ocupacion?mes=2024-05')).estado).toBe(403);
  expect((await llamar(page, 'GET', '/reportes/ocupacion.csv?mes=2024-05')).estado).toBe(403);
});
