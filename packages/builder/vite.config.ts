import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { libraryConfig } from '../../vite.library.ts';

export default defineConfig({
  ...libraryConfig({
    test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] },
  }),
  plugins: [react()],
});
