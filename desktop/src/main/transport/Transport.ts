import type {
  FileMeta,
  IncomingRequest,
  Peer,
  SharedListing,
  ShareStats,
  TransferProgress,
  TransportStatus,
} from '@shared/types';

/** Fichier à envoyer : métadonnées + chemin local (jamais envoyé à l'autre appareil). */
export interface OutgoingFile extends FileMeta {
  absPath: string;
}

export interface TransportEvents {
  /** La liste des appareils visibles a changé. */
  peers: (peers: Peer[]) => void;
  /** L'état du réseau / du lien a changé. */
  status: (status: TransportStatus) => void;
  /** Quelqu'un veut nous envoyer des fichiers : il faut appeler respond(). */
  'incoming-request': (req: IncomingRequest) => void;
  /** La demande n'est plus d'actualité (expirée, annulée par l'expéditeur, ou déjà répondue). */
  'incoming-request-closed': (id: string) => void;
  /** Progression / changement d'état d'un transfert (envoi ou réception). */
  transfer: (t: TransferProgress) => void;
  /** Le partage local ou ses compteurs ont changé. */
  'share-stats': (s: ShareStats) => void;
}

/** Poignée sur un envoi en cours. */
export interface OutgoingHandle {
  readonly id: string;
  cancel(): void;
}

/**
 * Un transport = découverte des appareils + envoi + réception.
 * Implémentations : LanTransport (réseau local). Un BluetoothTransport pourra venir plus tard
 * en respectant exactement ce contrat ; le reste de l'appli n'en dépend pas.
 */
export interface Transport {
  readonly kind: 'lan' | 'bluetooth';

  start(): Promise<void>;
  stop(): Promise<void>;

  /** Nom affiché aux autres. */
  setName(name: string): void;

  getPeers(): Peer[];
  getStatus(): TransportStatus;

  /** Lance un envoi vers un appareil. Les mises à jour arrivent par l'événement `transfer`. */
  send(peerId: string, files: OutgoingFile[]): OutgoingHandle;

  /** Met ces fichiers à disposition de tous (liste vide = arrêter le partage). */
  setShare(files: OutgoingFile[]): void;
  getShareStats(): ShareStats;
  /** Récupère la liste des fichiers partagés par un appareil. */
  listShared(peerId: string): Promise<SharedListing>;
  /** Télécharge des fichiers partagés par un appareil (sans confirmation de sa part). */
  download(peerId: string, files: FileMeta[]): OutgoingHandle;

  /** Répond à une demande reçue. */
  respond(requestId: string, accept: boolean): void;
  /** Annule une réception en cours. */
  cancelIncoming(transferId: string): void;

  on<K extends keyof TransportEvents>(event: K, listener: TransportEvents[K]): void;
  off<K extends keyof TransportEvents>(event: K, listener: TransportEvents[K]): void;
}
