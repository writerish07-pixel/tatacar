import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs separately; the proxy keeps one address, as in production.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/socket.io': { target: 'http://localhost:3000', ws: true } } },
});
