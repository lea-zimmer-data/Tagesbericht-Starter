import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Codespaces leitet den Port über *.app.github.dev weiter. Ohne diese
    // Freigabe antwortet Vite dort mit „Blocked request“. Gilt nur für den
    // Dev-Server.
    allowedHosts: ['.app.github.dev'],
    // Backend-Routen liegen unter /api, /health bleibt eigenständig.
    proxy: {
      '/health': 'http://localhost:3000',
      '/api': 'http://localhost:3000',
    },
  },
});
