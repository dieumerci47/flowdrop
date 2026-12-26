import type { Target } from '@shared/api';
import type { Peer, SelectionRoot, TransferProgress } from '@shared/types';
import { openShared } from './recv';
import { choicePanel, fallbackCard, netCard, netKind } from './network';
import { api, hooks, kindLabel, outgoing, rerender, S, ui } from './store';
import { btn, fmtBytes, fmtTime, ficon, h, I, initials, plural, ringSvg, toast, type DevBadge } from './lib';

const FINAL = ['done', 'declined', 'timeout', 'cancelled', 'failed'];
const isActive = (t?: TransferProgress): boolean => !!t && (t.state === 'waiting' || t.state === 'transferring');
const pct = (t: TransferProgress): number =>
  t.totalBytes > 0 ? Math.min(100, (t.doneBytes / t.totalBytes) * 100) : t.state === 'done' ? 100 : 0;

// ───────────────────────── composants ─────────────────────────

function rootRow(r: SelectionRoot, target: Target, meta?: string): HTMLElement {
  const m = r.kind === 'folder' ? `Dossier · ${plural(r.fileCount, 'fichier', 'fichiers')}` : kindLabel(r.name);
  return h(
    'li',
    { class: 'file' },
    ficon(r.name, r.kind === 'folder'),
    h('div', { class: 'fname' }, h('div', { class: 'n', title: r.name }, r.name), h('div', { class: 'm' }, m)),
    h('div', { class: 'fsize' }, meta ?? fmtBytes(r.size)),
    h('button', { class: 'x', type: 'button', title: 'Retirer', 'aria-label': `Retirer ${r.name}`, onclick: () => void api.removeRoot(r.id, target) }, I('x')),
  );
}

export function dropZone(target: Target, opts: { big?: string; sub?: string } = {}): HTMLElement {
  return h(
    'div',
    { class: 'drop', 'data-drop': target },
    h('span', { class: 'ico' }, h('span', { class: 'off-drag' }, I('files')), h('span', { class: 'on-drag' }, I('arrow-down', 'bold'))),
    h('div', { class: 'big' }, h('span', { class: 'off-drag' }, opts.big ?? 'Glisse tes fichiers ici'), h('span', { class: 'on-drag drag-count' }, 'Lâche pour ajouter tes fichiers')),
    h('div', { class: 'sm' }, h('span', { class: 'off-drag' }, opts.sub ?? 'Photos, vidéos, documents, dossiers. Même très lourds.'), h('span', { class: 'on-drag' }, 'Ils rejoindront ta sélection.')),
    h(
      'div',
      { class: 'acts off-drag' },
      btn('Choisir des fichiers', { cls: 'primary', icon: 'plus', weight: 'bold', onclick: () => void api.pickFiles(target) }),
      btn('Un dossier', { icon: 'folder-simple', onclick: () => void api.pickFolder(target) }),
    ),
  );
}

function selectionPanel(withSeg: boolean): HTMLElement {
  const sel = S.state.selection;
  const head = h('div', { class: 'panel-h' }, withSeg ? leftSeg() : h('h2', null, 'Ta sélection'), h('span', { class: 'grow' }));
  if (sel.length === 0) {
    const body = S.state.selectionBusy ? h('div', { class: 'empty' }, h('p', null, 'Lecture des fichiers…')) : dropZone('selection');
    return h('section', { class: 'panel', 'data-drop': 'selection' }, head, h('div', { class: 'panel-b' }, body));
  }
  head.append(
    btn('Ajouter', { cls: 'ghost sm', icon: 'plus', onclick: () => void api.pickFiles('selection') }),
    btn('Tout retirer', { cls: 'ghost sm', onclick: () => void api.clearSelection() }),
  );
  const size = sel.reduce((a, r) => a + r.size, 0);
  const n = sel.length;
  return h(
    'section',
    { class: 'panel', 'data-drop': 'selection' },
    head,
    h('div', { class: 'panel-b', dataset: { scroll: 'sel' } }, h('ul', { class: 'files' }, ...sel.map((r) => rootRow(r, 'selection')))),
    h(
      'div',
      { class: 'panel-f' },
      h('div', { class: 'row total' }, `${plural(n, 'élément', 'éléments')} · `, h('b', null, fmtBytes(size))),
      btn(S.state.share.active ? 'Ajouter à mon partage' : 'Partager avec tout le monde', { icon: 'broadcast', onclick: () => void shareNow() }),
    ),
  );
}

async function shareNow(): Promise<void> {
  await api.shareStart();
  ui.leftTab = 'share';
  rerender();
}

function leftSeg(): HTMLElement {
  const n = S.state.selection.length;
  const mk = (id: 'selection' | 'share', label: string, count: number): HTMLElement =>
    h('button', { type: 'button', class: ui.leftTab === id ? 'on' : '', onclick: () => { ui.leftTab = id; rerender(); } }, label, count ? h('span', { class: 'n' }, String(count)) : null);
  return h('span', { class: 'seg', role: 'group' }, mk('selection', 'Ma sélection', n), mk('share', 'Mon partage', S.state.shareRoots.length));
}

function sharePanel(): HTMLElement {
  const roots = S.state.shareRoots;
  return h(
    'section',
    { class: 'panel', 'data-drop': 'share' },
    h(
      'div',
      { class: 'panel-h' },
      leftSeg(),
      h('span', { class: 'grow' }),
      btn('Ajouter', { cls: 'ghost sm', icon: 'plus', onclick: () => void api.pickFiles('share') }),
      btn(null, { cls: 'ghost sm icon', icon: 'folder-simple', title: 'Ajouter un dossier', aria: 'Ajouter un dossier au partage', onclick: () => void api.pickFolder('share') }),
    ),
    h(
      'div',
      { class: 'panel-b', dataset: { scroll: 'share' } },
      roots.length
        ? h('ul', { class: 'files' }, ...roots.map((r) => rootRow(r, 'share')))
        : h('div', { class: 'empty' }, h('p', null, 'Glisse des fichiers ici pour les partager.')),
    ),
  );
}

function bannerShare(): HTMLElement {
  const s = S.state.share;
  return h(
    'div',
    { class: 'banner acc' },
    h('span', { class: 'bi' }, I('broadcast', 'bold')),
    h(
      'div',
      { class: 'bt' },
      h('b', null, `Tu partages ${plural(S.state.shareRoots.length || s.fileCount, 'élément', 'éléments')} avec tout le monde`),
      h('span', null, `${fmtBytes(s.totalBytes)} · téléchargés ${s.downloads === 1 ? '1 fois' : `${s.downloads} fois`} · s’arrête quand tu fermes FlowDrop`),
    ),
    btn('Modifier', { cls: 'sm', icon: 'pencil-simple', onclick: () => { ui.leftTab = 'share'; rerender(); } }),
    btn('Arrêter le partage', { cls: 'sm danger', icon: 'stop-circle', onclick: () => { ui.leftTab = 'selection'; void api.shareStop(); } }),
  );
}

function activityPanel(): HTMLElement {
  const s = S.state.share;
  return h(
    'section',
    { class: 'panel' },
    h('div', { class: 'panel-h' }, h('h2', null, `Téléchargés ${s.downloads === 1 ? '1 fois' : `${s.downloads} fois`}`), h('span', { class: 'grow' }), h('span', { class: 'sub' }, 'Rien n’est gardé')),
    s.recent.length
      ? h(
          'ul',
          { class: 'activity' },
          ...s.recent.slice(0, 4).map((r) =>
            h('li', null, h('span', { class: 'av sm', style: { width: '28px', height: '28px' } }, h('span', { class: 'disc' }, initials(r.peerName))), h('span', null, h('b', null, r.peerName), ` a pris ${r.fileName}`), h('span')),
          ),
        )
      : h('div', { class: 'empty', style: { padding: '14px 16px' } }, h('p', null, 'Personne n’a encore rien téléchargé.')),
  );
}

// ───────────────────────── personnes autour ─────────────────────────

const grid = h('div', { class: 'people' });
const els = new Map<string, HTMLElement>();
const clearTimers = new Map<string, number>();

function peerSub(peer: Peer, t: TransferProgress | undefined): { text: string; cls: string } {
  if (t) {
    switch (t.state) {
      case 'waiting':
        return { text: 'En attente…', cls: '' };
      case 'transferring': {
        const parts = [`${Math.round(pct(t))} %`];
        const eta = fmtTime(t.eta);
        if (eta) parts.push(eta);
        return { text: parts.join(' · '), cls: 'num' };
      }
      case 'done':
        return { text: 'Envoyé', cls: 'acc' };
      case 'declined':
        return { text: t.message ?? 'Refusé', cls: 'bad' };
      case 'timeout':
        return { text: 'Pas de réponse', cls: 'bad' };
      case 'cancelled':
        return { text: t.by === 'peer' ? 'Annulé par lui' : 'Annulé', cls: '' };
      case 'failed':
        return { text: t.message ?? 'Échec', cls: 'bad' };
    }
  }
  if (peer.sharing) return { text: `Partage ${plural(peer.shareCount, 'fichier', 'fichiers')}`, cls: 'acc' };
  return { text: peer.device === 'phone' ? 'Téléphone' : 'Ordinateur', cls: '' };
}

function devBadge(peer: Peer, t: TransferProgress | undefined): DevBadge {
  if (t?.state === 'done') return { icon: 'check', weight: 'bold', cls: 'okk' };
  if (t && ['declined', 'timeout', 'failed'].includes(t.state)) return { icon: 'x', weight: 'bold', cls: 'bad' };
  if (peer.sharing) return { icon: 'broadcast', weight: 'bold', cls: 'share' };
  return { icon: peer.device === 'phone' ? 'device-mobile' : 'laptop' };
}

function buildPerson(peerId: string): HTMLElement {
  const ring = ringSvg(0, 64, 30);
  const dev = h('span', { class: 'dev' });
  const av = h('span', { class: 'av' }, ring, h('span', { class: 'disc' }), dev);
  const el = h('button', { class: 'person', type: 'button', 'data-peer': peerId }, av, h('div', { class: 'pname' }), h('div', { class: 'psub' }), h('div', { class: 'pact' }));
  el.addEventListener('click', (e) => onPeerClick(peerId, e));
  return el;
}

function updatePerson(el: HTMLElement, peer: Peer): void {
  const t = outgoing.get(peer.id);
  const active = isActive(t);
  const canSend = S.state.selection.length > 0;
  const dim = !canSend && !peer.sharing && !t;
  el.classList.toggle('dim', dim);
  el.classList.toggle('sel', ui.menu?.peerId === peer.id);
  el.setAttribute('aria-disabled', String(dim));
  el.setAttribute('aria-label', `${peer.name}${peer.sharing ? ', partage des fichiers' : ''}`);

  const av = el.querySelector('.av') as HTMLElement;
  const ringEl = av.querySelector('svg.ring') as SVGElement;
  const val = ringEl.querySelector('.val') as SVGCircleElement | null;
  const showRing = !!t && (active || t.state === 'done');
  av.classList.toggle('ringed', showRing);
  if (showRing && val === null) {
    // Le cercle de progression est créé une seule fois par pastille, puis mis à jour sur place.
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('class', 'val');
    c.setAttribute('cx', '32');
    c.setAttribute('cy', '32');
    c.setAttribute('r', '30');
    ringEl.append(c);
  }
  const v = ringEl.querySelector('.val') as SVGCircleElement | null;
  if (v && t) {
    const circ = 2 * Math.PI * 30;
    const p = t.state === 'waiting' ? 22 : t.state === 'done' ? 100 : pct(t);
    v.setAttribute('stroke-dasharray', `${(circ * p) / 100} ${circ}`);
  }
  ringEl.classList.toggle('spin', t?.state === 'waiting');

  const ini = initials(peer.name);
  const disc = av.querySelector('.disc') as HTMLElement;
  if (disc.textContent !== ini) disc.textContent = ini;
  const dev = devBadge(peer, t);
  const devEl = av.querySelector('.dev') as HTMLElement;
  const key = `${dev.icon}${dev.weight ?? ''}${dev.cls ?? ''}`;
  if (devEl.dataset.k !== key) {
    devEl.dataset.k = key;
    devEl.className = `dev ${dev.cls ?? ''}`.trim();
    devEl.replaceChildren(I(dev.icon, dev.weight ?? ''));
  }
  const nameEl = el.querySelector('.pname') as HTMLElement;
  nameEl.textContent = peer.name;
  nameEl.title = `${peer.name} (${peer.device === 'phone' ? 'téléphone' : 'ordinateur'})`;
  const sub = peerSub(peer, t);
  const subEl = el.querySelector('.psub') as HTMLElement;
  subEl.textContent = sub.text;
  subEl.className = `psub ${sub.cls}`.trim();

  const act = el.querySelector('.pact') as HTMLElement;
  const wantAct = active ? 'cancel' : t && ['cancelled', 'declined', 'timeout', 'failed'].includes(t.state) && canSend ? 'resend' : '';
  if (act.dataset.k !== `${wantAct}${t?.id ?? ''}`) {
    act.dataset.k = `${wantAct}${t?.id ?? ''}`;
    act.replaceChildren();
    if (wantAct) {
      const b = h('span', { class: 'btn sm cancel', role: 'button', tabindex: '0' }, wantAct === 'cancel' ? 'Annuler' : 'Renvoyer');
      const run = (e: Event): void => {
        e.stopPropagation();
        if (wantAct === 'cancel' && t) void api.cancelTransfer(t.id);
        else void sendTo(peer);
      };
      b.addEventListener('click', run);
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          run(e);
        }
      });
      act.append(b);
    }
  }
}

export function updateGrid(): void {
  const peers = S.state.peers;
  const ids = new Set(peers.map((p) => p.id));
  for (const [id, el] of els) {
    if (!ids.has(id)) {
      el.remove();
      els.delete(id);
    }
  }
  for (const p of peers) {
    let el = els.get(p.id);
    if (!el) {
      el = buildPerson(p.id);
      els.set(p.id, el);
    }
    if (el.parentElement !== grid) grid.append(el);
    updatePerson(el, p);
  }
}

/** Mise à jour d'une seule pastille (progression), sans refaire tout l'écran. */
export function onOutgoingTransfer(t: TransferProgress): void {
  outgoing.set(t.peer.id, t);
  const peer = S.state.peers.find((p) => p.id === t.peer.id);
  const el = els.get(t.peer.id);
  if (peer && el) updatePerson(el, peer);
  if (FINAL.includes(t.state)) {
    const old = clearTimers.get(t.peer.id);
    if (old) clearTimeout(old);
    clearTimers.set(
      t.peer.id,
      window.setTimeout(() => {
        const cur = outgoing.get(t.peer.id);
        if (cur?.id === t.id) {
          outgoing.delete(t.peer.id);
          updateGrid();
        }
      }, 12_000),
    );
  }
}

async function sendTo(peer: Peer): Promise<void> {
  const prev = clearTimers.get(peer.id);
  if (prev) clearTimeout(prev);
  const r = await api.send(peer.id);
  if (!r.ok) toast(r.error ?? 'Envoi impossible');
}

export function sendToPeerId(id: string): void {
  const p = S.state.peers.find((x) => x.id === id);
  if (p) void sendTo(p);
}

function onPeerClick(peerId: string, ev: MouseEvent): void {
  ev.stopPropagation();
  const peer = S.state.peers.find((p) => p.id === peerId);
  if (!peer) return;
  const t = outgoing.get(peerId);
  if (isActive(t)) return;
  const nSel = S.state.selection.reduce((a, r) => a + r.fileCount, 0);
  if (nSel > 0 && peer.sharing) {
    const r = (els.get(peerId) as HTMLElement).getBoundingClientRect();
    ui.menu = { peerId, x: r.left + r.width / 2, y: r.bottom - 6 };
    hooks.overlays();
    updateGrid();
  } else if (nSel > 0) void sendTo(peer);
  else if (peer.sharing) {
    ui.nav = 'recv';
    openShared(peer);
  } else toast('Choisis d’abord des fichiers à envoyer');
}

function peopleBlock(): Node[] {
  const st = S.state;
  const nSel = st.selection.length;
  const hint = nSel > 0 ? 'Clique sur une personne pour envoyer.' : 'Choisis d’abord des fichiers.';
  updateGrid();
  const head = h('div', { class: 'people-h', style: st.peers.length ? {} : { 'margin-bottom': '0' } }, h('h2', null, 'Autour de toi'), h('span', { class: 'hint' }, st.peers.length ? hint : ''), h('span', { class: 'grow' }), h('span', { class: 'scan' }, 'Recherche active'));
  if (st.peers.length === 0) {
    const card = netCard();
    // Sans Wi-Fi nommé (câble, par exemple) : les conseils d'origine.
    const tip = (icon: string, t: string, s: string): HTMLElement => h('li', null, I(icon), h('span', null, t, h('small', null, s)));
    return [
      head,
      h(
        'div',
        { class: 'empty', style: { padding: '6px 8px 0' } },
        h('div', { class: 'radar' }, h('span', { class: 'pulse' }), h('span'), h('span')),
        h('div', { class: 'big' }, 'Personne autour de toi pour l’instant'),
        h('p', null, 'Dès que quelqu’un ouvre FlowDrop sur le même réseau, il apparaît ici.'),
        card
          ? null
          : h(
              'ul',
              { class: 'tips' },
              tip('wifi-high', 'Mettez-vous sur le même Wi-Fi', 'Celui de la salle, par exemple.'),
              tip('cell-signal-high', 'Ou créez un point d’accès sur un téléphone', 'Pas besoin de données mobiles : le partage reste local.'),
              tip('app-window', 'Les autres doivent ouvrir FlowDrop', 'L’appli doit rester ouverte pour être visible.'),
            ),
      ),
      card,
    ].filter(Boolean) as Node[];
  }
  return [h('section', { style: { 'min-width': '0' } }, head, grid)];
}

// ───────────────────────── vue ─────────────────────────

let wasSharing = false;

export function viewSend(): Node[] {
  const st = S.state;
  const sharing = st.share.active;
  if (!sharing) ui.leftTab = 'selection';
  else if (!wasSharing) ui.leftTab = 'share';
  wasSharing = sharing;
  const left = sharing && ui.leftTab === 'share' ? sharePanel() : selectionPanel(sharing);
  // Aucun réseau, création en cours ou échec : le grand choix remplace la liste des personnes (a26, a27, a31, a32).
  const choice = choicePanel();
  const right = h(
    'div',
    { style: { display: 'flex', 'flex-direction': 'column', gap: '14px', 'min-width': '0' } },
    ...(choice ? [choice] : [...(sharing ? [activityPanel()] : []), ...peopleBlock(), ...(netKind() === 'wifi' ? [fallbackCard(true)] : [])]),
  );
  return [
    h('div', { class: 'chead' }, h('div', null, h('h1', null, 'Envoyer'), h('p', null, 'Choisis des fichiers, puis clique sur une personne. Elle devra accepter.'))),
    sharing ? bannerShare() : null,
    h('div', { class: 'cbody cols' }, left, right),
  ].filter(Boolean) as Node[];
}
