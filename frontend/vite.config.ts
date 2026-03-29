import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        // Long timeout for SSE stress test streams
        timeout: 600000,
        // Disable proxy buffering so SSE events flow immediately
        configure: (proxy) => {
          proxy.on('proxyReq', (_proxyReq, req) => {
            // For SSE endpoints, set no timeout on the socket
            if (req.url?.includes('/stress/start')) {
              req.socket.setTimeout(0);
            }
          });
          proxy.on('proxyRes', (proxyRes, req) => {
            if (req.url?.includes('/stress/start')) {
              proxyRes.headers['cache-control'] = 'no-cache';
              proxyRes.headers['x-accel-buffering'] = 'no';
            }
          });
          // Don't crash on connection resets — just log
          proxy.on('error', (err, _req, res) => {
            console.warn('[proxy]', err.message);
            if (res && 'writeHead' in res && !res.headersSent) {
              (res as any).writeHead(502, { 'Content-Type': 'application/json' });
              (res as any).end(JSON.stringify({ error: 'Proxy error: ' + err.message }));
            }
          });
        },
      },
    },
  },
});
