import { defineConfig } from 'astro/config';

// Salida estática, sin adaptador (frontend-islas). Sin barra de herramientas de dev: la demo puede correr con `astro dev`.
export default defineConfig({ output: 'static', devToolbar: { enabled: false } });
