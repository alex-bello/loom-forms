import { builtinEnvironments, type Environment } from 'vitest/runtime';

/**
 * jsdom's browser globals, with modules loaded through Vite's server ("ssr")
 * pipeline instead of the browser one. The client tests run the real Hono app
 * in-process as their `fetch`, and the browser pipeline refuses Node built-ins
 * such as `node:sqlite`.
 */
export default {
  ...builtinEnvironments.jsdom,
  name: 'jsdom-with-server',
  viteEnvironment: 'ssr',
} satisfies Environment;
