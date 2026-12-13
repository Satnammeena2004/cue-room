import type { ServerConfig } from '../config.js';
import { DeepgramProvider } from './deepgram-provider.js';
import { MockSttProvider } from './mock-provider.js';
import type { SttProvider } from './types.js';

export * from './types.js';
export { DeepgramProvider } from './deepgram-provider.js';
export { MockSttProvider } from './mock-provider.js';

export function createSttProvider(config: ServerConfig): SttProvider {
  if (config.sttProvider === 'deepgram' && config.deepgramApiKey) {
    return new DeepgramProvider({
      apiKey: config.deepgramApiKey,
      model: config.deepgramModel,
      language: config.deepgramLanguage,
    });
  }
  return new MockSttProvider();
}
