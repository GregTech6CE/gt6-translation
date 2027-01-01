import { resolve } from 'node:path';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  worker: {
    format: 'es',
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/naive-ui') ||
            id.includes('node_modules/vue') ||
            id.includes('node_modules/@vue')
          ) {
            return 'ui-vendor';
          }
          return undefined;
        },
      },
      onwarn(warning, warn) {
        // zod v4 的注释位置会触发 Rollup 的 INVALID_ANNOTATION；不影响产物。
        if (warning.code === 'INVALID_ANNOTATION') return;
        warn(warning);
      },
    },
  },
});
