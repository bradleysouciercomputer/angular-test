import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  root,
  base: '/angular-test/mui/',
  plugins: [react()],
  build: { outDir: '../dist/site/mui', emptyOutDir: true }
});
