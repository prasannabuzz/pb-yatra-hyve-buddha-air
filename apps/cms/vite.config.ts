import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The CMS is served under /cms (its own nginx server block in production).
export default defineConfig({
  base: '/cms/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5175,
    proxy: { '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000', changeOrigin: false } },
  },
});
