import type { FlowDropApi } from '@shared/api';
import type { AppState, TransferProgress } from '@shared/types';

declare global {
  interface Window {
    flowdrop: FlowDropApi;
  }
}

export const api = window.flowdrop;

export const S: { state: AppState } = {
  state: {
    name: '',
    receiveDir: { path: '', label: 'Téléchargements/FlowDrop', isDefault: true, missing: null },
    network: {
      supported: true,
      stage: 'idle',
      step: 1,
      ssid: '',
      password: '',
      address: null,
      wifiQr: null,
      devices: { phones: 0, pcs: 0 },
      maxDevices: 8,
    },
    phones: {
      enabled: false,
      port: 0,
      urls: [],
      pin: '',
      sessions: [],
      pending: [],
      offers: [],
      received: [],
      relay: true,
      stage: [],
    },
    share: { active: false, fileCount: 0, totalBytes: 0, rev: 0, downloads: 0, recent: [] },
    shareRoots: [],
    status: { online: true, networkName: null },
    peers: [],
    selection: [],
    selectionBusy: false,
  },
};

export interface MenuState {
  peerId: string;
  x: number;
  y: number;
}

export const ui = {
  nav: 'send' as 'send' | 'recv' | 'phones',
  /** Panneau de gauche de l'écran Envoyer quand un partage est actif. */
  leftTab: 'selection' as 'selection' | 'share',
  recvPeer: null as string | null,
  phonesTab: 'pc' as 'pc' | 'tel',
  phoneTarget: 'all' as 'all' | 'pick',
  phonePick: new Set<string>(),
  qrIndex: 0,
  qrOpen: false,
  nameOpen: false,
  /** Détails du réseau (fenêtre accrochée à l'encart de la barre latérale). */
  netPop: false,
  /** Confirmation « Arrêter le réseau ». */
  confirmStop: false,
  menu: null as MenuState | null,
};

/** Dernier envoi par appareil (clé = id de l'appareil). */
export const outgoing = new Map<string, TransferProgress>();
/** Réceptions en cours ou terminées (clé = id du transfert). */
export const receiving = new Map<string, TransferProgress>();

export const hooks = {
  render: (): void => {},
  overlays: (): void => {},
  tray: (): void => {},
};

export const rerender = (): void => hooks.render();

export function kindLabel(name: string): string {
  const e = name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '';
  if (e === 'pdf') return 'PDF';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'svg', 'avif'].includes(e)) return 'Image';
  if (['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v'].includes(e)) return 'Vidéo';
  if (['mp3', 'm4a', 'wav', 'flac', 'ogg'].includes(e)) return 'Audio';
  if (['doc', 'docx', 'odt', 'rtf', 'txt', 'md'].includes(e)) return 'Document';
  if (['xls', 'xlsx', 'ods', 'csv'].includes(e)) return 'Tableur';
  if (['ppt', 'pptx', 'odp'].includes(e)) return 'Présentation';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(e)) return 'Archive';
  return '';
}
