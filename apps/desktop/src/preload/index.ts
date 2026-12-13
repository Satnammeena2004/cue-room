import { contextBridge, ipcRenderer } from 'electron';
import type { HotkeyEventType, HotkeyStatus, LeadOverlayState } from '../main/types';

const cueroomApi = {
  getAppInfo: (): Promise<{ version: string; platform: string }> =>
    ipcRenderer.invoke('app:get-info'),

  registerHotkey: (accelerator: string): Promise<HotkeyStatus> =>
    ipcRenderer.invoke('hotkey:register', accelerator),

  getHotkeyStatus: (): Promise<HotkeyStatus> =>
    ipcRenderer.invoke('hotkey:status'),

  onHotkeyEvent: (callback: (event: HotkeyEventType) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, eventType: HotkeyEventType) => {
      callback(eventType);
    };
    ipcRenderer.on('hotkey:event', handler);
    return () => ipcRenderer.removeListener('hotkey:event', handler);
  },

  openMicPrivacySettings: (): Promise<void> =>
    ipcRenderer.invoke('system:open-mic-settings'),

  openLeadWindow: (): Promise<boolean> =>
    ipcRenderer.invoke('lead-window:open'),

  closeLeadWindow: (): Promise<boolean> =>
    ipcRenderer.invoke('lead-window:close'),

  setLeadWindowOpacity: (opacity: number): Promise<number> =>
    ipcRenderer.invoke('lead-window:set-opacity', opacity),

  syncLeadWindowState: (state: LeadOverlayState): void => {
    ipcRenderer.send('lead-window:sync', state);
  },

  getLeadWindowState: (): Promise<LeadOverlayState | null> =>
    ipcRenderer.invoke('lead-window:get-state'),

  onLeadWindowState: (callback: (state: LeadOverlayState) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, state: LeadOverlayState) => {
      callback(state);
    };
    ipcRenderer.on('lead-window:state', handler);
    return () => ipcRenderer.removeListener('lead-window:state', handler);
  },

  onLeadWindowClosed: (callback: () => void): (() => void) => {
    const handler = () => callback();
    ipcRenderer.on('lead-window:closed', handler);
    return () => ipcRenderer.removeListener('lead-window:closed', handler);
  },

  quitApp: (): Promise<void> => ipcRenderer.invoke('app:quit'),
};

contextBridge.exposeInMainWorld('cueroom', cueroomApi);

export type CueRoomBridge = typeof cueroomApi;
