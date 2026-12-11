import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('tsx/package.json'))('esbuild');
const output = process.env.FX_E2E_DIST_DIR?.trim() || 'dist';
if (!/^[a-zA-Z0-9_-]+$/.test(output)) throw new Error('Invalid static export directory');

// Fork builds never load the public figure script. Omit its implementation
// there as well, because forks can report the same chain ID as Ethereum.
const fork = process.env.NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE === '1' || process.env.NEXT_PUBLIC_FX_SCREENSHOT_MODE === '1';
await build({
  absWorkingDir: app,
  ...(fork ? { stdin: { contents: '', loader: 'js' } } : { entryPoints: ['src/lib/fxSaveEarlyFigures.ts'] }),
  outfile: resolve(app, output, 'earn-market-v1.js'),
  bundle: true, platform: 'browser', format: 'iife', target: 'es2020', minify: true,
  define: { 'process.env.NEXT_PUBLIC_FX_LOCAL_FORK_TEST_MODE': '""', 'process.env.NEXT_PUBLIC_FX_SCREENSHOT_MODE': '""' },
});
