import { defineConfig } from 'vite';

// Relative base so the build works from any sub-path (e.g. https://<user>.github.io/<repo>/).
// Three pages: the landing page (index.html), a theme's products (collection.html) and the gift builder (builder.html).
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: { main: 'index.html', collection: 'collection.html', builder: 'builder.html' },
    },
  },
});
