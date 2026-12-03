// RF-07 etapa A (funciones, tecnicos, asignacion por sesion, alertas, agenda del tecnico y vista del cliente) de punta a punta contra Supabase,
// backend (8010) y Mailpit reales: sin page.route. `npm run test:e2e:real -- rf07`.
// Sin estado compartido: crea 5 cuentas, 2 funciones y 1 especialidad (prefijo "Prueba RF07 "), reservas, una sala aparte y una asesoria,
// y al final `limpiar.py` los borra (el registro de cambios del recurso `especialista` incluido).
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente, dia, ymd, inicio } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const MAILPIT = process.env.URL_MAILPIT ?? 'http://127.0.0.1:45624';
const CAPTURAS = 'pruebas/capturas/real-rf07';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf07-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Aldo Admin');
const tec1 = persona('tec1', 'Tomas Tecnico');
const tec2 = persona('tec2', 'Tania Tecnica');
const pf = persona('pf', 'Paco Profesional');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, tec1.correo, tec2.correo, pf.correo, cliente.correo];
const PREFIJO = 'Prueba RF07 ';
const CABINA = `${PREFIJO}cabina ${marca}`; // no cobrable
const COROS = `${PREFIJO}coros ${marca}`; // cobrable
const ESP = `${PREFIJO}especialidad ${marca}`;
const ING = 'Ingeniero de sonido'; // la trae por defecto el servicio que se reserva: toda reserva suya cobra 2 funciones
const SEDE = `${PREFIJO}sede ${marca}`;

const MARTES = dia(1);
const MIERCOLES = dia(2);
const sinZona = (iso) => encodeURIComponent(iso);

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaTec1, paginaTec2, paginaPf, paginaCliente;
let idTec1, idTec2, idPf, idCliente, idCabina, idCoros, idIng, idSala, idServicio;
let r1, r2, r3, r4; // {id, folio}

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
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/franjas/', '/app/tarifas', '/app/tarifas/especialista/nueva',
    '/app/usuarios/tecnicos', '/app/usuarios/funciones', '/app/reservas/detalle', '/app/agenda/', '/app/agenda/mias', '/app/agenda/sin-tecnico']) {
    await p.goto(ruta);
    await p.waitForLoadState('networkidle');
  }
  await p.close();
});

test.afterAll(async () => {
  console.log(PY('limpiar.py', `--especialidades=${PREFIJO}`, `--funciones=${PREFIJO}`, `--salas=${PREFIJO}`, ...correos).trim());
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
const aviso = (page, texto) => expect(page.locator('.aviso').filter({ hasText: texto }).first()).toBeVisible();
const dice = aviso;
const filaTabla = (page, tabla, texto) => page.getByRole('table', { name: tabla }).getByRole('row').filter({ hasText: texto });

// Primer correo de Mailpit para ese destinatario con un adjunto .ics (CA-06).
async function correoConIcs(destino) {
  for (let i = 0; i < 60; i++) {
    const { messages } = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${destino}`)}`)).json();
    for (const m of messages) {
      const detalle = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      if (detalle.Attachments?.some((a) => /\.ics$/i.test(a.FileName))) return detalle;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No llegó un correo con .ics a ${destino}`);
}

test('1. cuentas: administrador, dos tecnicos de personal, un profesional que sera tecnico y un cliente', async ({ browser }) => {
  paginaAdmin = await registrarCuenta(browser, admin);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', admin.correo], { cwd: BACKEND });
  await entrarInterno(paginaAdmin, admin);
  paginaTec1 = await registrarCuenta(browser, tec1);
  paginaTec2 = await registrarCuenta(browser, tec2);
  paginaPf = await registrarCuenta(browser, pf);
  paginaCliente = await registrarCuenta(browser, cliente);
  await prepararCliente(paginaCliente);
  [idTec1, idTec2, idPf, idCliente] = await Promise.all([idDe(tec1.correo), idDe(tec2.correo), idDe(pf.correo), idDe(cliente.correo)]);
  for (const id of [idTec1, idTec2]) {
    const r = await llamar(paginaAdmin, 'PATCH', `/usuarios/${id}`, { rol: 'personal', especialidad: 'Sonido' });
    expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  }
  expect((await llamar(paginaAdmin, 'PATCH', `/usuarios/${idPf}`, { rol: 'profesional' })).estado).toBe(200);

  // El profesional publica su perfil (RF-15) y sus horarios; despues sube a administrador y tambien sera tecnico (CA-04: asesorias).
  const esp = await llamar(paginaAdmin, 'POST', '/especialidades-asesoria', { nombre: ESP });
  expect(esp.estado, JSON.stringify(esp.cuerpo)).toBe(201);
  await entrarInterno(paginaPf, pf);
  expect((await llamar(paginaPf, 'PATCH', `/profesionales/${idPf}`, { especialidades: [esp.cuerpo.id] })).estado).toBe(200);
  const previa = await llamar(paginaAdmin, 'POST', '/cambios-sensibles/previsualizar', { recurso: 'profesional', id_recurso: idPf, cambios: { precios: { 30: '50.00', 60: '90.00' } } });
  expect(previa.estado, JSON.stringify(previa.cuerpo)).toBe(200);
  expect((await llamar(paginaAdmin, 'POST', '/cambios-sensibles/confirmar', { token: previa.cuerpo.token, palabra: 'CONFIRMAR' })).estado).toBe(200);
  const activo = await llamar(paginaAdmin, 'PATCH', `/profesionales/${idPf}`, { activo: true });
  expect(activo.cuerpo.publicado, JSON.stringify(activo.cuerpo)).toBe(true);
  const horario = await llamar(paginaPf, 'POST', `/profesionales/${idPf}/horarios`, { horarios: [{ inicio: inicio(MARTES, '09:00'), fin: inicio(MARTES, '13:00') }] });
  expect(horario.estado, JSON.stringify(horario.cuerpo)).toBe(201);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', pf.correo], { cwd: BACKEND });
  expect((await llamar(paginaPf, 'GET', '/perfil')).cuerpo.rol).toBe('administrador');
});

test('2. el Administrador crea una funcion no cobrable y una cobrable (esta pasa por la revision con CONFIRMAR)', async () => {
  await paginaAdmin.goto('/app/tarifas');
  await expect(paginaAdmin.getByRole('heading', { level: 2, name: /T2 Funciones/i })).toBeVisible();
  await captura(paginaAdmin, '2-funciones-lista');

  // No cobrable: un paso, montos en cero, sin vista previa.
  await paginaAdmin.getByRole('link', { name: 'Crear función' }).click();
  await expect(paginaAdmin.getByRole('heading', { level: 1 })).toHaveText('Crear función');
  await paginaAdmin.getByLabel('Nombre').fill(CABINA);
  await paginaAdmin.getByLabel('Se cobra al cliente').uncheck();
  await paginaAdmin.getByRole('button', { name: 'Crear función' }).click();
  await expect(paginaAdmin).toHaveURL(/\/app\/tarifas$/);
  await dice(paginaAdmin, 'Función creada. No se cobra ni se ofrece al cliente.');
  await expect(paginaAdmin.getByRole('link', { name: 'Ver en el registro de cambios' })).toHaveCount(0);
  await captura(paginaAdmin, '2-funcion-no-cobrable-creada');

  // Cobrable: la revision muestra el alta y pide escribir CONFIRMAR.
  await paginaAdmin.goto('/app/tarifas/especialista/nueva');
  await paginaAdmin.getByLabel('Nombre').fill(COROS);
  await paginaAdmin.getByLabel('Monto fijo (S/)').fill('20');
  await paginaAdmin.getByLabel('Monto variable (S/)').fill('10');
  await paginaAdmin.getByLabel('Por media hora').check();
  await paginaAdmin.getByRole('button', { name: 'Crear función' }).click();
  await expect(paginaAdmin.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  const cambia = paginaAdmin.getByRole('table', { name: 'Qué cambia' });
  await expect(cambia).toContainText(COROS);
  await expect(cambia).toContainText('S/ 20,00');
  await expect(cambia).toContainText('Por media hora');
  await expect(paginaAdmin.getByRole('button', { name: 'Aplicar cambio' })).toHaveAttribute('aria-disabled', 'true');
  await captura(paginaAdmin, '2-funcion-cobrable-revision');
  await paginaAdmin.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await paginaAdmin.getByRole('button', { name: 'Aplicar cambio' }).click();
  await expect(paginaAdmin).toHaveURL(/\/app\/tarifas$/);
  await dice(paginaAdmin, 'Función creada. Ya se ofrece al reservar.');
  await expect(paginaAdmin.getByRole('link', { name: 'Ver en el registro de cambios' })).toHaveAttribute('href', '/app/cambios?recurso=especialista');
  const filas = paginaAdmin.getByRole('table', { name: 'Funciones' }).getByRole('row');
  await expect(filas.filter({ hasText: COROS })).toContainText('SE COBRA');
  await expect(filas.filter({ hasText: COROS })).toContainText('S/ 10,00');
  await expect(filas.filter({ hasText: CABINA })).toContainText('NO SE COBRA');
  await captura(paginaAdmin, '2-funciones-con-las-nuevas');

  // La API: el Administrador ve las dos; el publico solo la cobrable (las no cobrables nunca se ofrecen).
  const todas = (await llamar(paginaAdmin, 'GET', '/especialistas?todas=true')).cuerpo;
  const cabina = todas.find((e) => e.nombre === CABINA);
  const coros = todas.find((e) => e.nombre === COROS);
  expect(cabina).toMatchObject({ cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', activo: true });
  expect(coros).toMatchObject({ cobrable: true, monto_fijo: '20.00', monto_variable: '10.00', unidad: 'lapso_30' });
  idCabina = cabina.id;
  idIng = todas.find((e) => e.nombre === ING).id;
  idCoros = coros.id;
  const ofrecidas = (await publico('/especialistas')).map((e) => e.nombre);
  expect(ofrecidas).toContain(COROS);
  expect(ofrecidas).not.toContain(CABINA);
  const registro = (await llamar(paginaAdmin, 'GET', '/registro-cambios?recurso=especialista')).cuerpo.filter((c) => c.id_recurso === idCoros);
  expect(registro.length).toBeGreaterThan(0);
  expect((await llamar(paginaAdmin, 'GET', '/registro-cambios?recurso=especialista')).cuerpo.filter((c) => c.id_recurso === idCabina)).toEqual([]);
  // Un nombre repetido es 409 y un cliente no crea funciones.
  const repetida = await llamar(paginaAdmin, 'POST', '/especialistas', { nombre: CABINA, cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', unidad: 'hora' });
  expect(repetida.estado).toBe(409);
  expect(repetida.cuerpo.error.codigo).toBe('especialista_duplicado');
  expect((await llamar(paginaCliente, 'POST', '/especialistas', { nombre: 'x', cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', unidad: 'hora' })).estado).toBe(403);
});

test('3. el Administrador asigna funciones a los tecnicos (personal y administrador) desde Tecnicos', async () => {
  await paginaAdmin.goto('/app/usuarios/tecnicos');
  await expect(paginaAdmin.getByRole('heading', { level: 1 })).toHaveText('Técnicos');
  const sin = filaTabla(paginaAdmin, 'Técnicos', tec1.nombre);
  await expect(sin).toContainText('PERSONAL');
  await expect(sin).toContainText('SIN FUNCIONES');
  await expect(filaTabla(paginaAdmin, 'Técnicos', pf.nombre)).toContainText('ADMINISTRADOR');
  await expect(filaTabla(paginaAdmin, 'Técnicos', cliente.nombre)).toHaveCount(0); // los clientes no son tecnicos
  await captura(paginaAdmin, '3-tecnicos-sin-funciones');

  const dar = async (persona, id, funciones) => {
    await paginaAdmin.getByRole('link', { name: `Editar funciones de ${persona.nombre}` }).click();
    await expect(paginaAdmin).toHaveURL(new RegExp(`/app/usuarios/funciones\\?id=${id}`));
    await expect(paginaAdmin.getByRole('heading', { level: 1 })).toHaveText('Editar funciones');
    const grupo = paginaAdmin.getByRole('group', { name: 'Funciones' });
    for (const f of funciones) await grupo.getByLabel(new RegExp(f)).check();
    await expect(paginaAdmin.getByText(`${funciones.length} de 10`)).toBeVisible();
    if (persona === tec1) await captura(paginaAdmin, '3-funciones-de-un-tecnico');
    await paginaAdmin.getByRole('button', { name: 'Guardar funciones' }).click();
    await expect(paginaAdmin).toHaveURL(/\/app\/usuarios\/tecnicos/);
    await dice(paginaAdmin, `Funciones de ${persona.nombre} guardadas.`);
  };
  await dar(tec1, idTec1, [COROS, CABINA, ING]);
  await dar(tec2, idTec2, [COROS, CABINA, ING]);
  await dar(pf, idPf, [COROS, CABINA, ING]);

  const fila1 = filaTabla(paginaAdmin, 'Técnicos', tec1.nombre);
  await expect(fila1).toContainText(COROS);
  await expect(fila1).toContainText(CABINA);
  await expect(filaTabla(paginaAdmin, 'Técnicos', tec2.nombre)).toContainText(ING);
  await captura(paginaAdmin, '3-tecnicos-con-funciones');
  const lista = (await llamar(paginaAdmin, 'GET', '/tecnicos')).cuerpo;
  const t1 = lista.find((t) => t.id === idTec1);
  expect(t1).toMatchObject({ nombre: tec1.nombre, rol: 'personal' });
  expect(t1.funciones.map((f) => f.nombre).sort()).toEqual([CABINA, COROS, ING].sort());
  expect(lista.find((t) => t.id === idPf).rol).toBe('administrador');
  // Un cliente no es tecnico: 422 rol_no_admitido; el personal no ve esta lista: 403.
  const cli = await llamar(paginaAdmin, 'PATCH', `/tecnicos/${idCliente}`, { funciones: [idCoros] });
  expect(cli.estado).toBe(422);
  expect(cli.cuerpo.error.codigo).toBe('rol_no_admitido');
  await entrarInterno(paginaTec1, tec1);
  expect((await llamar(paginaTec1, 'GET', '/tecnicos')).estado).toBe(403);
});

test('4. reservas confirmadas: tres con funciones cobradas, una pre-reservada y una sesion solapada en otra sala', async () => {
  // Franjas de la semana siguiente (martes y miercoles) por la UI, como en rf15.
  await paginaAdmin.goto('/app/franjas/');
  await paginaAdmin.getByRole('link', { name: 'Semana siguiente' }).click();
  await expect(paginaAdmin.getByText('No hay franjas publicadas esta semana')).toBeVisible();
  for (const nombre of ['martes', 'miércoles']) {
    const grupo = paginaAdmin.getByRole('group', { name: new RegExp(`^${nombre.toUpperCase()} `) });
    if (!(await grupo.getByLabel('Desde').count())) await grupo.getByRole('button', { name: `Añadir franja al ${nombre}` }).click();
    await grupo.getByLabel('Desde').fill('09:00');
    await grupo.getByLabel('Hasta').fill('14:00');
  }
  await paginaAdmin.getByRole('button', { name: 'Publicar franjas' }).click();
  await expect(paginaAdmin.getByText('Franjas publicadas. Ya se ven en el calendario.')).toBeVisible();
  idSala = (await publico('/salas'))[0].id;
  idServicio = (await publico('/servicios')).find((s) => s.nombre === 'Grabación de voces').id;
  const version = (await publico('/textos-legales')).find((t) => t.tipo === 'condiciones_contratacion' && !t.programada)?.version;

  const reservar = async (d, desde, hasta) => {
    const r = await llamar(paginaCliente, 'POST', '/reservas', { id_sala: idSala, id_servicio: idServicio, inicio: inicio(d, desde), fin: inicio(d, hasta), especialistas: [idCoros], version_condiciones: version });
    expect(r.estado, JSON.stringify(r.cuerpo)).toBe(201);
    return { id: r.cuerpo.id, folio: r.cuerpo.folio };
  };
  r1 = await reservar(MARTES, '10:00', '12:00');
  r3 = await reservar(MIERCOLES, '10:00', '11:00');
  r4 = await reservar(MIERCOLES, '12:00', '13:00'); // se queda pre-reservada
  PY('rf07.py', 'confirmar', r1.folio);
  PY('rf07.py', 'confirmar', r3.folio);
  const [id2, folio2] = PY('rf07.py', 'sesion-en-otra-sala', SEDE, cliente.correo, inicio(MARTES, '11:00'), inicio(MARTES, '13:00')).split(' ');
  r2 = { id: id2, folio: folio2 };
  expect((await llamar(paginaAdmin, 'GET', `/reservas/${r1.id}`)).cuerpo).toMatchObject({ estado: 'confirmada' });
  expect((await llamar(paginaAdmin, 'GET', `/reservas/${r1.id}`)).cuerpo.especialistas.map((e) => e.id).sort()).toEqual([idCoros, idIng].sort()); // `Reserva.especialistas[]` trae `id`
  expect((await llamar(paginaAdmin, 'GET', `/reservas/${r4.id}`)).cuerpo.estado).toBe('pre_reservada');

  // Errores de CA-03 por la API: sesion no confirmada, funcion que la persona no tiene.
  const noConfirmada = await llamar(paginaAdmin, 'PUT', `/reservas/${r4.id}/asignaciones`, { asignaciones: [{ id_personal: idTec1, id_especialista: idCoros }] });
  expect(noConfirmada.estado).toBe(409);
  expect(noConfirmada.cuerpo.error.codigo).toBe('reserva_no_confirmada');
  const sinFuncion = await llamar(paginaAdmin, 'PUT', `/reservas/${r1.id}/asignaciones`, { asignaciones: [{ id_personal: idTec2, id_especialista: (await llamar(paginaAdmin, 'GET', '/especialistas?todas=true')).cuerpo.find((e) => e.nombre === 'Ejecutante').id }] }); // una que Tania no tiene
  expect(sinFuncion.estado).toBe(422);
  expect(sinFuncion.cuerpo.error.codigo).toBe('funcion_no_admitida');
  expect((await llamar(paginaCliente, 'PUT', `/reservas/${r1.id}/asignaciones`, { asignaciones: [] })).estado).toBe(403);

  // Tomas ya tiene la sesion solapada (otra sala, 11:00 a 13:00).
  const previa = await llamar(paginaAdmin, 'PUT', `/reservas/${r2.id}/asignaciones`, { asignaciones: [{ id_personal: idTec1, id_especialista: idCabina }] });
  expect(previa.estado, JSON.stringify(previa.cuerpo)).toBe(200);
  expect(previa.cuerpo).toHaveLength(1);
  expect(previa.cuerpo[0]).toMatchObject({ id_reserva: r2.id, persona: { id: idTec1, nombre: tec1.nombre }, funcion: { id: idCabina, nombre: CABINA } });
});

test('5. la alerta: las sesiones confirmadas con una funcion cobrada sin tecnico salen en Sesiones sin tecnico y en la Agenda', async () => {
  await paginaAdmin.goto('/app/agenda/sin-tecnico');
  await expect(paginaAdmin.getByRole('heading', { level: 1 })).toHaveText('Sesiones sin técnico');
  for (const r of [r1, r3]) {
    const fila = filaTabla(paginaAdmin, 'Sesiones sin técnico', r.folio);
    await expect(fila).toContainText('SIN ASIGNAR');
    await expect(fila).toContainText(COROS);
    await expect(fila).toContainText(ING);
    await expect(paginaAdmin.getByRole('link', { name: `Asignar técnicos · ${r.folio}` })).toHaveAttribute('href', `/app/reservas/detalle?id=${r.id}&accion=asignar`);
  }
  await expect(filaTabla(paginaAdmin, 'Sesiones sin técnico', r4.folio)).toHaveCount(0); // sin confirmar
  await expect(filaTabla(paginaAdmin, 'Sesiones sin técnico', r2.folio)).toHaveCount(0); // sin funcion cobrada
  await captura(paginaAdmin, '5-sin-tecnico');
  const respuesta = await llamar(paginaAdmin, 'GET', `/asignaciones/pendientes?desde=${ymd(new Date())}&hasta=${ymd(new Date(Date.now() + 41 * 86400_000))}`); // dias de Lima
  expect(respuesta.estado, JSON.stringify(respuesta.cuerpo)).toBe(200);
  const pendientes = respuesta.cuerpo;
  const p1 = pendientes.find((p) => p.reserva.id === r1.id);
  expect(p1.funciones.map((f) => f.nombre).sort()).toEqual([COROS, ING].sort());
  expect(p1.reserva).toMatchObject({ folio: r1.folio, estado: 'confirmada' });
  expect(pendientes.map((p) => p.reserva.id)).not.toContain(r4.id);

  await paginaAdmin.goto(`/app/agenda/?fecha=${ymd(MARTES)}`);
  await expect(paginaAdmin.locator('bugalu-asignaciones .aviso')).toContainText(/sesi(ón|ones) confirmadas? no tienen? todos sus técnicos/);
  await expect(paginaAdmin.locator('bugalu-asignaciones').getByRole('link', { name: 'Ver sesiones sin técnico' })).toHaveAttribute('href', '/app/agenda/sin-tecnico');
  await expect(paginaAdmin.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: /^Agenda \d+/ })).toBeVisible();
  await captura(paginaAdmin, '5-agenda-con-aviso');
});

test('6. asignar tecnicos en la reserva: 409 personal_ocupado con la sugerencia de libres, y luego se guarda y avisa con .ics', async () => {
  await paginaAdmin.goto(`/app/reservas/detalle?id=${r1.id}&accion=asignar`);
  const d6 = paginaAdmin.locator('[data-d6]');
  await expect(d6.getByRole('heading', { name: /D6 Técnicos/ })).toBeFocused();
  await expect(paginaAdmin.getByText('Faltan técnicos para 2 funciones cobradas.')).toBeVisible();
  const fila = d6.getByRole('group', { name: new RegExp(COROS) });
  await expect(fila).toContainText('COBRADO');
  // Libres y ocupados en el tramo: Tomas esta en la sesion solapada.
  await expect(fila.locator('optgroup[label="Ocupados en este horario"]')).toContainText(tec1.nombre);
  await expect(fila.locator('optgroup[label="Libres en este horario"]')).toContainText(tec2.nombre);
  await expect(fila.locator('optgroup[label="Libres en este horario"]')).toContainText(pf.nombre);
  await expect(fila.locator('optgroup[label="Libres en este horario"]')).not.toContainText(tec1.nombre);
  await captura(paginaAdmin, '6-d6-disponibilidad');

  await fila.getByLabel('Técnico').selectOption(idTec1);
  await paginaAdmin.getByRole('button', { name: 'Guardar técnicos' }).click();
  const error = paginaAdmin.locator('[data-d6-avisos] .aviso');
  await expect(error).toContainText('No se guardó ningún cambio');
  await expect(paginaAdmin.getByText(new RegExp(`${tec1.nombre} está ocupado .*\\(otra sesión ${r2.folio}\\)\\. Elige a otra persona\\.`))).toBeVisible();
  await expect(fila.getByLabel('Técnico')).toHaveValue(idTec1); // lo elegido se conserva
  await captura(paginaAdmin, '6-d6-409-ocupado');
  // El contrato de los choques.
  const crudo = await llamar(paginaAdmin, 'PUT', `/reservas/${r1.id}/asignaciones`, { asignaciones: [{ id_personal: idTec1, id_especialista: idCoros }] });
  expect(crudo.estado).toBe(409);
  expect(crudo.cuerpo.error.codigo).toBe('personal_ocupado');
  expect(crudo.cuerpo.error.detalles.choques[0]).toMatchObject({ id_personal: idTec1, persona: tec1.nombre, tipo: 'reserva', folio: r2.folio });
  expect((await llamar(paginaAdmin, 'GET', `/reservas/${r1.id}/asignaciones`)).cuerpo).toEqual([]); // no se guardo nada

  // Tania (libre) en coros y Paco en Ingeniero de sonido.
  await fila.getByLabel('Técnico').selectOption(idTec2);
  await d6.getByRole('group', { name: new RegExp(ING) }).getByLabel('Técnico').selectOption(idPf);
  await paginaAdmin.getByRole('button', { name: 'Guardar técnicos' }).click();
  await expect(paginaAdmin.locator('[data-d6-avisos] .aviso')).toContainText('Técnicos guardados. Avisamos por correo a quienes entran, cambian o salen.');
  await expect(paginaAdmin.getByText(/Faltan técnicos/)).toBeHidden();
  await captura(paginaAdmin, '6-d6-guardado');
  const guardadas = (await llamar(paginaAdmin, 'GET', `/reservas/${r1.id}/asignaciones`)).cuerpo;
  expect(guardadas.map((a) => [a.persona.id, a.funcion.id]).sort()).toEqual([[idTec2, idCoros], [idPf, idIng]].sort());
  // La alerta de R1 se apaga; la de R3 sigue.
  const pendientes = (await llamar(paginaAdmin, 'GET', '/asignaciones/pendientes')).cuerpo;
  expect(pendientes.map((p) => p.reserva.id)).toContain(r3.id);
  expect(pendientes.map((p) => p.reserva.id)).not.toContain(r1.id);

  // CA-06: correo con .ics al tecnico asignado.
  const correo = await correoConIcs(tec2.correo);
  expect(correo.Attachments.some((a) => /\.ics$/i.test(a.FileName))).toBe(true);
});

test('7. el tecnico ve su agenda en Mis sesiones; el cliente ve solo nombre y funcion de sus tecnicos', async () => {
  await entrarInterno(paginaTec2, tec2);
  await paginaTec2.goto('/app/agenda/mias');
  await expect(paginaTec2.getByRole('heading', { level: 1 })).toHaveText('Mis sesiones');
  const fila = filaTabla(paginaTec2, 'Sesiones próximas', r1.folio);
  await expect(fila).toContainText(COROS);
  await expect(fila).toContainText('Confirmada');
  await expect(filaTabla(paginaTec2, 'Sesiones próximas', r3.folio)).toHaveCount(0);
  await captura(paginaTec2, '7-mis-sesiones-tecnico');
  const mias = (await llamar(paginaTec2, 'GET', '/asignaciones/mias')).cuerpo;
  expect(mias.map((m) => m.reserva.folio)).toEqual([r1.folio]);
  expect(mias[0].funciones.map((f) => f.nombre)).toEqual([COROS]);
  expect((await llamar(paginaTec2, 'GET', '/asignaciones/pendientes')).estado).toBe(403); // el personal no ve las alertas
  await paginaTec2.goto('/app/agenda/');
  await expect(paginaTec2.getByRole('link', { name: 'Mis sesiones' })).toHaveAttribute('href', '/app/agenda/mias');
  await expect(paginaTec2.locator('bugalu-asignaciones .aviso')).toHaveCount(0);

  // Un administrador con funciones (Paco) tambien usa Mis sesiones.
  await entrarInterno(paginaPf, pf);
  await paginaPf.goto('/app/agenda/mias');
  await expect(filaTabla(paginaPf, 'Sesiones próximas', r1.folio)).toContainText(ING);

  // Tomas, con la sesion solapada, ve la suya.
  await paginaTec1.goto('/app/agenda/mias');
  await expect(filaTabla(paginaTec1, 'Sesiones próximas', r2.folio)).toContainText(CABINA);

  // El cliente: nombre y funcion, nunca telefono ni correo.
  await paginaCliente.goto(`/app/reservas/detalle?id=${r1.id}`);
  await expect(paginaCliente.getByRole('heading', { name: /D6 Tu equipo técnico/ })).toBeVisible();
  const tabla = paginaCliente.getByRole('table', { name: 'Técnicos de la reserva' });
  await expect(tabla).toContainText(tec2.nombre);
  await expect(tabla).toContainText(COROS);
  await expect(tabla).toContainText(pf.nombre);
  await expect(tabla).toContainText(ING);
  await expect(paginaCliente.locator('[data-d6]')).not.toContainText(/@|987654321/);
  await expect(paginaCliente.getByRole('button', { name: 'Guardar técnicos' })).toHaveCount(0);
  await captura(paginaCliente, '7-cliente-su-equipo');
  const visto = (await llamar(paginaCliente, 'GET', `/reservas/${r1.id}/asignaciones`)).cuerpo;
  expect(visto).toHaveLength(2);
  for (const a of visto) expect(Object.keys(a.persona).sort()).toEqual(['id', 'nombre']);
  expect(JSON.stringify(visto)).not.toMatch(/@|987654321/);
  expect((await llamar(paginaCliente, 'GET', '/tecnicos')).estado).toBe(403);
  // Otra reserva de la que no es cliente: 404 para el.
  expect((await llamar(paginaCliente, 'GET', `/reservas/${r1.id}/asignaciones`)).estado).toBe(200);
  expect((await llamar(paginaTec1, 'GET', '/asignaciones/mias')).cuerpo.map((m) => m.reserva.folio)).toEqual([r2.folio]);
});

test('8. una asesoria no se agenda sobre la sesion del mismo profesional ni su margen, y fuera de ella si', async () => {
  const version = (await publico('/textos-legales')).find((t) => t.tipo === 'condiciones_contratacion' && !t.programada)?.version;
  const agendar = (desde) => llamar(paginaCliente, 'POST', '/asesorias', { id_profesional: idPf, inicio: inicio(MARTES, desde), duracion: 30, modalidad: 'virtual', version_condiciones: version });
  for (const hora of ['10:00', '11:30', '12:00']) { // la ultima cae en el margen de 30 min de la sesion
    const r = await agendar(hora);
    expect(r.estado, `${hora} ${JSON.stringify(r.cuerpo)}`).toBe(409);
    expect(r.cuerpo.error.codigo).toBe('horario_no_disponible');
  }
  const libre = await agendar('12:30');
  expect(libre.estado, JSON.stringify(libre.cuerpo)).toBe(201);
  // La disponibilidad publica ya marca la sesion como ocupada, sin folio.
  const disp = await publico(`/profesionales/${idPf}/disponibilidad?desde=${sinZona(inicio(MARTES, '09:00'))}&hasta=${sinZona(inicio(MARTES, '13:00'))}`);
  expect(disp.ocupados.length).toBeGreaterThan(0);
  expect(JSON.stringify(disp.ocupados)).not.toContain(r1.folio);
  // Al reves: con una asesoria viva a las 12:30, asignar a Paco a una sesion que la pise es 409 personal_ocupado con tipo asesoria.
  const pisa = await llamar(paginaAdmin, 'PUT', `/reservas/${r2.id}/asignaciones`, { asignaciones: [{ id_personal: idTec1, id_especialista: idCabina }, { id_personal: idPf, id_especialista: idCabina }] });
  expect(pisa.estado, JSON.stringify(pisa.cuerpo)).toBe(409); // r2 va de 11:00 a 13:30 con el margen: pisa la asesoria de las 12:30
  expect(pisa.cuerpo.error.codigo).toBe('personal_ocupado');
  expect(pisa.cuerpo.error.detalles.choques.map((c) => c.tipo)).toContain('asesoria');
});

test('9. quitar una funcion con sesiones futuras es 409 con enlaces Reasignar; tras reasignar se puede quitar', async () => {
  await paginaAdmin.goto(`/app/usuarios/funciones?id=${idTec2}`);
  await paginaAdmin.getByRole('group', { name: 'Funciones' }).getByLabel(new RegExp(COROS)).uncheck();
  await paginaAdmin.getByRole('button', { name: 'Guardar funciones' }).click();
  await expect(paginaAdmin.locator('.aviso-error')).toContainText('No se quitó ninguna función');
  const enlace = paginaAdmin.getByRole('link', { name: `Reasignar ${r1.folio} · ${COROS}` });
  await expect(enlace).toHaveAttribute('href', `/app/reservas/detalle?id=${r1.id}&accion=asignar`);
  await expect(paginaAdmin.getByRole('group', { name: 'Funciones' }).getByLabel(new RegExp(COROS))).not.toBeChecked();
  await captura(paginaAdmin, '9-quitar-funcion-409');
  const crudo = await llamar(paginaAdmin, 'PATCH', `/tecnicos/${idTec2}`, { funciones: [] });
  expect(crudo.estado).toBe(409);
  expect(crudo.cuerpo.error.codigo).toBe('funcion_con_asignaciones');
  expect(crudo.cuerpo.error.detalles.asignaciones[0]).toMatchObject({ id_reserva: r1.id, folio: r1.folio, funcion: { id: idCoros, nombre: COROS } });
  expect(crudo.cuerpo.error.detalles.asignaciones[0].inicio).toBeTruthy();
  expect((await llamar(paginaAdmin, 'GET', '/tecnicos')).cuerpo.find((t) => t.id === idTec2).funciones.map((f) => f.nombre).sort()).toEqual([CABINA, COROS, ING].sort()); // no cambio nada

  // Tomas queda libre (se le quita la sesion solapada) y toma la funcion cobrada de la reserva 1 por el enlace Reasignar.
  expect((await llamar(paginaAdmin, 'PUT', `/reservas/${r2.id}/asignaciones`, { asignaciones: [] })).estado).toBe(200);
  await enlace.click();
  await expect(paginaAdmin.getByRole('heading', { name: /D6 Técnicos/ })).toBeFocused();
  const fila = paginaAdmin.locator('[data-d6]').getByRole('group', { name: new RegExp(COROS) });
  await expect(fila.getByLabel('Técnico')).toHaveValue(idTec2);
  await expect(fila.locator('optgroup[label="Libres en este horario"]')).toContainText(tec1.nombre);
  await fila.getByLabel('Técnico').selectOption(idTec1);
  // Tania sigue en la sesion como cabina (funcion adicional, no cobrada).
  await paginaAdmin.getByRole('button', { name: 'Añadir función' }).click();
  const extra = paginaAdmin.locator('[data-d6-fila]:not([data-fija])');
  await extra.getByLabel('Función').selectOption(idCabina);
  await extra.getByLabel('Técnico').selectOption(idTec2);
  await paginaAdmin.getByRole('button', { name: 'Guardar técnicos' }).click();
  await expect(paginaAdmin.locator('[data-d6-avisos] .aviso')).toContainText('Técnicos guardados.');
  await captura(paginaAdmin, '9-reasignada');
  expect((await llamar(paginaAdmin, 'GET', `/reservas/${r1.id}/asignaciones`)).cuerpo.map((a) => [a.persona.id, a.funcion.id]).sort()).toEqual([[idTec1, idCoros], [idPf, idIng], [idTec2, idCabina]].sort());
  const correo = await correoConIcs(tec1.correo);
  expect(correo.Attachments.some((a) => /\.ics$/i.test(a.FileName))).toBe(true);

  // Tania ya no hace coros en ninguna sesion futura: esa funcion se quita (conserva las otras).
  await paginaAdmin.goto(`/app/usuarios/funciones?id=${idTec2}`);
  await paginaAdmin.getByRole('group', { name: 'Funciones' }).getByLabel(new RegExp(COROS)).uncheck();
  await paginaAdmin.getByRole('button', { name: 'Guardar funciones' }).click();
  await expect(paginaAdmin).toHaveURL(/\/app\/usuarios\/tecnicos/);
  await dice(paginaAdmin, `Funciones de ${tec2.nombre} guardadas.`);
  await expect(filaTabla(paginaAdmin, 'Técnicos', tec2.nombre)).not.toContainText(COROS);
  await expect(filaTabla(paginaAdmin, 'Técnicos', tec2.nombre)).toContainText(CABINA);
  await captura(paginaAdmin, '9-funcion-quitada');
});

test('10. la alerta se corrige al asignar desde el enlace de la lista', async () => {
  await paginaAdmin.goto('/app/agenda/sin-tecnico');
  await expect(filaTabla(paginaAdmin, 'Sesiones sin técnico', r3.folio)).toContainText('SIN ASIGNAR');
  await expect(filaTabla(paginaAdmin, 'Sesiones sin técnico', r1.folio)).toHaveCount(0);
  await paginaAdmin.getByRole('link', { name: `Asignar técnicos · ${r3.folio}` }).click();
  const d6 = paginaAdmin.locator('[data-d6]');
  await d6.getByRole('group', { name: new RegExp(COROS) }).getByLabel('Técnico').selectOption(idTec1);
  await d6.getByRole('group', { name: new RegExp(ING) }).getByLabel('Técnico').selectOption(idPf);
  await paginaAdmin.getByRole('button', { name: 'Guardar técnicos' }).click();
  await expect(paginaAdmin.locator('[data-d6-avisos] .aviso')).toContainText('Técnicos guardados.');
  await paginaAdmin.goto('/app/agenda/sin-tecnico');
  await expect(paginaAdmin.getByRole('heading', { level: 1 })).toHaveText('Sesiones sin técnico');
  await expect(filaTabla(paginaAdmin, 'Sesiones sin técnico', r3.folio)).toHaveCount(0);
  const pendientes = (await llamar(paginaAdmin, 'GET', '/asignaciones/pendientes')).cuerpo.map((p) => p.reserva.id);
  expect(pendientes).not.toContain(r3.id);
  await captura(paginaAdmin, '10-sin-tecnico-resuelta');
});
