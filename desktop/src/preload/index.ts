import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC, type FlowDropApi, type Unsubscribe } from '@shared/api';

function listen<T>(channel: string, cb: (v: T) => void): Unsubscribe {
  const handler = (_e: unknown, v: T): void => cb(v);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

// Surface minimale exposée au renderer : uniquement ces fonctions, aucun accès Node.
const api: FlowDropApi = {
  getState: () => ipcRenderer.invoke(IPC.getState),
  setName: (name) => ipcRenderer.invoke(IPC.setName, name),
  pickFiles: (t) => ipcRenderer.invoke(IPC.pickFiles, t),
  pickFolder: (t) => ipcRenderer.invoke(IPC.pickFolder, t),
  addPaths: (paths, t) => ipcRenderer.invoke(IPC.addPaths, paths, t),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  removeRoot: (id, t) => ipcRenderer.invoke(IPC.removeRoot, id, t),
  clearSelection: () => ipcRenderer.invoke(IPC.clearSelection),
  shareStart: () => ipcRenderer.invoke(IPC.shareStart),
  shareStop: () => ipcRenderer.invoke(IPC.shareStop),
  listShared: (peerId) => ipcRenderer.invoke(IPC.listShared, peerId),
  download: (peerId, ids) => ipcRenderer.invoke(IPC.download, peerId, ids),
  send: (peerId) => ipcRenderer.invoke(IPC.send, peerId),
  cancelTransfer: (id) => ipcRenderer.invoke(IPC.cancelTransfer, id),
  respond: (id, accept) => ipcRenderer.invoke(IPC.respond, id, accept),
  openReceivedFolder: () => ipcRenderer.invoke(IPC.openReceivedFolder),
  chooseReceiveDir: () => ipcRenderer.invoke(IPC.chooseReceiveDir),
  resetReceiveDir: () => ipcRenderer.invoke(IPC.resetReceiveDir),
  phonesSetEnabled: (on) => ipcRenderer.invoke(IPC.phonesSetEnabled, on),
  phonesRespond: (id, accept) => ipcRenderer.invoke(IPC.phonesRespond, id, accept),
  phonesKick: (id) => ipcRenderer.invoke(IPC.phonesKick, id),
  phonesNewPin: () => ipcRenderer.invoke(IPC.phonesNewPin),
  phonesSetRelay: (on) => ipcRenderer.invoke(IPC.phonesSetRelay, on),
  phonesSetFileRelay: (id, on) => ipcRenderer.invoke(IPC.phonesSetFileRelay, id, on),
  phonesOffer: (to) => ipcRenderer.invoke(IPC.phonesOffer, to),
  phonesRemoveOffer: (id) => ipcRenderer.invoke(IPC.phonesRemoveOffer, id),
  copyText: (t) => ipcRenderer.invoke(IPC.copyText, t),
  netCreate: () => ipcRenderer.invoke(IPC.netCreate),
  netStop: () => ipcRenderer.invoke(IPC.netStop),
  netWifiSettings: () => ipcRenderer.invoke(IPC.netWifiSettings),
  onState: (cb) => listen(IPC.evState, cb),
  onTransfer: (cb) => listen(IPC.evTransfer, cb),
  onRequest: (cb) => listen(IPC.evRequest, cb),
  onRequestClosed: (cb) => listen(IPC.evRequestClosed, cb),
};

contextBridge.exposeInMainWorld('flowdrop', api);
