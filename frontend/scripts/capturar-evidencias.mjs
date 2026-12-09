// Capturas de evidencia de la demo (docs/09-evidencias). Solo lectura: no confirma reservas ni envía pagos.
// Uso, desde frontend/ con la demo levantada (API 8000 y front 4330): node scripts/capturar-evidencias.mjs
// shortcut: los ids son los de la base sembrada el 2026-12-08; tras volver a sembrar, actualízalos.
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const BASE = 'http://localhost:4330';
const RAIZ = fileURLToPath(new URL('../../docs/09-evidencias/', import.meta.url));
const DIR = process.argv[2] ?? `${RAIZ}capturas`;
const COMPROBANTE = process.argv[3] ?? `${RAIZ}comprobante-de-prueba.png`;
const RESERVA_SIN_PAGO = '2c3d7df1-f11c-42d3-9950-85a4812638aa'; // Pariacaca, pre-reservada
const PAGO_POR_VALIDAR = '5ef7910d-4cff-4033-8fcd-a8496ff5c6e4'; // Diego, Plin
const navegador = await chromium.launch();
const nuevo = async () => {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'es-PE', timezoneId: 'America/Lima' });
  return [ctx, await ctx.newPage()];
};
const quieto = async (p) => { await p.waitForLoadState('networkidle'); await p.waitForTimeout(1200); };
const foto = async (p, nombre, completa = true) => { await quieto(p); await p.screenshot({ path: `${DIR}/${nombre}.png`, fullPage: completa }); console.log('ok', nombre); };
const entrar = async (p, correo, clave, volver) => {
  await p.goto(`${BASE}/acceso?volver=${encodeURIComponent(volver)}`);
  await p.getByRole('textbox', { name: 'Correo' }).fill(correo);
  await p.getByRole('textbox', { name: 'Contraseña' }).fill(clave);
  await p.getByRole('button', { name: 'Entrar al portal' }).click();
  await p.waitForURL((u) => !u.pathname.startsWith('/acceso'));
};

// 1 y 2: portal, catálogo, simulador, calendario y registro de reserva (cliente Valeria)
{
  const [ctx, p] = await nuevo();
  await p.goto(`${BASE}/`); await foto(p, '1a-portal-inicio', false); await foto(p, '1b-portal-inicio-completo');
  await p.goto(`${BASE}/asesorias/`); await foto(p, '1g-asesorias-profesionales');
  await p.goto(`${BASE}/reservar/`); await p.getByText('Cargando semana…').first().waitFor({ state: 'hidden' });
  await foto(p, '2a-calendario-disponibilidad-publico');
  await p.getByRole('button', { name: /jueves 10 de diciembre, 15:00/ }).click();
  await p.getByLabel('Duración').selectOption('3 h');
  await foto(p, '2b-reserva-horario-elegido');
  await p.locator('main button:has-text("Continuar")').click();
  await p.waitForURL(/servicio/); await foto(p, '1c-catalogo-servicios');
  await p.getByRole('radio', { name: /Grabación de banda en vivo/ }).click(); await quieto(p);
  await p.getByRole('checkbox', { name: /Neumann U87 Ai/ }).click(); await quieto(p);
  await p.getByRole('checkbox', { name: /Marshall JCM800/ }).click(); await quieto(p);
  await p.getByRole('checkbox', { name: /Productor o arreglista/ }).click(); await quieto(p);
  await foto(p, '1d-simulador-tarifas');
  await p.getByRole('region', { name: 'Precio simulado' }).screenshot({ path: `${DIR}/1e-simulador-desglose.png` }); console.log('ok 1e');
  await p.locator('main button:has-text("Continuar")').click();
  await p.getByRole('textbox', { name: 'Correo' }).fill('vale@demo.bugalu.pe');
  await p.getByRole('textbox', { name: 'Contraseña' }).fill('Demo-Bugalu-2026');
  await p.getByRole('button', { name: 'Entrar al portal' }).click();
  await p.waitForURL(/confirmar/); await foto(p, '2c-registro-reserva-confirmar');
  await p.goto(`${BASE}/app/reservas/`); await foto(p, '2d-mis-reservas-cliente');
  await p.locator('main a[href*="/app/reservas/detalle"]').first().click(); await foto(p, '2e-detalle-reserva-confirmada');
  await ctx.close();
}

// 3: anticipo y comprobante (Pariacaca, pre-reserva sin pagar; no se envía)
{
  const [ctx, p] = await nuevo();
  await entrar(p, 'pariacaca@demo.bugalu.pe', 'Demo-Bugalu-2026', `/app/reservas/detalle?id=${RESERVA_SIN_PAGO}`);
  await foto(p, '3a-reserva-pendiente-de-anticipo');
  await p.getByRole('link', { name: 'Registrar pago' }).click(); await p.waitForURL(/pagar/);
  await foto(p, '3b-pago-anticipo-formulario');
  await p.getByRole('radio', { name: 'Yape' }).click();
  await p.getByRole('textbox', { name: /Número de operación/ }).fill('00428713');
  await p.locator('#pago-captura').setInputFiles(COMPROBANTE);
  await foto(p, '3c-carga-comprobante');
  await ctx.close();
}

// 4: panel administrativo (Carla); 1f: catálogo y tarifas desde el panel
{
  const [ctx, p] = await nuevo();
  await entrar(p, 'interno@demo.bugalu.pe', 'Interno-19642df3', '/app/');
  const tomas = [
    ['/app/', '4a-panel-admin-inicio'], ['/app/pagos/', '4b-pagos-por-validar'],
    [`/app/pagos/revisar?id=${PAGO_POR_VALIDAR}`, '4c-revisar-pago-comprobante'],
    ['/app/pagos/?estado=aprobado', '4d-pagos-aprobados'], ['/app/agenda/', '4e-agenda-operativa'],
    ['/app/proyectos/', '4f-proyectos'], ['/app/reportes/', '4g-reportes'], ['/app/usuarios/', '4h-usuarios'],
    ['/app/tarifas/', '1f-catalogo-tarifas-admin'],
  ];
  for (const [ruta, nombre] of tomas) { await p.goto(BASE + ruta); await foto(p, nombre); }
  await ctx.close();
}
await navegador.close();
