import type { CueRoomBridge } from '../preload';

declare global {
  interface Window {
    cueroom: CueRoomBridge;
  }
}

export {};
