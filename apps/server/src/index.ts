import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from './config.js';
import { createCueRoomServer } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env first (works from both src/index.ts and dist/index.js), then package-local .env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

async function bootstrap(): Promise<void> {
  const config = getConfig();
  const server = await createCueRoomServer(config);

  await server.fastify.listen({ port: config.port, host: config.host });
  console.log(
    `[cueroom-server] Listening on http://${config.host}:${config.port} (STT=${server.sttProvider.name})`,
  );

  const shutdown = async () => {
    console.log('[cueroom-server] Shutting down...');
    await server.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('Failed to start CueRoom server:', err);
  process.exit(1);
});
