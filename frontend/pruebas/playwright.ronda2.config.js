// Config de auditoria V2 ronda 2: un servidor en PUERTO_PRUEBAS (4351 por defecto). Con SIN_BUILD=1 sirve el build anterior sin reconstruir.
//   PUERTO_PRUEBAS=4351 npx playwright test -c pruebas/playwright.ronda2.config.js --workers=1 <archivos>
import { defineConfig } from '@playwright/test';

const PUERTO = Number(process.env.PUERTO_PRUEBAS) || 4351;
process.env.PUERTO_PRUEBAS = String(PUERTO); // puertos.js (ORIGEN) lo lee en los workers: sin esto su 4321 por defecto no coincide con baseURL y las pruebas que enrutan ORIGEN caen por timeout
const SALIDA = `node_modules/.cache/dist-auditoria-${PUERTO}`;
const servir = `npm run preview -- --outDir ${SALIDA} --port ${PUERTO}`;

export default defineConfig({
  testDir: '.',
  testIgnore: ['real/**'],
  outputDir: `../node_modules/.cache/resultados-auditoria-${PUERTO}`,
  reporter: [['line']],
  use: { baseURL: `http://localhost:${PUERTO}` },
  webServer: [{
    cwd: '..',
    command: process.env.SIN_BUILD ? servir : `npm run build -- --outDir ${SALIDA} && ${servir}`,
    url: `http://localhost:${PUERTO}`,
    env: {
      PUBLIC_CATALOGO: '1',
      PUBLIC_URL_API: 'http://api.prueba',
      PUBLIC_URL_SUPABASE: 'http://supabase.prueba',
      PUBLIC_CLAVE_PUBLICABLE_SUPABASE: 'clave-publicable-de-prueba',
    },
    reuseExistingServer: false,
    timeout: 180_000,
  },
  // Con PROVEEDORES=1, el segundo build con proveedores sociales en PUERTO + 1 (lo pide proveedores.spec.js).
  ...(process.env.PROVEEDORES ? [{
    cwd: '..',
    command: `npm run build -- --outDir node_modules/.cache/dist-google-${PUERTO + 1} && node pruebas/servidor-estatico.mjs node_modules/.cache/dist-google-${PUERTO + 1} ${PUERTO + 1}`,
    url: `http://localhost:${PUERTO + 1}`,
    env: {
      PUBLIC_ACCESO_PROVEEDORES: 'google,facebook,twitter',
      PUBLIC_URL_API: 'http://api.prueba',
      PUBLIC_URL_SUPABASE: 'http://supabase.prueba',
      PUBLIC_CLAVE_PUBLICABLE_SUPABASE: 'clave-publicable-de-prueba',
    },
    reuseExistingServer: false,
    timeout: 180_000,
  }] : [])],
});
