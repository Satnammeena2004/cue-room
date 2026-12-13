import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const isWatch = process.argv.includes('--watch');

const mainOptions = {
  entryPoints: [path.join(rootDir, 'src/main/index.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: path.join(rootDir, 'dist-electron/main.cjs'),
  external: ['electron', 'uiohook-napi'],
  sourcemap: true,
};

const preloadOptions = {
  entryPoints: [path.join(rootDir, 'src/preload/index.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
  external: ['electron'],
  sourcemap: true,
};

async function run() {
  if (isWatch) {
    const mainCtx = await esbuild.context(mainOptions);
    const preloadCtx = await esbuild.context(preloadOptions);
    await Promise.all([mainCtx.watch(), preloadCtx.watch()]);
    console.log('[desktop] Watching main and preload...');
  } else {
    await Promise.all([
      esbuild.build(mainOptions),
      esbuild.build(preloadOptions),
    ]);
    console.log('[desktop] Built main and preload.');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
