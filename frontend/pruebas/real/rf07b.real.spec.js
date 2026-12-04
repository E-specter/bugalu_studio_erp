// RF-07 etapa B de punta a punta contra Supabase, backend (8010) y Mailpit reales: sin page.route. `npm run test:e2e:real -- rf07b`.
// Crea 5 cuentas, 1 funcion no cobrable (prefijo "Prueba RF07B ") y 2 reservas; al final `limpiar.py` lo borra todo. No toca cuentas @demo.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente, confirmarReserva, dia, ymd, inicio } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const MAILPIT = process.env.URL_MAILPIT ?? 'http://127.0.0.1:45624';
const CAPTURAS = 'pruebas/capturas/real-rf07b';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf07b-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Aldo Admin');
const tec1 = persona('tec1', 'Tomas Tecnico');
const tec2 = persona('tec2', 'Tania Tecnica');
const tec3 = persona('tec3', 'Tito Tecnico');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, tec1.correo, tec2.correo, tec3.correo, cliente.correo];
const PREFIJO = 'Prueba RF07B ';
const NOCOBRABLE = `${PREFIJO}cabina ${marca}`;
const ING = 'Ingeniero de sonido';
const JUEVES = dia(3);
const VIERNES = dia(4);

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaTec1, paginaTec3, paginaCliente;
let idTec1, idTec2, idTec3, idIng, idNoCobrable, idSala, idServicio, version;
let rA, rB; // {id, folio}
let creditosAntes = 0;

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
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/franjas/', '/app/usuarios/tecnicos', '/app/usuarios/funciones',
    '/app/reservas/detalle', '/app/ficha-tecnico/', '/tecnicos/ficha/', '/reservar/servicio/', '/reservar/confirmar/', '/reservar/listo/']) {
    await p.goto(ruta);
    await p.waitForLoadState('networkidle');
  }
  await p.close();
});

test.afterAll(async () => {
  console.log(PY('limpiar.py', `--funciones=${PREFIJO}`, ...correos).trim());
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
const dice = (page, texto) => expect(page.locator('.aviso').filter({ hasText: texto }).first()).toBeVisible();
const d6 = (page) => page.locator('[data-d6]');
const filaIng = (page) => d6(page).getByRole('group', { name: new RegExp(ING) });

// Reserva el servicio con el tecnico elegido por la API (como cliente) y la deja Confirmada.
const reservarConTecnico = async (d, desde, hasta, idPersona) => {
  const r = await llamar(paginaCliente, 'POST', '/reservas', { id_sala: idSala, id_servicio: idServicio, inicio: inicio(d, desde), fin: inicio(d, hasta), especialistas: [idIng], tecnicos: [{ id_especialista: idIng, id_personal: idPersona }], version_condiciones: version });
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(201);
  return { id: r.cuerpo.id, folio: r.cuerpo.folio };
};
const totales = (folio) => PY('rf07.py', 'totales', folio).split(' ').map(Number);

test('1. cuentas: administrador, tres tecnicos de personal y un cliente; funciones por la API', async ({ browser }) => {
  paginaAdmin = await registrarCuenta(browser, admin);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', admin.correo], { cwd: BACKEND });
  await entrarInterno(paginaAdmin, admin);
  paginaTec1 = await registrarCuenta(browser, tec1);
  await registrarCuenta(browser, tec2);
  paginaTec3 = await registrarCuenta(browser, tec3);
  paginaCliente = await registrarCuenta(browser, cliente);
  await prepararCliente(paginaCliente);
  let idCliente;
  [idTec1, idTec2, idTec3, idCliente] = await Promise.all([tec1, tec2, tec3, cliente].map((p) => idDe(p.correo)));
  expect(idCliente).toBeTruthy();
  for (const id of [idTec1, idTec2, idTec3]) {
    const r = await llamar(paginaAdmin, 'PATCH', `/usuarios/${id}`, { rol: 'personal', especialidad: 'Sonido' });
    expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  }
  const nueva = await llamar(paginaAdmin, 'POST', '/especialistas', { nombre: NOCOBRABLE, cobrable: false, monto_fijo: '0.00', monto_variable: '0.00', unidad: 'hora' });
  expect(nueva.estado, JSON.stringify(nueva.cuerpo)).toBe(201);
  idNoCobrable = nueva.cuerpo.id;
  idIng = (await llamar(paginaAdmin, 'GET', '/especialistas?todas=true')).cuerpo.find((e) => e.nombre === ING).id;
  for (const [id, funciones] of [[idTec1, [idIng, idNoCobrable]], [idTec2, [idIng]], [idTec3, [idNoCobrable]]]) {
    const r = await llamar(paginaAdmin, 'PATCH', `/tecnicos/${id}`, { funciones });
    expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  }
  // Franjas del jueves y el viernes de la semana siguiente, por la UI como en rf07.
  await paginaAdmin.goto('/app/franjas/');
  await paginaAdmin.getByRole('link', { name: 'Semana siguiente' }).click();
  await expect(paginaAdmin.getByText('No hay franjas publicadas esta semana')).toBeVisible();
  for (const nombre of ['jueves', 'viernes']) {
    const grupo = paginaAdmin.getByRole('group', { name: new RegExp(`^${nombre.toUpperCase()} `) });
    if (!(await grupo.getByLabel('Desde').count())) await grupo.getByRole('button', { name: `Añadir franja al ${nombre}` }).click();
    await grupo.getByLabel('Desde').fill('09:00');
    await grupo.getByLabel('Hasta').fill('14:00');
  }
  await paginaAdmin.getByRole('button', { name: 'Publicar franjas' }).click();
  await expect(paginaAdmin.getByText('Franjas publicadas. Ya se ven en el calendario.')).toBeVisible();
  idSala = (await publico('/salas'))[0].id;
  idServicio = (await publico('/servicios')).find((s) => s.nombre === 'Grabación de voces').id;
  version = (await publico('/textos-legales')).find((t) => t.tipo === 'condiciones_contratacion' && !t.programada)?.version;
  await entrarInterno(paginaTec1, tec1);
  await entrarInterno(paginaTec3, tec3);
});

test('2. el Administrador sube el adicional de Tomas por la revision sensible (CONFIRMAR)', async () => {
  await paginaAdmin.goto(`/app/usuarios/funciones?id=${idTec1}`);
  await expect(paginaAdmin.getByText(`Lo paga el cliente que elige a ${tec1.nombre} al reservar, además del precio de la función.`)).toBeVisible();
  await paginaAdmin.getByLabel('Con adicional').check();
  await paginaAdmin.getByLabel('Monto inicial (S/)').fill('40');
  await paginaAdmin.getByLabel('Por cada 30 min (S/)').fill('10');
  await paginaAdmin.getByRole('button', { name: 'Revisar adicional' }).click();
  await expect(paginaAdmin.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  const cambia = paginaAdmin.getByRole('table', { name: 'Qué cambia' });
  await expect(cambia).toContainText('MONTO FIJO');
  await expect(cambia).toContainText('S/ 40,00');
  await expect(cambia).toContainText('ADICIONAL POR 30 MIN');
  await captura(paginaAdmin, '2-adicional-revision');
  await paginaAdmin.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await paginaAdmin.getByRole('button', { name: 'Aplicar cambio' }).click();
  await dice(paginaAdmin, `Adicional de ${tec1.nombre} guardado`);
  const lista = (await llamar(paginaAdmin, 'GET', '/tecnicos')).cuerpo;
  expect(lista.find((t) => t.id === idTec1).adicional).toMatchObject({ monto_fijo: '40.00', monto_30: '10.00' });
  expect(Number(lista.find((t) => t.id === idTec2).adicional.monto_fijo)).toBe(0);
  await paginaAdmin.goto('/app/usuarios/tecnicos');
  await expect(paginaAdmin.getByRole('table', { name: 'Técnicos' }).getByRole('row').filter({ hasText: tec1.nombre })).toContainText('40,00');
  await captura(paginaAdmin, '2-tecnicos-con-adicional');
  // Quitar el adicional es dejar los dos montos en cero (lo que manda F3): sube y baja en Tito, por la API.
  for (const montos of [{ monto_fijo: '5.00', monto_30: '2.00' }, { monto_fijo: '0.00', monto_30: '0.00' }]) {
    const previa = await llamar(paginaAdmin, 'POST', '/cambios-sensibles/previsualizar', { recurso: 'tecnico', id_recurso: idTec3, cambios: montos });
    expect(previa.estado, JSON.stringify(previa.cuerpo)).toBe(200);
    expect((await llamar(paginaAdmin, 'POST', '/cambios-sensibles/confirmar', { token: previa.cuerpo.token, palabra: 'CONFIRMAR' })).estado).toBe(200);
  }
  expect(Number((await llamar(paginaAdmin, 'GET', '/tecnicos')).cuerpo.find((t) => t.id === idTec3).adicional.monto_fijo)).toBe(0);
});

test('3. el cliente elige a Tomas al reservar, ve la linea del adicional y la reserva la guarda', async () => {
  const paso = `/reservar/servicio/?inicio=${encodeURIComponent(inicio(JUEVES, '10:00'))}&duracion=120&sala=${idSala}&servicio=${idServicio}`;
  await paginaCliente.goto(paso);
  const grupo = paginaCliente.getByRole('group', { name: /Quién hace/ }).first();
  await expect(grupo.getByRole('radio', { name: 'CUALQUIERA' })).toBeChecked();
  await expect(grupo.getByText(/adicional S\/ 80,00/)).toBeVisible();
  await grupo.getByRole('radio', { name: new RegExp(tec1.nombre) }).check();
  await expect(paginaCliente.getByRole('row', { name: new RegExp(`Adicional de ${tec1.nombre}`) })).toBeVisible();
  await expect(paginaCliente.locator('[data-resumen]')).toContainText(`${ING}: ${tec1.nombre}`);
  await captura(paginaCliente, '3-eligiendo');
  await paginaCliente.getByRole('button', { name: 'Continuar' }).click();
  await paginaCliente.waitForURL(/\/reservar\/confirmar\//);
  await expect(paginaCliente.getByRole('row', { name: new RegExp(`Adicional de ${tec1.nombre}`) })).toBeVisible();
  await confirmarReserva(paginaCliente);
  await paginaCliente.waitForURL(/\/reservar\/listo\/\?id=/);
  rA = { id: new URL(paginaCliente.url()).searchParams.get('id') };
  const r = (await llamar(paginaCliente, 'GET', `/reservas/${rA.id}`)).cuerpo;
  rA.folio = r.folio;
  expect(r.precio.lineas.some((l) => l.concepto.includes(`Adicional de ${tec1.nombre}`))).toBe(true);
  const asignaciones = (await llamar(paginaCliente, 'GET', `/reservas/${rA.id}/asignaciones`)).cuerpo;
  expect(asignaciones).toEqual([expect.objectContaining({ persona: expect.objectContaining({ id: idTec1 }), elegida_por_cliente: true })]);
  // Pre-reservada: el cliente ya ve a quien eligio en su detalle.
  await paginaCliente.goto(`/app/reservas/detalle?id=${rA.id}`);
  await expect(d6(paginaCliente)).toContainText(tec1.nombre);
  await expect(d6(paginaCliente).getByText('ELEGIDO POR TI')).toBeVisible();
  await captura(paginaCliente, '3-detalle-pre-reservada');
  // Una segunda sesion, otro dia, con todo pagado.
  rB = await reservarConTecnico(VIERNES, '10:00', '12:00', idTec1);
  PY('rf07.py', 'pagar-adelanto', rA.folio);
  PY('rf07.py', 'pagar-todo', rB.folio);
  creditosAntes = (await llamar(paginaCliente, 'GET', '/creditos')).cuerpo.length;
});

test('4. 409 funcion_con_linea: quitar a Tomas de su funcion cobrada y ponerlo en otra muestra el mensaje en su fila', async () => {
  await paginaAdmin.goto(`/app/reservas/detalle?id=${rA.id}&accion=asignar`);
  const fila = filaIng(paginaAdmin);
  await expect(fila.getByText('ELEGIDO POR EL CLIENTE')).toBeVisible();
  await fila.getByRole('combobox', { name: 'Técnico' }).selectOption({ label: tec1.nombre });
  // Tomas pasa a la funcion no cobrable: lo manda al servidor en una fila nueva (la cobrada queda libre).
  await fila.getByRole('combobox', { name: 'Técnico' }).selectOption('');
  await d6(paginaAdmin).getByRole('button', { name: 'Añadir función' }).click();
  const extra = d6(paginaAdmin).getByRole('group', { name: 'Función adicional' });
  await extra.getByRole('combobox', { name: 'Función' }).selectOption({ label: NOCOBRABLE });
  await extra.getByRole('combobox', { name: 'Técnico' }).selectOption({ label: tec1.nombre });
  await d6(paginaAdmin).getByRole('button', { name: 'Guardar técnicos' }).click();
  await expect(d6(paginaAdmin)).toContainText(`Quita a ${tec1.nombre} y vuelve a añadirlo para cambiar su función: tiene un adicional cobrado.`);
  await expect(extra.getByRole('combobox', { name: 'Técnico' })).toBeFocused();
  await captura(paginaAdmin, '4-funcion-con-linea');
  const asignaciones = (await llamar(paginaAdmin, 'GET', `/reservas/${rA.id}/asignaciones`)).cuerpo;
  expect(asignaciones.map((a) => a.funcion.id)).toEqual([idIng]); // nada se guardo
});

test('5. reemplazo con solo el adelanto pagado: rebaja del saldo, sin credito, y el total no sube', async () => {
  const [totalAntes] = totales(rA.folio);
  await paginaAdmin.goto(`/app/reservas/detalle?id=${rA.id}`);
  const fila = filaIng(paginaAdmin);
  await fila.getByRole('combobox', { name: 'Técnico' }).selectOption({ label: tec2.nombre });
  await expect(fila.locator('.aviso')).toContainText(`Reemplazas a ${tec1.nombre}, a quien eligió el cliente.`);
  await expect(fila.locator('.aviso')).toContainText('rebaja primero lo que el cliente aún debe');
  await d6(paginaAdmin).getByRole('button', { name: 'Guardar técnicos' }).click();
  const panel = d6(paginaAdmin).locator('[data-d6-confirmacion]');
  await expect(panel.getByRole('heading', { name: 'CONFIRMAR REEMPLAZO' })).toBeFocused();
  await expect(panel.getByText('Se rebaja del saldo pendiente')).toBeVisible();
  await expect(panel.getByText('Recibe como crédito')).toBeHidden();
  await expect(panel).toContainText('S/ ');
  await captura(paginaAdmin, '5-confirmar-rebaja');
  await panel.getByRole('button', { name: 'Confirmar reemplazo' }).click();
  await dice(paginaAdmin, 'Se rebaja del saldo pendiente: S/');
  await expect(paginaAdmin.locator('[data-d6-avisos] .aviso')).not.toContainText('Recibe como crédito');
  const [total, cuotas] = totales(rA.folio);
  expect(total).toBeLessThan(totalAntes);
  expect(cuotas).toBe(total);
  const detalle = (await llamar(paginaCliente, 'GET', `/reservas/${rA.id}`)).cuerpo;
  expect(Number(detalle.precio.total)).toBe(total);
  expect((await llamar(paginaCliente, 'GET', '/creditos')).cuerpo.length).toBe(creditosAntes);
  await captura(paginaAdmin, '5-reemplazo-guardado');
});

test('6. reemplazo con todo pagado: la diferencia queda como credito y el total no sube', async () => {
  const [totalAntes] = totales(rB.folio);
  await paginaAdmin.goto(`/app/reservas/detalle?id=${rB.id}`);
  const fila = filaIng(paginaAdmin);
  await fila.getByRole('combobox', { name: 'Técnico' }).selectOption({ label: tec2.nombre });
  await d6(paginaAdmin).getByRole('button', { name: 'Guardar técnicos' }).click();
  const panel = d6(paginaAdmin).locator('[data-d6-confirmacion]');
  await expect(panel.getByText('Recibe como crédito')).toBeVisible();
  await expect(panel.getByText('Se rebaja del saldo pendiente')).toBeHidden();
  await captura(paginaAdmin, '6-confirmar-credito');
  await panel.getByRole('button', { name: 'Confirmar reemplazo' }).click();
  await dice(paginaAdmin, 'Recibe como crédito: S/');
  const [total, cuotas] = totales(rB.folio);
  expect(total).toBeLessThan(totalAntes);
  const detalleCredito = (await llamar(paginaCliente, 'GET', '/creditos')).cuerpo.find((c) => c.tipo === 'cambio_tecnico');
  expect(cuotas).toBe(total + Number(detalleCredito.monto)); // lo cobrado no se toca: la diferencia es el credito
  const detalle = (await llamar(paginaCliente, 'GET', `/reservas/${rB.id}`)).cuerpo;
  expect(Number(detalle.precio.total)).toBe(total);
  const creditos = (await llamar(paginaCliente, 'GET', '/creditos')).cuerpo;
  expect(creditos.length).toBe(creditosAntes + 1);
  await paginaCliente.goto(`/app/reservas/detalle?id=${rB.id}`);
  await expect(d6(paginaCliente)).toContainText(tec2.nombre);
  await captura(paginaCliente, '6-detalle-cliente');
});

test('7. ficha publica y edicion de la ficha propia: un tecnico sin funciones cobrables la edita', async () => {
  // Tito solo tiene una funcion no cobrable.
  await paginaTec3.goto('/app/ficha-tecnico/');
  await expect(paginaTec3.getByRole('heading', { level: 1, name: 'Mi ficha' })).toBeVisible();
  await paginaTec3.getByRole('textbox', { name: 'Presentación' }).fill('Mezclo discos en vivo.');
  await paginaTec3.getByRole('button', { name: 'Añadir trabajo' }).click();
  await paginaTec3.getByRole('group', { name: 'Trabajo 1' }).getByLabel(/Título/).fill('Disco en vivo');
  await paginaTec3.getByRole('group', { name: 'Trabajo 1' }).getByLabel(/Enlace/).fill('https://ejemplo.com/disco');
  await captura(paginaTec3, '7-ficha-propia');
  await paginaTec3.getByRole('button', { name: 'Guardar ficha' }).click();
  await dice(paginaTec3, 'Ficha guardada');
  const ficha = await llamar(paginaTec3, 'GET', `/tecnicos/${idTec3}/ficha`);
  expect(ficha.estado, JSON.stringify(ficha.cuerpo)).toBe(200);
  expect(ficha.cuerpo).toMatchObject({ presentacion: 'Mezclo discos en vivo.', trabajos: [{ titulo: 'Disco en vivo', enlace: 'https://ejemplo.com/disco' }] });
  // Ficha publica, sin sesion y sin precios.
  const anonimo = await nuevaPagina(paginaTec3.context().browser());
  await anonimo.goto(`/tecnicos/ficha/?id=${idTec1}`);
  await expect(anonimo.getByRole('heading', { level: 1, name: tec1.nombre })).toBeVisible();
  await expect(anonimo.getByRole('list', { name: 'Funciones' })).toContainText(ING);
  await expect(anonimo.locator('main')).not.toContainText(/S\/|@|teléfono|correo/i);
  await captura(anonimo, '7-ficha-publica');
  await anonimo.close();
});
