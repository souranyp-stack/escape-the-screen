import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { dir: 'tests' }, // only ours: other folders may hold projects of their own
  build: { target: 'es2022', chunkSizeWarningLimit: 900, rolldownOptions: { input: { main: 'index.html', resort: 'resort/index.html' } } },
});
