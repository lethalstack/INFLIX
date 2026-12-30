
import { defineConfig } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolve } from 'node:path';
import { SiteHeader } from './frontend/src/SiteHeader';
import { SiteFooter } from './frontend/src/SiteFooter';
import { sequences } from './frontend/src/loadingIcons';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

export default defineConfig(({ command }) => ({
  root: 'frontend',
  // Keep test builds separate even when workspaces share node_modules.
  cacheDir: process.env.PLAYWRIGHT_TEST ? '.vite-tests' : '.vite-dev',
  resolve: { dedupe: ['react', 'react-dom'] },
  plugins: [react(), {
    name: 'inflix-startup',
    transformIndexHtml(html) {
      if (html.includes('<!-- site-footer -->')) {
        return html.replace('<!-- site-header -->', renderToStaticMarkup(createElement(SiteHeader))).replace('<!-- site-footer -->', renderToStaticMarkup(createElement(SiteFooter, {})));
      }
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
    rollupOptions: {
      input: ['admin','index', 'about', 'blog', 'faq', 'alternatives', 'contact', 'child-safety'].map(
        name => resolve('frontend', name + '.html'),
      ),
    },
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
