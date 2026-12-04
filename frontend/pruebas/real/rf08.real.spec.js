// RF-08 de punta a punta contra Supabase, backend (8010) y Mailpit reales, sin page.route. `npm run test:e2e:real -- rf08`.
// Escrito por dev-audit (cierre de RF-08, ronda 1). Crea 3 cuentas (Administrador, ingeniero y cliente), 1 proyecto y 1 reserva;
// al final `limpiar.py` lo borra todo (tambien el proyecto, sus avisos a los administradores demo y su registro de RF-20). No toca cuentas @demo.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente, confirmarReserva, dia, inicio } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const MAILPIT = process.env.URL_MAILPIT ?? 'http://127.0.0.1:45624';
const CAPTURAS = 'pruebas/capturas/real-rf08';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf08-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Ada Admin');
const ing = persona('ing', 'Iván Ingeniero');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, ing.correo, cliente.correo];
const NOMBRE = `Disco real ${marca}`;
const NOTAS = `Nota técnica secreta ${marca}`;
const MIERCOLES = dia(2);

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaIng, paginaCliente;
let idProyecto, folio, idSala, idServicio;

test.beforeAll(async ({ browser }) => {
  cargarTextos();
  try {
    const [auth, mail, api] = await Promise.all([fetch(`${SUPABASE}/auth/v1/health`), fetch(`${MAILPIT}/api/v1/info`), fetch(`${API}/salas`)]);
    if (!auth.ok || !mail.ok || !api.ok) throw new Error(`Auth ${auth.status}, Mailpit ${mail.status}, API ${api.status}`);
  } catch (error) {
    const motivo = `Falta el stack local (Supabase ${SUPABASE}, Mailpit ${MAILPIT}, API ${API}): ${error.message}`;
    if (process.env.EXIGIR_INTEGRACION) throw new Error(motivo);
    test.skip(true, motivo);
  }
  const p = await browser.newPage(); // calienta astro dev (ver rf01.real.spec.js)
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/franjas/', '/app/proyectos/', '/app/proyectos/detalle',
    '/app/proyectos/proponer', '/app/proyectos/editar', '/app/reservas/detalle', '/reservar/confirmar/', '/reservar/listo/']) {
    await p.goto(ruta);
    await p.waitForLoadState('networkidle');
  }
  await p.close();
});

test.afterAll(async () => {
  console.log(PY('limpiar.py', ...correos).trim());
});

const nuevaPagina = async (browser) => (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const captura = (page, nombre) => page.screenshot({ path: `${CAPTURAS}-${nombre}.png`, fullPage: true });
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
const publico = async (ruta) => (await fetch(`${API}${ruta}`)).json();
const idDe = async (correo) => (await llamar(paginaAdmin, 'GET', '/usuarios')).cuerpo.find((u) => u.correo === correo).id;
const ficha = (page) => page.goto(`/app/proyectos/detalle?id=${idProyecto}`);

test('0. cuentas: Administrador, ingeniero (personal) y cliente; franja del miércoles', async ({ browser }) => {
  paginaAdmin = await registrarCuenta(browser, admin);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', admin.correo], { cwd: BACKEND });
  await entrarInterno(paginaAdmin, admin);
  paginaIng = await registrarCuenta(browser, ing);
  paginaCliente = await registrarCuenta(browser, cliente);
  await prepararCliente(paginaCliente);
  const r = await llamar(paginaAdmin, 'PATCH', `/usuarios/${await idDe(ing.correo)}`, { rol: 'personal', especialidad: 'Sonido' });
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  await entrarInterno(paginaIng, ing);
  await paginaAdmin.goto('/app/franjas/');
  await paginaAdmin.getByRole('link', { name: 'Semana siguiente' }).click();
  const grupo = paginaAdmin.getByRole('group', { name: /^MIÉRCOLES / });
  if (!(await grupo.getByLabel('Desde').count())) await grupo.getByRole('button', { name: 'Añadir franja al miércoles' }).click();
  await grupo.getByLabel('Desde').fill('09:00');
  await grupo.getByLabel('Hasta').fill('14:00');
  await paginaAdmin.getByRole('button', { name: 'Publicar franjas' }).click();
  await expect(paginaAdmin.getByText('Franjas publicadas. Ya se ven en el calendario.')).toBeVisible();
  idSala = (await publico('/salas'))[0].id;
  idServicio = (await publico('/servicios')).find((s) => s.nombre === 'Grabación de voces').id;
});

test('1. el cliente propone su proyecto desde PROYECTOS', async () => {
  const p = paginaCliente;
  await p.goto('/app/');
  await p.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Proyectos' }).click();
  await p.waitForURL('**/app/proyectos/');
  await expect(p.getByText('Aún no tienes proyectos')).toBeVisible();
  await p.getByRole('link', { name: 'Proponer proyecto' }).first().click();
  await p.waitForURL('**/app/proyectos/proponer');
  await p.getByLabel('Nombre del proyecto').fill(NOMBRE);
  await p.getByLabel('Género').fill('Salsa');
  const tema1 = p.getByRole('group', { name: /^Tema 1:/ });
  await tema1.getByLabel('Nombre', { exact: true }).fill('Intro');
  await tema1.getByLabel('Duración', { exact: true }).fill('3:45');
  await p.getByRole('button', { name: 'Añadir tema' }).click();
  await p.getByRole('group', { name: /^Tema 2:/ }).getByLabel('Nombre', { exact: true }).fill('Verso');
  await p.getByLabel('Nota', { exact: true }).fill('Quiero un sonido cálido.');
  await p.getByRole('button', { name: 'Enviar propuesta' }).click();
  await p.waitForURL(/\/app\/proyectos\/detalle\?id=/);
  idProyecto = new URL(p.url()).searchParams.get('id');
  await expect(p.getByText('Propuesta enviada. El estudio la revisará y te avisaremos por correo.')).toBeVisible();
  const api = await llamar(p, 'GET', `/proyectos/${idProyecto}`);
  expect(api.estado).toBe(200);
  expect(api.cuerpo).toMatchObject({ estado: 'propuesto', nombre: NOMBRE, genero: 'Salsa', fases: [] });
  expect(api.cuerpo.temas.map((t) => [t.nombre, t.duracion ?? null])).toEqual([['Intro', 225], ['Verso', null]]);
  expect(api.cuerpo).not.toHaveProperty('notas');
  folio = api.cuerpo.folio;
  expect(folio).toMatch(/^P-\d{4}-\d{5}$/);
  await captura(p, '1-propuesta');
});

test('2. el Administrador acepta la propuesta y asigna el ingeniero', async () => {
  const p = paginaAdmin;
  await p.goto('/app/proyectos/');
  await p.getByRole('link', { name: `Revisar ${folio}` }).click();
  await p.waitForURL(/\/app\/proyectos\/detalle\?id=/);
  await p.getByRole('button', { name: 'Aceptar proyecto' }).click();
  await expect(p.getByText(/Proyecto aceptado: ya está activo con las fases de la plantilla\./)).toBeVisible();
  await p.getByRole('link', { name: 'Asignar ingeniero' }).click();
  await p.waitForURL(/parte=datos/);
  await p.getByLabel(/^ingeniero/i).selectOption({ label: ing.nombre });
  await p.getByRole('button', { name: 'Guardar datos' }).click();
  await expect(p.getByText('Cambios guardados.')).toBeVisible();
  const api = (await llamar(p, 'GET', `/proyectos/${idProyecto}`)).cuerpo;
  expect(api.estado).toBe('activo');
  expect(api.ingeniero?.nombre).toBe(ing.nombre);
  expect(api.fases.map((f) => f.nombre)).toEqual(['Preproducción', 'Grabación', 'Edición', 'Mezcla', 'Máster', 'Entregado']);
  await captura(p, '2-aceptado');
});

test('3. el ingeniero ve su proyecto, marca avance y escribe notas técnicas', async () => {
  const p = paginaIng;
  await p.goto('/app/proyectos/');
  await p.getByRole('link', { name: `Revisar ${folio}` }).click();
  await p.waitForURL(/\/app\/proyectos\/detalle\?id=/);
  const celda = p.getByRole('combobox', { name: 'Intro, Grabación' });
  await celda.selectOption({ label: 'Hecha' });
  await expect(p.getByRole('status').filter({ hasText: 'Intro, Grabación: Hecha. Guardado.' })).toHaveCount(1);
  await p.getByRole('combobox', { name: 'Verso, Grabación' }).selectOption({ label: 'En curso' });
  await expect(p.getByRole('status').filter({ hasText: 'Verso, Grabación: En curso. Guardado.' })).toHaveCount(1);
  await p.getByLabel('Notas', { exact: true }).fill(NOTAS);
  await p.getByRole('button', { name: 'Guardar notas' }).click();
  await expect(p.getByText('Notas guardadas.')).toBeVisible();
  // el ingeniero no edita datos, fases, temas ni rondas (CA-05)
  await expect(p.getByRole('button', { name: 'Cambiar rondas' })).toHaveCount(0);
  const prohibido = await llamar(p, 'PATCH', `/proyectos/${idProyecto}`, { nombre: 'Otro' });
  expect(prohibido.estado).toBe(403);
  const api = (await llamar(paginaAdmin, 'GET', `/proyectos/${idProyecto}`)).cuerpo;
  expect(api.avance).toEqual({ hechas: 1, total: 12 });
  expect(api.fases.find((f) => f.nombre === 'Grabación').estado).toBe('en_curso');
  expect(api.notas).toBe(NOTAS);
  await captura(p, '3-avance');
});

test('4. el Administrador cambia las rondas con CONFIRMAR y queda en el registro de cambios', async () => {
  const p = paginaAdmin;
  await ficha(p);
  await p.getByRole('button', { name: 'Cambiar rondas' }).click();
  await p.getByLabel(/rondas de mezcla/i).fill('5');
  await p.getByRole('button', { name: 'Revisar cambio' }).click();
  await p.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await p.getByRole('button', { name: 'Aplicar cambio' }).click();
  await expect(p.getByText('Rondas actualizadas: 5 de mezcla y 3 de máster.')).toBeVisible();
  const api = (await llamar(p, 'GET', `/proyectos/${idProyecto}`)).cuerpo;
  expect(api.rondas).toEqual({ mezcla: { pactadas: 5, consumidas: 0 }, master: { pactadas: 3, consumidas: 0 } });
  const registro = (await llamar(p, 'GET', '/registro-cambios?recurso=proyecto')).cuerpo.filter((x) => x.id_recurso === idProyecto);
  expect(registro.map((x) => [x.campo, String(x.anterior), String(x.nuevo)])).toEqual([['rondas_mezcla', '3', '5']]);
  await p.getByRole('link', { name: 'Ver en el registro de cambios' }).click();
  await p.waitForURL(/\/app\/cambios/);
  await expect(p.getByText(NOMBRE).first()).toBeVisible();
  await captura(p, '4-rondas');
});

test('5. el cliente reserva con el proyecto y ve su ficha sin notas técnicas', async () => {
  const p = paginaCliente;
  await p.goto(`/reservar/confirmar/?inicio=${encodeURIComponent(inicio(MIERCOLES, '10:00'))}&duracion=60&sala=${idSala}&servicio=${idServicio}`);
  const campo = p.getByLabel('Proyecto', { exact: true });
  await expect(campo.locator('option')).toHaveText(['Sin proyecto', `${folio} · ${NOMBRE}`]);
  await campo.selectOption({ label: `${folio} · ${NOMBRE}` });
  await expect.poll(() => new URL(p.url()).searchParams.get('proy')).toBe(idProyecto);
  await confirmarReserva(p);
  await p.waitForURL(/\/reservar\/listo\/\?id=/);
  const enlace = p.getByRole('link', { name: `${folio} · ${NOMBRE}` });
  await expect(enlace).toHaveAttribute('href', `/app/proyectos/detalle?id=${idProyecto}`);
  const idReserva = new URL(p.url()).searchParams.get('id');
  const reserva = (await llamar(p, 'GET', `/reservas/${idReserva}`)).cuerpo;
  expect(reserva.proyecto).toEqual({ id: idProyecto, folio, nombre: NOMBRE });
  await enlace.click();
  await p.waitForURL(/\/app\/proyectos\/detalle\?id=/);
  await expect(p.getByRole('heading', { level: 1 })).toHaveText(`PROYECTO ${folio}`);
  await expect(p.getByText(reserva.folio).first()).toBeVisible(); // F5: la reserva vinculada
  await expect(p.getByText(NOTAS)).toHaveCount(0);
  await expect(p.getByRole('region', { name: /N1/ })).toHaveCount(0);
  await expect(p.getByRole('combobox', { name: 'Intro, Grabación' })).toHaveCount(0); // el cliente ve el avance en texto
  const api = await llamar(p, 'GET', `/proyectos/${idProyecto}`);
  expect(api.cuerpo).not.toHaveProperty('notas');
  expect(JSON.stringify(api.cuerpo)).not.toContain(NOTAS);
  await captura(p, '5-ficha-cliente');
});

test('6. el cliente abre el detalle de su reserva y ve la fila PROYECTO', async () => {
  const p = paginaCliente;
  const { cuerpo: mias } = await llamar(p, 'GET', '/reservas/mias');
  const id = mias.find((r) => r.proyecto?.id === idProyecto).id;
  await p.goto(`/app/reservas/detalle?id=${id}`);
  await expect(p.getByRole('heading', { level: 1 })).toHaveText(/R-\d{4}-\d+/);
  await expect(p.getByRole('link', { name: `${folio} · ${NOMBRE}` })).toHaveAttribute('href', `/app/proyectos/detalle?id=${idProyecto}`);
  await expect(p.getByText('Algo salió mal.')).toHaveCount(0);
  await captura(p, '6-detalle-reserva');
});
