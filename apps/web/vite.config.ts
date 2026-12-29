import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.VTO_API_TARGET ?? 'http://localhost:3000';
const webPort = Number(process.env.WEB_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: webPort,
    // Empty by default: only localhost and direct IPs are allowed. A deployed
    // preview adds its exact hostname per process with
    // __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS (Vite appends it to this list).
    allowedHosts: [],
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/socket.io': { target: apiTarget, ws: true, changeOrigin: true },
    },
  },
});
