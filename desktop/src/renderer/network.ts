import type { PhoneAddress, PhoneQr } from '@shared/types';
import { api, hooks, rerender, S, ui } from './store';
import { btn, copyAnim, h, I, plural, svgEl } from './lib';

// Choix du réseau : encart de la barre latérale, écrans de création / échec / PC incapable,
// étapes « rejoindre le Wi-Fi » + « ouvrir la page », fenêtre de détails et confirmation d'arrêt.
// Maquettes : a24 à a32.

export type NetKind = 'flow' | 'wait' | 'wifi' | 'off';

export function netKind(): NetKind {
  const n = S.state.network;
  if (n.stage === 'active') return 'flow';
  if (n.stage === 'creating') return 'wait';
  return S.state.status.online ? 'wifi' : 'off';
}

const osWifi = (): string => (navigator.platform.startsWith('Win') ? 'Windows' : /Mac/i.test(navigator.platform) ? 'macOS' : 'ton système');
const canOpenWifiSettings = (): boolean => /^(Win|Mac)/i.test(navigator.platform);

export function createNetwork(): void {
  ui.netPop = false;
  void api.netCreate();
}

// ───────────────────────── barre latérale ─────────────────────────

export function netBox(): HTMLElement {
  const n = S.state.network;
  const kind = netKind();
  const name = S.state.status.networkName;
  let cls = kind as string;
  let icon = h('span', { class: 'nb-ico' }, I('wifi-high', 'bold'));
  let label = 'Réseau local';
  let text: HTMLElement | string = 'Connecté';
  let aria = '';
  if (kind === 'flow') {
    label = 'Créé par ce PC';
    text = n.ssid;
    aria = `Réseau : ${n.ssid}`;
    if (ui.netPop) cls += ' on';
  } else if (kind === 'wait') {
    icon = h('span', { class: 'nb-ico' }, I('circle-notch', 'bold'));
    label = 'Création du réseau…';
    text = n.ssid;
    aria = `Réseau : ${n.ssid}`;
  } else if (kind === 'wifi') {
    if (name) {
      label = 'Wi-Fi de ce PC';
      text = name;
    }
    aria = `Réseau : ${name ?? 'connecté'}`;
    if (ui.netPop) cls += ' on';
  } else {
    icon = h('span', { class: 'nb-ico' }, I('wifi-slash', 'bold'));
    label = 'Aucun réseau';
    text = n.supported ? h('div', { class: 'nb-n act' }, 'Créer un réseau') : h('div', { class: 'nb-n act' }, 'Non connecté');
    aria = `Réseau : ${n.supported ? 'Créer un réseau' : 'Non connecté'}`;
  }
  const el = h(
    'button',
    { class: `netbox ${cls}`, type: 'button', 'aria-label': aria, 'aria-haspopup': kind === 'flow' || kind === 'wifi' ? 'dialog' : null },
    icon,
    h('div', { style: { 'min-width': '0' } }, h('div', { class: 'nb-l' }, label), typeof text === 'string' ? h('div', { class: 'nb-n' }, text) : text),
  );
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (kind === 'flow' || kind === 'wifi') {
      ui.netPop = !ui.netPop;
      ui.nameOpen = false;
      rerender();
      hooks.overlays();
    } else if (kind === 'off') {
      if (n.supported) createNetwork();
      else {
        ui.nav = 'send';
        rerender();
      }
    }
  });
  return el;
}

// ───────────────────────── briques ─────────────────────────

/** Bandeau « L'autre ne peut pas rejoindre ce Wi-Fi ? » : toujours visible quand le PC est sur un Wi-Fi existant. */
export function fallbackCard(stack: boolean): HTMLElement {
  const n = S.state.network;
  const b = btn('Créer un réseau FlowDrop', { icon: 'wifi-high', disabled: !n.supported, title: n.supported ? undefined : 'Ce PC ne peut pas créer de réseau', onclick: () => createNetwork() });
  return h(
    'div',
    { class: `fallback${stack ? ' stack' : ''}` },
    h('span', { class: 'fi' }, I('question')),
    h('div', { class: 't' }, h('b', null, 'L’autre ne peut pas rejoindre ce Wi-Fi ?'), h('span', null, 'Mot de passe que tu ne connais pas, Wi-Fi d’école qui bloque les échanges… Ce PC peut créer son propre Wi-Fi.')),
    b,
  );
}

/** Consigne pour les autres : quel Wi-Fi rejoindre. */
export function netCard(): HTMLElement | null {
  const n = S.state.network;
  const name = S.state.status.networkName;
  if (netKind() === 'flow') {
    return h('div', { class: 'netcard' }, h('span', { class: 'nc-ico' }, I('wifi-high', 'bold')), h('div', null, h('b', null, `Dis aux autres : connecte-toi au Wi-Fi « ${n.ssid} », mot de passe ${n.password}`), h('span', null, 'Puis ouvre FlowDrop. Les iPhone scannent les QR codes de l’onglet Téléphones.')));
  }
  if (!name) return null;
  return h('div', { class: 'netcard' }, h('span', { class: 'nc-ico' }, I('wifi-high', 'bold')), h('div', null, h('b', null, `Dis aux autres : connecte-toi au Wi-Fi « ${name} », comme ce PC`), h('span', null, 'Puis ouvre FlowDrop. Pas besoin d’Internet ni de données mobiles.')));
}

function tipNum(n: number, t: string, s: string): HTMLElement {
  return h('li', null, h('span', { class: 'num' }, String(n)), h('span', null, t, h('small', null, s)));
}

/** Panneau « grand choix » : aucun réseau (A26), création en cours (A27), PC incapable (A31), échec (A32). Null si rien de tout cela. */
export function choicePanel(): HTMLElement | null {
  const n = S.state.network;
  const online = S.state.status.online;

  // A27 : création en cours
  if (n.stage === 'creating') {
    const step = n.step;
    const item = (i: 1 | 2 | 3, run: string, done: string): HTMLElement => {
      if (step > i) return h('li', null, h('span', { class: 'ck done' }, I('check', 'bold')), done);
      if (step === i) return h('li', null, h('span', { class: 'ck run' }), h('b', { style: { 'font-weight': '600' } }, run));
      return h('li', { class: 'todo' }, h('span', { class: 'ck todo' }), run);
    };
    return h(
      'section',
      { class: 'panel', style: { flex: '1' } },
      h(
        'div',
        { class: 'bigchoice' },
        h('span', { class: 'bc-ico acc' }, I('wifi-high', 'bold')),
        h('h2', null, `Création de ${n.ssid}…`),
        h('p', null, 'Ça prend en général moins de 10 secondes.'),
        h(
          'ul',
          { class: 'checklist', 'aria-live': 'polite' },
          item(1, 'Vérification de la carte Wi-Fi de ce PC', 'La carte Wi-Fi de ce PC peut créer un réseau'),
          item(2, `Démarrage du Wi-Fi ${n.ssid}`, `Wi-Fi ${n.ssid} démarré`),
          item(3, 'Ouverture de la page pour les téléphones', 'Page pour les téléphones ouverte'),
        ),
        btn('Annuler', { cls: 'ghost', onclick: () => void api.netStop() }),
      ),
    );
  }

  // A32 : échec de création
  if (n.stage === 'failed' && n.error) {
    const copy = btn('Copier le détail', { cls: 'ghost', icon: 'copy' });
    copy.addEventListener('click', () => {
      void api.copyText(n.error!.detail);
      copyAnim(copy);
    });
    return h(
      'section',
      { class: 'panel', style: { flex: '1' } },
      h(
        'div',
        { class: 'bigchoice', style: { 'padding-bottom': '18px' } },
        h('span', { class: 'bc-ico bad' }, I('warning', 'bold')),
        h('h2', null, 'Le réseau FlowDrop n’a pas pu être créé'),
        h('p', null, n.error.message),
        h(
          'ul',
          { class: 'tips', style: { 'margin-top': '12px' } },
          tipNum(1, 'Vérifie que le Wi-Fi du PC est activé', 'Et que le mode Avion est coupé.'),
          tipNum(2, 'Réessaie', 'Ça marche souvent au deuxième essai.'),
          tipNum(3, 'Toujours rien ? Passe par un autre réseau', 'Un Wi-Fi existant, ou le partage de connexion d’un téléphone.'),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '8px', 'margin-top': '16px' } },
          btn('Réessayer', { cls: 'primary', icon: 'arrow-clockwise', weight: 'bold', onclick: () => createNetwork() }),
          copy,
          online ? btn('Fermer', { cls: 'ghost', onclick: () => void api.netStop() }) : null,
        ),
        h('div', { class: 'errdetail' }, `Détail : ${n.error.detail}`),
      ),
    );
  }

  if (online || n.stage === 'active') return null;

  // A31 : ce PC ne peut pas créer de réseau
  if (!n.supported) {
    const why =
      n.unsupportedReason === 'no-wifi'
        ? 'Ce PC n’a pas de carte Wi-Fi.'
        : n.unsupportedReason === 'platform'
          ? 'FlowDrop ne sait pas créer de réseau sur ce système, par exemple sur Mac.'
          : 'Sa carte Wi-Fi ne le permet pas. C’est fréquent sur les PC anciens et sur Mac.';
    return h(
      'section',
      { class: 'panel', style: { flex: '1' } },
      h(
        'div',
        { class: 'bigchoice', style: { 'padding-bottom': '18px' } },
        h('span', { class: 'bc-ico' }, I('wifi-slash', 'bold')),
        h('h2', null, 'Ce PC n’est connecté à aucun réseau'),
        btn('Créer un réseau FlowDrop', { cls: 'primary xl', icon: 'wifi-high', weight: 'bold', disabled: true }),
        h('div', { class: 'why' }, I('info'), h('span', null, h('b', null, 'Ce PC ne peut pas créer de réseau.'), ` ${why}`)),
        h('div', { class: 'lbl', style: { margin: '14px 0 0' } }, 'À la place'),
        h(
          'ul',
          { class: 'tips', style: { 'margin-top': '4px' } },
          tipNum(1, 'Mettez-vous tous sur le même Wi-Fi', 'Celui de la salle ou de la maison.'),
          tipNum(2, 'Activez le partage de connexion d’un téléphone', 'Même sans forfait data. Tout le monde s’y connecte, ce PC compris.'),
          tipNum(3, 'Un camarade crée le réseau FlowDrop sur son PC', 'Ce PC le rejoint ensuite comme un Wi-Fi normal.'),
        ),
      ),
    );
  }

  // A26 : aucun réseau
  return h(
    'section',
    { class: 'panel', style: { flex: '1' } },
    h(
      'div',
      { class: 'bigchoice' },
      h('span', { class: 'bc-ico' }, I('wifi-slash', 'bold')),
      h('h2', null, 'Ce PC n’est connecté à aucun réseau'),
      h('p', null, 'Il peut créer son propre Wi-Fi. Les autres le rejoignent comme un Wi-Fi normal : téléphones et PC, sans Internet et sans données mobiles.'),
      btn('Créer un réseau FlowDrop', { cls: 'primary xl', icon: 'wifi-high', weight: 'bold', onclick: () => createNetwork() }),
      h('span', { class: 'small' }, 'Nom et mot de passe tirés au hasard. Le réseau disparaît quand tu fermes FlowDrop.'),
      canOpenWifiSettings()
        ? h(
            'div',
            { style: { display: 'contents' } },
            h('div', { class: 'or' }, 'ou'),
            h('button', { class: 'link', type: 'button', onclick: () => void api.netWifiSettings() }, I('gear-six'), 'Me connecter à un Wi-Fi existant'),
            h('span', { class: 'small', style: { 'margin-top': '-4px' } }, `Ouvre les paramètres Wi-Fi de ${osWifi()}. FlowDrop le détecte tout seul ensuite.`),
          )
        : null,
    ),
  );
}

// ───────────────────────── QR codes ─────────────────────────

/** QR code avec un logo au centre (a25, a28) : 174 px de côté. */
export function qrWrap(qr: PhoneQr, logo: Node, label: string): HTMLElement {
  const px = 174; // 174 px de côté, comme les maquettes
  const svg = svgEl('svg', { width: px, height: px, viewBox: `0 0 ${qr.size} ${qr.size}`, role: 'img', 'aria-label': label, shapeRendering: 'crispEdges' });
  svg.append(svgEl('path', { d: qr.path, fill: '#16191c' }));
  return h('span', { class: 'qrwrap' }, h('span', { class: 'qrbox' }, svg), h('span', { class: 'qr-logo' }, h('span', null, logo)));
}

const MARK_PATHS: Record<string, string>[] = [
  // Logo « Aller-retour » : deux gouttes tête-bêche (un fichier part, un autre revient).
  { d: 'M15 4.6Q10.85 6.49 6.4 7.53A3.1 3.1 0 1 1 6.4 1.67Q10.85 2.71 15 4.6Z', fill: 'currentColor' },
  { d: 'M1 11.4Q5.15 9.51 9.6 8.47A3.1 3.1 0 1 1 9.6 14.33Q5.15 13.29 1 11.4Z', fill: 'currentColor', 'fill-opacity': '0.55' },
];
export function markSvg(): SVGElement {
  const s = svgEl('svg', { class: 'mark', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  for (const p of MARK_PATHS) s.append(svgEl('path', p));
  return s;
}

export const hostPort = (url: string): string => url.replace(/^https?:\/\//, '');

/** Étape 1 quand le PC est sur un Wi-Fi existant (a25) : pas de QR, FlowDrop ne connaît pas le mot de passe. */
function stepWifiExisting(): HTMLElement {
  const name = S.state.status.networkName;
  return h(
    'section',
    { class: 'panel' },
    h('div', { class: 'step-h' }, h('span', { class: 'stepn' }, '1'), h('div', null, h('b', null, 'Rejoindre le Wi-Fi'), h('span', null, 'Sur l’iPhone : Réglages › Wi-Fi'))),
    h('div', { style: { padding: '18px 18px 8px' } }, h('div', { class: 'lbl' }, 'Le même Wi-Fi que ce PC'), h('div', { class: 'wifi-name' }, name ?? 'Le même réseau que ce PC'), h('p', { class: 'small', style: { margin: '0', 'font-size': '13px' } }, 'Le mot de passe est celui du Wi-Fi : FlowDrop ne le connaît pas.')),
    h('div', { class: 'step-note', style: { 'margin-top': '8px' } }, I('cell-signal-slash'), h('span', null, 'Pas besoin de données mobiles : les fichiers passent directement par le Wi-Fi.')),
  );
}

/** Étape 1 quand le réseau FlowDrop est actif (a28) : QR code Wi-Fi, nom et mot de passe en clair. */
function stepWifiFlow(): HTMLElement {
  const n = S.state.network;
  return h(
    'section',
    { class: 'panel' },
    h('div', { class: 'step-h' }, h('span', { class: 'stepn' }, '1'), h('div', null, h('b', null, `Rejoindre le Wi-Fi ${n.ssid}`), h('span', null, 'Scanne avec l’appareil photo'))),
    h(
      'div',
      { class: 'step-b' },
      n.wifiQr ? qrWrap(n.wifiQr, I('wifi-high', 'bold'), `QR code Wi-Fi ${n.ssid}`) : h('span'),
      h('div', { class: 'cred' }, h('div', null, h('div', { class: 'lbl' }, 'Nom du Wi-Fi'), h('div', { class: 'v' }, n.ssid)), h('div', null, h('div', { class: 'lbl' }, 'Mot de passe'), h('div', { class: 'v' }, n.password)), h('span', { class: 'small' }, 'Si le QR ne marche pas, tape-les dans Réglages › Wi-Fi.')),
    ),
    h('div', { class: 'step-note' }, I('globe-simple'), h('span', null, h('b', null, 'Pas d’Internet sur ce Wi-Fi.'), ' C’est normal : il ne sert qu’à FlowDrop. Le téléphone le retrouve en changeant de Wi-Fi.')),
  );
}

/** Étape 2 : QR code de la page, adresse et code. */
function stepPage(a: PhoneAddress | null, flow: boolean, picker: HTMLElement | null): HTMLElement {
  const p = S.state.phones;
  return h(
    'section',
    { class: 'panel' },
    h('div', { class: 'step-h' }, h('span', { class: 'stepn' }, '2'), h('div', null, h('b', null, 'Ouvrir la page FlowDrop'), h('span', null, flow ? 'Une fois sur le Wi-Fi, scanne ce code' : 'Avec l’appareil photo de l’iPhone'))),
    h(
      'div',
      { class: 'step-b' },
      a ? qrWrap(a.qr, markSvg(), `QR code vers ${a.url}`) : h('span'),
      h(
        'div',
        { class: 'cred' },
        picker,
        h('div', null, h('div', { class: 'lbl' }, 'Ou tape dans Safari'), h('div', { class: 'v', style: { 'font-size': '13px', 'white-space': 'nowrap' } }, a ? hostPort(a.url) : '—')),
        h('div', null, h('div', { class: 'lbl' }, 'Puis le code'), h('div', { class: 'v big' }, p.pin)),
        flow ? null : btn('Nouveau code', { cls: 'ghost sm', icon: 'arrows-clockwise', onclick: () => void api.phonesNewPin() }),
      ),
    ),
    flow ? h('div', { class: 'step-note' }, I('desktop'), h('span', null, h('b', null, 'Un autre PC ?'), ` Il rejoint ${S.state.network.ssid} dans ses paramètres Wi-Fi et ouvre FlowDrop. Vous vous verrez dans Envoyer et Recevoir.`)) : null,
  );
}

export function stepsView(a: PhoneAddress | null, picker: HTMLElement | null): HTMLElement {
  const flow = netKind() === 'flow';
  return h('div', { class: 'steps' }, flow ? stepWifiFlow() : stepWifiExisting(), stepPage(a, flow, picker));
}

// ───────────────────────── bandeau « réseau actif » (a28, a29) ─────────────────────────

export function deviceCount(): string {
  const d = S.state.network.devices;
  const total = d.phones + d.pcs;
  if (total === 0) return 'Aucun appareil dessus pour l’instant';
  const parts: string[] = [];
  if (d.phones) parts.push(`${d.phones} iPhone`);
  if (d.pcs) parts.push(`${d.pcs} PC`);
  return `${plural(total, 'appareil', 'appareils')} dessus (${parts.join(', ')})`;
}

export function askStop(): void {
  ui.netPop = false;
  ui.confirmStop = true;
  rerender();
  hooks.overlays();
}

export function bannerFlow(): HTMLElement {
  const n = S.state.network;
  return h(
    'div',
    { class: 'banner acc' },
    h('span', { class: 'bi' }, I('wifi-high', 'bold')),
    h('div', { class: 'bt' }, h('b', null, `Réseau ${n.ssid} actif, créé par ce PC`), h('span', null, `${deviceCount()} · ${n.maxDevices} au maximum environ · sans Internet · disparaît quand tu fermes FlowDrop`)),
    btn('Arrêter le réseau', { cls: 'sm danger', icon: 'stop-circle', onclick: () => askStop() }),
  );
}

export function netline(): HTMLElement {
  const d = S.state.network.devices;
  const total = d.phones + d.pcs;
  return h('div', { class: 'netline' }, h('span', { class: 'scan' }, total === 0 ? 'En attente du premier appareil' : plural(total, 'appareil connecté', 'appareils connectés')), h('span', { class: 'grow' }), h('span', null, 'Le nom et le mot de passe changent à chaque création.'));
}
