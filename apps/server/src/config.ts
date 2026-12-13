import crypto from 'node:crypto';

export interface ServerConfig {
  port: number;
  host: string;
  jwtSecret: string;
  sttProvider: 'deepgram' | 'mock';
  deepgramApiKey: string;
  deepgramModel: string;
  deepgramLanguage: string;
  corsOrigin: string;
}

let cachedConfig: ServerConfig | null = null;

export function getConfig(): ServerConfig {
  if (cachedConfig) return cachedConfig;

  const envSecret = process.env.JWT_SECRET?.trim();
  let jwtSecret = envSecret ?? '';
  if (!jwtSecret || jwtSecret === 'change-me-to-a-long-random-secret') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET must be configured in production');
    }
    jwtSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[config] JWT_SECRET not set; using ephemeral dev secret');
  }

  const deepgramApiKey = process.env.DEEPGRAM_API_KEY?.trim() ?? '';
  const requestedProvider = (process.env.STT_PROVIDER?.trim().toLowerCase() ?? 'deepgram') as
    | 'deepgram'
    | 'mock';
  let sttProvider: 'deepgram' | 'mock' = requestedProvider === 'mock' ? 'mock' : 'deepgram';

  if (sttProvider === 'deepgram' && !deepgramApiKey) {
    console.warn('[config] DEEPGRAM_API_KEY is missing; falling back to MockSttProvider');
    sttProvider = 'mock';
  }

  cachedConfig = {
    port: Number(process.env.PORT ?? 4000),
    host: process.env.HOST ?? '0.0.0.0',
    jwtSecret,
    sttProvider,
    deepgramApiKey,
    deepgramModel: process.env.DEEPGRAM_MODEL?.trim() || 'nova-3',
    deepgramLanguage: process.env.DEEPGRAM_LANGUAGE?.trim() || 'en',
    corsOrigin: process.env.CORS_ORIGIN?.trim() || '*',
  };

  return cachedConfig;
}
