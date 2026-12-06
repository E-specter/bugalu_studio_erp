import { defineConfig } from '@playwright/test';
import { claveServicio } from './ayudas.js';

// Recorrido real de RF-09/10 (`npx playwright test -c pruebas/real/playwright.rf09.config.js`, desde frontend/). Como playwright.rf08.config.js
// (API propia en 8010, `astro dev` propio en 4321, ninguno reutilizado, sin correos) y ademas: la API recibe la clave de servicio de Storage
// (`CLAVE_SERVICIO_SUPABASE`, tomada de CLAVE_SERVICIO_SUPABASE_PRUEBAS; no se escribe ni se imprime) y genera las copias de escucha cada 2 s.
const PUERTO_API = 8010;
export default defineConfig({
  testDir: '.',
  testMatch: 'rf09*.real.spec.js',
  outputDir: '../resultados-real',
  reporter: 'list',
  workers: 1,
  timeout: 240_000,
  use: { baseURL: 'http://localhost:4321', viewport: { width: 1440, height: 900 } },
  webServer: [
    {
      command: `uv run uvicorn bugalu.main:crear_app --factory --host 127.0.0.1 --port ${PUERTO_API} --loop bugalu.compartido.bucle:crear_bucle`,
      cwd: '../../../backend',
      env: { INTERVALO_ENVIO_CORREOS: '0', INTERVALO_GENERACION_ESCUCHA: '2', CLAVE_SERVICIO_SUPABASE: claveServicio() ?? '' },
      url: `http://127.0.0.1:${PUERTO_API}/api/v1/perfil`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx astro dev --ignore-lock --host localhost --port 4321',
      cwd: '../..',
      url: 'http://localhost:4321',
      env: { PUBLIC_URL_API: `http://127.0.0.1:${PUERTO_API}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
