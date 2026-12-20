import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = 'http://127.0.0.1:8772';

export default defineConfig({
  plugins: [react()],
  base: '/',
  server: {
    host: '127.0.0.1',
    proxy: Object.fromEntries(
      ['/api', '/legacy', '/static', '/chips', '/health'].map((path) => [
        path, { target: backend, changeOrigin: true },
      ]),
    ),
  },
  build: {
    assetsDir: 'web-assets',
  },
});
