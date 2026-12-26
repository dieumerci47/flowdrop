// Types partagés entre main, preload et renderer. Aucun import Node / Electron ici.

export type DeviceType = 'pc' | 'phone';

export interface PeerInfo {
  id: string;
  name: string;
  device: DeviceType;
}

export interface Peer extends PeerInfo {
  address: string;
  port: number;
  /** L'appareil met des fichiers en partage. */
  sharing: boolean;
  shareCount: number;
  /** Révision du partage : change à chaque modification. */
  shareRev: number;
}

/** Métadonnées d'un fichier annoncées dans la demande de transfert. */
export interface FileMeta {
  id: string;
  name: string;
  size: number;
  /** Chemin relatif avec "/" (inclut le nom du fichier). Ex: "Cours/ch1/notes.pdf". */
  relPath: string;
}

export interface TransportStatus {
  online: boolean;
  /** Nom du réseau (SSID) si connu, sinon null. */
  networkName: string | null;
}

export type TransferDirection = 'send' | 'receive';

export type TransferState =
  | 'waiting' // envoi : en attente de la réponse de l'autre
  | 'transferring'
  | 'done'
  | 'declined'
  | 'timeout'
  | 'cancelled'
  | 'failed';

export interface TransferProgress {
  id: string;
  direction: TransferDirection;
  peer: PeerInfo;
  state: TransferState;
  totalBytes: number;
  doneBytes: number;
  /** octets / seconde (lissé) */
  speed: number;
  /** secondes restantes, null si inconnu */
  eta: number | null;
  fileCount: number;
  filesDone: number;
  currentFile: string | null;
  /** Qui a annulé / refusé, pour l'affichage. */
  by?: 'me' | 'peer';
  message?: string;
}

export interface IncomingItem {
  name: string;
  size: number;
  isFolder: boolean;
  fileCount: number;
}

export interface IncomingRequest {
  id: string;
  peer: PeerInfo;
  items: IncomingItem[];
  hiddenItems: number;
  fileCount: number;
  totalBytes: number;
  /** timestamp ms du refus automatique */
  expiresAt: number;
}

export interface SelectionRoot {
  id: string;
  name: string;
  kind: 'file' | 'folder';
  fileCount: number;
  size: number;
}

export interface ShareStats {
  active: boolean;
  fileCount: number;
  totalBytes: number;
  rev: number;
  /** Nombre total de fichiers téléchargés (terminés) par les autres. */
  downloads: number;
  /** Derniers téléchargements : « Marie a pris expose.mp4 ». */
  recent: { peerName: string; fileName: string }[];
}

/** Contenu d'un partage distant (écran 7). */
export interface SharedListing {
  peer: PeerInfo;
  rev: number;
  files: FileMeta[];
}

// ───────────── Mode Téléphones (page web servie par le PC) ─────────────

export interface PhoneQr {
  /** Côté de la matrice (en modules). */
  size: number;
  /** Tracé SVG (un module = 1 unité), à placer dans un viewBox "0 0 size size". */
  path: string;
}

export interface PhoneAddress {
  /** Libellé de l'interface réseau (Wi-Fi, Ethernet…). */
  label: string;
  /** Adresse à taper dans Safari : http://IP:port */
  url: string;
  /** Contenu du QR code (adresse + jeton secret). */
  qr: PhoneQr;
}

export interface PhoneSessionInfo {
  id: string;
  name: string;
  ip: string;
  since: number;
  /** Page ouverte et connectée en direct (sinon « Inactif »). */
  online: boolean;
}

export interface PhonePending {
  id: string;
  name: string;
  ip: string;
  agent: string;
  expiresAt: number;
}

export interface PhoneOfferFile {
  id: string;
  name: string;
  size: number;
  folder?: string;
  /** 'all' = tous les téléphones (aussi ceux qui se connecteront plus tard). */
  to: 'all' | string[];
  /** Par téléphone : en cours (pct) ou déjà pris. */
  status: { sessionId: string; state: 'downloading' | 'done' | 'failed'; pct: number }[];
}

export interface PhoneReceivedFile {
  id: string;
  name: string;
  size: number;
  fromId: string;
  fromName: string;
  at: number;
  /** Proposé aux autres téléphones (relais). */
  relay: boolean;
  status: { sessionId: string; state: 'downloading' | 'done' | 'failed'; pct: number }[];
}

export interface PhonesState {
  enabled: boolean;
  port: number;
  urls: PhoneAddress[];
  pin: string;
  sessions: PhoneSessionInfo[];
  pending: PhonePending[];
  offers: PhoneOfferFile[];
  received: PhoneReceivedFile[];
  /** Interrupteur global du relais entre téléphones. */
  relay: boolean;
  /** Fichiers choisis sur le PC, pas encore proposés. */
  stage: SelectionRoot[];
  error?: string;
}

// ───────────── Réseau FlowDrop (Wi-Fi créé par le PC) ─────────────

export type FlowNetStage = 'idle' | 'creating' | 'active' | 'failed';

export interface FlowNetworkState {
  /** Ce PC peut-il créer un réseau ? (false : écran A31, bouton grisé) */
  supported: boolean;
  /** Pourquoi pas : plateforme, pas de carte Wi-Fi, pilote. */
  unsupportedReason?: 'platform' | 'no-wifi' | 'driver';
  stage: FlowNetStage;
  /** Étape en cours pendant la création : 1 vérification, 2 démarrage du Wi-Fi, 3 ouverture de la page. */
  step: 1 | 2 | 3;
  ssid: string;
  /** Mot de passe en clair (affiché sur le PC, jamais enregistré). */
  password: string;
  /** Adresse du PC sur ce réseau (192.168.137.1 sous Windows), null tant que l'interface n'existe pas. */
  address: string | null;
  /** QR code « rejoindre le Wi-Fi » (WIFI:T:WPA;S:…;P:…;;). */
  wifiQr: PhoneQr | null;
  /** Échec de création : phrase pour l'utilisateur et détail technique copiable. */
  error?: { message: string; detail: string };
  /** Appareils vus sur ce réseau. */
  devices: { phones: number; pcs: number };
  /** Nombre d'appareils conseillé au maximum (limite des cartes Wi-Fi). */
  maxDevices: number;
}

export interface AppState {
  name: string;
  /** Dossier où arrivent les fichiers reçus (PC, téléphones). */
  receiveDir: {
    path: string;
    /** Version courte à afficher (« Téléchargements/FlowDrop » ou chemin complet). */
    label: string;
    isDefault: boolean;
    /** Dossier choisi devenu introuvable ou en lecture seule : on reçoit dans le dossier par défaut. */
    missing: string | null;
  };
  network: FlowNetworkState;
  phones: PhonesState;
  share: ShareStats;
  shareRoots: SelectionRoot[];
  status: TransportStatus;
  peers: Peer[];
  selection: SelectionRoot[];
  selectionBusy: boolean;
}
