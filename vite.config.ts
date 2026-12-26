
import { defineConfig } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { sequences } from './frontend/src/loadingIcons';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

export default defineConfig(({ command }) => ({
  root: 'frontend',
  plugins: [react(), {
    name: 'inflix-startup',
    transformIndexHtml(html) {
      const icons = sequences.flat().map(Icon => renderToStaticMarkup(createElement(Icon))).join('');
      return html.replace('<!-- startup-icons -->', icons);
    },
  }],
  define: {
    'import.meta.env.VITE_TEST_WEBSOCKET_ONLY': JSON.stringify(
      command === 'serve' &&
      process.env.PLAYWRIGHT_TEST === '1' &&
      process.env.PLAYWRIGHT_WEBSOCKET_ONLY === '1'
    ),
    'import.meta.env.VITE_SOCKET_PATH': JSON.stringify(
      process.env.VERCEL ? '/api/socket' : '/socket.io'
    ),
    'import.meta.env.VITE_SOCKET_ORIGIN': JSON.stringify(
      process.env.VERCEL
        ? 'https://inflix-backend-production.up.railway.app'
        : ''
    ),
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    ...(command === 'serve' && !process.env.PLAYWRIGHT_TEST
      ? {
          https: {
            key: readFileSync('certs/lan-key.pem'),
            cert: readFileSync('certs/lan.pem'),
          },
        }
      : {}),
    proxy: {
      '/socket.io': { target: 'http://localhost:3001', ws: true },
      '/api': 'http://localhost:3001',
    },
  },
}));
