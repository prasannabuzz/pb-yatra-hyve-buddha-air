import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000', changeOrigin: false },
      // Generated from published CMS pages and articles.
      '/sitemap.xml': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000', rewrite: () => '/api/cms/sitemap.xml' },
    },
  },
});
