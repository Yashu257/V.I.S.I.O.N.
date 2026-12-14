import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('visionDesktop', {
  getApiUrl: (): Promise<string> => ipcRenderer.invoke('vision:get-api-url'),
  getServiceStatus: (): Promise<{ apiReady: boolean; voiceReady: boolean }> =>
    ipcRenderer.invoke('vision:get-service-status'),
  getStartupEnabled: (): Promise<boolean> => ipcRenderer.invoke('vision:get-startup'),
  setStartupEnabled: (enabled: boolean): Promise<boolean> =>
    ipcRenderer.invoke('vision:set-startup', enabled),
  minimizeWindow: (): Promise<void> => ipcRenderer.invoke('vision:minimize'),
  hideToTray: (): Promise<void> => ipcRenderer.invoke('vision:hide-to-tray'),
});
