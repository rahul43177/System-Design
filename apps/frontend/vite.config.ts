import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API_GATEWAY_URL = process.env.API_GATEWAY_URL || 'http://localhost:8081';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    host: '0.0.0.0', // Allow access from outside container
    proxy: {
      '/products': {
        target: API_GATEWAY_URL,
        changeOrigin: true,
      },
      '/checkout': {
        target: API_GATEWAY_URL,
        changeOrigin: true,
      },
      '/orders': {
        target: API_GATEWAY_URL,
        changeOrigin: true,
      },
      '/token': {
        target: API_GATEWAY_URL,
        changeOrigin: true,
      },
    },
  },
});

