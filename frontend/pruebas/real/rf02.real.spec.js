// RF-02 de punta a punta contra Supabase y backend (8010) reales, sin page.route: cotizacion a medida desde una asesoria `realizada`, aceptacion,
// pago de la cuota 1 con captura, horas habilitadas, reservar a cuenta (cubierta del todo y con diferencia) y cancelar en el nivel 1.
// Se corre con su propia configuracion (API con INTERVALO_ENVIO_CORREOS=0: no envia correos):
//   cd frontend && npx playwright test -c pruebas/real/playwright.rf02.config.js
// Escrito por dev-audit (RF-02, prueba real, 2026-12-05) desde RF-02 (CA-06..CA-12, precisiones 1, 7, 8, 19, 23) y las specs RF-02-cotizacion y
// RF-02-reservar-a-cuenta, no desde el codigo. Crea 3 cuentas (Administrador, profesional y cliente), 1 asesoria, 1 cotizacion, 1 proyecto y 2 reservas;
// `limpiar.py` lo borra todo al final (y los objetos de Storage). No toca cuentas @demo ni la tabla `parametro`.
//
// Lo que la spec RF-02-reservar-a-cuenta pide de las pantallas (A CUENTA en D1, D2 y D3, el Listo confirmado) se anota con `comprobar` y se afirma en
// el ultimo test: un fallo ahi no corta el recorrido (el modo serial saltaria el resto) y queda en rojo, con su clave, en el test 8.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente, confirmarReserva, dia, inicio, vaciarComprobantes } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const CAPTURAS = 'pruebas/capturas/real-rf02';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf02-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Ada Admin');
const prof = persona('prof', 'Pía Profesional');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, prof.correo, cliente.correo];
const TITULO = `Disco real ${marca}`;
const ESPECIALIDAD = `RF02 real ${marca}`;
const MIERCOLES = dia(2); // sesion 1: 2 h, cubierta por las horas
const JUEVES = dia(3); //   sesion 2: 3 h, con 1 h por encima de lo que queda
const FOLIO_COT = /^COT-\d{4}-\d{4}$/;
const plata = (x) => Math.round(Number(x) * 100) / 100;
const soles = (x) => `S/\\s*${plata(x).toFixed(2).replace('.', ',')}`;

// `comprobar(clave, fn)`: corre una asercion de pantalla; si falla guarda el motivo (primera linea) y sigue. El test 8 afirma todas las claves.
const hechos = new Set();
const rojos = {};
const comprobar = async (clave, fn) => {
  hechos.add(clave);
  try {
    await fn();
  } catch (error) {
    rojos[clave] = String(error.message).split('\n').filter((l) => l.trim()).slice(0, 4).join(' | ');
  }
};
const CORTO = { timeout: 4000 };

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaProf, paginaCliente;
let idSala, idServicio, idIngeniero, idCliente, idAsesoria;
let idCot, folioCot, idLinea, cuota1, idProyecto;
let reserva1, reserva2; // ids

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
  const p = await browser.newPage(); // calienta astro dev (ver rf01.real.spec.js)
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/franjas/', '/app/cotizaciones/', '/app/cotizaciones/detalle',
    '/app/cotizaciones/pagar', '/app/pagos/', '/app/pagos/revisar', '/app/reservas/', '/app/reservas/detalle', '/app/reservas/pagar', '/reservar/confirmar/', '/reservar/listo/']) {
    await p.goto(ruta);
    await p.waitForLoadState('networkidle');
  }
  await p.close();
});

test.afterAll(async () => {
  // Siempre: sin usuarios, asesoria, cotizacion, lineas, creditos, reservas, cuotas, comprobantes, avisos ni objetos en Storage.
  let borrados = 0;
  try {
    borrados = await vaciarComprobantes(JSON.parse(PY('capturas.py', ...correos)), SUPABASE);
  } finally {
    console.log(PY('limpiar.py', `--especialidades=${ESPECIALIDAD}`, ...correos));
  }
  console.log(`Storage: ${borrados} objetos borrados, sin huérfanos en comprobantes.`);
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
const api = async (page, metodo, ruta, cuerpo, estado = 200) => {
  const r = await llamar(page, metodo, ruta, cuerpo);
  expect(r.estado, `${metodo} ${ruta}: ${JSON.stringify(r.cuerpo)}`).toBe(estado);
  return r.cuerpo;
};
const fichaCot = (page) => page.goto(`/app/cotizaciones/detalle?id=${idCot}`);
const aviso = (page) => page.locator('[data-avisos] .aviso');

// El cliente registra el pago de una cuota por la pantalla de pagar (Yape + captura PNG) y vuelve a su detalle.
async function pagarPorPantalla(page, rutaPagar, operacion) {
  await page.goto(rutaPagar);
  await page.getByRole('radio', { name: 'Yape' }).check();
  await expect(page.getByLabel(/Monto pagado/)).not.toHaveValue('');
  const monto = await page.getByLabel(/Monto pagado/).inputValue();
  await page.getByLabel(/Número de operación/).fill(operacion);
  await page.getByLabel(/Captura del comprobante/).setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  await page.waitForURL(/\/app\/(cotizaciones|reservas)\/detalle\?id=/);
  return monto;
}
// El Administrador abre el pago en validacion de esa cuota y lo aprueba; espera a que quede aprobado.
async function aprobarPorPantalla(idCuota) {
  const pago = (await api(paginaAdmin, 'GET', '/pagos')).find((x) => x.cuota.id === idCuota);
  expect(pago, `no hay un pago en validación de la cuota ${idCuota}`).toBeTruthy();
  await paginaAdmin.goto(`/app/pagos/revisar?id=${pago.id}`);
  await paginaAdmin.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(async () => (await llamar(paginaAdmin, 'GET', `/pagos/${pago.id}`)).cuerpo?.estado, { timeout: 20_000 }).toBe('aprobado');
}
const reservarConHoras = async (page, d, hora, duracion) => {
  await page.goto(`/reservar/confirmar/?inicio=${encodeURIComponent(inicio(d, hora))}&duracion=${duracion}&sala=${idSala}&servicio=${idServicio}&linea=${idLinea}`);
  await confirmarReserva(page);
  await page.waitForURL(/\/reservar\/listo\/\?id=/);
  return new URL(page.url()).searchParams.get('id');
};
const horasDelCliente = async () => (await api(paginaCliente, 'GET', '/cotizaciones/horas')).map((h) => ({ ...h, restantes: Number(h.horas_restantes) }));

test('0. cuentas (Administrador, profesional, cliente), franjas del miércoles y el jueves y una asesoría realizada', async ({ browser }) => {
  paginaAdmin = await registrarCuenta(browser, admin);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', admin.correo], { cwd: BACKEND });
  await entrarInterno(paginaAdmin, admin);
  paginaProf = await registrarCuenta(browser, prof);
  paginaCliente = await registrarCuenta(browser, cliente);
  await prepararCliente(paginaCliente);
  await api(paginaAdmin, 'PATCH', `/usuarios/${await idDe(prof.correo)}`, { rol: 'profesional' });
  await entrarInterno(paginaProf, prof);
  idCliente = await idDe(cliente.correo);
  // La asesoría exige un profesional publicado: especialidad propia de la corrida, precios con la vista previa y CONFIRMAR de RF-20, perfil activo.
  const idProf = await idDe(prof.correo);
  const especialidad = (await api(paginaAdmin, 'POST', '/especialidades-asesoria', { nombre: ESPECIALIDAD }, 201)).id;
  await api(paginaProf, 'PATCH', `/profesionales/${idProf}`, { especialidades: [especialidad] });
  const previa = await api(paginaAdmin, 'POST', '/cambios-sensibles/previsualizar', { recurso: 'profesional', id_recurso: idProf, cambios: { precios: { 30: '50.00', 60: '90.00' } } });
  await api(paginaAdmin, 'POST', '/cambios-sensibles/confirmar', { token: previa.token, palabra: 'CONFIRMAR' });
  expect((await api(paginaAdmin, 'PATCH', `/profesionales/${idProf}`, { activo: true })).publicado).toBe(true);
  await paginaAdmin.goto('/app/franjas/');
  await paginaAdmin.getByRole('link', { name: 'Semana siguiente' }).click();
  for (const nombre of ['miércoles', 'jueves']) {
    const grupo = paginaAdmin.getByRole('group', { name: new RegExp(`^${nombre.toUpperCase()} `) });
    if (!(await grupo.getByLabel('Desde').count())) await grupo.getByRole('button', { name: `Añadir franja al ${nombre}` }).click();
    await grupo.getByLabel('Desde').fill('09:00');
    await grupo.getByLabel('Hasta').fill('16:00');
  }
  await paginaAdmin.getByRole('button', { name: 'Publicar franjas' }).click();
  await expect(paginaAdmin.getByText('Franjas publicadas. Ya se ven en el calendario.')).toBeVisible();
  idSala = (await publico('/salas'))[0].id;
  idServicio = (await publico('/servicios')).find((s) => s.nombre === 'Grabación de voces').id;
  idIngeniero = (await publico('/especialistas')).find((e) => e.nombre === 'Ingeniero de sonido').id;
  idAsesoria = PY('rf02.py', cliente.correo, prof.correo);
  const realizada = await api(paginaProf, 'POST', `/asesorias/${idAsesoria}/realizada`);
  expect(realizada.estado).toBe('realizada');
});

test('1. el profesional crea un borrador desde su asesoría realizada y lo envía a revisión', async () => {
  const lineas = [{ tipo: 'catalogo', id_sala: idSala, id_servicio: idServicio, cantidad: '4', especialistas: [idIngeniero] }];
  const c = await api(paginaProf, 'POST', '/cotizaciones', { id_asesoria: idAsesoria, titulo: TITULO, nota: 'Borrador del profesional', lineas }, 201);
  expect(c).toMatchObject({ estado: 'borrador', titulo: TITULO, id_asesoria: idAsesoria });
  expect(c.cliente.id).toBe(idCliente); // el cliente es el de la asesoría
  expect(c.folio).toMatch(FOLIO_COT);
  expect(c.lineas).toHaveLength(1);
  idCot = c.id;
  folioCot = c.folio;
  const p = paginaProf;
  await fichaCot(p);
  await expect(p.getByRole('heading', { level: 1 })).toContainText(`COTIZACIÓN ${folioCot}`);
  await p.getByRole('button', { name: 'Enviar a revisión' }).click();
  await p.getByRole('region', { name: /Enviar a revisión/i }).getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(aviso(p)).toContainText('Enviada a revisión. Avisamos al Administrador por correo.');
  expect((await api(paginaAdmin, 'GET', `/cotizaciones/${idCot}`)).estado).toBe('en_revision');
  await expect(p.getByRole('link', { name: 'Editar cotización' })).toHaveCount(0); // en revisión ya no se edita
  await captura(p, '1-en-revision');
});

test('2. el Administrador ajusta la cotización en revisión (suma una partida libre) y la emite', async () => {
  const antes = await api(paginaAdmin, 'GET', `/cotizaciones/${idCot}`);
  const lineas = [
    { tipo: 'catalogo', id_sala: idSala, id_servicio: idServicio, cantidad: '4', especialistas: [idIngeniero] },
    { tipo: 'libre', concepto: 'Mezcla por tema', cantidad: '4', precio_unitario: '150.00' },
  ];
  const ajustada = await api(paginaAdmin, 'PUT', `/cotizaciones/${idCot}`, { titulo: TITULO, nota: 'Ajustada por el estudio', lineas });
  expect(ajustada.estado).toBe('en_revision');
  expect(plata(ajustada.total) - plata(antes.total)).toBeCloseTo(600, 2); // la partida libre: 4 x 150
  expect(ajustada.cuotas.map((q) => q.hito)).toEqual(['al_aceptar', 'al_aprobar_version']);
  expect(plata(ajustada.cuotas[0].monto) + plata(ajustada.cuotas[1].monto)).toBeCloseTo(plata(ajustada.total), 2);
  const p = paginaAdmin;
  await fichaCot(p);
  await p.getByRole('button', { name: 'Emitir cotización' }).click();
  await p.getByRole('button', { name: 'Emitir y enviar' }).click();
  await expect(aviso(p)).toContainText('Cotización emitida.');
  const c = await api(p, 'GET', `/cotizaciones/${idCot}`);
  expect(c.estado).toBe('emitida');
  expect(c.fecha_vigencia).toBeTruthy();
  expect(c.nota).toBe('Ajustada por el estudio');
  await captura(p, '2-emitida');
});

test('3. el cliente acepta: nace el proyecto; paga la cuota 1 con captura', async () => {
  const p = paginaCliente;
  await fichaCot(p);
  await expect(p.getByRole('heading', { level: 1 })).toContainText(`COTIZACIÓN ${folioCot}`);
  await p.getByRole('button', { name: 'Aceptar cotización' }).click();
  await p.getByRole('button', { name: 'Aceptar y crear proyecto' }).click();
  await expect(aviso(p)).toContainText('Aceptaste la cotización y nació tu proyecto');
  const c = await api(p, 'GET', `/cotizaciones/${idCot}`);
  expect(c.estado).toBe('aceptada');
  expect(c.proyecto?.id).toBeTruthy();
  idProyecto = c.proyecto.id;
  const proyecto = await api(p, 'GET', `/proyectos/${idProyecto}`);
  expect(proyecto.estado).toBe('activo');
  cuota1 = c.cuotas.find((q) => q.orden === 1);
  expect(cuota1).toMatchObject({ hito: 'al_aceptar', estado: 'pendiente' });
  expect(cuota1.vence).toBeTruthy(); // la cuota al_aceptar lleva su plazo
  expect(c.horas_habilitadas_en ?? null).toBeNull(); // sin pagar no hay horas
  expect(await horasDelCliente()).toEqual([]);
  await captura(p, '3-aceptada');
  await p.getByRole('region', { name: /C4 Plan de pagos/ }).getByRole('link', { name: 'Registrar pago' }).click();
  await p.waitForURL(/\/app\/cotizaciones\/pagar\?id=.*&cuota=/);
  const monto = await pagarPorPantalla(p, p.url(), `OP${marca}1`.toUpperCase());
  expect(plata(monto.replace(',', '.'))).toBeCloseTo(plata(cuota1.monto), 2); // paga lo que pide la cuota 1
  await expect(p.getByRole('heading', { level: 1 })).toContainText(folioCot);
  const despues = await api(p, 'GET', `/cotizaciones/${idCot}`);
  expect(despues.horas_habilitadas_en ?? null).toBeNull(); // en validación todavía no habilita horas
  await captura(p, '3-pago-en-validacion');
});

test('4. el Administrador aprueba el pago y se habilitan las horas', async () => {
  await aprobarPorPantalla(cuota1.id);
  const c = await api(paginaCliente, 'GET', `/cotizaciones/${idCot}`);
  expect(c.cuotas.find((q) => q.orden === 1).estado).toBe('pagada');
  expect(c.horas_habilitadas_en).toBeTruthy();
  expect(c.horas_vencen).toBeTruthy();
  const horas = await horasDelCliente();
  expect(horas).toHaveLength(1);
  expect(horas[0]).toMatchObject({ folio: folioCot, id_servicio: idServicio, restantes: 4 });
  idLinea = horas[0].id_linea;
  await fichaCot(paginaCliente);
  const c5 = paginaCliente.getByRole('region', { name: /C5 Horas de sala/ });
  await expect(c5).toContainText(/Habilitadas el/);
  await expect(c5.getByRole('link', { name: /Reservar con/ })).toHaveAttribute('href', new RegExp(`/reservar\\?linea=${idLinea}`));
  await captura(paginaCliente, '4-horas-habilitadas');
});

test('5. reserva a cuenta cubierta del todo: nace confirmada, sin cuotas, y Mis reservas muestra A CUENTA en D1, D2 y D3', async () => {
  const p = paginaCliente;
  await p.goto(`/reservar/confirmar/?inicio=${encodeURIComponent(inicio(MIERCOLES, '10:00'))}&duracion=120&sala=${idSala}&servicio=${idServicio}&linea=${idLinea}`);
  await comprobar('confirmar-a-cuenta', () => expect(p.getByText(/A cuenta/i).first()).toBeVisible(CORTO)); // R1/R2 con la fila A CUENTA
  await captura(p, '5-confirmar-a-cuenta');
  await confirmarReserva(p);
  await p.waitForURL(/\/reservar\/listo\/\?id=/);
  reserva1 = new URL(p.url()).searchParams.get('id');
  const r = await api(p, 'GET', `/reservas/${reserva1}`); // lo que la API sabe de la reserva (el Listo se pinta con esto)
  const listo = p.locator('[data-listo]');
  await comprobar('listo-aviso', () => expect(p.getByText(`Reserva confirmada con tus horas de ${folioCot}.`)).toBeVisible(CORTO));
  await comprobar('listo-confirmada', async () => {
    await expect(listo).toContainText(/confirmada/i, CORTO);
    await expect(listo).not.toContainText(/pre-reservada/i, CORTO);
  });
  await comprobar('listo-sin-anticipo', () => expect(listo).not.toContainText(/anticipo/i, CORTO));
  await comprobar('listo-fila-a-cuenta', () => expect(listo).toContainText(new RegExp(`A CUENTA[\\s\\S]*${folioCot}`, 'i'), CORTO));
  await comprobar('listo-sala-servicio', () => expect(listo).not.toContainText('[object Object]', CORTO));
  // Ronda 4: "1. Usamos {horas} de tu cotización {folio}; te quedan {horas_restantes}. 2. Te esperamos el {fecha} a las {HH:mm}. 3. ..." (spec, Copy)
  await comprobar('listo-pasos', async () => {
    const pasos = listo.locator('.res-siguientes li');
    await expect(pasos).toHaveCount(3, CORTO);
    await expect(pasos.nth(0)).toHaveText(`Usamos 2 h de tu cotización ${folioCot}; te quedan 2 h.`, CORTO);
    await expect(pasos.nth(1)).toHaveText(/^Te esperamos el \d{1,2} \p{L}+ \d{4} a las \d{2}:\d{2}\.$/u, CORTO);
    await expect(pasos.nth(2)).toHaveText('Si necesitas cancelar o cambiar la fecha, hazlo desde tu reserva.', CORTO);
  });
  await captura(p, '5-listo');
  expect(r.estado).toBe('confirmada'); // CA-11: nada por pagar
  expect(r.a_cuenta.horas_restantes).toBe('2.0'); // ronda 4: texto con 1 decimal, lo que le queda a la linea (4 - 2)
  expect(r.cuotas).toEqual([]);
  expect(plata(r.por_pagar)).toBe(0);
  expect(r.a_cuenta).toMatchObject({ id_cotizacion: idCot, folio: folioCot });
  expect(Number(r.a_cuenta.horas)).toBe(2);
  const cuenta = r.precio.lineas.filter((l) => l.concepto.startsWith(`A cuenta de ${folioCot}`));
  expect(cuenta).toHaveLength(1);
  expect(plata(cuenta[0].monto)).toBeLessThan(0);
  expect((await horasDelCliente())[0].restantes).toBe(2); // 4 - 2

  // Mis reservas: el detalle de la reserva (spec RF-02-reservar-a-cuenta, tabla Composicion, fila "Mis reservas, detalle").
  await p.goto(`/app/reservas/detalle?id=${reserva1}`);
  await expect(p.getByRole('heading', { level: 1 })).toHaveText(/R-\d{4}-\d+/);
  const d1 = p.getByRole('region', { name: /D1 Reserva/ });
  await comprobar('D1', () => expect(d1).toContainText(/A cuenta/i, CORTO));
  await comprobar('D1-enlace', () => expect(d1.getByRole('link', { name: new RegExp(folioCot) })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${idCot}`, CORTO));
  await comprobar('D2', () => expect(p.getByRole('region', { name: /D2/ })).toContainText(new RegExp(`A cuenta de ${folioCot}`), CORTO));
  await comprobar('D2-signo', () => expect(p.getByRole('region', { name: /D2/ })).toContainText(/− S\/\s*\d[\d\s]*,\d{2}/, CORTO)); // ronda 4: "− S/ x", no un guion
  await comprobar('D3', () => expect(p.getByRole('region', { name: /D3 Cuotas/ })).toContainText(`Sin cuotas: tus horas de ${folioCot} cubren esta sesión.`, CORTO));
  await captura(p, '5-mis-reservas-detalle');
  // Ronda 4 (decision 11): la linea de catalogo lleva `monto_sesion_adicional` (texto, 2 decimales) y la libre no; la ficha pinta la nota solo bajo la de catalogo.
  const cot = await api(p, 'GET', `/cotizaciones/${idCot}`);
  const lineaCat = cot.lineas.find((l) => l.tipo === 'catalogo');
  expect(lineaCat.monto_sesion_adicional).toMatch(/^\d+\.\d{2}$/);
  for (const l of cot.lineas.filter((x) => x.tipo === 'libre')) expect('monto_sesion_adicional' in l).toBe(false);
  await fichaCot(p);
  const tabla = p.getByRole('table', { name: 'Líneas' });
  await comprobar('ficha-nota-sesion', () => expect(tabla.getByText(/Incluye 1 sesión; cada sesión adicional: S\/\s*\d/)).toHaveCount(1, CORTO));
  await comprobar('ficha-nota-solo-catalogo', () => expect(tabla.getByText(/Incluye 1 sesión/)).toHaveCount(cot.lineas.filter((l) => l.tipo === 'catalogo').length, CORTO));
  // la lista de Mis reservas la trae confirmada
  await p.goto('/app/reservas/');
  await expect(p.getByRole('link', { name: new RegExp(`Ver reserva ${r.folio}`) })).toBeVisible();
});

test('6. otra sesión con más horas de las que quedan: se cubren 2 h y el cliente paga solo la diferencia', async () => {
  const p = paginaCliente;
  reserva2 = await reservarConHoras(p, JUEVES, '10:00', 180); // 3 h con 2 h de saldo
  const r = await api(p, 'GET', `/reservas/${reserva2}`);
  expect(r.estado).toBe('pre_reservada');
  expect(Number(r.a_cuenta.horas)).toBe(2); // precision 23: nunca mas horas que el saldo
  const porPagar = plata(r.por_pagar);
  expect(porPagar).toBeGreaterThan(0);
  expect(porPagar).toBeLessThan(plata(r.precio.total));
  expect(plata(r.precio.total) - plata(r.a_cuenta.monto)).toBeCloseTo(porPagar, 2); // total = a cuenta + por pagar (precision 19)
  expect(r.cuotas.reduce((s, q) => s + plata(q.monto), 0)).toBeCloseTo(porPagar, 2); // las cuotas suman lo que queda (precision 8)
  expect(await horasDelCliente()).toEqual([]); // sin saldo la línea ya no se ofrece
  const cuota = r.cuotas.find((q) => q.hito === 'al_reservar');
  await comprobar('listo-resto-fila-a-cuenta', () => expect(p.locator('[data-listo]')).toContainText(new RegExp(`A CUENTA[\\s\\S]*${folioCot}`, 'i'), CORTO));
  await comprobar('listo-resto-anticipo', () => expect(p.locator('[data-listo]')).toContainText(new RegExp(`Paga el anticipo de ${soles(cuota.monto)}`), CORTO)); // sobre lo que queda
  await captura(p, '6-listo-con-resto');
  await p.goto(`/app/reservas/detalle?id=${reserva2}`);
  await comprobar('D1-con-resto', () => expect(p.getByRole('region', { name: /D1 Reserva/ })).toContainText(/A cuenta/i, CORTO));
  await comprobar('D3-con-resto', () => expect(p.getByRole('region', { name: /D3 Cuotas/ })).not.toContainText(/Sin cuotas/, CORTO)); // tiene cuotas por lo que queda
  // paga la cuota 1 por pantalla: la captura va por lo que falta, no por el total de la sesión
  await p.getByRole('link', { name: 'Registrar pago' }).click();
  const monto = await pagarPorPantalla(p, p.url(), `OP${marca}2`.toUpperCase());
  expect(plata(monto.replace(',', '.'))).toBeCloseTo(plata(cuota.monto), 2);
  expect(plata(cuota.monto)).toBeLessThanOrEqual(porPagar);
  await aprobarPorPantalla(cuota.id);
  expect((await api(p, 'GET', `/reservas/${reserva2}`)).estado).toBe('confirmada');
  await captura(p, '6-confirmada');
});

test('7. el cliente cancela la sesión 1 en el nivel 1 y le vuelven las horas', async () => {
  const p = paginaCliente;
  await p.goto(`/app/reservas/detalle?id=${reserva1}`);
  await p.getByRole('button', { name: 'Solicitar cancelación' }).click();
  const confirmar = p.getByRole('button', { name: 'Confirmar cancelación' });
  await expect(confirmar).toBeVisible();
  await captura(p, '7-cancelar-previa');
  await confirmar.click();
  await expect(p.getByText('Cancelada', { exact: true }).first()).toBeVisible();
  expect((await api(p, 'GET', `/reservas/${reserva1}`)).estado).toBe('cancelada');
  const horas = await horasDelCliente();
  expect(horas).toHaveLength(1);
  expect(horas[0].restantes).toBe(2); // nivel 1: vuelven las 2 h
  const c = await api(p, 'GET', `/cotizaciones/${idCot}`);
  const linea = c.lineas.find((l) => l.tipo === 'catalogo');
  expect([Number(linea.horas_usadas), Number(linea.horas_restantes)]).toEqual([2, 2]); // la sesión 2 sigue usando 2 h
  expect((await api(p, 'GET', `/reservas/${reserva2}`)).estado).toBe('confirmada'); // la otra no se toca
  await captura(p, '7-cancelada');
});

test('8. lo que la spec RF-02-reservar-a-cuenta pide de las pantallas: confirmar, Listo y Mis reservas (D1, D2, D3) con A CUENTA', async () => {
  const CLAVES = {
    'confirmar-a-cuenta': 'Confirmar (R1/R2) muestra la fila A CUENTA',
    'listo-aviso': 'Listo, nada por pagar: aviso "Reserva confirmada con tus horas de {folio}."',
    'listo-confirmada': 'Listo, nada por pagar: L1 con el indicador CONFIRMADA (no PRE-RESERVADA)',
    'listo-sin-anticipo': 'Listo, nada por pagar: sin "Paga el anticipo" ni fila ANTICIPO',
    'listo-fila-a-cuenta': 'Listo, nada por pagar: L1 con la fila A CUENTA "{folio} · {horas}"',
    'listo-sala-servicio': 'Listo: SALA y SERVICIO se leen (no "[object Object]")',
    D1: 'Mis reservas D1 suma la fila A CUENTA',
    'D1-enlace': 'Mis reservas D1: A CUENTA enlaza a la cotización',
    D2: 'Mis reservas D2 trae la fila "A cuenta de {folio}"',
    D3: 'Mis reservas D3 sin cuotas: "Sin cuotas: tus horas de {folio} cubren esta sesión."',
    'listo-pasos': 'Listo, nada por pagar: los tres pasos con "Usamos {horas} ...; te quedan {horas_restantes}."',
    'D2-signo': 'Mis reservas D2: la fila "A cuenta de" con el signo "− S/"',
    'ficha-nota-sesion': 'Ficha de la cotización: nota "Incluye 1 sesión; cada sesión adicional: S/ X" bajo la línea de catálogo',
    'ficha-nota-solo-catalogo': 'Ficha de la cotización: la nota no sale bajo las partidas libres',
    'listo-resto-fila-a-cuenta': 'Listo, con resto: L1 con la fila A CUENTA',
    'listo-resto-anticipo': 'Listo, con resto: "Paga el anticipo de" lo que dice la cuota 1 (sobre lo que queda)',
    'D1-con-resto': 'Mis reservas D1 (con resto) suma la fila A CUENTA',
    'D3-con-resto': 'Mis reservas D3 (con resto) lista cuotas, no dice "Sin cuotas"',
  };
  for (const [clave, que] of Object.entries(CLAVES)) {
    expect.soft(hechos.has(clave), `${que}: no se llegó a comprobar`).toBe(true);
    expect.soft(rojos[clave] ?? null, que).toBeNull();
  }
});
