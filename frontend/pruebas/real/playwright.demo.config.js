import { defineConfig } from '@playwright/test';
import { claveServicio } from './ayudas.js';

// Capturas de la demo (dev-audit, V2 ronda 2) contra la base de desarrollo ya sembrada: solo navega, no escribe.
// API propia en 8010 sin tareas de fondo (correos, escucha y limpieza a 0) y `astro dev` propio en 4321; ninguno reutilizado.
// Uso, desde frontend/: npx playwright test -c pruebas/real/playwright.demo.config.js
const PUERTO_API = 8010;
export default defineConfig({
  testDir: '.',
  testMatch: 'demo-capturas.real.spec.js',
  outputDir: '../resultados-real',
  reporter: 'list',
  workers: 1,
  timeout: 180_000,
  use: { baseURL: 'http://localhost:4321', viewport: { width: 1440, height: 900 } },
  webServer: [
    {
      command: `uv run uvicorn bugalu.main:crear_app --factory --host 127.0.0.1 --port ${PUERTO_API} --loop bugalu.compartido.bucle:crear_bucle`,
      cwd: '../../../backend',
      env: { INTERVALO_ENVIO_CORREOS: '0', INTERVALO_GENERACION_ESCUCHA: '0', INTERVALO_LIMPIEZA_SUBIDAS: '0', CLAVE_SERVICIO_SUPABASE: claveServicio() ?? '' },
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
