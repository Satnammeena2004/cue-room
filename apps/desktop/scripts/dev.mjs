import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function start() {
  const viteServer = await createServer({
    configFile: path.join(rootDir, 'vite.config.mts'),
  });
  await viteServer.listen();
  const devUrl = 'http://localhost:5173';
  console.log(`[desktop] Vite dev server running at ${devUrl}`);

  let electronProcess = null;
  let isQuitting = false;

  const launchElectron = () => {
    if (electronProcess) {
      electronProcess.removeAllListeners('close');
      electronProcess.kill();
    }
    const env = {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
    };
    electronProcess = spawn(String(electronPath), [path.join(rootDir, 'dist-electron/main.cjs')], {
      cwd: rootDir,
      env,
      stdio: 'inherit',
    });
    electronProcess.on('close', (code) => {
      if (!isQuitting) {
        console.log(`[desktop] Electron exited with code ${code}`);
        process.exit(code ?? 0);
      }
    });
  };

  const rebuildPlugin = (name) => ({
    name: `restart-${name}`,
    setup(build) {
      build.onEnd((result) => {
        if (result.errors.length === 0) {
          console.log(`[desktop] ${name} rebuilt.`);
          if (electronProcess) {
            launchElectron();
          }
        }
      });
    },
  });

  const mainCtx = await esbuild.context({
    entryPoints: [path.join(rootDir, 'src/main/index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: path.join(rootDir, 'dist-electron/main.cjs'),
    external: ['electron', 'uiohook-napi'],
    sourcemap: true,
    plugins: [rebuildPlugin('main')],
  });

  const preloadCtx = await esbuild.context({
    entryPoints: [path.join(rootDir, 'src/preload/index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
    external: ['electron'],
    sourcemap: true,
    plugins: [rebuildPlugin('preload')],
  });

  await Promise.all([mainCtx.rebuild(), preloadCtx.rebuild()]);
  await Promise.all([mainCtx.watch(), preloadCtx.watch()]);

  launchElectron();

  const cleanup = async () => {
    isQuitting = true;
    if (electronProcess) electronProcess.kill();
    await Promise.all([mainCtx.dispose(), preloadCtx.dispose(), viteServer.close()]);
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
