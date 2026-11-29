import { defineConfig } from 'vitest/config';

// Each package's tests run with its own config: the kernel's resolve it by name to its sources.
export default defineConfig({ test: { projects: ['packages/*'] } });
