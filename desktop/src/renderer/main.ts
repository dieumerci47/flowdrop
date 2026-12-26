import './styles.css';
import type { Target } from '@shared/api';
import type { AppState, TransferProgress } from '@shared/types';
import { answerTop, hasModal, overlaySignature, renderOverlays, requests } from './overlays';
import { netBox, netKind } from './network';
import { viewPhones } from './phones';
import { onStateForShared, viewRecv } from './recv';
import { onOutgoingTransfer, updateGrid, viewSend } from './send';
import { api, hooks, receiving, S, ui } from './store';
import { avatar, btn, fmtBytes, fmtTime, h, I, initials, plural, svgEl, toast } from './lib';

// ───────────────────────── coque de la fenêtre ─────────────────────────

const isMac = /Mac/i.test(navigator.platform);
document.body.classList.add(isMac ? 'mac' : 'winlin');

const MARK_PATHS: Record<string, string>[] = [
  // Logo « Aller-retour » : deux gouttes tête-bêche (un fichier part, un autre revient).
  { d: 'M15 4.6Q10.85 6.49 6.4 7.53A3.1 3.1 0 1 1 6.4 1.67Q10.85 2.71 15 4.6Z', fill: 'currentColor' },
  { d: 'M1 11.4Q5.15 9.51 9.6 8.47A3.1 3.1 0 1 1 9.6 14.33Q5.15 13.29 1 11.4Z', fill: 'currentColor', 'fill-opacity': '0.55' },
];
function mark(): SVGElement {
  const s = svgEl('svg', { class: 'mark', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  for (const p of MARK_PATHS) s.append(svgEl('path', p));
  return s;
}

const sidebar = h('aside', { class: 'sidebar' });
const content = h('main', { class: 'content' });
const trayStack = h('div', { class: 'tray-stack', 'aria-live': 'polite' });
const veil = h('div', { class: 'drag-veil' });
const app = document.getElementById('app')!;
app.append(
  h('div', { class: 'win' }, h('div', { class: 'titlebar' }, mark(), h('span', null, 'FlowDrop'), h('span', { class: 'grow' })), h('div', { class: 'mainz' }, sidebar, content)),
  veil,
);

// ───────────────────────── barre latérale ─────────────────────────

function navItem(id: 'send' | 'recv' | 'phones', icon: string, label: string, badge: HTMLElement | null): HTMLElement {
  const on = ui.nav === id;
  const b = h('button', { class: `navi${on ? ' on' : ''}`, type: 'button', 'aria-current': on ? 'page' : null, onclick: () => go(id) }, I(icon, on ? 'fill' : ''), h('span', null, label), badge);
  return b;
}

function go(id: 'send' | 'recv' | 'phones'): void {
  if (ui.nav === id && id === 'recv') ui.recvPeer = null;
  ui.nav = id;
  ui.menu = null;
  ui.netPop = false;
  ui.qrOpen = false;
  render();
  renderOverlays();
}

function renderSidebar(): void {
  const st = S.state;
  const sharers = st.peers.filter((p) => p.sharing).length;
  const online = st.status.online;
  const net = online
    ? h('div', { class: 'net ok' }, I('eye', 'bold'), 'Visible')
    : h('div', { class: 'net off' }, I('eye-slash', 'bold'), 'Invisible');
  const nSess = st.phones.sessions.length;
  sidebar.replaceChildren(
    navItem('send', 'paper-plane-tilt', 'Envoyer', null),
    navItem('recv', 'tray-arrow-down', 'Recevoir', sharers ? h('span', { class: 'cnt muted', title: 'Personnes qui partagent' }, String(sharers)) : null),
    navItem('phones', 'device-mobile', 'Téléphones', nSess ? h('span', { class: 'cnt', title: 'Téléphones connectés' }, String(nSess)) : null),
    h('div', { class: 'side-grow' }),
    netBox(),
    h(
      'div',
      { class: 'me' },
      avatar(initials(st.name || '?').slice(0, 1), { size: 'sm' }),
      h('div', { class: 'who' }, h('div', { class: 'nm', title: st.name }, st.name || '…'), net),
      h('button', { class: 'btn ghost icon sm', type: 'button', title: 'Modifier mon nom', 'aria-label': 'Modifier mon nom', onclick: (e: Event) => { e.stopPropagation(); ui.nameOpen = !ui.nameOpen; renderOverlays(); } }, I('pencil-simple')),
    ),
  );
}

// ───────────────────────── contenu ─────────────────────────

function render(): void {
  const scroll = new Map<string, number>();
  content.querySelectorAll<HTMLElement>('[data-scroll]').forEach((el) => scroll.set(el.dataset.scroll!, el.scrollTop));
  renderSidebar();
  const nodes = ui.nav === 'send' ? viewSend() : ui.nav === 'recv' ? viewRecv() : viewPhones();
  content.replaceChildren(...nodes, trayStack);
  content.querySelectorAll<HTMLElement>('[data-scroll]').forEach((el) => {
    const t = scroll.get(el.dataset.scroll!);
    if (t) el.scrollTop = t;
  });
  if (ui.nav === 'send') updateGrid();
}
hooks.render = render;

// ───────────────────────── réceptions (plateau du bas) ─────────────────────────

const dismissTimers = new Map<string, number>();

function dismiss(id: string): void {
  receiving.delete(id);
  clearTimeout(dismissTimers.get(id));
  dismissTimers.delete(id);
  renderTray();
}

function pct(t: TransferProgress): number {
  return t.totalBytes > 0 ? Math.min(100, (t.doneBytes / t.totalBytes) * 100) : t.state === 'done' ? 100 : 0;
}

function trayFor(t: TransferProgress): HTMLElement {
  const phone = t.peer.device === 'phone';
  const who = phone ? `${t.peer.name} (iPhone)` : t.peer.name;
  const active = t.state === 'transferring' || t.state === 'waiting';
  if (active) {
    const meta = [t.currentFile ? t.currentFile : null, t.fileCount > 1 ? `${Math.min(t.filesDone + 1, t.fileCount)} sur ${t.fileCount}` : null, `${fmtBytes(t.doneBytes)} sur ${fmtBytes(t.totalBytes)}`, t.speed > 0 ? `${fmtBytes(t.speed)}/s` : null, fmtTime(t.eta) ? `encore ${fmtTime(t.eta)}` : null].filter(Boolean).join(' · ');
    const bar = h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct(t))) }, h('span'));
    (bar.firstElementChild as HTMLElement).style.width = `${pct(t)}%`;
    return h('div', { class: 'tray' }, avatar(initials(t.peer.name), { size: 'sm', dev: phone ? { icon: 'device-mobile' } : null }), h('div', { class: 'tt' }, h('b', null, `Réception de ${who}`), h('div', { class: 'meta', title: meta }, meta), bar), h('div', { class: 'acts' }, btn('Annuler', { onclick: () => void api.cancelTransfer(t.id) })));
  }
  if (t.state === 'done') {
    return h(
      'div',
      { class: 'tray' },
      h('span', { class: 'okdot' }, I('check', 'bold')),
      h('div', { class: 'tt' }, h('b', null, `${plural(t.fileCount, 'fichier reçu', 'fichiers reçus')} de ${who}`), h('div', { class: 'meta' }, `${fmtBytes(t.totalBytes)} · dans `, h('span', { class: 'path', title: S.state.receiveDir.path }, S.state.receiveDir.label))),
      h('div', { class: 'acts' }, btn('Fermer', { cls: 'ghost', onclick: () => dismiss(t.id) }), btn('Ouvrir le dossier', { cls: 'primary', icon: 'folder-open', onclick: () => void api.openReceivedFolder() })),
    );
  }
  const msg = t.state === 'cancelled' ? (t.by === 'peer' ? `${t.peer.name} a annulé le transfert` : 'Transfert annulé') : (t.message ?? 'La réception a échoué');
  return h('div', { class: 'tray' }, h('span', { class: 'okdot bad' }, I('x', 'bold')), h('div', { class: 'tt' }, h('b', { class: 'bad' }, msg), h('div', { class: 'meta' }, 'Les fichiers incomplets ont été supprimés.')), h('div', { class: 'acts' }, btn('Fermer', { cls: 'ghost', onclick: () => dismiss(t.id) })));
}

function renderTray(): void {
  trayStack.replaceChildren(...[...receiving.values()].map(trayFor));
}
hooks.tray = renderTray;

function onTransfer(t: TransferProgress): void {
  if (t.direction === 'send') return onOutgoingTransfer(t);
  receiving.set(t.id, t);
  renderTray();
  const final = ['done', 'cancelled', 'failed', 'declined', 'timeout'].includes(t.state);
  clearTimeout(dismissTimers.get(t.id));
  if (final) dismissTimers.set(t.id, window.setTimeout(() => dismiss(t.id), 12_000));
}

// ───────────────────────── état venant du processus principal ─────────────────────────

let lastSig = '';
function applyState(s: AppState): void {
  const hadModal = hasModal();
  const prevStage = S.state.network.stage;
  S.state = s;
  // Le réseau FlowDrop vient d'être créé : on affiche les deux QR codes (a28).
  if (prevStage === 'creating' && s.network.stage === 'active') {
    ui.nav = 'phones';
    ui.qrOpen = false;
  }
  if (netKind() === 'off' || netKind() === 'wait') ui.netPop = false;
  if (s.network.stage !== 'active') {
    ui.confirmStop = false;
  }
  render();
  onStateForShared();
  const sig = overlaySignature();
  if (sig !== lastSig || hasModal() !== hadModal) {
    lastSig = sig;
    renderOverlays();
  }
}

api.onState(applyState);
api.onTransfer(onTransfer);
api.onRequest((r) => {
  requests.push(r);
  renderOverlays();
});
api.onRequestClosed((id) => {
  const i = requests.findIndex((r) => r.id === id);
  if (i >= 0) requests.splice(i, 1);
  renderOverlays();
});

// ───────────────────────── clavier et clics ─────────────────────────

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  let dirty = false;
  if (ui.menu && !t.closest('.menu')) {
    ui.menu = null;
    dirty = true;
  }
  if (ui.qrOpen && !t.closest('.qr-pop') && !t.closest('.chead')) {
    ui.qrOpen = false;
    dirty = true;
  }
  if (ui.netPop && !t.closest('.net-pop') && !t.closest('.netbox')) {
    ui.netPop = false;
    dirty = true;
  }
  if (dirty) {
    renderOverlays();
    render();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (hasModal()) return answerTop(false);
    if (ui.menu || ui.qrOpen || ui.netPop) {
      ui.menu = null;
      ui.qrOpen = false;
      ui.netPop = false;
      renderOverlays();
      render();
    }
  }
  if (e.key === 'Enter' && hasModal() && !(e.target as HTMLElement).closest('button')) answerTop(true);
});

// ───────────────────────── glisser-déposer (toute la fenêtre) ─────────────────────────

let dragDepth = 0;

function dropTarget(e: DragEvent): Target {
  const el = (e.target as HTMLElement | null)?.closest?.('[data-drop]') as HTMLElement | null;
  const t = el?.dataset.drop;
  if (t === 'share' || t === 'phones' || t === 'selection') return t;
  if (ui.nav === 'phones') return 'phones';
  if (ui.nav === 'send' && S.state.share.active && ui.leftTab === 'share') return 'share';
  return 'selection';
}

function paintDrag(on: boolean, e: DragEvent | null): void {
  document.body.classList.toggle('dragging', on);
  const target = e ? dropTarget(e) : null;
  const zones = document.querySelectorAll<HTMLElement>('.drop');
  zones.forEach((z) => {
    const mine = on && (z.dataset.drop === target || (zones.length === 1 && !!target));
    z.classList.toggle('active', mine);
    if (mine) {
      const n = e?.dataTransfer?.items?.length ?? 0;
      const c = z.querySelector('.drag-count');
      if (c && n > 0) c.textContent = `Lâche pour ajouter ${plural(n, 'fichier', 'fichiers')}`;
    }
  });
  veil.classList.toggle('show', on && zones.length === 0);
}

window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  paintDrag(true, e);
});
window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  paintDrag(true, e);
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) paintDrag(false, null);
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  const target = dropTarget(e);
  paintDrag(false, null);
  const files = Array.from(e.dataTransfer?.files ?? []);
  const paths = files.map((f) => api.getPathForFile(f)).filter(Boolean);
  if (paths.length === 0) return;
  if (target === 'phones' && !S.state.phones.enabled) {
    toast('Active d’abord le mode Téléphones');
    return;
  }
  void api.addPaths(paths, target);
  if (target === 'selection' && ui.nav === 'recv') toast('Ajouté à ta sélection (onglet Envoyer)');
});

// ───────────────────────── démarrage ─────────────────────────

render();
void api.getState().then(applyState);
