import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IpcChannels, type KobiPdfApi } from '../shared/ipc'

function subscribe<T extends unknown[]>(channel: string, callback: (...args: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, ...args: unknown[]): void => callback(...(args as T))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: KobiPdfApi = {
  platform: process.platform,
  openFile: () => ipcRenderer.invoke(IpcChannels.fileOpen),
  openFiles: () => ipcRenderer.invoke(IpcChannels.fileOpenMany),
  readFile: (path) => ipcRenderer.invoke(IpcChannels.fileReadPath, path),
  saveFile: (path, data) => ipcRenderer.invoke(IpcChannels.fileSave, path, data),
  saveFileAs: (data, suggestedName) =>
    ipcRenderer.invoke(IpcChannels.fileSaveAs, data, suggestedName),
  openDroppedFile: (file) => ipcRenderer.invoke(IpcChannels.fileOpenDropped, webUtils.getPathForFile(file)),
  recentFiles: () => ipcRenderer.invoke(IpcChannels.recentList),
  openRecent: (path) => ipcRenderer.invoke(IpcChannels.recentOpen, path),
  forgetRecent: (path) => ipcRenderer.invoke(IpcChannels.recentForget, path),
  editCommand: (command) => ipcRenderer.invoke(IpcChannels.editCommand, command),
  openImage: () => ipcRenderer.invoke(IpcChannels.imageOpen),
  pickDirectory: () => ipcRenderer.invoke(IpcChannels.dirPick),
  writeInDirectory: (dir, fileName, data) =>
    ipcRenderer.invoke(IpcChannels.fileWriteInDir, dir, fileName, data),
  getPrinters: () => ipcRenderer.invoke(IpcChannels.appGetPrinters),
  print: (request) => ipcRenderer.invoke(IpcChannels.appPrint, request),
  listSystemFonts: () => ipcRenderer.invoke(IpcChannels.fontsList),
  readSystemFont: (id, variant) => ipcRenderer.invoke(IpcChannels.fontsRead, id, variant),
  getPendingFile: () => ipcRenderer.invoke(IpcChannels.appGetPendingFile),
  getDefaultPdfStatus: () => ipcRenderer.invoke(IpcChannels.appDefaultPdfStatus),
  openDefaultAppsSettings: () => ipcRenderer.invoke(IpcChannels.appOpenDefaultApps),
  setDirty: (dirty) => ipcRenderer.send(IpcChannels.appSetDirty, dirty),
  confirmClose: () => ipcRenderer.send(IpcChannels.appConfirmClose),
  onCloseRequested: (callback) => subscribe(IpcChannels.appCloseRequested, callback),
  onOpenExternalFile: (callback) => subscribe<[string]>(IpcChannels.fileOpenExternal, callback)
}

contextBridge.exposeInMainWorld('api', api)
