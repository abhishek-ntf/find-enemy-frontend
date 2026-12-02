import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // three.js (incl. its examples/addons) in its own long-cached chunk; colyseus.js is already lazy-loaded (dynamic import) only when going online
        manualChunks(id) { if (id.includes('node_modules/three/')) return 'three'; },
      },
    },
  },
});
