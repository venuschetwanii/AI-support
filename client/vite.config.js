import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    fs: { allow: ['..'] }, // the UI imports data/example.json from the repo root
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
