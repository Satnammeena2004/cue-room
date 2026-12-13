import { describe, expect, it } from 'vitest';
import { createCueRoomServer } from './app.js';

describe('CueRoomServer health & rate limiter', () => {
  it('returns ok on GET /health via Fastify inject', async () => {
    const server = await createCueRoomServer({ sttProvider: 'mock' });
    const res = await server.fastify.inject({
      method: 'GET',
      url: '/health',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { status: string; service: string; sttProvider: string; rooms: number };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('cueroom-server');
    expect(body.sttProvider).toBe('mock');
    expect(body.rooms).toBe(0);
    await server.close();
  });
});
