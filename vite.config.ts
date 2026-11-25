import { defineConfig } from 'vite';

// Relative base so the build works from any sub-path (e.g. https://<user>.github.io/<repo>/).
// Two pages: the landing page (index.html) and the gift builder (builder.html).
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: { main: 'index.html', builder: 'builder.html' },
    },
  },
});
