// Config de auditoria: un solo servidor de pruebas (sin el segundo build de proveedores, que ocupa PUERTO + 1). Uso:
//   PUERTO_PRUEBAS=4341 npx playwright test -c pruebas/playwright.auditoria.config.js --workers=1 <archivos>
// Build y resultados salen a node_modules/.cache para no pisar dist-pruebas ni pruebas/resultados de otra sesion.
import { defineConfig } from '@playwright/test';

const PUERTO = Number(process.env.PUERTO_PRUEBAS) || 4341;
const SALIDA = `node_modules/.cache/dist-auditoria-${PUERTO}`;

export default defineConfig({
  testDir: '.',
  testIgnore: ['real/**'],
  outputDir: `../node_modules/.cache/resultados-auditoria-${PUERTO}`,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PUERTO}` },
  webServer: {
    cwd: '..',
    command: `npm run build -- --outDir ${SALIDA} && npm run preview -- --outDir ${SALIDA} --port ${PUERTO}`,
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
});
