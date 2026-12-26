import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, Notification, session, shell } from 'electron';
import { IPC, type Target } from '@shared/api';
import { MAX_NAME_LENGTH } from '@shared/constants';
// Icône de la fenêtre (Windows en développement, Linux) ; l'exe et le .dmg prennent build/icon.ico / icon.png.
import windowIcon from '../../build/icon-256.png?asset';
import type { AppState, IncomingRequest, PhonePending } from '@shared/types';
import { SelectionStore } from './selection';
import { ReceiveStore } from './storage';
import { FlowNetwork } from './network/FlowNetwork';
import { PhoneService } from './phones/PhoneService';
import { LanTransport } from './transport/LanTransport';
import type { OutgoingHandle, Transport } from './transport/Transport';

// ───────────── Variables d'environnement (tests à plusieurs instances) ─────────────
//  FLOWDROP_NAME          nom par défaut affiché aux autres
//  FLOWDROP_PORT          port TCP du serveur de transfert
//  FLOWDROP_UDP_PORT      port UDP de découverte (tous les appareils doivent avoir le même)
//  FLOWDROP_USERDATA      dossier de données Electron (obligatoire pour une 2e instance)
//  FLOWDROP_DOWNLOAD_DIR  dossier de réception (défaut : Téléchargements/FlowDrop)
//  FLOWDROP_WEB_PORT      port du mode Téléphones (défaut 8080, puis 8081, 8082, puis un port libre)
//  FLOWDROP_DEBUG=1       journal des appareils vus / événements
//  FLOWDROP_TEST_FREE_BYTES  test : simule un disque presque plein (octets libres)
//  FLOWDROP_TEST_OFFLINE=1   test : simule un PC sans réseau
//  FLOWDROP_TEST_NET         test : unsupported | fail | hold (réseau FlowDrop)
const env = process.env;
const DEBUG = env.FLOWDROP_DEBUG === '1';
const log = (...a: unknown[]): void => {
  if (DEBUG) console.log('[flowdrop]', ...a);
};

if (env.FLOWDROP_USERDATA) app.setPath('userData', path.resolve(env.FLOWDROP_USERDATA));
app.setAppUserModelId('com.flowdrop.desktop');

function defaultName(): string {
  const h = os.hostname().replace(/\.(local|lan|home)$/i, '');
  return cleanName(h) || 'Mon ordinateur';
}

function cleanName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return String(raw).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}

// Seules préférences gardées sur disque : le nom choisi et le dossier de réception choisi
// (aucun fichier, aucun historique).
const settingsFile = (): string => path.join(app.getPath('userData'), 'settings.json');
type Settings = { name?: string; receiveDir?: string };
function loadSettings(): Settings {
  try {
    const v = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function saveSettings(patch: Settings): void {
  try {
    const next = { ...loadSettings(), ...patch };
    for (const k of Object.keys(next) as (keyof Settings)[]) if (next[k] === undefined) delete next[k];
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(next));
  } catch {
    /* pas grave */
  }
}
function loadSavedName(): string | null {
  const v = loadSettings().name;
  return typeof v === 'string' && cleanName(v) ? cleanName(v) : null;
}
function saveName(name: string): void {
  saveSettings({ name });
}

let win: BrowserWindow | null = null;
let transport: Transport;
let phones: PhoneService;
let network: FlowNetwork;
let name = '';
const selection = new SelectionStore();
const shareStore = new SelectionStore();
const handles = new Map<string, OutgoingHandle>();
let stopping = false;

const defaultReceiveDir = (): string => path.join(app.getPath('downloads'), 'FlowDrop');

/** Dossier choisi par l'utilisateur, s'il existe toujours et qu'on peut y écrire. */
function canWrite(dir: string): boolean {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
    fs.accessSync(dir, fs.constants.W_OK);
    // accessSync ne suffit pas sous Windows (droits NTFS) : on essaie vraiment d'écrire.
    const probe = path.join(dir, `.flowdrop-test-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}
let chosenDirOk: { dir: string; ok: boolean; at: number } | null = null;
function chosenDirUsable(dir: string): boolean {
  // Vérifié au plus toutes les 3 s (appelé à chaque rafraîchissement de l'écran).
  if (chosenDirOk && chosenDirOk.dir === dir && Date.now() - chosenDirOk.at < 3000) return chosenDirOk.ok;
  const ok = canWrite(dir);
  chosenDirOk = { dir, ok, at: Date.now() };
  return ok;
}

function receiveDir(): string {
  if (env.FLOWDROP_DOWNLOAD_DIR) return path.resolve(env.FLOWDROP_DOWNLOAD_DIR);
  const chosen = loadSettings().receiveDir;
  if (typeof chosen === 'string' && chosen && chosenDirUsable(chosen)) return path.resolve(chosen);
  return defaultReceiveDir();
}

/** Ce que l'écran affiche du dossier de réception. */
function receiveDirInfo(): AppState['receiveDir'] {
  const chosen = env.FLOWDROP_DOWNLOAD_DIR ? undefined : loadSettings().receiveDir;
  const dir = receiveDir();
  const dl = app.getPath('downloads');
  const rel = path.relative(dl, dir);
  const parts = dir.split(/[\\/]+/).filter(Boolean);
  // Hors de Téléchargements : on garde le lecteur et la fin du chemin (le nom du dossier compte le plus).
  const short = parts.length > 4 ? `${parts[0]}${path.sep}…${path.sep}${parts.slice(-2).join(path.sep)}` : dir;
  const label = rel === '' ? 'Téléchargements' : !rel.startsWith('..') && !path.isAbsolute(rel) ? `Téléchargements/${rel.split(path.sep).join('/')}` : short;
  return {
    path: dir,
    label,
    isDefault: dir === defaultReceiveDir(),
    // Le dossier choisi n'est plus là (clé USB retirée, dossier supprimé…) : on reçoit dans le dossier par défaut.
    missing: typeof chosen === 'string' && !!chosen && dir !== path.resolve(chosen) ? path.resolve(chosen) : null,
  };
}

function buildState(): AppState {
  const phonesState = phones.getState();
  const peers = transport.getPeers();
  const prefix = network.subnet;
  const devices = {
    phones: phonesState.sessions.filter((s) => s.ip.startsWith(prefix)).length,
    pcs: peers.filter((p) => p.device === 'pc' && p.address.startsWith(prefix)).length,
  };
  return {
    name,
    receiveDir: receiveDirInfo(),
    network: network.getState(devices),
    phones: phonesState,
    share: transport.getShareStats(),
    shareRoots: shareStore.list(),
    // FLOWDROP_TEST_OFFLINE=1 : simule un PC sans réseau (écrans A26, A31, A32), sauf si le réseau FlowDrop est actif.
    status: env.FLOWDROP_TEST_OFFLINE === '1' && !network.isActive ? { online: false, networkName: null } : transport.getStatus(),
    peers,
    selection: selection.list(),
    selectionBusy: selection.busy || shareStore.busy || phones.stage.busy,
  };
}

let pushTimer: NodeJS.Timeout | null = null;
function pushState(): void {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    win?.webContents.send(IPC.evState, buildState());
  }, 30);
}

function applyShare(): void {
  transport.setShare(shareStore.flatten());
}

function formatBytes(n: number): string {
  const u = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: i === 0 ? 0 : 1 })} ${u[i]}`;
}

function notifyIncoming(r: IncomingRequest): void {
  if (win && !win.isFocused()) win.flashFrame(true);
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: 'FlowDrop',
    ...(process.platform === 'darwin' ? {} : { icon: windowIcon }),
    body: `${r.peer.name} veut t'envoyer ${r.fileCount} fichier${r.fileCount > 1 ? 's' : ''} (${formatBytes(r.totalBytes)})`,
  });
  n.on('click', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  n.show();
}

function notifyPhone(p: PhonePending): void {
  if (win && !win.isFocused()) win.flashFrame(true);
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: 'FlowDrop', body: `${p.name} veut se connecter depuis un téléphone` });
  n.on('click', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  n.show();
}

const THEME = {
  light: { bg: '#f4f5f6', side: '#eceef0', symbol: '#4d565e' },
  dark: { bg: '#15181b', side: '#1b1f22', symbol: '#b3bcc2' },
};
const themeNow = (): (typeof THEME)['light'] => (nativeTheme.shouldUseDarkColors ? THEME.dark : THEME.light);

function createWindow(): void {
  const th = themeNow();
  win = new BrowserWindow({
    width: 1040,
    height: 680,
    minWidth: 820,
    minHeight: 580,
    show: false,
    title: 'FlowDrop',
    backgroundColor: th.bg,
    autoHideMenuBar: true,
    // Barre de titre dessinée par l'interface (maquette) ; les boutons de fenêtre restent ceux du système.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 14, y: 11 } }
      : { titleBarOverlay: { color: th.side, symbolColor: th.symbol, height: 36 } }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  // « ready-to-show » ne se déclenche pas toujours sous Windows (barre de titre masquée) :
  // on affiche aussi après le chargement, avec un filet de sécurité.
  const reveal = (): void => {
    if (win && !win.isDestroyed() && !win.isVisible()) win.show();
  };
  win.once('ready-to-show', reveal);
  win.webContents.once('did-finish-load', reveal);
  setTimeout(reveal, 3000);
  win.on('focus', () => win?.flashFrame(false));
  win.on('closed', () => (win = null));
  nativeTheme.on('updated', () => {
    const t = themeNow();
    win?.setBackgroundColor(t.bg);
    if (process.platform !== 'darwin') win?.setTitleBarOverlay({ color: t.side, symbolColor: t.symbol, height: 36 });
  });

  // Le renderer ne peut ni ouvrir de fenêtre ni naviguer ailleurs.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !(process.env.ELECTRON_RENDERER_URL && url.startsWith(process.env.ELECTRON_RENDERER_URL))) {
      e.preventDefault();
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

async function pick(target: Target, folders: boolean): Promise<void> {
  if (!win) return;
  const r = await dialog.showOpenDialog(win, {
    title: folders ? 'Choisir un dossier' : 'Choisir des fichiers',
    properties: folders ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'],
  });
  if (!r.canceled) await addPaths(r.filePaths, target);
}

async function addPaths(paths: string[], target: Target): Promise<void> {
  if (!Array.isArray(paths)) return;
  const store = target === 'share' ? shareStore : target === 'phones' ? phones.stage : selection;
  const p = store.add(paths.filter((x) => typeof x === 'string').slice(0, 500));
  pushState();
  const err = await p;
  if (target === 'share') applyShare();
  pushState();
  if (err && win) void dialog.showMessageBox(win, { type: 'warning', message: err, buttons: ['OK'] });
}

function setupIpc(): void {
  const isTarget = (t: unknown): t is Target => t === 'selection' || t === 'share' || t === 'phones';

  ipcMain.handle(IPC.getState, () => buildState());
  ipcMain.handle(IPC.setName, (_e, raw: unknown) => {
    const n = cleanName(String(raw ?? '')) || defaultName();
    name = n;
    transport.setName(n);
    saveName(n);
    pushState();
    return n;
  });
  ipcMain.handle(IPC.pickFiles, (_e, t: unknown) => pick(isTarget(t) ? t : 'selection', false));
  ipcMain.handle(IPC.pickFolder, (_e, t: unknown) => pick(isTarget(t) ? t : 'selection', true));
  ipcMain.handle(IPC.addPaths, (_e, paths: unknown, t: unknown) =>
    addPaths(Array.isArray(paths) ? (paths as string[]) : [], isTarget(t) ? t : 'selection'),
  );
  ipcMain.handle(IPC.removeRoot, (_e, id: unknown, t: unknown) => {
    if (typeof id !== 'string') return;
    if (t === 'share') {
      shareStore.remove(id);
      applyShare();
    } else if (t === 'phones') phones.stage.remove(id);
    else selection.remove(id);
    pushState();
  });
  ipcMain.handle(IPC.clearSelection, () => {
    selection.clear();
    pushState();
  });
  ipcMain.handle(IPC.shareStart, async () => {
    const paths = selection.paths();
    if (paths.length === 0) return;
    selection.clear();
    pushState();
    await shareStore.add(paths);
    applyShare();
    pushState();
  });
  ipcMain.handle(IPC.shareStop, () => {
    shareStore.clear();
    applyShare();
    pushState();
  });
  ipcMain.handle(IPC.send, (_e, peerId: unknown) => {
    if (typeof peerId !== 'string') return { ok: false, error: 'Appareil invalide' };
    const files = selection.flatten();
    if (files.length === 0) return { ok: false, error: 'Aucun fichier sélectionné' };
    const h = transport.send(peerId, files);
    handles.set(h.id, h);
    return { ok: true };
  });
  ipcMain.handle(IPC.listShared, async (_e, peerId: unknown) => {
    if (typeof peerId !== 'string') return { ok: false, error: 'Appareil invalide' };
    try {
      return { ok: true, listing: await transport.listShared(peerId) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Erreur' };
    }
  });
  ipcMain.handle(IPC.download, async (_e, peerId: unknown, ids: unknown) => {
    if (typeof peerId !== 'string' || !Array.isArray(ids)) return { ok: false, error: 'Requête invalide' };
    try {
      const listing = await transport.listShared(peerId);
      const wanted = new Set(ids.filter((x): x is string => typeof x === 'string'));
      const files = listing.files.filter((f) => wanted.has(f.id));
      if (files.length === 0) return { ok: false, error: 'Ces fichiers ne sont plus partagés' };
      const h = transport.download(peerId, files);
      handles.set(h.id, h);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Erreur' };
    }
  });
  ipcMain.handle(IPC.cancelTransfer, (_e, id: unknown) => {
    if (typeof id !== 'string') return;
    const h = handles.get(id);
    if (h) h.cancel();
    else if (!phones.cancelBatch(id)) transport.cancelIncoming(id);
  });
  ipcMain.handle(IPC.respond, (_e, id: unknown, accept: unknown) => {
    if (typeof id === 'string') transport.respond(id, accept === true);
  });
  // ── Mode Téléphones ──
  ipcMain.handle(IPC.phonesSetEnabled, async (_e, on: unknown) => {
    if (on === true) await phones.start();
    else await phones.stop();
    pushState();
  });
  ipcMain.handle(IPC.phonesRespond, (_e, id: unknown, accept: unknown) => {
    if (typeof id === 'string') phones.respond(id, accept === true);
  });
  ipcMain.handle(IPC.phonesKick, (_e, id: unknown) => {
    if (typeof id === 'string') phones.kick(id);
  });
  ipcMain.handle(IPC.phonesNewPin, () => phones.newPin());
  ipcMain.handle(IPC.phonesSetRelay, (_e, on: unknown) => phones.setRelay(on === true));
  ipcMain.handle(IPC.phonesSetFileRelay, (_e, id: unknown, on: unknown) => {
    if (typeof id === 'string') phones.setFileRelay(id, on === true);
  });
  ipcMain.handle(IPC.phonesOffer, (_e, to: unknown) => {
    const target = to === 'all' ? 'all' : Array.isArray(to) ? to.filter((x): x is string => typeof x === 'string') : null;
    if (!target) return { ok: false, error: 'Destinataires invalides' };
    return phones.offer(target);
  });
  ipcMain.handle(IPC.phonesRemoveOffer, (_e, id: unknown) => {
    if (typeof id === 'string') phones.removeOffer(id);
  });
  // ── Réseau FlowDrop ──
  ipcMain.handle(IPC.netCreate, () => network.create());
  ipcMain.handle(IPC.netStop, () => network.stop());
  ipcMain.handle(IPC.netWifiSettings, async () => {
    // Adresses fixes écrites ici, jamais fournies par l'interface.
    if (process.platform === 'win32') await shell.openExternal('ms-settings:network-wifi');
    else if (process.platform === 'darwin') await shell.openExternal('x-apple.systempreferences:com.apple.preference.network');
  });
  ipcMain.handle(IPC.copyText, (_e, text: unknown) => {
    if (typeof text === 'string' && text.length < 2000) clipboard.writeText(text);
  });
  ipcMain.handle(IPC.chooseReceiveDir, async (): Promise<{ ok: boolean; error?: string }> => {
    if (!win) return { ok: false };
    const r = await dialog.showOpenDialog(win, {
      title: 'Où ranger les fichiers reçus ?',
      buttonLabel: 'Choisir ce dossier',
      defaultPath: receiveDir(),
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    const dir = path.resolve(r.filePaths[0]);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* vérifié juste après */
    }
    if (!canWrite(dir)) return { ok: false, error: 'FlowDrop ne peut pas écrire dans ce dossier. Choisis-en un autre.' };
    chosenDirOk = null;
    saveSettings({ receiveDir: dir === defaultReceiveDir() ? undefined : dir });
    log('dossier de réception :', dir);
    pushState();
    return { ok: true };
  });
  ipcMain.handle(IPC.resetReceiveDir, () => {
    chosenDirOk = null;
    saveSettings({ receiveDir: undefined });
    pushState();
  });
  ipcMain.handle(IPC.openReceivedFolder, async () => {
    const dir = receiveDir();
    fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });
}

async function boot(): Promise<void> {
  // Aucune permission web (caméra, notifications web, etc.) pour le renderer.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  name = cleanName(env.FLOWDROP_NAME ?? '') && !loadSavedName() ? cleanName(env.FLOWDROP_NAME!) : loadSavedName() ?? defaultName();

  const lan = new LanTransport({
    initialName: name,
    tcpPort: env.FLOWDROP_PORT ? Number(env.FLOWDROP_PORT) : undefined,
    udpPort: env.FLOWDROP_UDP_PORT ? Number(env.FLOWDROP_UDP_PORT) : undefined,
    store: new ReceiveStore(receiveDir),
  });
  transport = lan;

  phones = new PhoneService({
    store: lan.receiveStore,
    getPcName: () => name,
    port: env.FLOWDROP_WEB_PORT ? Number(env.FLOWDROP_WEB_PORT) : undefined,
    getNetwork: () => network.info(),
  });
  network = new FlowNetwork({
    // Étape 3 de la création : la page pour les téléphones doit être ouverte (QR code de l'étape 2).
    openPhonePage: async () => {
      if (!phones.isEnabled) await phones.start();
      if (!phones.isEnabled) throw new Error(phones.getState().error ?? 'Le mode Téléphones ne démarre pas');
    },
    onInterfaces: () => {
      lan.refreshNetwork();
      phones.refreshInterfaces();
      pushState();
    },
    onStopped: (prefix) => phones.dropSubnet(prefix),
  });
  network.on('change', () => {
    log('réseau FlowDrop', network.getState({ phones: 0, pcs: 0 }).stage);
    pushState();
  });
  phones.on('change', () => pushState());
  phones.on('request', (p) => {
    log('téléphone demande à se connecter :', p.name, p.ip);
    notifyPhone(p);
  });
  phones.on('transfer', (t) => {
    if (['done', 'cancelled', 'failed'].includes(t.state)) log('réception téléphone', t.id, t.state, t.message ?? '');
    win?.webContents.send(IPC.evTransfer, t);
  });

  transport.on('peers', (p) => {
    log('appareils:', p.map((x) => `${x.name}@${x.address}:${x.port}${x.sharing ? ` [partage ${x.shareCount}]` : ''}`).join(', ') || '(aucun)');
    pushState();
  });
  transport.on('status', () => pushState());
  transport.on('share-stats', () => pushState());
  transport.on('incoming-request', (r) => {
    log('demande reçue de', r.peer.name);
    win?.webContents.send(IPC.evRequest, r);
    notifyIncoming(r);
  });
  transport.on('incoming-request-closed', (id) => win?.webContents.send(IPC.evRequestClosed, id));
  transport.on('transfer', (t) => {
    if (['done', 'declined', 'timeout', 'cancelled', 'failed'].includes(t.state)) {
      log('transfert', t.id, t.direction, t.state, t.message ?? '');
      handles.delete(t.id);
    }
    win?.webContents.send(IPC.evTransfer, t);
  });

  setupIpc();
  await transport.start();
  log(`prêt : id=${lan.selfId} nom="${name}" tcp=${lan.getPort()} dossier=${receiveDir()}`);
  createWindow();
}

if (!app.requestSingleInstanceLock() && !env.FLOWDROP_USERDATA) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    return boot();
  }).catch((e) => {
    console.error(e);
    app.exit(1);
  });
  app.on('window-all-closed', () => app.quit());
  process.on('exit', () => network?.killNow());
  app.on('before-quit', (e) => {
    if (stopping || !transport) return;
    e.preventDefault();
    stopping = true;
    // Annule les transferts (supprime les fichiers partiels) et prévient les autres avant de quitter.
    Promise.allSettled([transport.stop(), phones?.stop(), network?.dispose()]).finally(() => app.exit(0));
  });
}
