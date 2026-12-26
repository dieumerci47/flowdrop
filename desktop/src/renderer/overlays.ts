import type { IncomingRequest, PhonePending } from '@shared/types';
import { openShared } from './recv';
import { askStop, createNetwork, deviceCount, markSvg, netKind, qrWrap } from './network';
import { currentAddress, qrBox } from './phones';
import { sendToPeerId } from './send';
import { api, hooks, S, ui } from './store';
import { avatar, btn, fmtBytes, ficon, h, I, initials, plural, svgEl } from './lib';

export const requests: IncomingRequest[] = [];

const layer = h('div', { id: 'overlays' });
document.body.append(layer);

let stopAll: (() => void)[] = [];

function countdown(expiresAt: number, total = 60): { node: HTMLElement; stop: () => void } {
  const circ = 2 * Math.PI * 8;
  const val = svgEl('circle', { class: 'val', cx: 10, cy: 10, r: 8, 'stroke-dasharray': `${circ} ${circ}` });
  const svg = svgEl('svg', { width: 20, height: 20, 'aria-hidden': 'true' });
  svg.append(svgEl('circle', { class: 'trk', cx: 10, cy: 10, r: 8 }), val);
  const txt = h('span', null);
  const node = h('span', { class: 'count' }, svg, txt);
  const tick = (): void => {
    const s = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
    txt.textContent = `Refus automatique dans ${s} s`;
    val.setAttribute('stroke-dasharray', `${(circ * Math.min(s, total)) / total} ${circ}`);
  };
  tick();
  const id = window.setInterval(tick, 500);
  return { node, stop: () => clearInterval(id) };
}

function requestDialog(r: IncomingRequest, others: number): { el: HTMLElement; stop: () => void } {
  const cd = countdown(r.expiresAt);
  const accept = btn('Accepter', { cls: 'primary', icon: 'check', weight: 'bold', onclick: () => void answer(r.id, true) });
  const refuse = btn('Refuser', { onclick: () => void answer(r.id, false) });
  const el = h(
    'div',
    { class: 'scrim' },
    h(
      'div',
      { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title', 'aria-describedby': 'dlg-sub' },
      h(
        'div',
        { class: 'dh' },
        avatar(initials(r.peer.name), { size: 'md' }),
        h('div', null, h('h3', { id: 'dlg-title' }, `${r.peer.name} veut t’envoyer ${plural(r.fileCount, 'fichier', 'fichiers')}`), h('p', { id: 'dlg-sub' }, `${fmtBytes(r.totalBytes)} au total · ${r.peer.device === 'phone' ? 'Téléphone' : 'Ordinateur'}${others > 0 ? ` · ${plural(others, 'autre demande', 'autres demandes')} en attente` : ''}`)),
      ),
      h(
        'ul',
        { class: 'files', style: { 'max-height': '260px', 'overflow-y': 'auto' } },
        ...r.items.map((it) =>
          h('li', { class: 'file' }, ficon(it.name, it.isFolder), h('div', { class: 'fname' }, h('div', { class: 'n', title: it.name }, it.name), it.isFolder ? h('div', { class: 'm' }, plural(it.fileCount, 'fichier', 'fichiers')) : null), h('div', { class: 'fsize' }, fmtBytes(it.size))),
        ),
        r.hiddenItems > 0 ? h('li', { class: 'file' }, h('span'), h('div', { class: 'fname' }, h('div', { class: 'm' }, `… et ${r.hiddenItems} autre(s) élément(s)`)), h('span')) : null,
      ),
      h('div', { class: 'df' }, cd.node, h('span', { class: 'grow' }), refuse, accept),
    ),
  );
  queueMicrotask(() => accept.focus());
  return { el, stop: cd.stop };
}

function phoneDialog(p: PhonePending): { el: HTMLElement; stop: () => void } {
  const cd = countdown(p.expiresAt);
  const accept = btn('Accepter', { cls: 'primary', icon: 'check', weight: 'bold', onclick: () => void api.phonesRespond(p.id, true) });
  const refuse = btn('Refuser', { onclick: () => void api.phonesRespond(p.id, false) });
  const el = h(
    'div',
    { class: 'scrim' },
    h(
      'div',
      { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title' },
      h('div', { class: 'dh' }, h('span', { class: 'av md' }, h('span', { class: 'disc' }, I('device-mobile', 'fill'))), h('div', null, h('h3', { id: 'dlg-title' }, `${p.name} veut se connecter`), h('p', null, `${p.agent} · ${p.ip}`))),
      h('p', { style: { margin: '0 20px 16px', color: 'var(--text-2)', 'font-size': '14px' } }, 'Accepte seulement si c’est quelqu’un de la classe. Il pourra t’envoyer des fichiers et télécharger ceux que tu proposes aux téléphones.'),
      h('div', { class: 'df' }, cd.node, h('span', { class: 'grow' }), refuse, accept),
    ),
  );
  queueMicrotask(() => accept.focus());
  return { el, stop: cd.stop };
}

async function answer(id: string, ok: boolean): Promise<void> {
  const i = requests.findIndex((r) => r.id === id);
  if (i >= 0) requests.splice(i, 1);
  renderOverlays();
  await api.respond(id, ok);
}

function nameBubble(): HTMLElement {
  const input = h('input', { class: 'nm-in', type: 'text', maxlength: '24', spellcheck: 'false', 'aria-label': 'Ton nom visible par les autres', value: S.state.name.slice(0, 24) });
  const field = h('div', { class: 'input focus' }, input);
  const help = h('div', { class: 'help' }, '2 à 24 caractères. Il change tout de suite chez les autres.');
  const close = (): void => {
    ui.nameOpen = false;
    renderOverlays();
  };
  const save = async (): Promise<void> => {
    const v = input.value.replace(/\s+/g, ' ').trim();
    if (v.length < 2 || v.length > 24) {
      field.className = 'input err';
      help.className = 'help err';
      help.replaceChildren(I('warning-circle', 'fill'), 'Entre 2 et 24 caractères.');
      input.focus();
      return;
    }
    S.state.name = await api.setName(v);
    close();
  };
  input.addEventListener('input', () => {
    field.className = 'input focus';
    help.className = 'help';
    help.textContent = '2 à 24 caractères. Il change tout de suite chez les autres.';
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void save();
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  });
  const el = h(
    'div',
    { class: 'pop', role: 'dialog', 'aria-label': 'Modifier mon nom' },
    h('div', { class: 'field' }, h('label', null, 'Ton nom visible par les autres'), field, help),
    h('div', { style: { display: 'flex', gap: '8px', 'justify-content': 'flex-end', 'margin-top': '14px' } }, btn('Annuler', { cls: 'ghost', onclick: close }), btn('Enregistrer', { cls: 'primary', onclick: () => void save() })),
  );
  el.style.left = '12px';
  el.style.bottom = '76px';
  queueMicrotask(() => {
    input.focus();
    input.select();
  });
  return el;
}

function peerMenu(): HTMLElement | null {
  const m = ui.menu;
  if (!m) return null;
  const peer = S.state.peers.find((p) => p.id === m.peerId);
  if (!peer) return null;
  const nSel = S.state.selection.length;
  const size = S.state.selection.reduce((a, r) => a + r.size, 0);
  const item = (icon: string, title: string, sub: string, on: () => void, first = false): HTMLElement => {
    const b = h('button', { class: `mi${first ? ' on' : ''}`, type: 'button', role: 'menuitem', style: { width: '100%', border: '0', background: first ? undefined : 'transparent', 'text-align': 'left' } }, I(icon), h('div', null, h('b', null, title), h('span', null, sub)));
    b.addEventListener('click', () => {
      ui.menu = null;
      renderOverlays();
      on();
    });
    return b;
  };
  const el = h(
    'div',
    { class: 'menu', role: 'menu' },
    item('paper-plane-tilt', `Envoyer mes ${plural(nSel, 'élément', 'éléments')}`, `${fmtBytes(size)} · ${peer.name} devra accepter`, () => sendToPeerId(peer.id), true),
    item('folder-open', `Voir ses ${plural(peer.shareCount, 'fichier partagé', 'fichiers partagés')}`, 'Tu choisis ce que tu prends', () => openShared(peer)),
  );
  document.body.append(el);
  const w = 260;
  el.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, m.x - w / 2))}px`;
  el.style.top = `${Math.min(window.innerHeight - el.offsetHeight - 8, m.y)}px`;
  el.remove();
  return el;
}

function qrPop(): HTMLElement | null {
  const a = currentAddress();
  if (!ui.qrOpen || !a || !S.state.phones.enabled) return null;
  const n = S.state.network;
  if (netKind() === 'flow' && n.wifiQr) {
    // Les deux étapes pour un nouvel arrivant (a29).
    const col = (num: string, title: string, sub: string, qr: HTMLElement): HTMLElement => h('div', { class: 'qcol' }, qr, h('div', null, h('b', null, `${num}. ${title}`), h('div', { class: 'small' }, sub)));
    const el = h(
      'div',
      { class: 'pop qr-pop two', role: 'dialog', 'aria-label': 'QR codes' },
      col('1', `Rejoindre ${n.ssid}`, `Mot de passe : ${n.password}`, qrWrap(n.wifiQr, I('wifi-high', 'bold'), `QR code Wi-Fi ${n.ssid}`)),
      col('2', 'Ouvrir la page FlowDrop', a.url.replace(/^https?:\/\//, ''), qrWrap(a.qr, markSvg(), `QR code vers ${a.url}`)),
    );
    el.style.right = '24px';
    el.style.top = '88px';
    return el;
  }
  const el = h('div', { class: 'pop qr-pop', role: 'dialog', 'aria-label': 'QR code' }, qrBox(a), h('div', { style: { 'text-align': 'center', 'margin-top': '10px', 'max-width': '260px' } }, h('b', null, 'Scanne avec l’appareil photo de l’iPhone'), h('div', { class: 'small' }, a.url)));
  el.style.right = '24px';
  el.style.top = '88px';
  return el;
}

/** Détails du réseau, accrochés à l'encart de la barre latérale (a30). */
function netPop(): HTMLElement | null {
  if (!ui.netPop) return null;
  const kind = netKind();
  const n = S.state.network;
  const box = document.querySelector('.netbox');
  const r = box?.getBoundingClientRect();
  let el: HTMLElement;
  if (kind === 'flow') {
    const d = n.devices;
    el = h(
      'div',
      { class: 'pop net-pop', role: 'dialog', 'aria-label': `Réseau ${n.ssid}` },
      h('div', { style: { display: 'flex', gap: '10px', 'align-items': 'center', 'margin-bottom': '10px' } }, h('span', { class: 'netbox flow', style: { border: '0', padding: '0', margin: '0', 'min-height': '0', 'grid-template-columns': '32px', width: '32px' } }, h('span', { class: 'nb-ico' }, I('wifi-high', 'bold'))), h('div', null, h('h4', null, n.ssid), h('div', { class: 'small' }, 'Créé par ce PC · sans Internet'))),
      h('div', { class: 'pv' }, h('span', null, 'Mot de passe'), h('span', { class: 'v' }, n.password)),
      h('div', { class: 'pv' }, h('span', null, 'Sur le réseau'), h('span', { style: { color: 'var(--text)' } }, `${plural(d.phones + d.pcs, 'appareil', 'appareils')} sur ${n.maxDevices} environ`)),
      h('p', { class: 'small', style: { margin: '8px 0 12px', 'line-height': '1.45' } }, `Un autre PC : il choisit ${n.ssid} dans ses paramètres Wi-Fi, puis ouvre FlowDrop.`),
      h(
        'div',
        { style: { display: 'flex', gap: '8px' } },
        btn('Voir les QR codes', { cls: 'sm', icon: 'qr-code', onclick: () => { ui.netPop = false; ui.nav = 'phones'; ui.qrOpen = S.state.phones.sessions.length > 0; hooks.render(); renderOverlays(); } }),
        h('span', { class: 'grow', style: { flex: '1' } }),
        btn('Arrêter le réseau', { cls: 'sm danger', onclick: () => askStop() }),
      ),
    );
  } else {
    const name = S.state.status.networkName;
    el = h(
      'div',
      { class: 'pop net-pop', role: 'dialog', 'aria-label': 'Réseau' },
      h('div', { style: { display: 'flex', gap: '10px', 'align-items': 'center', 'margin-bottom': '10px' } }, h('span', { class: 'netbox', style: { border: '0', padding: '0', margin: '0', 'min-height': '0', 'grid-template-columns': '32px', width: '32px' } }, h('span', { class: 'nb-ico' }, I('wifi-high', 'bold'))), h('div', null, h('h4', null, name ?? 'Réseau local'), h('div', { class: 'small' }, 'Wi-Fi de ce PC'))),
      h('p', { class: 'small', style: { margin: '0 0 12px', 'line-height': '1.45' } }, name ? `Les autres doivent se connecter au même Wi-Fi « ${name} » puis ouvrir FlowDrop. FlowDrop ne connaît pas son mot de passe.` : 'Les autres doivent être sur le même réseau que ce PC, puis ouvrir FlowDrop.'),
      h('div', { style: { display: 'flex', gap: '8px' } }, btn('Créer un réseau FlowDrop', { cls: 'sm', icon: 'wifi-high', disabled: !n.supported, title: n.supported ? undefined : 'Ce PC ne peut pas créer de réseau', onclick: () => createNetwork() })),
    );
  }
  el.style.left = `${Math.max(8, r?.left ?? 12)}px`;
  el.style.bottom = `${r ? window.innerHeight - r.top + 8 : 138}px`;
  return el;
}

/** Confirmation avant « Arrêter le réseau » : ça déconnecte tout le monde. */
function stopDialog(): HTMLElement {
  const n = S.state.network;
  const d = n.devices;
  const total = d.phones + d.pcs;
  const cancel = btn('Annuler', { onclick: () => closeStop() });
  const stop = btn('Arrêter le réseau', { cls: 'danger', icon: 'stop-circle', onclick: () => void confirmStop() });
  const el = h(
    'div',
    { class: 'scrim' },
    h(
      'div',
      { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title', 'aria-describedby': 'dlg-sub' },
      h('div', { class: 'dh' }, h('span', { class: 'av md' }, h('span', { class: 'disc' }, I('wifi-slash', 'bold'))), h('div', null, h('h3', { id: 'dlg-title' }, `Arrêter le réseau ${n.ssid} ?`), h('p', { id: 'dlg-sub' }, total === 0 ? 'Aucun appareil n’est connecté pour l’instant.' : `${deviceCount().replace(' dessus', ' connecté' + (total > 1 ? 's' : ''))}`))),
      h('p', { style: { margin: '0 20px 16px', color: 'var(--text-2)', 'font-size': '14px' } }, 'Tout le monde sera déconnecté tout de suite et les transferts en cours seront coupés. Pour reprendre, il faudra créer un nouveau réseau (autre nom, autre mot de passe) et que chacun le rejoigne de nouveau.'),
      h('div', { class: 'df' }, h('span', { class: 'grow' }), cancel, stop),
    ),
  );
  queueMicrotask(() => cancel.focus());
  return el;
}

function closeStop(): void {
  ui.confirmStop = false;
  renderOverlays();
}

async function confirmStop(): Promise<void> {
  ui.confirmStop = false;
  renderOverlays();
  await api.netStop();
}

export function renderOverlays(): void {
  const stops: (() => void)[] = [];
  const nodes: Node[] = [];
  const pending = S.state.phones.pending[0];
  if (requests[0]) {
    const d = requestDialog(requests[0], requests.length - 1);
    stops.push(d.stop);
    nodes.push(d.el);
  } else if (pending) {
    const d = phoneDialog(pending);
    stops.push(d.stop);
    nodes.push(d.el);
  }
  if (!requests[0] && !pending && ui.confirmStop && S.state.network.stage === 'active') nodes.push(stopDialog());
  const menu = peerMenu();
  if (menu) nodes.push(menu);
  const np = netPop();
  if (np) nodes.push(np);
  if (ui.nameOpen) nodes.push(nameBubble());
  const qr = qrPop();
  if (qr) nodes.push(qr);
  for (const s of stopAll) s();
  stopAll = stops;
  layer.replaceChildren(...nodes);
}

hooks.overlays = renderOverlays;

export function hasModal(): boolean {
  return !!requests[0] || S.state.phones.pending.length > 0 || ui.confirmStop;
}

export function answerTop(ok: boolean): void {
  // L'arrêt du réseau ne se confirme jamais avec Entrée : seul Échap (annuler) agit au clavier.
  if (ui.confirmStop && !requests[0] && !S.state.phones.pending[0]) {
    if (!ok) closeStop();
    return;
  }
  if (requests[0]) void answer(requests[0].id, ok);
  else if (S.state.phones.pending[0]) void api.phonesRespond(S.state.phones.pending[0].id, ok);
}

/** Signature de ce qui doit déclencher un nouveau rendu des fenêtres : évite de les refaire à chaque progression. */
export function overlaySignature(): string {
  const n = S.state.network;
  return `${requests.map((r) => r.id).join(',')}|${S.state.phones.pending.map((p) => p.id).join(',')}|${ui.qrOpen}|${currentAddress()?.url ?? ''}|${ui.confirmStop}|${ui.netPop}|${n.stage}|${n.devices.phones}.${n.devices.pcs}|${S.state.status.networkName ?? ''}`;
}
