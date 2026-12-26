import type { PhoneAddress, PhoneOfferFile, PhoneReceivedFile, PhoneSessionInfo } from '@shared/types';
import { dropZone } from './send';
import { api, hooks, kindLabel, rerender, S, ui } from './store';
import { avatar, btn, fmtBytes, ficon, h, I, plural, svgEl, toast, toggle, ago } from './lib';
import { bannerFlow, choicePanel, fallbackCard, netKind, netline, stepsView } from './network';

const MOBILE = { icon: 'device-mobile' };

// ───────────────────────── QR code ─────────────────────────

export function qrBox(a: PhoneAddress): HTMLElement {
  const svg = svgEl('svg', { viewBox: `-2 -2 ${a.qr.size + 4} ${a.qr.size + 4}`, role: 'img', 'aria-label': `QR code vers ${a.url}`, shapeRendering: 'crispEdges' });
  svg.append(svgEl('rect', { x: -2, y: -2, width: a.qr.size + 4, height: a.qr.size + 4, fill: '#ffffff' }));
  svg.append(svgEl('path', { d: a.qr.path, fill: '#16191c' }));
  return h('div', { class: 'qrbox' }, svg);
}

function currentAddress(): PhoneAddress | null {
  const urls = S.state.phones.urls;
  if (urls.length === 0) return null;
  return urls[Math.min(ui.qrIndex, urls.length - 1)];
}

function addressPicker(): HTMLElement | null {
  const urls = S.state.phones.urls;
  if (urls.length < 2) return null;
  return h(
    'div',
    { class: 'addr-pick' },
    h('div', { class: 'lbl' }, 'Réseau'),
    h('span', { class: 'seg', role: 'group' }, ...urls.map((u, i) => h('button', { type: 'button', class: i === Math.min(ui.qrIndex, urls.length - 1) ? 'on' : '', onclick: () => { ui.qrIndex = i; rerender(); } }, u.label))),
  );
}

// ───────────────────────── en-têtes ─────────────────────────

function modeToggle(): HTMLElement {
  const on = S.state.phones.enabled;
  return h('span', { class: 'kv', style: { 'font-size': '13px', 'font-weight': '500', 'margin-left': '6px', 'white-space': 'nowrap' } }, 'Mode Téléphones', toggle(on, (v) => void api.phonesSetEnabled(v), 'Mode Téléphones'));
}

function head(compact: boolean, desc = true): HTMLElement {
  const p = S.state.phones;
  const a = currentAddress();
  const flow = netKind() === 'flow';
  const right: (Node | null)[] = [];
  const chipStyle = { height: '30px', 'font-size': '12.5px' };
  if (compact && flow) {
    right.push(
      h('span', { class: 'chip mono', style: chipStyle, title: 'Nom et mot de passe du Wi-Fi FlowDrop' }, I('wifi-high', 'bold'), `${S.state.network.ssid} · ${S.state.network.password}`),
      h('span', { class: 'chip mono', style: chipStyle, title: 'Code à saisir sur le téléphone' }, `Code ${p.pin}`),
      btn('QR codes', { cls: 'sm', icon: 'qr-code', onclick: (e) => { e.stopPropagation(); ui.qrOpen = !ui.qrOpen; rerender(); hooks.overlays(); } }),
    );
  } else if (compact && a) {
    right.push(
      h('span', { class: 'chip mono', style: chipStyle, title: 'Adresse à taper dans Safari' }, a.url),
      h('span', { class: 'chip mono', style: chipStyle, title: 'Code à saisir sur le téléphone' }, `Code ${p.pin}`),
      btn('QR code', { cls: 'sm', icon: 'qr-code', onclick: (e) => { e.stopPropagation(); ui.qrOpen = !ui.qrOpen; rerender(); hooks.overlays(); } }),
    );
  }
  return h('div', { class: 'chead' }, h('div', null, h('h1', null, 'Téléphones'), compact || !desc ? null : h('p', null, 'Les iPhone ouvrent une page dans Safari, sans rien installer.')), h('span', { class: 'grow' }), ...right, modeToggle());
}

// ───────────────────────── mode désactivé ─────────────────────────

function viewOff(): Node[] {
  const p = S.state.phones;
  return [
    head(false),
    h(
      'div',
      { class: 'cbody' },
      h(
        'section',
        { class: 'panel', style: { 'align-items': 'center', 'justify-content': 'center' } },
        h(
          'div',
          { class: 'phones-off' },
          h('span', { class: 'ico' }, I('device-mobile')),
          h('h2', null, 'Active le mode Téléphones'),
          h('p', null, 'Ce PC affiche un QR code. Les iPhone le scannent et ouvrent une page dans Safari : on s’envoie des fichiers sans rien installer.'),
          h('p', { class: 'small', style: { color: 'var(--text-3)' } }, 'Tu acceptes chaque téléphone. Tout s’efface quand tu fermes FlowDrop.'),
          p.error ? h('p', { style: { color: 'var(--danger)' } }, p.error) : null,
          btn('Activer le mode Téléphones', { cls: 'primary lg', icon: 'qr-code', onclick: () => void api.phonesSetEnabled(true) }),
        ),
      ),
    ),
  ];
}

// ───────────────────────── A25 / A28 : deux étapes (rejoindre le Wi-Fi, ouvrir la page) ─────────────────────────

function viewHome(): Node[] {
  const flow = netKind() === 'flow';
  const a = currentAddress();
  return [
    head(false, !flow),
    flow ? bannerFlow() : null,
    h('div', { class: 'cbody steps-body', style: flow ? { gap: '12px' } : {} }, stepsView(a, addressPicker()), flow ? netline() : fallbackCard(false)),
  ].filter(Boolean) as Node[];
}

/** Création en cours, échec, aucun réseau ou PC incapable : le même panneau que dans Envoyer. */
function viewChoice(panel: HTMLElement): Node[] {
  return [head(false, false), h('div', { class: 'cbody', style: { 'grid-template-columns': '1fr' } }, panel)];
}

// ───────────────────────── téléphones connectés ─────────────────────────

function sessionRows(sessions: PhoneSessionInfo[]): HTMLElement {
  return h(
    'ul',
    { class: 'rows' },
    ...sessions.map((s) =>
      h(
        'li',
        { class: 'rowi static' },
        avatar(s.name.slice(0, 1).toUpperCase(), { size: 'sm', dev: MOBILE }),
        h('div', { class: 't' }, h('b', { class: 'trunc' }, s.name), h('span', null, s.online ? ago(s.since) : 'Safari en arrière-plan')),
        h('div', { class: 'r' }, s.online ? h('span', { class: 'chip acc' }, 'En ligne') : h('span', { class: 'chip' }, 'Inactif'), btn(null, { cls: 'ghost icon sm', icon: 'x', title: `Déconnecter ${s.name}`, aria: `Déconnecter ${s.name}`, onclick: () => void api.phonesKick(s.id) })),
      ),
    ),
  );
}

function seg(): HTMLElement {
  const p = S.state.phones;
  const mk = (id: 'pc' | 'tel', icon: string, label: string, n?: number): HTMLElement =>
    h('button', { type: 'button', class: ui.phonesTab === id ? 'on' : '', onclick: () => { ui.phonesTab = id; rerender(); } }, I(icon), label, n ? h('span', { class: 'n' }, String(n)) : null);
  return h('span', { class: 'seg', role: 'group' }, mk('pc', 'desktop', 'Proposé par ce PC'), mk('tel', 'device-mobile', 'Envoyé par les téléphones', p.received.length));
}

function stageBlock(): HTMLElement {
  const p = S.state.phones;
  const roots = p.stage;
  const size = roots.reduce((a, r) => a + r.size, 0);
  const names = new Map(p.sessions.map((s) => [s.id, s.name]));
  const pick = ui.phoneTarget === 'pick';
  for (const id of [...ui.phonePick]) if (!names.has(id)) ui.phonePick.delete(id);
  const nTargets = pick ? ui.phonePick.size : p.sessions.length;
  const go = btn(`Envoyer à ${plural(nTargets, 'téléphone', 'téléphones')}`, { cls: 'primary', icon: 'paper-plane-tilt', weight: 'fill', disabled: nTargets === 0 });
  go.addEventListener('click', async () => {
    go.disabled = true;
    const r = await api.phonesOffer(pick ? [...ui.phonePick] : 'all');
    if (!r.ok) toast(r.error ?? 'Envoi impossible');
    else {
      ui.phonePick.clear();
      ui.phoneTarget = 'all';
    }
    rerender();
  });
  return h(
    'div',
    { 'data-drop': 'phones', style: { 'border-bottom': '1px solid var(--line)', 'padding-bottom': '10px' } },
    h(
      'ul',
      { class: 'files' },
      ...roots.map((r) =>
        h(
          'li',
          { class: 'file' },
          ficon(r.name, r.kind === 'folder'),
          h('div', { class: 'fname' }, h('div', { class: 'n', title: r.name }, r.name), h('div', { class: 'm' }, r.kind === 'folder' ? `Dossier · ${plural(r.fileCount, 'fichier', 'fichiers')}` : kindLabel(r.name))),
          h('div', { class: 'fsize' }, fmtBytes(r.size)),
          h('button', { class: 'x', type: 'button', title: 'Retirer', 'aria-label': `Retirer ${r.name}`, onclick: () => void api.removeRoot(r.id, 'phones') }, I('x')),
        ),
      ),
    ),
    h(
      'div',
      { style: { padding: '6px 16px' } },
      h('div', { class: 'lbl' }, 'Pour'),
      h(
        'span',
        { class: 'seg', role: 'group' },
        h('button', { type: 'button', class: pick ? '' : 'on', onclick: () => { ui.phoneTarget = 'all'; rerender(); } }, `Tous les téléphones (${p.sessions.length})`),
        h('button', { type: 'button', class: pick ? 'on' : '', onclick: () => { ui.phoneTarget = 'pick'; rerender(); } }, 'Choisir'),
      ),
      pick
        ? h(
            'div',
            { style: { display: 'flex', gap: '18px', 'margin-top': '12px', 'flex-wrap': 'wrap' } },
            ...p.sessions.map((s) => {
              const on = ui.phonePick.has(s.id);
              const flip = (): void => {
                on ? ui.phonePick.delete(s.id) : ui.phonePick.add(s.id);
                rerender();
              };
              const box = h('span', { class: `cb${on ? ' on' : ''}`, role: 'checkbox', tabindex: '0', 'aria-checked': String(on), 'aria-label': s.name }, on ? I('check', 'bold') : null);
              box.addEventListener('keydown', (e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), flip()));
              return h('span', { class: 'kv', onclick: flip }, box, s.name);
            }),
          )
        : null,
    ),
    h('div', { class: 'panel-f', style: { 'border-top': '0', 'padding-bottom': '4px' } }, h('div', { class: 'row' }, h('span', { class: 'total' }, `${plural(roots.length, 'élément', 'éléments')} · `, h('b', null, fmtBytes(size))), h('span', { style: { flex: '1' } }), go)),
  );
}

function offerRow(o: PhoneOfferFile, sessions: PhoneSessionInfo[]): HTMLElement {
  const targets = o.to === 'all' ? sessions : sessions.filter((s) => (o.to as string[]).includes(s.id));
  return h(
    'li',
    { class: 'rowi static' },
    ficon(o.name),
    h(
      'div',
      { class: 't', style: { 'min-width': '0' } },
      h('b', { class: 'trunc' }, o.name),
      h(
        'span',
        { style: { display: 'flex', gap: '6px', 'margin-top': '4px', 'flex-wrap': 'wrap' } },
        ...(targets.length ? targets : []).map((s) => {
          const st = o.status.find((x) => x.sessionId === s.id);
          if (st?.state === 'done') return h('span', { class: 'chip acc' }, I('check', 'bold'), s.name);
          if (st?.state === 'downloading') return h('span', { class: 'chip tnum' }, `${s.name} · ${st.pct} %`);
          if (st?.state === 'failed')
            return h('span', { class: 'chip bad', title: 'Le téléchargement s’est arrêté avant la fin. Souvent : plus de place sur le téléphone.' }, I('warning-circle', 'fill'), `${s.name} · interrompu à ${st.pct} %`);
          return h('span', { class: 'chip' }, `${s.name} · pas encore`);
        }),
        o.folder ? h('span', { class: 'chip' }, I('folder-simple'), o.folder) : null,
      ),
    ),
    h('div', { class: 'r' }, h('span', { class: 'small' }, fmtBytes(o.size)), btn('Retirer', { cls: 'ghost sm', onclick: () => void api.phonesRemoveOffer(o.id) })),
  );
}

function pcPanel(): HTMLElement {
  const p = S.state.phones;
  const hasStage = p.stage.length > 0;
  const hasOffers = p.offers.length > 0;
  const headRow = h('div', { class: 'panel-h' }, seg(), h('span', { class: 'grow' }), hasOffers || hasStage ? btn(null, { cls: 'ghost icon sm', icon: 'plus', title: 'Ajouter des fichiers', aria: 'Ajouter des fichiers', onclick: () => void api.pickFiles('phones') }) : null);
  let body: Node;
  if (!hasStage && !hasOffers) {
    body = p.sessions.length
      ? dropZone('phones', { big: 'Glisse des fichiers pour les téléphones', sub: 'Ils apparaîtront dans « Fichiers du PC » sur chaque iPhone, en direct.' })
      : h('div', { class: 'empty' }, h('p', null, 'Aucun téléphone connecté.'));
  } else {
    body = h('div', null, hasStage ? stageBlock() : null, hasOffers ? h('ul', { class: 'rows' }, ...p.offers.map((o) => offerRow(o, p.sessions))) : null);
  }
  return h('section', { class: 'panel', 'data-drop': 'phones' }, headRow, h('div', { class: 'panel-b', dataset: { scroll: 'phones-pc' } }, body));
}

function receivedRow(r: PhoneReceivedFile, sessions: PhoneSessionInfo[]): HTMLElement {
  const names = new Map(sessions.map((s) => [s.id, s.name]));
  const done = r.status.filter((s) => s.state === 'done').map((s) => names.get(s.sessionId)).filter(Boolean) as string[];
  const dling = r.status.some((s) => s.state === 'downloading');
  let note = '';
  if (!r.relay) note = ' · privé : seulement sur ce PC';
  else if (!S.state.phones.relay) note = ' · relais désactivé';
  else if (done.length) note = ` · ${done.join(', ')} l’${done.length > 1 ? 'ont' : 'a'} récupéré`;
  else if (dling) note = ' · en cours de récupération';
  else note = ' · pas encore récupéré';
  return h(
    'li',
    { class: 'rowi static' },
    ficon(r.name),
    h('div', { class: 't', style: { 'min-width': '0' } }, h('b', { class: 'trunc' }, r.name), h('span', null, `De ${r.fromName} · ${fmtBytes(r.size)}${note}`)),
    h('div', { class: 'r' }, toggle(r.relay, (v) => void api.phonesSetFileRelay(r.id, v), `Proposer ${r.name} aux autres téléphones`)),
  );
}

function telPanel(): HTMLElement {
  const p = S.state.phones;
  return h(
    'section',
    { class: 'panel' },
    h('div', { class: 'panel-h' }, seg()),
    h(
      'div',
      { class: 'relay-row' },
      h('div', null, h('b', null, 'Relais entre téléphones'), h('div', { class: 'small' }, 'Les autres iPhone peuvent récupérer ce qu’un iPhone t’envoie.')),
      toggle(p.relay, (v) => void api.phonesSetRelay(v), 'Relais entre téléphones'),
    ),
    h(
      'div',
      { class: 'panel-b', dataset: { scroll: 'phones-tel' } },
      p.received.length
        ? h('ul', { class: 'rows' }, ...p.received.map((r) => receivedRow(r, p.sessions)))
        : h('div', { class: 'empty' }, h('div', { class: 'big' }, 'Rien reçu pour l’instant'), h('p', null, 'Ce qu’un téléphone envoie arrive dans ', h('span', { class: 'path', title: S.state.receiveDir.path }, S.state.receiveDir.label), '.')),
    ),
  );
}

function viewConnected(): Node[] {
  const p = S.state.phones;
  const flow = netKind() === 'flow';
  return [
    head(true),
    flow ? bannerFlow() : null,
    h(
      'div',
      { class: 'cbody', style: { 'grid-template-columns': '300px 1fr' } },
      h(
        'section',
        { class: 'panel' },
        h('div', { class: 'panel-h' }, h('h2', null, 'Connectés'), h('span', { class: 'sub' }, plural(p.sessions.length, 'téléphone', 'téléphones'))),
        h('div', { class: 'panel-b', dataset: { scroll: 'phones-sessions' } }, sessionRows(p.sessions)),
        h('div', { class: 'panel-f' }, h('span', { class: 'small' }, flow ? 'Tout s’efface quand tu fermes FlowDrop, réseau compris.' : 'Tout s’efface quand tu fermes FlowDrop.')),
      ),
      ui.phonesTab === 'pc' ? pcPanel() : telPanel(),
    ),
  ].filter(Boolean) as Node[];
}

export function viewPhones(): Node[] {
  const p = S.state.phones;
  const n = S.state.network;
  // Création en cours ou échec : l'écran de l'avancement (a27, a32), quel que soit l'état du mode.
  if (n.stage === 'creating' || n.stage === 'failed') {
    const panel = choicePanel();
    if (panel) return viewChoice(panel);
  }
  if (!p.enabled) return viewOff();
  if (!S.state.status.online && n.stage !== 'active') {
    const panel = choicePanel();
    if (panel) return viewChoice(panel);
  }
  return p.sessions.length > 0 ? viewConnected() : viewHome();
}

export { currentAddress };
