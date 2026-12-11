import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// base './' : le build fonctionne aussi dans un sous-dossier du portail (paddock/)
export default defineConfig({
  base: './',
  plugins: [svelte()],
  publicDir: 'public',
  server: { port: 5173, host: true },
  build: { chunkSizeWarningLimit: 1200, rollupOptions: { output: { manualChunks: { three: ['three'] } } } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] }
});
