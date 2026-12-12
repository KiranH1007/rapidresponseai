import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    env: {
      LOG_LEVEL: 'silent',
    },
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx,mjs}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['backend/src/**/*.ts', 'components/**/*.tsx', 'services/**/*.ts'],
      exclude: ['components/icons/**'],
    },
  },
});
