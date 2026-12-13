import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const profile = process.argv[2] || `member-${Date.now()}`;

const child = spawn(
  String(electronPath),
  [path.join(rootDir, 'dist-electron/main.cjs'), `--profile=${profile}`],
  {
    cwd: rootDir,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173',
      CUEROOM_ALLOW_MULTI: '1',
    },
    stdio: 'inherit',
  },
);

child.on('close', (code) => {
  process.exit(code ?? 0);
});
