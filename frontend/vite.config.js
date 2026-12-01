// Vite build and /api dev proxy configuration (used by npm run dev/build).
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // The web app only ever talks to the Express API.
    proxy: { '/api': 'http://localhost:4000' },
  },
});
