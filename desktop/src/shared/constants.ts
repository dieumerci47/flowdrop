/** Constantes du protocole FlowDrop (voir docs/protocole.md). */
export const PROTOCOL_VERSION = 1;
export const APP_TAG = 'flowdrop';

export const DEFAULT_UDP_PORT = 47820;
export const DEFAULT_TCP_PORT = 47821;
export const MULTICAST_GROUP = '239.255.77.88';

export const ANNOUNCE_INTERVAL_MS = 2000;
export const PEER_TTL_MS = 6000;
export const REQUEST_TIMEOUT_MS = 60_000;
export const IDLE_TIMEOUT_MS = 30_000;

export const API_PREFIX = '/flowdrop/v1';

export const MAX_FILES_PER_TRANSFER = 100_000;
export const MAX_NAME_LENGTH = 32;
