import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function copyLocalThree(): Plugin {
  return {
    name: 'copy-local-three',
    closeBundle() {
      const output = resolve('dist/lib');
      mkdirSync(output, { recursive: true });
      copyFileSync(resolve('lib/three.min.js'), resolve(output, 'three.min.js'));
    }
  };
}

export default defineConfig({
  plugins: [copyLocalThree()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/ws': { target: 'http://127.0.0.1:8000', ws: true }
    }
  },
  build: {
    target: 'es2022',
    sourcemap: true
  }
});
