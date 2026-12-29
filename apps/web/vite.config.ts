import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.VTO_API_TARGET ?? 'http://localhost:3000';
const webPort = Number(process.env.WEB_PORT ?? 5173);
// Empty by default: only localhost and direct IPs are allowed. A deployed
// preview passes its exact hostname list per process with VTO_ALLOWED_HOSTS,
// so no public hostname is committed to the repository.
const allowedHosts = (process.env.VTO_ALLOWED_HOSTS ?? '').split(',').map(value => value.trim()).filter(Boolean);

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: webPort,
    allowedHosts,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/socket.io': { target: apiTarget, ws: true, changeOrigin: true },
    },
  },
});
