import type { FileMeta, Peer, SharedListing } from '@shared/types';
import { api, rerender, S, ui } from './store';
import { avatar, btn, fmtBytes, ficon, h, I, initials, plural, toast } from './lib';

// ───────────────────────── état de l'écran « fichiers partagés par X » ─────────────────────────

interface TreeNode {
  name: string;
  path: string;
  children: Map<string, TreeNode>;
  file?: FileMeta;
}

let listing: SharedListing | null = null;
let listingError: string | null = null;
let checked = new Set<string>();
const expanded = new Set<string>();
let loadSeq = 0;
let lastRev = new Map<string, number>();

function buildTree(files: FileMeta[]): TreeNode {
  const root: TreeNode = { name: '', path: '', children: new Map() };
  for (const f of files) {
    const parts = f.relPath.split('/').filter(Boolean);
    let cur = root;
    parts.forEach((part, i) => {
      const p = parts.slice(0, i + 1).join('/');
      let n = cur.children.get(part);
      if (!n) {
        n = { name: part, path: p, children: new Map() };
        cur.children.set(part, n);
      }
      if (i === parts.length - 1) n.file = f;
      cur = n;
    });
  }
  return root;
}

function leaves(n: TreeNode, out: FileMeta[] = []): FileMeta[] {
  if (n.file) out.push(n.file);
  for (const c of n.children.values()) leaves(c, out);
  return out;
}

async function loadListing(peerId: string): Promise<void> {
  const seq = ++loadSeq;
  const r = await api.listShared(peerId);
  if (seq !== loadSeq || ui.recvPeer !== peerId) return;
  if (r.ok) {
    listing = r.listing;
    listingError = null;
    const ids = new Set(listing.files.map((f) => f.id));
    checked = new Set([...checked].filter((id) => ids.has(id)));
  } else listingError = r.error;
  rerender();
}

export function openShared(peer: Peer): void {
  ui.nav = 'recv';
  ui.recvPeer = peer.id;
  listing = null;
  listingError = null;
  checked = new Set();
  expanded.clear();
  rerender();
  void loadListing(peer.id);
}

function closeShared(): void {
  ui.recvPeer = null;
  loadSeq++;
  rerender();
}

/** Appelé à chaque nouvel état : recharge la liste quand la personne ajoute ou retire des fichiers. */
export function onStateForShared(): void {
  if (!ui.recvPeer) {
    lastRev = new Map(S.state.peers.map((p) => [p.id, p.shareRev]));
    return;
  }
  const pid = ui.recvPeer;
  const p = S.state.peers.find((x) => x.id === pid);
  if (p?.sharing && lastRev.get(pid) !== p.shareRev) {
    lastRev.set(pid, p.shareRev);
    void loadListing(pid);
  }
}

// ───────────────────────── composants ─────────────────────────

function cb(state: 'on' | 'off' | 'mixed', onclick: () => void, label: string): HTMLElement {
  const b = h(
    'span',
    { class: `cb ${state === 'on' ? 'on' : state === 'mixed' ? 'mixed' : ''}`.trim(), role: 'checkbox', tabindex: '0', 'aria-checked': state === 'mixed' ? 'mixed' : String(state === 'on'), 'aria-label': label },
    state === 'on' ? I('check', 'bold') : state === 'mixed' ? I('minus', 'bold') : null,
  );
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onclick();
  });
  b.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      onclick();
    }
  });
  return b;
}

function treeRows(n: TreeNode, depth: number, out: HTMLElement[]): void {
  const kids = [...n.children.values()].sort((a, b) => {
    const af = a.children.size > 0 ? 0 : 1;
    const bf = b.children.size > 0 ? 0 : 1;
    return af - bf || a.name.localeCompare(b.name, 'fr');
  });
  for (const c of kids) {
    const isDir = c.children.size > 0;
    const all = leaves(c);
    const nChecked = all.filter((f) => checked.has(f.id)).length;
    const st = nChecked === 0 ? 'off' : nChecked === all.length ? 'on' : 'mixed';
    const toggleAll = (): void => {
      for (const f of all) st === 'on' ? checked.delete(f.id) : checked.add(f.id);
      rerender();
    };
    const open = expanded.has(c.path);
    const tw = isDir
      ? h('button', { class: 'tree-tw' + (open ? ' open' : ''), type: 'button', 'aria-label': open ? 'Replier' : 'Déplier', 'aria-expanded': String(open), onclick: (e: Event) => { e.stopPropagation(); open ? expanded.delete(c.path) : expanded.add(c.path); rerender(); } }, I('caret-right'))
      : h('span', { class: 'sp' });
    const size = all.reduce((a, f) => a + f.size, 0);
    const row = h(
      'li',
      { class: 'file check tree', onclick: toggleAll },
      tw,
      cb(st, toggleAll, c.name),
      ficon(c.name, isDir),
      h('div', { class: 'fname' }, h('div', { class: 'n', title: c.name }, isDir ? `${c.name}/` : c.name), h('div', { class: 'm' }, isDir ? `Dossier · ${plural(all.length, 'fichier', 'fichiers')}` : '')),
      h('div', { class: 'fsize' }, fmtBytes(size)),
    );
    row.style.paddingLeft = `${8 + depth * 22}px`;
    out.push(row);
    if (isDir && open) treeRows(c, depth + 1, out);
  }
}

function viewShared(peerId: string): Node[] {
  const peer = S.state.peers.find((p) => p.id === peerId);
  const name = peer?.name ?? listing?.peer.name ?? 'cet appareil';
  const stopped = !peer || !peer.sharing;
  const files = listing?.files ?? [];
  const total = files.reduce((a, f) => a + f.size, 0);
  const head = h(
    'div',
    { class: 'chead' },
    h('button', { class: 'btn icon', type: 'button', title: 'Retour', 'aria-label': 'Retour', onclick: closeShared }, I('arrow-left')),
    h('div', null, h('h1', null, `Fichiers partagés par ${name}`), h('p', null, stopped ? 'Partage terminé' : listing ? `${plural(files.length, 'fichier', 'fichiers')} · ${fmtBytes(total)} · la liste se met à jour toute seule` : 'Chargement…')),
  );

  if (stopped || listingError) {
    return [
      head,
      h(
        'div',
        { class: 'cbody' },
        h(
          'section',
          { class: 'panel' },
          h(
            'div',
            { class: 'empty', style: { padding: '40px 28px' } },
            h('span', { class: 'big-ico', style: { width: '56px', height: '56px', 'border-radius': '50%', background: 'var(--surface-2)', display: 'grid', 'place-items': 'center', 'font-size': '26px', color: 'var(--text-2)', 'margin-bottom': '10px' } }, I('broadcast')),
            h('div', { class: 'big' }, stopped ? `${name} a arrêté de partager` : (listingError ?? 'Erreur')),
            h('p', null, 'Ce que tu as déjà reçu reste dans ', h('span', { class: 'path', title: S.state.receiveDir.path }, S.state.receiveDir.label), '.'),
            btn('Retour aux partages', { onclick: closeShared, cls: '' }),
          ),
        ),
      ),
    ];
  }

  const sel = files.filter((f) => checked.has(f.id));
  const selSize = sel.reduce((a, f) => a + f.size, 0);
  const allSt = files.length > 0 && sel.length === files.length ? 'on' : sel.length > 0 ? 'mixed' : 'off';
  const toggleAll = (): void => {
    checked = allSt === 'on' ? new Set() : new Set(files.map((f) => f.id));
    rerender();
  };
  const rows: HTMLElement[] = [];
  if (listing) treeRows(buildTree(files), 0, rows);
  const go = btn(`Recevoir (${sel.length})`, { cls: 'primary lg', icon: 'arrow-down', weight: 'bold', disabled: sel.length === 0 });
  go.addEventListener('click', async () => {
    go.disabled = true;
    const r = await api.download(peerId, sel.map((f) => f.id));
    if (!r.ok) {
      toast(r.error ?? 'Téléchargement impossible');
      void loadListing(peerId);
      return;
    }
    closeShared();
  });
  return [
    head,
    h(
      'div',
      { class: 'cbody' },
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-h' }, cb(allSt, toggleAll, 'Tout sélectionner'), h('h2', { style: { 'margin-left': '4px' } }, 'Tout sélectionner'), h('span', { class: 'grow' }), h('span', { class: 'sub' }, `${sel.length} sur ${files.length}`)),
        h('div', { class: 'panel-b', dataset: { scroll: 'shared' } }, listing ? h('ul', { class: 'files' }, ...rows) : h('div', { class: 'empty' }, h('p', null, 'Chargement…'))),
        h('div', { class: 'panel-f' }, h('div', { class: 'row' }, h('span', { class: 'total' }, `${plural(sel.length, 'fichier', 'fichiers')} · `, h('b', null, fmtBytes(selSize)), ' · vers ', h('span', { class: 'path', title: S.state.receiveDir.path }, S.state.receiveDir.label)), h('span', { style: { flex: '1' } }), go)),
      ),
    ),
  ];
}

/** Dossier de réception : où ça arrive, le changer, revenir au dossier par défaut. */
function destBlock(): HTMLElement {
  const d = S.state.receiveDir;
  const change = async (): Promise<void> => {
    const r = await api.chooseReceiveDir();
    if (r.ok) toast('Les prochains fichiers reçus iront dans ce dossier.');
    else if (r.error) toast(r.error);
  };
  return h(
    'div',
    { class: 'dest' },
    h('span', { class: 'dest-ico' }, I('folder-simple')),
    h(
      'div',
      { class: 'dest-t' },
      h('span', { class: 'dest-k' }, 'Les fichiers reçus vont dans'),
      h('span', { class: 'path dest-p', title: d.path }, d.label),
      d.missing
        ? h('span', { class: 'dest-warn', title: d.missing }, I('warning-circle', 'fill'), `« ${d.missing.split(/[\\/]/).filter(Boolean).pop()} » est introuvable (clé USB retirée ?). En attendant, ils vont ici.`)
        : null,
    ),
    h(
      'div',
      { class: 'dest-a' },
      !d.isDefault || d.missing ? btn('Par défaut', { cls: 'ghost sm', onclick: () => void api.resetReceiveDir().then(() => toast('Retour à Téléchargements/FlowDrop.')) }) : null,
      btn('Changer…', { cls: 'sm', icon: 'folder-open', onclick: () => void change() }),
    ),
  );
}

export function viewRecv(): Node[] {
  if (ui.recvPeer) return viewShared(ui.recvPeer);
  const st = S.state;
  const sharers = st.peers.filter((p) => p.sharing);
  const ready = h(
    'section',
    { class: 'panel' },
    h(
      'div',
      { class: 'ready' },
      h('span', { class: 'big-ico' }, I('tray-arrow-down')),
      h(
        'div',
        null,
        h('h2', null, st.status.online ? 'Prêt à recevoir' : 'Pas de réseau'),
        h('p', null, st.status.online ? 'Les autres te voient sous le nom ' : 'Connecte-toi au même Wi-Fi ou au point d’accès que les autres.', st.status.online ? h('b', null, st.name) : null, st.status.online ? '.' : null),
      ),
      btn('Ouvrir le dossier', { icon: 'folder-open', onclick: () => void api.openReceivedFolder() }),
    ),
    destBlock(),
  );
  const list = sharers.length
    ? h(
        'ul',
        { class: 'rows' },
        ...sharers.map((p) =>
          h(
            'li',
            null,
            h(
              'button',
              { class: 'rowi', type: 'button', onclick: () => openShared(p) },
              avatar(initials(p.name), { size: 'sm', dev: { icon: 'broadcast', weight: 'bold', cls: 'share' } }),
              h('div', { class: 't' }, h('b', { class: 'trunc' }, p.name), h('span', null, plural(p.shareCount, 'fichier partagé', 'fichiers partagés'))),
              h('div', { class: 'r' }, I('caret-right')),
            ),
          ),
        ),
      )
    : h(
        'div',
        { class: 'empty', style: { padding: '28px 20px' } },
        h('div', { class: 'big' }, 'Personne ne partage pour l’instant'),
        h('p', null, st.peers.length ? `${plural(st.peers.length, 'personne', 'personnes')} autour de toi, mais personne ne partage de fichiers.` : 'Quand un camarade ou un prof partage des fichiers avec tout le monde, il apparaît ici et tu choisis ce que tu prends.'),
      );
  return [
    h('div', { class: 'chead' }, h('div', null, h('h1', null, 'Recevoir'), h('p', null, 'Ce qu’on t’envoie arrive ici, après ton accord. Ce qu’on partage, tu choisis.'))),
    h(
      'div',
      { class: 'cbody', style: { 'grid-template-rows': 'auto 1fr' } },
      ready,
      h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Partages autour de toi'), sharers.length ? h('span', { class: 'sub' }, plural(sharers.length, 'personne', 'personnes')) : null), h('div', { class: 'panel-b', dataset: { scroll: 'sharers' } }, list)),
    ),
  ];
}
