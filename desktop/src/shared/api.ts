import type { AppState, IncomingRequest, SharedListing, TransferProgress } from './types';

export const IPC = {
  getState: 'fd:get-state',
  setName: 'fd:set-name',
  pickFiles: 'fd:pick-files',
  pickFolder: 'fd:pick-folder',
  addPaths: 'fd:add-paths',
  removeRoot: 'fd:remove-root',
  clearSelection: 'fd:clear-selection',
  send: 'fd:send',
  cancelTransfer: 'fd:cancel-transfer',
  respond: 'fd:respond',
  openReceivedFolder: 'fd:open-received-folder',
  chooseReceiveDir: 'fd:choose-receive-dir',
  resetReceiveDir: 'fd:reset-receive-dir',
  shareStart: 'fd:share-start',
  shareStop: 'fd:share-stop',
  listShared: 'fd:list-shared',
  download: 'fd:download',
  phonesSetEnabled: 'fd:phones-set-enabled',
  phonesRespond: 'fd:phones-respond',
  phonesKick: 'fd:phones-kick',
  phonesNewPin: 'fd:phones-new-pin',
  phonesSetRelay: 'fd:phones-set-relay',
  phonesSetFileRelay: 'fd:phones-set-file-relay',
  phonesOffer: 'fd:phones-offer',
  phonesRemoveOffer: 'fd:phones-remove-offer',
  copyText: 'fd:copy-text',
  netCreate: 'fd:net-create',
  netStop: 'fd:net-stop',
  netWifiSettings: 'fd:net-wifi-settings',
  evState: 'fd:ev-state',
  evTransfer: 'fd:ev-transfer',
  evRequest: 'fd:ev-request',
  evRequestClosed: 'fd:ev-request-closed',
} as const;

/** 'selection' = fichiers à envoyer ; 'share' = fichiers mis en partage ; 'phones' = fichiers à proposer aux téléphones. */
export type Target = 'selection' | 'share' | 'phones';

export type Unsubscribe = () => void;

/** API exposée au renderer par le preload (window.flowdrop). */
export interface FlowDropApi {
  getState(): Promise<AppState>;
  setName(name: string): Promise<string>;
  pickFiles(target: Target): Promise<void>;
  pickFolder(target: Target): Promise<void>;
  addPaths(paths: string[], target: Target): Promise<void>;
  /** Chemin disque d'un File issu d'un glisser-déposer. */
  getPathForFile(file: File): string;
  removeRoot(id: string, target: Target): Promise<void>;
  /** Met la sélection en partage (le partage reste actif jusqu'à shareStop). */
  shareStart(): Promise<void>;
  shareStop(): Promise<void>;
  listShared(peerId: string): Promise<{ ok: true; listing: SharedListing } | { ok: false; error: string }>;
  download(peerId: string, fileIds: string[]): Promise<{ ok: boolean; error?: string }>;
  clearSelection(): Promise<void>;
  send(peerId: string): Promise<{ ok: boolean; error?: string }>;
  cancelTransfer(id: string): Promise<void>;
  respond(requestId: string, accept: boolean): Promise<void>;
  openReceivedFolder(): Promise<void>;
  /** Ouvre le sélecteur de dossier ; ok=false si annulé ou dossier refusé (error). */
  chooseReceiveDir(): Promise<{ ok: boolean; error?: string }>;
  /** Revient à Téléchargements/FlowDrop. */
  resetReceiveDir(): Promise<void>;
  phonesSetEnabled(on: boolean): Promise<void>;
  phonesRespond(id: string, accept: boolean): Promise<void>;
  phonesKick(sessionId: string): Promise<void>;
  phonesNewPin(): Promise<void>;
  phonesSetRelay(on: boolean): Promise<void>;
  phonesSetFileRelay(fileId: string, on: boolean): Promise<void>;
  /** Propose les fichiers choisis aux téléphones ('all' ou une liste d'identifiants de session). */
  phonesOffer(to: 'all' | string[]): Promise<{ ok: boolean; error?: string }>;
  phonesRemoveOffer(fileId: string): Promise<void>;
  copyText(text: string): Promise<void>;
  /** Crée le réseau FlowDrop (nom et mot de passe tirés au hasard). Sans effet s'il existe déjà ou si ce PC ne peut pas. */
  netCreate(): Promise<void>;
  /** Arrête le réseau FlowDrop (ou annule sa création). Déconnecte tout le monde : la confirmation est faite par l'interface. */
  netStop(): Promise<void>;
  /** Ouvre les paramètres Wi-Fi du système (Windows, macOS). */
  netWifiSettings(): Promise<void>;
  onState(cb: (s: AppState) => void): Unsubscribe;
  onTransfer(cb: (t: TransferProgress) => void): Unsubscribe;
  onRequest(cb: (r: IncomingRequest) => void): Unsubscribe;
  onRequestClosed(cb: (id: string) => void): Unsubscribe;
}
