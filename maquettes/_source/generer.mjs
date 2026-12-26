// Génère les maquettes HTML statiques de FlowDrop.
// Usage : node maquettes/_source/generer.mjs   (depuis la racine du projet)
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSS_V = Date.now().toString(36);
const ICONS = '<script src="https://unpkg.com/@phosphor-icons/web@2.1.1"></script>';

// ---------- petites briques ----------
const I = (n, w = '') => `<i class="ph${w ? '-' + w : ''} ph-${n}" aria-hidden="true"></i>`;
const MARK = `<svg class="mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2c2.7 3.1 4.6 5.7 4.6 8.3a4.6 4.6 0 0 1-9.2 0C3.4 6.9 5.3 4.3 8 1.2z" fill="currentColor"/><path d="M5.9 9.6a2.1 2.1 0 0 0 2.1 2.1" stroke="var(--bg)" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>`;

const ext = (n) => (n.endsWith('/') ? 'dir' : n.split('.').pop().toLowerCase());
const ICON_BY_EXT = { pdf: 'file-pdf', jpg: 'file-image', jpeg: 'file-image', png: 'file-image', heic: 'file-image', mp4: 'file-video', mov: 'file-video', docx: 'file-doc', m4a: 'file-audio', pptx: 'file-ppt', zip: 'file-zip', dir: 'folder-simple' };
const ficon = (n) => `<span class="ficon${ext(n) === 'dir' ? ' folder' : ''}">${I(ICON_BY_EXT[ext(n)] || 'file')}</span>`;
const label = (n) => (n.endsWith('/') ? n.slice(0, -1) : n);

function ringSvg(pct, size = 64, r = 30, cls = '') {
  const c = 2 * Math.PI * r;
  const v = pct == null ? '' : `<circle class="val" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-dasharray="${(c * pct) / 100} ${c}"/>`;
  return `<svg class="ring ${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle class="trk" cx="${size / 2}" cy="${size / 2}" r="${r}"/>${v}</svg>`;
}

function avatar(ini, { size = '', dev = null, ring = null, spin = false } = {}) {
  const devHtml = dev ? `<span class="dev ${dev.cls || ''}">${I(dev.icon, dev.w || '')}</span>` : '';
  const r = ring != null ? ringSvg(ring, 64, 30, spin ? 'spin' : '') : '';
  return `<span class="av ${size}">${r}<span class="disc">${ini}</span>${devHtml}</span>`;
}

const DEV = { laptop: { icon: 'laptop' }, desktop: { icon: 'desktop' }, share: { icon: 'broadcast', cls: 'share', w: 'bold' }, ok: { icon: 'check', cls: 'okk', w: 'bold' }, bad: { icon: 'x', cls: 'bad', w: 'bold' }, phone: { icon: 'device-mobile' } };

function person(p) {
  return `<div class="person ${p.cls || ''}" role="button" aria-label="${p.name}">
    ${avatar(p.ini, { dev: DEV[p.dev || 'laptop'], ring: p.ring, spin: p.spin })}
    <div class="pname">${p.name}</div>
    <div class="psub ${p.subCls || ''}">${p.sub}</div>
    ${p.extra || ''}
  </div>`;
}

// ---------- données réalistes ----------
const PEOPLE = {
  marie: { ini: 'MK', name: 'Marie K.', sub: 'Partage 4 fichiers', subCls: 'acc', dev: 'share' },
  jb: { ini: 'JB', name: 'Jean-Baptiste', sub: 'PC portable' },
  sarah: { ini: 'SB', name: 'Sarah B.', sub: 'PC portable' },
  diallo: { ini: 'MD', name: 'M. Diallo', sub: 'Partage 6 fichiers', subCls: 'acc', dev: 'share' },
  lucas: { ini: 'LF', name: 'Lucas F.', sub: 'PC portable' },
  ines: { ini: 'IH', name: 'Inès H.', sub: 'PC fixe', dev: 'desktop' },
  chloe: { ini: 'CM', name: 'Chloé M.', sub: 'PC portable' },
};
const P = (k, o = {}) => ({ ...PEOPLE[k], ...o });

const SEL = [
  ['cours_ch4_reseaux.pdf', '1,9 Mo', 'PDF'],
  ['photo_tableau_12-11.jpg', '2,1 Mo', 'Image'],
  ['expose_climat_groupe3.mp4', '120,4 Mo', 'Vidéo · 4 min 12'],
  ['TP_reseaux/', '8,3 Mo', 'Dossier · 5 fichiers'],
];
const SEL_TOTAL = '132,7 Mo';
const MARIE_FILES = [
  ['schema_OSI.png', '840 Ko', 'Image', true],
  ['corrige_DS2_maths.pdf', '3,2 Mo', 'PDF', true],
  ['expose_climat_groupe3.mp4', '120,4 Mo', 'Vidéo', false],
  ['Fiches_revision/', '6,7 Mo', 'Dossier · 12 fichiers', false],
];
const JB_FILES = [
  ['rapport_TPE.docx', '1,4 Mo'],
  ['enregistrement_oral.m4a', '18,6 Mo'],
  ['video_experience.mp4', '104,0 Mo'],
];
const ADDR = 'http://192.168.43.27:53318';
const PIN = '4827';

const fileRow = ([n, s, m], { x = true } = {}) => `<li class="file">${ficon(n)}<div class="fname"><div class="n">${label(n)}</div><div class="m">${m || ''}</div></div><div class="fsize">${s}</div>${x ? `<span class="x" title="Retirer">${I('x')}</span>` : ''}</li>`;

// ---------- fenêtre PC ----------
function sidebar({ nav = 'send', net = 'ok', phones = null, name = 'Dieu', netbox = null }) {
  const item = (k, icon, txt, extra = '') => `<div class="navi ${nav === k ? 'on' : ''}">${I(icon, nav === k ? 'fill' : '')}<span>${txt}</span>${extra}</div>`;
  const netHtml = netbox
    ? (['off', 'wait'].includes(netbox.kind) ? `<div class="net off">${I('eye-slash', 'bold')}Invisible</div>` : `<div class="net ok">${I('eye', 'bold')}Visible</div>`)
    : net === 'ok'
    ? `<div class="net ok">${I('wifi-high', 'bold')}Classe-2B</div>`
    : `<div class="net off">${I('wifi-slash', 'bold')}Hors réseau</div>`;
  return `<aside class="sidebar">
    ${item('send', 'paper-plane-tilt', 'Envoyer')}
    ${item('recv', 'tray-arrow-down', 'Recevoir', '<span class="cnt muted" title="Personnes qui partagent">2</span>')}
    ${item('phones', 'device-mobile', 'Téléphones', phones ? `<span class="cnt">${phones}</span>` : '')}
    <div class="side-grow"></div>
    ${netbox ? netBox(netbox) : ''}
    <div class="me">${avatar('D', { size: 'sm' })}<div class="who"><div class="nm">${name}</div>${netHtml}</div><span class="btn ghost icon sm" title="Modifier mon nom">${I('pencil-simple')}</span></div>
  </aside>`;
}

// Encart réseau en bas de la barre latérale (écrans a24+)
function netBox({ kind = 'wifi', name = 'DIEU MERCI WIFI', count = 0, open = false }) {
  const m = {
    wifi: { ic: I('wifi-high', 'bold'), l: 'Wi-Fi de ce PC', n: name },
    flow: { ic: I('wifi-high', 'bold'), l: 'Créé par ce PC', n: name },
    wait: { ic: I('circle-notch', 'bold'), l: 'Création du réseau…', n: name },
    off: { ic: I('wifi-slash', 'bold'), l: 'Aucun réseau', n: name, act: true },
  }[kind];
  return `<div class="netbox ${kind}${open ? ' on' : ''}" role="button" aria-label="Réseau : ${m.n}"><span class="nb-ico">${m.ic}</span><div style="min-width:0"><div class="nb-l">${m.l}</div><div class="nb-n${m.act ? ' act' : ''}">${m.n}</div></div><span class="chev">${I('caret-up-down')}</span></div>`;
}

function win(theme, o) {
  return `<div class="win ${theme}">
  <div class="titlebar">${MARK}<span>FlowDrop</span><span class="grow"></span><span class="wc">${I('minus')}</span><span class="wc">${I('square')}</span><span class="wc close">${I('x')}</span></div>
  <div class="mainz">${sidebar(o)}<main class="content">${o.content}</main></div>
  ${o.overlay || ''}
</div>`;
}

// ---------- vue Envoyer ----------
function selPanel(state) {
  if (state === 'empty' || state === 'drag') {
    const active = state === 'drag';
    return `<section class="panel">
      <div class="panel-h"><h2>Ta sélection</h2><span class="grow"></span></div>
      <div class="panel-b"><div class="drop ${active ? 'active' : ''}">
        <span class="ico">${I(active ? 'arrow-down' : 'files', active ? 'bold' : '')}</span>
        <div class="big">${active ? 'Lâche pour ajouter 2 fichiers' : 'Glisse tes fichiers ici'}</div>
        <div class="sm">${active ? 'Ils rejoindront ta sélection.' : 'Photos, vidéos, documents, dossiers. Même très lourds.'}</div>
        ${active ? '' : `<div class="acts"><span class="btn primary">${I('plus', 'bold')}Choisir des fichiers</span><span class="btn">${I('folder-simple')}Un dossier</span></div>`}
      </div></div>
    </section>`;
  }
  return `<section class="panel">
    <div class="panel-h"><h2>Ta sélection</h2><span class="grow"></span><span class="btn ghost sm">${I('plus')}Ajouter</span><span class="btn ghost sm">Tout retirer</span></div>
    <div class="panel-b"><ul class="files">${SEL.map((f) => fileRow(f)).join('')}</ul></div>
    <div class="panel-f">
      <div class="row total">${SEL.length} éléments · <b>${SEL_TOTAL}</b></div>
      <span class="btn">${I('broadcast')}Partager avec tout le monde</span>
    </div>
  </section>`;
}

function peopleBlock({ hint, list, scanning = true, title = 'Autour de toi' }) {
  return `<section style="min-width:0">
    <div class="people-h"><h2>${title}</h2><span class="hint">${hint}</span><span class="grow"></span>${scanning ? '<span class="scan">Recherche active</span>' : ''}</div>
    <div class="people">${list.map(person).join('')}</div>
  </section>`;
}

const HEAD_SEND = `<div class="chead"><div><h1>Envoyer</h1><p>Choisis des fichiers, puis clique sur une personne. Elle devra accepter.</p></div></div>`;

const listNoSel = () => [P('marie'), P('jb', { cls: 'dim' }), P('sarah', { cls: 'dim' }), P('diallo'), P('lucas', { cls: 'dim' }), P('ines', { cls: 'dim' }), P('chloe', { cls: 'dim' })];
const listSel = () => [P('marie'), P('jb', { cls: 'hov' }), P('sarah'), P('diallo'), P('lucas'), P('ines'), P('chloe')];

function sendView({ sel = 'empty', people, hint, banner = '', extraRight = '' }) {
  const h = hint || (sel === 'filled' ? 'Clique sur une personne pour envoyer.' : 'Choisis d’abord des fichiers.');
  return `${HEAD_SEND}${banner}<div class="cbody cols">${selPanel(sel)}<div style="display:flex;flex-direction:column;gap:16px;min-width:0">${peopleBlock({ hint: h, list: people || (sel === 'filled' ? listSel() : listNoSel()) })}${extraRight}</div></div>`;
}

// ---------- QR code factice mais crédible ----------
function qr(n = 29, mod = 7, seed = 4827, aria = `QR code vers ${ADDR}`) {
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const cells = [];
  const inFinder = (x, y) => [[0, 0], [n - 7, 0], [0, n - 7]].some(([fx, fy]) => x >= fx - 1 && x <= fx + 7 && y >= fy - 1 && y <= fy + 7);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!inFinder(x, y) && rnd() > 0.52) cells.push(`<rect x="${x * mod}" y="${y * mod}" width="${mod}" height="${mod}"/>`);
  const finder = (fx, fy) => `<rect x="${fx * mod}" y="${fy * mod}" width="${7 * mod}" height="${7 * mod}"/><rect x="${(fx + 1) * mod}" y="${(fy + 1) * mod}" width="${5 * mod}" height="${5 * mod}" fill="#fff"/><rect x="${(fx + 2) * mod}" y="${(fy + 2) * mod}" width="${3 * mod}" height="${3 * mod}"/>`;
  const s = n * mod;
  return `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" fill="#16191c" role="img" aria-label="${aria}">${cells.join('')}${finder(0, 0)}${finder(n - 7, 0)}${finder(0, n - 7)}</svg>`;
}

// ---------- vue Téléphones ----------
const PHONES = [
  { ini: 'Y', name: 'Yanis', sub: 'Depuis 12 min' },
  { ini: 'C', name: 'Chloé', sub: 'Depuis 9 min' },
  { ini: 'I', name: 'Inès', sub: 'Safari en arrière-plan', idle: true },
];
const phoneRows = (withAct = true) => `<ul class="rows">${PHONES.map((p) => `<li class="rowi">${avatar(p.ini, { size: 'sm', dev: DEV.phone })}<div class="t"><b>${p.name}</b><span>${p.sub}</span></div><div class="r">${p.idle ? '<span class="chip">Inactif</span>' : '<span class="chip acc">En ligne</span>'}${withAct ? `<span class="btn ghost sm">Déconnecter</span>` : ''}</div></li>`).join('')}</ul>`;

function phonesHead(compact) {
  const right = compact
    ? `<span class="chip mono" style="height:30px;font-size:12.5px">${ADDR}</span><span class="chip mono" style="height:30px;font-size:12.5px">Code ${PIN}</span><span class="btn sm">${I('qr-code')}QR code</span>`
    : '';
  return `<div class="chead"><div><h1>Téléphones</h1>${compact ? '' : '<p>Les iPhone ouvrent une page dans Safari, sans rien installer.</p>'}</div><span class="grow"></span>${right}<span class="kv" style="font-size:13px;font-weight:500;margin-left:6px;white-space:nowrap">Mode Téléphone <span class="toggle on"></span></span></div>`;
}

function phonesHome() {
  return `${phonesHead(false)}<div class="cbody" style="grid-template-columns:auto 1fr">
    <section class="panel" style="align-items:center;justify-content:center;padding:22px 24px;gap:14px">
      <div class="qrbox">${qr()}</div>
      <div style="text-align:center;max-width:240px"><b>Scanne avec l’appareil photo de l’iPhone</b><div class="small" style="margin-top:2px">Safari s’ouvre sur la page FlowDrop de ce PC.</div></div>
    </section>
    <section class="panel">
      <div class="panel-h"><h2>Sans QR code</h2></div>
      <div style="padding:16px;display:flex;flex-direction:column;gap:18px">
        <div><div class="lbl">Adresse à taper dans Safari</div><div class="kv"><span class="addr">${ADDR}</span><span class="btn sm">${I('copy')}Copier</span></div></div>
        <div><div class="lbl">Code à saisir sur le téléphone</div><div class="kv"><span class="pin">${PIN}</span><span class="btn ghost sm">${I('arrows-clockwise')}Nouveau code</span></div></div>
        <div class="tips" style="margin:0"><li>${I('wifi-high')}<span>Le téléphone doit être sur le même Wi-Fi que ce PC<small>Ici : Classe-2B. Pas besoin de données mobiles.</small></span></li><li>${I('shield-check')}<span>Tu acceptes chaque téléphone<small>Une demande s’affiche ici quand quelqu’un scanne le code.</small></span></li></div>
      </div>
      <div class="panel-h" style="border-top:1px solid var(--line);border-bottom:0;margin-top:auto"><h2>Téléphones connectés</h2><span class="sub">Aucun pour l’instant</span></div>
    </section>
  </div>`;
}

function phonesConnected(right) {
  return `${phonesHead(true)}<div class="cbody" style="grid-template-columns:300px 1fr">
    <section class="panel"><div class="panel-h"><h2>Connectés</h2><span class="sub">3 iPhone</span></div><div class="panel-b">${phoneRows(false)}</div>
      <div class="panel-f"><span class="small">Clique sur un téléphone pour le déconnecter. Tout s’efface quand tu fermes FlowDrop.</span></div></section>
    ${right}
  </div>`;
}

const segPhones = (on) => `<span class="seg"><span class="${on === 'pc' ? 'on' : ''}">${I('desktop')}Proposé par ce PC</span><span class="${on === 'tel' ? 'on' : ''}">${I('device-mobile')}Envoyé par les téléphones <span class="n">3</span></span></span>`;

// ---------- vue iPhone ----------
function phone(theme, { content, host = '192.168.43.27', overlay = '', bare = false }) {
  if (bare) return `<div class="phone cam ${theme}"><div class="island" style="z-index:3"></div>${content}<div class="sbar"><span>9:41</span><span class="ic">${I('cell-signal-full', 'fill')}${I('wifi-high', 'bold')}${I('battery-high', 'fill')}</span></div>${overlay}</div>`;
  return `<div class="phone ${theme}">
    <div class="island"></div>
    <div class="sbar"><span>9:41</span><span class="ic">${I('cell-signal-full', 'fill')}${I('wifi-high', 'bold')}${I('battery-high', 'fill')}</span></div>
    <div class="page">${content}</div>
    <div class="safari"><div class="pill"><span class="aa">AA</span><span class="host">${host}<small>Non sécurisé</small></span>${I('arrow-clockwise')}</div>
    <div class="tools">${I('caret-left')}<span class="off">${I('caret-right')}</span>${I('export')}${I('book-open')}${I('copy')}</div></div>
    ${overlay}
  </div>`;
}
const wtop = (state = 'on') => `<div class="wtop">${MARK}<b>FlowDrop</b><span class="grow"></span>${state ? `<span class="pcchip ${state === 'off' ? 'off' : ''}"><span class="live"></span>PC de Dieu</span>` : ''}</div>`;
const wrow = (n, size, right, meta, cls = '') => `<li class="wrow ${cls}">${ficon(n)}<div style="min-width:0"><div class="n">${label(n)}</div><div class="m ${meta.cls || ''}">${meta.t}</div>${meta.bar != null ? `<div class="bar"><span style="width:${meta.bar}%"></span></div>` : ''}</div>${right}</li>`;
const ringS = (pct, inner = I('x', 'bold')) => { const c = 2 * Math.PI * 19; return `<span class="ring-s"><svg width="44" height="44"><circle class="trk" cx="22" cy="22" r="19"/><circle class="val" cx="22" cy="22" r="19" stroke-dasharray="${(c * pct) / 100} ${c}"/></svg>${inner}</span>`; };
const DL = `<span class="dl" title="Télécharger">${I('arrow-down', 'bold')}</span>`;
const DONE = `<span class="dl done" title="Téléchargé">${I('check-circle', 'fill')}</span>`;

const phoneHome = (dim = false) => `${wtop()}
  <h1 class="ph-h1">Salut Yanis</h1><p class="ph-lead">Tu es connecté au PC de Dieu.</p>
  <div class="stack">
    <div class="card action hero"><span class="ai">${I('paper-plane-tilt', 'fill')}</span><div><b>Envoyer au PC</b><span>Photos, vidéos, documents</span></div><span class="chev">${I('caret-right', 'bold')}</span></div>
    <div class="card action"><span class="ai">${I('desktop')}</span><div><b>Fichiers du PC</b><span>3 fichiers proposés par Dieu</span></div><span class="badge">3</span></div>
    <div class="card action"><span class="ai">${I('device-mobile')}</span><div><b>Fichiers des autres téléphones</b><span>De Chloé et Inès</span></div><span class="badge">3</span></div>
  </div>
  <div class="push note warn">${I('info')}<span>Garde cette page ouverte pendant les transferts.</span></div>`;

const pcFiles = ({ newRow = false } = {}) => `${wtop()}
  <span class="backl">${I('caret-left', 'bold')}Accueil</span>
  <h1 class="ph-h1">Fichiers du PC</h1><p class="ph-lead" style="margin-bottom:12px">Proposés par Dieu. Touche la flèche pour télécharger.</p>
  <ul class="card wlist">
    ${newRow ? wrow('TP_reseaux_sujet.pdf', '', DL, { t: 'Nouveau · 640 Ko', cls: 'acc' }, 'new') : ''}
    ${wrow('corrige_DS2_maths.pdf', '', DONE, { t: '3,2 Mo · téléchargé', cls: 'acc' })}
    ${wrow('schema_OSI.png', '', ringS(70), { t: '590 Ko sur 840 Ko' })}
    ${wrow('cours_ch4_reseaux.pdf', '', DL, { t: '1,9 Mo' })}
    ${newRow ? '' : wrow('expose_climat_groupe3.mp4', '', DL, { t: '120,4 Mo · vidéo' })}
  </ul>
  <span class="link" style="margin:16px 4px 0;font-size:15px">${I('images')}Enregistrer une photo ou une vidéo dans Photos</span>
  <p class="small push" style="margin:0 4px">Les fichiers téléchargés vont dans l’app Fichiers, dossier Téléchargements.</p>`;

// ---------- liste des écrans ----------
const SCREENS = [];
// Écrans retirés après validation : a03 remplacé par a26, a17 remplacé par a25.
const RETIRES = new Set(['a03', 'a17']);
const add = (s) => { if (!RETIRES.has(s.id)) SCREENS.push(s); };

// ===== PARTIE A : PC =====
add({ id: 'a01', kind: 'pc', group: 'Démarrage et réseau', title: 'Accueil Envoyer, rien de sélectionné', desc: 'Écran d’arrivée. Navigation latérale Envoyer / Recevoir / Téléphones, identité et réseau en bas à gauche. Sans sélection, seules les personnes qui partagent restent cliquables (badge).',
  render: (t) => win(t, { content: sendView({ sel: 'empty' }) }) });
add({ id: 'a02', kind: 'pc', group: 'Démarrage et réseau', title: 'Personne autour', desc: 'Aucune machine trouvée. Trois conseils concrets à la place des pastilles. Le petit radar pulse doucement pour montrer que la recherche continue (immobile si « réduire les animations »).',
  render: (t) => win(t, { content: `${HEAD_SEND}<div class="cbody cols">${selPanel('empty')}<section><div class="people-h"><h2>Autour de toi</h2><span class="grow"></span><span class="scan">Recherche active</span></div>
    <div class="empty"><div class="radar"><span class="pulse"></span><span></span><span></span></div><div class="big">Personne autour de toi pour l’instant</div><p>Dès que quelqu’un ouvre FlowDrop sur le même réseau, il apparaît ici.</p>
    <ul class="tips"><li>${I('wifi-high')}<span>Mettez-vous sur le même Wi-Fi<small>Celui de la salle, par exemple Classe-2B.</small></span></li><li>${I('cell-signal-high')}<span>Ou créez un point d’accès sur un téléphone<small>Pas besoin de données mobiles : le partage reste local.</small></span></li><li>${I('app-window')}<span>Les autres doivent ouvrir FlowDrop<small>L’appli doit rester ouverte pour être visible.</small></span></li></ul></div></section></div>` }) });
add({ id: 'a03', kind: 'pc', group: 'Démarrage et réseau', title: 'Bandeau « pas de réseau »', desc: 'Plus aucun réseau. Bandeau d’erreur sobre en haut du contenu, état « Hors réseau » dans la barre latérale. La sélection reste possible.',
  render: (t) => win(t, { net: 'off', content: `${HEAD_SEND}<div class="banner err"><span class="bi">${I('wifi-slash', 'bold')}</span><div class="bt"><b>Pas de réseau</b><span>Connecte-toi à un Wi-Fi ou au point d’accès d’un camarade. Pas besoin d’Internet.</span></div><span class="btn sm">Réessayer</span></div>
    <div class="cbody cols">${selPanel('filled')}<section><div class="people-h"><h2>Autour de toi</h2></div><div class="empty"><div class="big" style="color:var(--text-2)">Personne n’est visible hors réseau</div><p>Ta sélection est gardée. Les personnes réapparaîtront dès que tu seras connecté.</p></div></section></div>` }) });

add({ id: 'a04', kind: 'pc', group: 'Préparer et envoyer', title: 'Glisser-déposer actif', desc: 'Des fichiers survolent la fenêtre. Toute la zone de sélection devient cible, avec le nombre de fichiers annoncé. Le dépôt marche aussi n’importe où dans la fenêtre.',
  render: (t) => win(t, { content: sendView({ sel: 'drag' }), overlay: `<div class="drag-ghost" style="left:330px;top:300px">${ficon('photo.jpg')}IMG_2031.jpg<span class="plus">2</span></div><span class="cursor" style="left:322px;top:330px">${I('cursor', 'fill')}</span>` }) });
add({ id: 'a05', kind: 'pc', group: 'Préparer et envoyer', title: 'Sélection remplie', desc: 'Fichiers et dossier sélectionnés, taille totale, retrait un par un. Toutes les pastilles deviennent actives ; survol sur Jean-Baptiste. Deuxième action : partager avec tout le monde.',
  render: (t) => win(t, { content: sendView({ sel: 'filled' }) }) });
add({ id: 'a06', kind: 'pc', group: 'Préparer et envoyer', title: 'Envois en cours : tous les états', desc: 'On peut envoyer à plusieurs personnes. L’anneau autour de l’avatar porte la progression. Marie : attente. Jean-Baptiste : 45 %. Sarah : envoyé. Lucas : refusé. Inès : annulé, avec « Renvoyer ».',
  render: (t) => win(t, { content: sendView({ sel: 'filled', hint: '5 envois lancés', people: [
    P('marie', { ring: 22, spin: true, sub: 'En attente…', subCls: '', dev: 'laptop', extra: '<span class="btn sm cancel">Annuler</span>' }),
    P('jb', { ring: 45, sub: '45 % · 4 s', subCls: 'num', extra: '<span class="btn sm cancel">Annuler</span>' }),
    P('sarah', { ring: 100, dev: 'ok', sub: 'Envoyé', subCls: 'acc' }),
    P('lucas', { dev: 'bad', sub: 'Refusé', subCls: 'bad' }),
    P('ines', { sub: 'Annulé', extra: '<span class="btn sm cancel">Renvoyer</span>' }),
    P('diallo'), P('chloe') ] }) }) });
add({ id: 'a07', kind: 'pc', group: 'Préparer et envoyer', title: 'Menu : envoyer ou voir ses fichiers', desc: 'Clic sur Marie alors que j’ai une sélection ET qu’elle partage : un petit menu propose les deux actions.',
  render: (t) => win(t, { content: sendView({ sel: 'filled', people: [P('marie', { cls: 'sel' }), P('jb'), P('sarah'), P('diallo'), P('lucas'), P('ines'), P('chloe')] }),
    overlay: `<div class="menu" style="left:556px;top:326px"><div class="mi on">${I('paper-plane-tilt')}<div><b>Envoyer mes 4 éléments</b><span>132,7 Mo · Marie devra accepter</span></div></div><div class="mi">${I('folder-open')}<div><b>Voir ses 4 fichiers partagés</b><span>Tu choisis ce que tu prends</span></div></div></div>` }) });

const jbDialog = `<div class="scrim"><div class="dialog" role="dialog" aria-label="Demande de réception">
  <div class="dh">${avatar('JB', { size: 'md' })}<div><h3>Jean-Baptiste veut t’envoyer 3 fichiers</h3><p>124,0 Mo au total · PC portable</p></div></div>
  <ul class="files">${JB_FILES.map(([n, s]) => `<li class="file">${ficon(n)}<div class="fname"><div class="n">${n}</div></div><div class="fsize">${s}</div></li>`).join('')}</ul>
  <div class="df"><span class="count"><svg width="20" height="20"><circle class="trk" cx="10" cy="10" r="8"/><circle class="val" cx="10" cy="10" r="8" stroke-dasharray="${(50.27 * 42) / 60} 50.27"/></svg>Refus automatique dans 42 s</span><span class="grow"></span><span class="btn">Refuser</span><span class="btn primary">${I('check', 'bold')}Accepter</span></div>
</div></div>`;
add({ id: 'a08', kind: 'pc', group: 'Recevoir une demande', title: 'Demande reçue (60 s)', desc: 'Fenêtre modale + notification système. Le compte à rebours est discret : petit anneau qui se vide et texte. Sans réponse à 0 s, refus automatique. Entrée = Accepter, Échap = Refuser.',
  render: (t) => win(t, { content: sendView({ sel: 'empty' }), overlay: jbDialog }) });
const tray = (done) => done
  ? `<div class="tray"><span class="okdot">${I('check', 'bold')}</span><div class="tt"><b>3 fichiers reçus de Jean-Baptiste</b><div class="meta">124,0 Mo · dans <span class="path">Téléchargements/FlowDrop</span></div></div><div class="acts"><span class="btn ghost">Fermer</span><span class="btn primary">${I('folder-open')}Ouvrir le dossier</span></div></div>`
  : `<div class="tray">${avatar('JB', { size: 'sm' })}<div class="tt"><b>Réception de Jean-Baptiste</b><div class="meta">video_experience.mp4 · 3 sur 3 · 77 Mo sur 124 Mo · 21 Mo/s · encore 2 s</div><div class="bar"><span style="width:62%"></span></div></div><div class="acts"><span class="btn">Annuler</span></div></div>`;
add({ id: 'a09', kind: 'pc', group: 'Recevoir une demande', title: 'Réception en cours', desc: 'Plateau en bas de la fenêtre, visible quel que soit l’onglet. Fichier en cours, compteur, débit et temps restant.',
  render: (t) => win(t, { content: sendView({ sel: 'empty' }) + tray(false) }) });
add({ id: 'a10', kind: 'pc', group: 'Recevoir une demande', title: 'Réception terminée', desc: 'Le plateau confirme et donne le chemin exact. Doublons renommés « expose (1).mp4 ». Le plateau se ferme seul après 10 s sans action.',
  render: (t) => win(t, { content: sendView({ sel: 'empty' }) + tray(true) }) });

const HEAD_RECV = `<div class="chead"><div><h1>Recevoir</h1><p>Ce qu’on t’envoie arrive ici, après ton accord. Ce qu’on partage, tu choisis.</p></div></div>`;
const readyCard = `<section class="panel"><div class="ready"><span class="big-ico">${I('tray-arrow-down')}</span><div><h2>Prêt à recevoir</h2><p>Les autres te voient sous le nom <b>Dieu</b>. Les fichiers vont dans <span class="path">Téléchargements/FlowDrop</span></p></div><span class="btn">${I('folder-open')}Ouvrir le dossier</span></div></section>`;
add({ id: 'a11', kind: 'pc', group: 'Onglet Recevoir et partages', title: 'Prêt à recevoir, aucun partage', desc: 'L’onglet Recevoir rassure (je suis visible, voici où arrivent les fichiers) et liste les partages. Ici, personne ne partage.',
  render: (t) => win(t, { nav: 'recv', content: `${HEAD_RECV}<div class="cbody" style="grid-template-rows:auto 1fr">${readyCard}<section class="panel"><div class="panel-h"><h2>Partages autour de toi</h2></div><div class="empty" style="padding:28px 20px"><div class="big">Personne ne partage pour l’instant</div><p>Quand un camarade ou un prof partage des fichiers avec tout le monde, il apparaît ici et tu choisis ce que tu prends.</p></div></section></div>` }) });
const sharers = [
  ['MD', 'M. Diallo', '6 fichiers · 214,8 Mo', 'Mis à jour il y a 2 min'],
  ['MK', 'Marie K.', '4 fichiers · 131,1 Mo', 'Mis à jour il y a 5 min'],
  ['SB', 'Sarah B.', '1 fichier · 18,2 Mo', 'Mis à jour il y a 11 min'],
];
add({ id: 'a12', kind: 'pc', group: 'Onglet Recevoir et partages', title: 'Personnes qui partagent', desc: 'Liste des partages, les plus récents d’abord. Un clic ouvre les fichiers de la personne.',
  render: (t) => win(t, { nav: 'recv', content: `${HEAD_RECV}<div class="cbody" style="grid-template-rows:auto 1fr">${readyCard}<section class="panel"><div class="panel-h"><h2>Partages autour de toi</h2><span class="sub">3 personnes</span></div><ul class="rows">${sharers.map(([i, n, s, w], k) => `<li class="rowi ${k === 1 ? 'hov' : ''}">${avatar(i, { size: 'sm', dev: DEV.share })}<div class="t"><b>${n}</b><span>${s}</span></div><div class="r">${w}${I('caret-right')}</div></li>`).join('')}</ul></section></div>` }) });
const marieHead = `<div class="chead"><span class="btn icon" title="Retour">${I('arrow-left')}</span><div><h1>Fichiers partagés par Marie</h1><p>4 fichiers · 131,1 Mo · la liste se met à jour toute seule</p></div></div>`;
add({ id: 'a13', kind: 'pc', group: 'Onglet Recevoir et partages', title: 'Choisir ce que je reçois', desc: 'Cases à cocher, case « tout » à trois états, total recalculé, bouton « Recevoir (2) ». Pas de confirmation côté Marie : en partageant, elle a déjà dit oui.',
  render: (t) => win(t, { nav: 'recv', content: `${marieHead}<div class="cbody"><section class="panel">
    <div class="panel-h"><span class="cb mixed">${I('minus', 'bold')}</span><h2 style="margin-left:4px">Tout sélectionner</h2><span class="grow"></span><span class="sub">2 sur 4</span></div>
    <div class="panel-b"><ul class="files">${MARIE_FILES.map(([n, s, m, on]) => `<li class="file check"><span class="cb ${on ? 'on' : ''}">${on ? I('check', 'bold') : ''}</span>${ficon(n)}<div class="fname"><div class="n">${label(n)}</div><div class="m">${m}</div></div><div class="fsize">${s}</div></li>`).join('')}</ul></div>
    <div class="panel-f"><div class="row"><span class="total">2 fichiers · <b>4,0 Mo</b> · vers <span class="path">Téléchargements/FlowDrop</span></span><span class="grow" style="flex:1"></span><span class="btn primary lg">${I('arrow-down', 'bold')}Recevoir (2)</span></div></div>
  </section></div>` }) });
add({ id: 'a14', kind: 'pc', group: 'Onglet Recevoir et partages', title: 'Marie a arrêté de partager', desc: 'Si la personne arrête pendant que je regarde, la liste est remplacée par un message clair.',
  render: (t) => win(t, { nav: 'recv', content: `${marieHead.replace('4 fichiers · 131,1 Mo · la liste se met à jour toute seule', 'Partage terminé')}<div class="cbody"><section class="panel"><div class="empty" style="padding:40px 28px"><span class="big-ico" style="width:56px;height:56px;border-radius:50%;background:var(--surface-2);display:grid;place-items:center;font-size:26px;color:var(--text-2);margin-bottom:10px">${I('broadcast')}</span><div class="big">Marie a arrêté de partager</div><p>Ce que tu as déjà reçu reste dans <span class="path">Téléchargements/FlowDrop</span>.</p><span class="btn" style="margin-top:14px">Retour aux partages</span></div></section></div>` }) });

add({ id: 'a15', kind: 'pc', group: 'Mon partage et mon nom', title: 'Mon partage actif', desc: 'Bandeau en haut : ce que je partage, compteur de téléchargements, Modifier et Arrêter. À gauche, mes fichiers partagés (glisser-déposer pour en ajouter) ; à droite, qui a pris quoi.',
  render: (t) => win(t, { content: `${HEAD_SEND}<div class="banner acc"><span class="bi">${I('broadcast', 'bold')}</span><div class="bt"><b>Tu partages 4 éléments avec tout le monde</b><span>132,7 Mo · téléchargés 7 fois · s’arrête quand tu fermes FlowDrop</span></div><span class="btn sm">${I('pencil-simple')}Modifier</span><span class="btn sm danger">${I('stop-circle')}Arrêter le partage</span></div>
    <div class="cbody cols"><section class="panel"><div class="panel-h"><h2>Mon partage</h2><span class="sub">4 éléments</span><span class="grow"></span><span class="btn ghost sm">${I('plus')}Ajouter</span></div><div class="panel-b"><ul class="files">${SEL.map(([n, s], k) => `<li class="file">${ficon(n)}<div class="fname"><div class="n">${label(n)}</div><div class="m">${s}</div></div><div class="fsize">${['3 fois', '1 fois', '2 fois', '1 fois'][k]}</div><span class="x">${I('x')}</span></li>`).join('')}</ul></div></section>
    <div style="display:flex;flex-direction:column;gap:14px;min-width:0">
      <section class="panel"><div class="panel-h"><h2>Téléchargés 7 fois</h2><span class="grow"></span><span class="sub">Rien n’est gardé</span></div><ul class="activity">
        <li>${avatar('MK', { size: 'sm' }).replace('av sm', 'av sm" style="width:28px;height:28px')}<span><b>Marie</b> a pris expose_climat_groupe3.mp4</span><span class="when">il y a 1 min</span></li>
        <li>${avatar('MD', { size: 'sm' }).replace('av sm', 'av sm" style="width:28px;height:28px')}<span><b>M. Diallo</b> a pris cours_ch4_reseaux.pdf</span><span class="when">il y a 3 min</span></li>
        <li>${avatar('SB', { size: 'sm' }).replace('av sm', 'av sm" style="width:28px;height:28px')}<span><b>Sarah</b> a pris 3 éléments</span><span class="when">il y a 6 min</span></li>
        <li>${avatar('LF', { size: 'sm' }).replace('av sm', 'av sm" style="width:28px;height:28px')}<span><b>Lucas</b> a pris photo_tableau_12-11.jpg</span><span class="when">il y a 8 min</span></li>
      </ul></section>
      ${peopleBlock({ hint: '', scanning: false, list: [P('jb'), P('sarah'), P('diallo'), P('lucas')] })}
    </div></div>` }) });
add({ id: 'a16', kind: 'pc', group: 'Mon partage et mon nom', title: 'Modifier mon nom', desc: 'Clic sur le crayon : petit panneau ancré. Nom par défaut = nom de l’ordinateur. Entrée valide, Échap annule. Erreur si vide ou plus de 24 caractères.',
  render: (t) => win(t, { content: sendView({ sel: 'empty' }), overlay: `<div class="pop" style="left:12px;bottom:76px"><div class="field"><label for="nm">Ton nom visible par les autres</label><div class="input focus">Dieu M.<span class="caret"></span></div><div class="help">2 à 24 caractères. Il change tout de suite chez les autres.</div></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><span class="btn ghost">Annuler</span><span class="btn primary">Enregistrer</span></div></div>` }) });

add({ id: 'a17', kind: 'pc', group: 'Mode Téléphone', title: 'QR code, adresse et code', desc: 'Le PC sert une page web locale. QR code à scanner, ou adresse + code à 4 chiffres à taper. Le code change à chaque relance du mode.',
  render: (t) => win(t, { nav: 'phones', content: phonesHome() }) });
add({ id: 'a18', kind: 'pc', group: 'Mode Téléphone', title: 'Un iPhone veut se connecter', desc: 'Chaque téléphone doit être accepté. Le prénom vient de la page web, l’adresse IP aide à repérer un intrus.',
  render: (t) => win(t, { nav: 'phones', content: phonesHome(), overlay: `<div class="scrim"><div class="dialog"><div class="dh"><span class="av md"><span class="disc">${I('device-mobile', 'fill')}</span></span><div><h3>Yanis veut se connecter</h3><p>iPhone · Safari · 192.168.43.112</p></div></div><p style="margin:0 20px 16px;color:var(--text-2);font-size:14px">Accepte seulement si c’est quelqu’un de la classe. Il pourra t’envoyer des fichiers et télécharger ceux que tu proposes aux téléphones.</p><div class="df"><span class="grow"></span><span class="btn">Refuser</span><span class="btn primary">${I('check', 'bold')}Accepter</span></div></div></div>` }) });
add({ id: 'a19', kind: 'pc', group: 'Mode Téléphone', title: 'Téléphones connectés', desc: 'L’adresse et le code passent en haut, en petit. À gauche les iPhone connectés ; à droite ce que je leur propose (vide pour l’instant).',
  render: (t) => win(t, { nav: 'phones', phones: 3, content: phonesConnected(`<section class="panel"><div class="panel-h">${segPhones('pc')}</div><div class="panel-b"><div class="drop"><span class="ico">${I('files')}</span><div class="big">Glisse des fichiers pour les téléphones</div><div class="sm">Ils apparaîtront dans « Fichiers du PC » sur chaque iPhone, en direct.</div><div class="acts"><span class="btn primary">${I('plus', 'bold')}Choisir des fichiers</span></div></div></div></section>`) }) });
add({ id: 'a20', kind: 'pc', group: 'Mode Téléphone', title: 'Envoyer vers les téléphones', desc: 'Je choisis les fichiers puis à qui : tous les téléphones ou certains. Safari ne peut pas recevoir de force : le fichier est proposé et le téléphone le télécharge.',
  render: (t) => win(t, { nav: 'phones', phones: 3, content: phonesConnected(`<section class="panel"><div class="panel-h">${segPhones('pc')}</div>
    <div class="panel-b"><ul class="files">${[['corrige_DS2_maths.pdf', '3,2 Mo', 'PDF'], ['schema_OSI.png', '840 Ko', 'Image']].map((f) => fileRow(f)).join('')}</ul>
    <div style="padding:6px 16px"><div class="lbl">Pour</div><span class="seg"><span>Tous les téléphones (3)</span><span class="on">Choisir</span></span>
    <div style="display:flex;gap:18px;margin-top:12px">${PHONES.map((p, k) => `<span class="kv"><span class="cb ${k < 2 ? 'on' : ''}">${k < 2 ? I('check', 'bold') : ''}</span>${p.name}</span>`).join('')}</div></div></div>
    <div class="panel-f"><div class="row"><span class="total">2 fichiers · <b>4,0 Mo</b></span><span style="flex:1"></span><span class="btn primary">${I('paper-plane-tilt', 'fill')}Envoyer à 2 téléphones</span></div></div></section>`) }) });
add({ id: 'a21', kind: 'pc', group: 'Mode Téléphone', title: 'Suivi de l’envoi aux téléphones', desc: 'Pour chaque fichier proposé : qui l’a déjà, qui télécharge, qui ne l’a pas encore ouvert. « Retirer » le rend indisponible.',
  render: (t) => win(t, { nav: 'phones', phones: 3, content: phonesConnected(`<section class="panel"><div class="panel-h">${segPhones('pc')}<span class="grow"></span><span class="btn ghost sm">${I('plus')}Ajouter</span></div>
    <ul class="rows">
      <li class="rowi">${ficon('a.pdf')}<div class="t"><b>corrige_DS2_maths.pdf</b><span style="display:flex;gap:6px;margin-top:4px"><span class="chip acc">${I('check', 'bold')}Yanis</span><span class="chip tnum">Chloé · 38 %</span></span></div><div class="r"><span class="btn ghost sm">Retirer</span></div></li>
      <li class="rowi">${ficon('a.png')}<div class="t"><b>schema_OSI.png</b><span style="display:flex;gap:6px;margin-top:4px"><span class="chip acc">${I('check', 'bold')}Yanis</span><span class="chip">Chloé · pas encore</span></span></div><div class="r"><span class="btn ghost sm">Retirer</span></div></li>
      <li class="rowi">${ficon('a.pdf')}<div class="t"><b>cours_ch4_reseaux.pdf</b><span style="display:flex;gap:6px;margin-top:4px"><span class="chip acc">${I('check', 'bold')}Yanis</span><span class="chip acc">${I('check', 'bold')}Chloé</span><span class="chip acc">${I('check', 'bold')}Inès</span></span></div><div class="r"><span class="btn ghost sm">Retirer</span></div></li>
    </ul></section>`) }) });
const phoneTray = `<div class="tray" style="left:340px">${avatar('Y', { size: 'sm', dev: DEV.phone })}<div class="tt"><b>Réception de Yanis (iPhone)</b><div class="meta">IMG_4822.MOV · 2 sur 3 · encore 6 s</div><div class="bar"><span style="width:43%"></span></div></div><div class="acts"><span class="btn">Annuler</span></div></div>`;
add({ id: 'a22', kind: 'pc', group: 'Mode Téléphone', title: 'Réception depuis un téléphone', desc: 'Un téléphone accepté envoie sans nouvelle question (il a déjà été accepté). Même plateau que pour un PC ; fichiers dans Téléchargements/FlowDrop.',
  render: (t) => win(t, { nav: 'phones', phones: 3, content: phonesConnected(`<section class="panel"><div class="panel-h">${segPhones('tel')}</div><ul class="rows"><li class="rowi">${ficon('a.heic')}<div class="t"><b>IMG_4821.HEIC</b><span>De Yanis · 3,1 Mo · reçu à l’instant</span></div><div class="r"><span class="chip acc">${I('check', 'bold')}Reçu</span></div></li></ul></section>`) + phoneTray }) });
add({ id: 'a23', kind: 'pc', group: 'Mode Téléphone', title: 'Relais entre téléphones', desc: 'Ce qu’un téléphone envoie est aussi proposé aux autres téléphones connectés. Interrupteur global et par fichier. Rien n’est gardé à la fermeture.',
  render: (t) => win(t, { nav: 'phones', phones: 3, content: phonesConnected(`<section class="panel"><div class="panel-h">${segPhones('tel')}</div>
    <div style="display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--line)"><div style="flex:1"><b>Relais entre téléphones</b><div class="small">Les autres iPhone peuvent récupérer ce qu’un iPhone t’envoie.</div></div><span class="toggle on"></span></div>
    <ul class="rows">
      <li class="rowi">${ficon('a.heic')}<div class="t"><b>IMG_4821.HEIC</b><span>De Yanis · 3,1 Mo · Chloé l’a récupéré</span></div><div class="r"><span class="toggle on" title="Visible par les autres téléphones"></span></div></li>
      <li class="rowi">${ficon('a.mov')}<div class="t"><b>IMG_4822.MOV</b><span>De Yanis · 52,3 Mo · pas encore récupéré</span></div><div class="r"><span class="toggle on"></span></div></li>
      <li class="rowi">${ficon('a.pdf')}<div class="t"><b>compte_rendu_TP.pdf</b><span>De Chloé · 1,2 Mo · privé : seulement sur ce PC</span></div><div class="r"><span class="toggle"></span></div></li>
    </ul></section>`) }) });

// ===== Choix du réseau (a24+) =====
const WIFI = 'DIEU MERCI WIFI';
const FD = 'FlowDrop-4821';
const FD_PW = 'pomme-7395';
const FD_ADDR = 'http://192.168.137.1:8080';
const FD_PIN = '3062';
const G_NET = 'Choix du réseau';

const qrLogo = (inner) => `<span class="qr-logo"><span>${inner}</span></span>`;
const qrWifi = () => `<span class="qrwrap"><span class="qrbox">${qr(29, 6, 7395, `QR code Wi-Fi ${FD}`)}</span>${qrLogo(I('wifi-high', 'bold'))}</span>`;
const qrPage = (addr = FD_ADDR, seed = 3062) => `<span class="qrwrap"><span class="qrbox">${qr(29, 6, seed, `QR code vers ${addr}`)}</span>${qrLogo(MARK)}</span>`;

const fallbackBar = ({ disabled = false, stack = false } = {}) => `<div class="fallback${stack ? ' stack' : ''}"><span class="fi">${I('question')}</span><div class="t"><b>L’autre ne peut pas rejoindre ce Wi-Fi ?</b><span>Mot de passe que tu ne connais pas, Wi-Fi d’école qui bloque les échanges… Ce PC peut créer son propre Wi-Fi.</span></div><span class="btn"${disabled ? ' disabled' : ''}>${I('wifi-high')}Créer un réseau FlowDrop</span></div>`;

const flowBanner = (n) => `<div class="banner acc"><span class="bi">${I('wifi-high', 'bold')}</span><div class="bt"><b>Réseau ${FD} actif, créé par ce PC</b><span>${n === 0 ? 'Aucun appareil dessus pour l’instant' : `${n} appareils dessus`} · 8 au maximum environ · sans Internet · disparaît quand tu fermes FlowDrop</span></div><span class="btn sm danger">${I('stop-circle')}Arrêter le réseau</span></div>`;

function sendCustom(right, sel = 'empty') {
  return `${HEAD_SEND}<div class="cbody cols">${selPanel(sel)}<div style="display:flex;flex-direction:column;gap:14px;min-width:0">${right}</div></div>`;
}
const aroundH = (scan = true) => `<div class="people-h" style="margin-bottom:0"><h2>Autour de toi</h2><span class="grow"></span>${scan ? '<span class="scan">Recherche active</span>' : ''}</div>`;

// a24 : lancement, Wi-Fi déjà présent, personne visible
add({ id: 'a24', kind: 'pc', group: G_NET, title: 'Lancement : le PC est déjà sur un Wi-Fi', desc: 'FlowDrop prend le Wi-Fi du PC et le dit clairement : les autres doivent rejoindre le même. Le nom du Wi-Fi passe dans un encart en bas de la barre latérale (clic = détails). Le bouton « Créer un réseau FlowDrop » reste visible : le PC ne peut pas deviner qu’un camarade est bloqué.',
  render: (t) => win(t, { netbox: { kind: 'wifi', name: WIFI }, content: sendCustom(`${aroundH()}
    <div class="empty" style="padding:6px 8px 0"><div class="radar"><span class="pulse"></span><span></span><span></span></div><div class="big">Personne autour de toi pour l’instant</div><p>Dès que quelqu’un ouvre FlowDrop sur le même réseau, il apparaît ici.</p></div>
    <div class="netcard"><span class="nc-ico">${I('wifi-high', 'bold')}</span><div><b>Dis aux autres : connecte-toi au Wi-Fi « ${WIFI} », comme ce PC</b><span>Puis ouvre FlowDrop. Pas besoin d’Internet ni de données mobiles.</span></div></div>
    ${fallbackBar({ stack: true })}`) }) });

// a25 : Téléphones sur le Wi-Fi existant, en 2 étapes
add({ id: 'a25', kind: 'pc', group: G_NET, title: 'Téléphones sur le Wi-Fi du PC', desc: 'Même structure en deux étapes que le réseau FlowDrop (a28), pour que l’élève retrouve ses repères. Étape 1 : rejoindre le Wi-Fi nommé (pas de QR, FlowDrop ne connaît pas son mot de passe). Étape 2 : QR de la page. Le QR porte la goutte FlowDrop au centre.',
  render: (t) => win(t, { nav: 'phones', netbox: { kind: 'wifi', name: WIFI }, content: `${phonesHead(false)}<div class="cbody" style="grid-template-rows:auto auto;align-content:start">
    <div class="steps">
      <section class="panel"><div class="step-h"><span class="stepn">1</span><div><b>Rejoindre le Wi-Fi</b><span>Sur l’iPhone : Réglages › Wi-Fi</span></div></div>
        <div style="padding:18px 18px 8px"><div class="lbl">Le même Wi-Fi que ce PC</div><div class="wifi-name">${WIFI}</div><p class="small" style="margin:0;font-size:13px">Le mot de passe est celui du Wi-Fi : FlowDrop ne le connaît pas.</p></div>
        <div class="step-note" style="margin-top:8px">${I('cell-signal-slash')}<span>Pas besoin de données mobiles : les fichiers passent directement par le Wi-Fi.</span></div></section>
      <section class="panel"><div class="step-h"><span class="stepn">2</span><div><b>Ouvrir la page FlowDrop</b><span>Avec l’appareil photo de l’iPhone</span></div></div>
        <div class="step-b">${qrPage(ADDR, 4827)}<div class="cred"><div><div class="lbl">Ou tape dans Safari</div><div class="v" style="font-size:13px;white-space:nowrap">${ADDR.replace('http://', '')}</div></div><div><div class="lbl">Puis le code</div><div class="v big">${PIN}</div></div><span class="btn ghost sm" style="align-self:flex-start;margin-left:-10px">${I('arrows-clockwise')}Nouveau code</span></div></div></section>
    </div>
    ${fallbackBar()}
  </div>` }) });

// a26 : aucun réseau au lancement
add({ id: 'a26', kind: 'pc', group: G_NET, title: 'Lancement sans aucun réseau', desc: 'Le PC n’est sur aucun Wi-Fi : on propose directement, en grand, de créer un réseau FlowDrop. La sélection reste utilisable à gauche. Le lien secondaire ouvre les paramètres Wi-Fi du système.',
  render: (t) => win(t, { netbox: { kind: 'off', name: 'Créer un réseau' }, content: sendCustom(`<section class="panel" style="flex:1"><div class="bigchoice">
    <span class="bc-ico">${I('wifi-slash', 'bold')}</span>
    <h2>Ce PC n’est connecté à aucun réseau</h2>
    <p>Il peut créer son propre Wi-Fi. Les autres le rejoignent comme un Wi-Fi normal : téléphones et PC, sans Internet et sans données mobiles.</p>
    <span class="btn primary xl">${I('wifi-high', 'bold')}Créer un réseau FlowDrop</span>
    <span class="small">Nom et mot de passe tirés au hasard. Le réseau disparaît quand tu fermes FlowDrop.</span>
    <div class="or">ou</div>
    <span class="link">${I('gear-six')}Me connecter à un Wi-Fi existant</span>
    <span class="small" style="margin-top:-4px">Ouvre les paramètres Wi-Fi de Windows. FlowDrop le détecte tout seul ensuite.</span>
  </div></section>`) }) });

// a27 : création en cours
add({ id: 'a27', kind: 'pc', group: G_NET, title: 'Création du réseau en cours', desc: 'Pas de fenêtre modale : le bloc se transforme sur place. Trois étapes vérifiables, la dernière ouvre la page pour les téléphones. Quand c’est fini, FlowDrop affiche les deux QR codes (a28). L’encart de la barre latérale suit l’état.',
  render: (t) => win(t, { netbox: { kind: 'wait', name: FD }, content: sendCustom(`<section class="panel" style="flex:1"><div class="bigchoice">
    <span class="bc-ico acc">${I('wifi-high', 'bold')}</span>
    <h2>Création de ${FD}…</h2>
    <p>Ça prend en général moins de 10 secondes.</p>
    <ul class="checklist">
      <li><span class="ck done">${I('check', 'bold')}</span>La carte Wi-Fi de ce PC peut créer un réseau</li>
      <li><span class="ck run"></span><b style="font-weight:600">Démarrage du Wi-Fi ${FD}</b></li>
      <li class="todo"><span class="ck todo"></span>Ouverture de la page pour les téléphones</li>
    </ul>
    <span class="btn ghost" style="margin-top:14px;margin-left:-14px">Annuler</span>
  </div></section>`) }) });

// a28 : réseau FlowDrop actif, les 2 QR
const twoQr = (liveLine) => `<div class="steps">
  <section class="panel"><div class="step-h"><span class="stepn">1</span><div><b>Rejoindre le Wi-Fi ${FD}</b><span>Scanne avec l’appareil photo</span></div></div>
    <div class="step-b">${qrWifi()}<div class="cred"><div><div class="lbl">Nom du Wi-Fi</div><div class="v">${FD}</div></div><div><div class="lbl">Mot de passe</div><div class="v">${FD_PW}</div></div><span class="small">Si le QR ne marche pas, tape-les dans Réglages › Wi-Fi.</span></div></div>
    <div class="step-note">${I('globe-simple')}<span><b>Pas d’Internet sur ce Wi-Fi.</b> C’est normal : il ne sert qu’à FlowDrop. Le téléphone le retrouve en changeant de Wi-Fi.</span></div></section>
  <section class="panel"><div class="step-h"><span class="stepn">2</span><div><b>Ouvrir la page FlowDrop</b><span>Une fois sur le Wi-Fi, scanne ce code</span></div></div>
    <div class="step-b">${qrPage()}<div class="cred"><div><div class="lbl">Ou tape dans Safari</div><div class="v" style="font-size:14px;white-space:nowrap">${FD_ADDR.replace('http://', '')}</div></div><div><div class="lbl">Puis le code</div><div class="v big">${FD_PIN}</div></div></div></div>
    <div class="step-note">${I('desktop')}<span><b>Un autre PC ?</b> Il rejoint ${FD} dans ses paramètres Wi-Fi et ouvre FlowDrop. Vous vous verrez dans Envoyer et Recevoir.</span></div></section>
</div>
<div class="netline">${liveLine}</div>`;
add({ id: 'a28', kind: 'pc', group: G_NET, title: 'Réseau FlowDrop actif : les 2 étapes', desc: 'Écran clé. Étape 1 : QR code Wi-Fi (l’iPhone rejoint sans taper le mot de passe), nom et mot de passe en clair en secours. Étape 2 : QR de la page, comme aujourd’hui. Logos différents au centre des deux QR pour ne pas les confondre. Limite d’environ 8 appareils dans le bandeau ; « Arrêter le réseau » toujours à portée.',
  render: (t) => win(t, { nav: 'phones', netbox: { kind: 'flow', name: FD, count: 0 }, content: `${phonesHead(false).replace('<p>Les iPhone ouvrent une page dans Safari, sans rien installer.</p>', '')}${flowBanner(0)}<div class="cbody" style="grid-template-rows:auto auto;align-content:start;gap:12px">
    ${twoQr('<span class="scan">En attente du premier appareil</span><span class="grow"></span><span>Le nom et le mot de passe changent à chaque création.</span>')}
  </div>` }) });

// a29 : Téléphones connectés via le réseau FlowDrop
add({ id: 'a29', kind: 'pc', group: G_NET, title: 'Téléphones connectés sur le réseau FlowDrop', desc: 'Une fois des iPhone connectés, on revient à la vue de a19. Le haut résume le réseau (nom + mot de passe) et l’adresse. « QR codes » rouvre les deux étapes pour un nouvel arrivant. Le bandeau compte tous les appareils du réseau, PC compris.',
  render: (t) => win(t, { nav: 'phones', phones: 3, netbox: { kind: 'flow', name: FD, count: 4 }, content: `<div class="chead"><div><h1>Téléphones</h1></div><span class="grow"></span><span class="chip mono" style="height:30px;font-size:12.5px">${I('wifi-high', 'bold')}${FD} · ${FD_PW}</span><span class="chip mono" style="height:30px;font-size:12.5px">Code ${FD_PIN}</span><span class="btn sm">${I('qr-code')}QR codes</span><span class="kv" style="font-size:13px;font-weight:500;margin-left:6px;white-space:nowrap">Mode Téléphone <span class="toggle on"></span></span></div>
    ${flowBanner(4).replace('4 appareils dessus', '4 appareils dessus (3 iPhone, 1 PC)')}
    <div class="cbody" style="grid-template-columns:300px 1fr">
      <section class="panel"><div class="panel-h"><h2>Connectés</h2><span class="sub">3 iPhone</span></div><div class="panel-b">${phoneRows(false)}</div>
        <div class="panel-f"><span class="small">Tout s’efface quand tu fermes FlowDrop, réseau compris.</span></div></section>
      <section class="panel"><div class="panel-h">${segPhones('pc')}</div><div class="panel-b"><div class="drop"><span class="ico">${I('files')}</span><div class="big">Glisse des fichiers pour les téléphones</div><div class="sm">Ils apparaîtront dans « Fichiers du PC » sur chaque iPhone, en direct.</div><div class="acts"><span class="btn primary">${I('plus', 'bold')}Choisir des fichiers</span></div></div></div></section>
    </div>` }) });

// a30 : Envoyer avec réseau FlowDrop actif, encart ouvert
add({ id: 'a30', kind: 'pc', group: G_NET, title: 'Envoyer sur le réseau FlowDrop, détails du réseau', desc: 'Les PC qui ont rejoint FlowDrop-4821 apparaissent comme d’habitude. Clic sur l’encart réseau : nom, mot de passe, nombre d’appareils, consigne pour un autre PC, « Voir les QR codes » et « Arrêter le réseau ». Arrêter déconnecte tout le monde.',
  render: (t) => win(t, { netbox: { kind: 'flow', name: FD, count: 4, open: true }, content: sendView({ sel: 'filled', hint: 'Clique sur une personne pour envoyer.', people: [P('jb'), P('sarah')] }),
    overlay: `<div class="pop" style="left:12px;bottom:138px;width:320px">
      <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px"><span class="netbox flow" style="border:0;padding:0;margin:0;min-height:0;grid-template-columns:32px"><span class="nb-ico">${I('wifi-high', 'bold')}</span></span><div><h4>${FD}</h4><div class="small">Créé par ce PC · sans Internet</div></div></div>
      <div class="pv"><span>Mot de passe</span><span class="v">${FD_PW}</span></div>
      <div class="pv"><span>Sur le réseau</span><span style="color:var(--text)">4 appareils sur 8 environ</span></div>
      <p class="small" style="margin:8px 0 12px;line-height:1.45">Un autre PC : il choisit ${FD} dans ses paramètres Wi-Fi, puis ouvre FlowDrop.</p>
      <div style="display:flex;gap:8px"><span class="btn sm">${I('qr-code')}Voir les QR codes</span><span class="grow" style="flex:1"></span><span class="btn sm danger">Arrêter le réseau</span></div>
    </div>` }) });

// a31 : PC incapable de créer un réseau
add({ id: 'a31', kind: 'pc', group: G_NET, title: 'Ce PC ne peut pas créer de réseau', desc: 'Carte Wi-Fi trop ancienne, ou Mac. Le bouton reste là, grisé, avec la raison en clair, puis trois solutions concrètes. Le même bouton grisé remplace celui de a24 et a25 sur ces PC.',
  render: (t) => win(t, { netbox: { kind: 'off', name: 'Non connecté' }, content: sendCustom(`<section class="panel" style="flex:1"><div class="bigchoice" style="padding-bottom:18px">
    <span class="bc-ico">${I('wifi-slash', 'bold')}</span>
    <h2>Ce PC n’est connecté à aucun réseau</h2>
    <span class="btn primary xl" disabled>${I('wifi-high', 'bold')}Créer un réseau FlowDrop</span>
    <div class="why">${I('info')}<span><b>Ce PC ne peut pas créer de réseau.</b> Sa carte Wi-Fi ne le permet pas. C’est fréquent sur les PC anciens et sur Mac.</span></div>
    <div class="lbl" style="margin:14px 0 0">À la place</div>
    <ul class="tips" style="margin-top:4px">
      <li><span class="num">1</span><span>Mettez-vous tous sur le même Wi-Fi<small>Celui de la salle ou de la maison.</small></span></li>
      <li><span class="num">2</span><span>Activez le partage de connexion d’un téléphone<small>Même sans forfait data. Tout le monde s’y connecte, ce PC compris.</small></span></li>
      <li><span class="num">3</span><span>Un camarade crée le réseau FlowDrop sur son PC<small>Ce PC le rejoint ensuite comme un Wi-Fi normal.</small></span></li>
    </ul>
  </div></section>`) }) });

// a32 : échec de création
add({ id: 'a32', kind: 'pc', group: G_NET, title: 'Échec de création du réseau', desc: 'Le pilote Wi-Fi refuse. On dit ce qui s’est passé en une phrase, puis quoi faire, dans l’ordre. Le détail technique est en petit, copiable pour un adulte ou un technicien.',
  render: (t) => win(t, { netbox: { kind: 'off', name: 'Créer un réseau' }, content: sendCustom(`<section class="panel" style="flex:1"><div class="bigchoice" style="padding-bottom:18px">
    <span class="bc-ico bad">${I('warning', 'bold')}</span>
    <h2>Le réseau FlowDrop n’a pas pu être créé</h2>
    <p>Windows a refusé de démarrer le Wi-Fi : le pilote de la carte Wi-Fi a dit non.</p>
    <ul class="tips" style="margin-top:12px">
      <li><span class="num">1</span><span>Vérifie que le Wi-Fi du PC est activé<small>Et que le mode Avion est coupé.</small></span></li>
      <li><span class="num">2</span><span>Réessaie<small>Ça marche souvent au deuxième essai.</small></span></li>
      <li><span class="num">3</span><span>Toujours rien ? Passe par un autre réseau<small>Un Wi-Fi existant, ou le partage de connexion d’un téléphone.</small></span></li>
    </ul>
    <div style="display:flex;gap:8px;margin-top:16px"><span class="btn primary">${I('arrow-clockwise', 'bold')}Réessayer</span><span class="btn ghost">${I('copy')}Copier le détail</span></div>
    <div class="errdetail">Détail : Wi-Fi Direct, réponse du pilote « AccessDenied »</div>
  </div></section>`) }) });

// ===== PARTIE B : iPhone =====
add({ id: 'b01', kind: 'phone', group: 'Connexion', title: 'Après le scan : ton prénom', desc: 'Première page après le scan. Le prénom sert à la demande affichée sur le PC. Rien n’est gardé après la séance.',
  render: (t) => phone(t, { content: `${wtop(null)}<h1 class="ph-h1">Rejoindre le PC de Dieu</h1><p class="ph-lead">Indique ton prénom pour que Dieu te reconnaisse sur son écran.</p><div class="wfield"><label>Ton prénom</label><div class="winput focus">Yanis<span class="caret" style="width:1.5px;height:22px;background:var(--accent);margin-left:1px"></span></div><p class="small" style="margin:8px 2px 0">Visible seulement pendant cette séance.</p></div><div class="push"><span class="wbtn primary">Demander à rejoindre</span></div>` }) });
add({ id: 'b02', kind: 'phone', group: 'Connexion', title: 'En attente d’acceptation', desc: 'La demande est partie. Anneau qui pulse (immobile si réduction des animations).',
  render: (t) => phone(t, { content: `${wtop(null)}<div class="center-state"><span class="state-ico wait">${I('desktop')}</span><h1 class="ph-h1">En attente du PC</h1><p class="ph-lead">Dieu doit accepter ta demande sur son ordinateur.</p><div class="card" style="padding:14px 16px;width:100%"><div class="small">Tu apparais comme</div><b style="font-size:17px">Yanis</b></div></div><span class="wbtn ghost">Annuler la demande</span>` }) });
add({ id: 'b03', kind: 'phone', group: 'Connexion', title: 'Demande refusée', desc: 'Refus explicite ou délai dépassé.',
  render: (t) => phone(t, { content: `${wtop(null)}<div class="center-state"><span class="state-ico bad">${I('x', 'bold')}</span><h1 class="ph-h1">Demande refusée</h1><p class="ph-lead">Le PC de Dieu n’a pas accepté. Vérifie avec lui que c’est bien toi, puis réessaie.</p></div><span class="wbtn primary">Réessayer</span>` }) });
add({ id: 'b04', kind: 'phone', group: 'Connexion', title: 'Lien ou code invalide, expiré', desc: 'Le mode Téléphone a été relancé ou le code est faux. On propose de rescanner ou de taper le code.',
  render: (t) => phone(t, { content: `${wtop(null)}<span class="state-ico bad" style="margin-top:8px">${I('link-break', 'bold')}</span><h1 class="ph-h1">Ce lien ne marche plus</h1><p class="ph-lead">Le code a peut-être changé sur le PC. Scanne à nouveau le QR code, ou tape le code affiché.</p><div class="digits err"><span>4</span><span>8</span><span>2</span><span>1</span></div><p class="help err" style="font-size:14px">${I('warning-circle', 'fill')}Ce code ne correspond pas. Regarde l’écran du PC.</p><div class="push"><span class="wbtn primary">Valider le code</span></div>` }) });
add({ id: 'b05', kind: 'phone', group: 'Accueil', title: 'Accueil connecté', desc: 'Le nom du PC reste visible en haut, avec un point d’état. Trois actions, la principale en couleur. Les pastilles comptent les fichiers non vus.',
  render: (t) => phone(t, { content: phoneHome() }) });
add({ id: 'b06', kind: 'phone', group: 'Envoyer au PC', title: 'Choix des fichiers (menu iOS)', desc: 'Suggestion : un simple champ fichier multiple ouvre le menu natif d’iOS (Photothèque, Appareil photo, Fichiers). Rien à dessiner côté web.',
  render: (t) => phone(t, { content: phoneHome(), overlay: `<div class="dim-layer"></div><div class="iosmenu" style="left:30px;top:296px"><div>Photothèque ${I('images')}</div><div>Prendre une photo ou une vidéo ${I('camera')}</div><div>Choisir le fichier ${I('folder')}</div></div>` }) });
add({ id: 'b07', kind: 'phone', group: 'Envoyer au PC', title: 'Envoi en cours', desc: 'Progression globale et par fichier. Avertissement clair : iOS coupe l’envoi si on quitte Safari.',
  render: (t) => phone(t, { content: `${wtop()}<h1 class="ph-h1">Envoi au PC</h1><p class="ph-lead tnum" style="margin-bottom:8px">2 sur 3 fichiers · 59 %</p><div class="bar" style="margin:0 0 16px;height:6px"><span style="width:59%"></span></div>
    <ul class="card wlist">${wrow('IMG_4821.HEIC', '', `<span class="dl done">${I('check-circle', 'fill')}</span>`, { t: '3,1 Mo · envoyé', cls: 'acc' })}${wrow('IMG_4822.MOV', '', ringS(58), { t: '30,4 Mo sur 52,3 Mo' })}${wrow('compte_rendu_TP.pdf', '', '<span class="small">En attente</span>', { t: '1,2 Mo' })}</ul>
    <div class="note" style="margin-top:14px">${I('lock-simple-open')}<span><b>Garde cette page ouverte.</b> Si tu verrouilles l’iPhone ou changes d’appli, l’envoi s’arrête.</span></div>
    <div class="push"><span class="wbtn danger">Annuler l’envoi</span></div>` }) });
add({ id: 'b08', kind: 'phone', group: 'Envoyer au PC', title: 'Envoi terminé', desc: 'Confirmation, détail des fichiers, deux suites possibles.',
  render: (t) => phone(t, { content: `${wtop()}<span class="state-ico acc" style="margin-top:10px">${I('check', 'bold')}</span><h1 class="ph-h1">C’est arrivé sur le PC</h1><p class="ph-lead">3 fichiers envoyés à Dieu, 56,6 Mo.</p>
    <ul class="card wlist">${wrow('IMG_4821.HEIC', '', '', { t: '3,1 Mo' })}${wrow('IMG_4822.MOV', '', '', { t: '52,3 Mo' })}${wrow('compte_rendu_TP.pdf', '', '', { t: '1,2 Mo' })}</ul>
    <div class="push stack"><span class="wbtn primary">Envoyer d’autres fichiers</span><span class="wbtn ghost">Retour à l’accueil</span></div>` }) });
add({ id: 'b09', kind: 'phone', group: 'Envoyer au PC', title: 'Erreur d’envoi', desc: 'On dit ce qui est arrivé et ce qui manque, et on propose de renvoyer seulement le reste.',
  render: (t) => phone(t, { content: `${wtop()}<span class="state-ico bad" style="margin-top:10px">${I('warning', 'bold')}</span><h1 class="ph-h1">L’envoi s’est arrêté</h1><p class="ph-lead">La connexion au PC a été coupée pendant IMG_4822.MOV.</p>
    <ul class="card wlist">${wrow('IMG_4821.HEIC', '', '', { t: 'Arrivé sur le PC', cls: 'acc' })}${wrow('IMG_4822.MOV', '', '', { t: 'Pas envoyé', cls: 'bad' })}${wrow('compte_rendu_TP.pdf', '', '', { t: 'Pas envoyé', cls: 'bad' })}</ul>
    <div class="push stack"><span class="wbtn primary">Renvoyer les 2 fichiers</span><span class="wbtn ghost">Retour à l’accueil</span></div>` }) });
add({ id: 'b10', kind: 'phone', group: 'Envoyer au PC', title: 'Envoi annulé', desc: 'Après « Annuler l’envoi ». On précise ce qui était déjà arrivé.',
  render: (t) => phone(t, { content: `${wtop()}<div class="center-state"><span class="state-ico">${I('x', 'bold')}</span><h1 class="ph-h1">Envoi annulé</h1><p class="ph-lead">IMG_4821.HEIC était déjà arrivé sur le PC. Les 2 autres fichiers n’ont pas été envoyés.</p></div><div class="stack"><span class="wbtn primary">Choisir des fichiers</span><span class="wbtn ghost">Retour à l’accueil</span></div>` }) });
add({ id: 'b11', kind: 'phone', group: 'Récupérer des fichiers', title: 'Fichiers du PC', desc: 'Téléchargement fichier par fichier : à télécharger, en cours (anneau, toucher pour annuler), téléchargé.',
  render: (t) => phone(t, { content: pcFiles() }) });
add({ id: 'b12', kind: 'phone', group: 'Récupérer des fichiers', title: 'Fichiers des autres téléphones', desc: 'Le relais : regroupé par expéditeur.',
  render: (t) => phone(t, { content: `${wtop()}<span class="backl">${I('caret-left', 'bold')}Accueil</span><h1 class="ph-h1">Des autres téléphones</h1><p class="ph-lead" style="margin-bottom:4px">Envoyés au PC de Dieu par la classe.</p>
    <div class="sec-t">${avatar('C', { size: 'sm' }).replace('av sm', 'av sm" style="width:24px;height:24px')}De Chloé</div><ul class="card wlist">${wrow('compte_rendu_TP.pdf', '', DL, { t: '1,2 Mo' })}</ul>
    <div class="sec-t">${avatar('I', { size: 'sm' }).replace('av sm', 'av sm" style="width:24px;height:24px')}De Inès</div><ul class="card wlist">${wrow('IMG_0377.JPG', '', DONE, { t: '2,4 Mo · téléchargé', cls: 'acc' })}${wrow('IMG_0378.MOV', '', DL, { t: '38,9 Mo · vidéo' })}</ul>` }) });
add({ id: 'b13', kind: 'phone', group: 'Récupérer des fichiers', title: 'Astuce : enregistrer dans Photos', desc: 'Safari range les téléchargements dans Fichiers. Cette feuille explique comment mettre une photo ou une vidéo dans Photos. Affichée la première fois qu’on télécharge une image ou une vidéo.',
  render: (t) => phone(t, { content: pcFiles(), overlay: `<div class="dim-layer"></div><div class="sheet-ios"><div class="grab"></div><h2 style="margin:0 0 6px;font-size:20px">Mettre dans Photos</h2>
    <div class="howto"><i class="hi ph ph-image"></i><div><b>Une photo</b><p>Touche-la pour l’ouvrir, puis <span class="kbd">${I('export')} Partager</span> et « Enregistrer l’image ».</p></div></div>
    <div class="howto"><i class="hi ph ph-film-strip"></i><div><b>Une vidéo</b><p>Touche <span class="kbd">${I('arrow-circle-down')}</span> dans la barre de Safari, ouvre la vidéo, puis <span class="kbd">${I('export')} Partager</span> et « Enregistrer la vidéo ».</p></div></div>
    <div class="howto"><i class="hi ph ph-file-text"></i><div><b>Un document</b><p>Il reste dans l’app Fichiers, dossier Téléchargements.</p></div></div>
    <span class="wbtn primary" style="margin-top:8px">Compris</span></div>` }) });
add({ id: 'b14', kind: 'phone', group: 'Récupérer des fichiers', title: 'Nouveau fichier en direct', desc: 'Quand le PC propose un fichier, une bannière glisse en haut et la ligne apparaît en tête, surlignée quelques secondes.',
  render: (t) => phone(t, { content: `<div class="toast"><span class="ti">${I('file-arrow-down', 'fill')}</span><div><b>Nouveau fichier du PC</b><span>TP_reseaux_sujet.pdf · 640 Ko</span></div><span class="btn sm" style="height:36px">Voir</span></div>${pcFiles({ newRow: true })}` }) });
add({ id: 'b15', kind: 'phone', group: 'Coupure', title: 'PC fermé ou connexion perdue', desc: 'Le point d’état passe au rouge. Nouvelle tentative automatique, bouton pour forcer. Rien n’est perdu côté téléphone.',
  render: (t) => phone(t, { content: `${wtop('off')}<div class="center-state"><span class="state-ico">${I('wifi-slash', 'bold')}</span><h1 class="ph-h1">Connexion au PC perdue</h1><p class="ph-lead">Le PC de Dieu est peut-être fermé, ou il a changé de Wi-Fi. Ce que tu as déjà téléchargé reste dans Fichiers.</p><p class="small tnum">Nouvel essai automatique dans 5 s</p></div><span class="wbtn primary">Réessayer maintenant</span>` }) });

// ===== iPhone : réseau FlowDrop (b16+) =====
add({ id: 'b16', kind: 'phone', group: 'Réseau FlowDrop', title: 'Étape 1 : rejoindre le Wi-Fi par QR', desc: 'Écran natif d’iOS (rien à coder) : l’appareil photo reconnaît le QR code Wi-Fi de l’étape 1 et propose de rejoindre le réseau, sans taper le mot de passe. Montré pour valider le parcours complet.',
  render: (t) => phone(t, { bare: true, content: `<div class="camview"><div class="vf"><span class="qrwrap"><span class="qrbox">${qr(29, 7, 7395, 'QR code Wi-Fi')}</span></span><span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span></div>
    <span class="cam-pill">${I('wifi-high', 'bold')}Rejoindre le réseau « ${FD} »</span>
    <div class="cam-bar"><span class="mode">PHOTO</span><span class="shutter"></span></div></div>` }) });
add({ id: 'b17', kind: 'phone', group: 'Réseau FlowDrop', title: 'Après le QR de la page : où tu es', desc: 'S’affiche une seule fois, avant le prénom (b01), quand le PC a créé le réseau. Rassure sur l’absence d’Internet, explique le message d’iOS et comment revenir à son Wi-Fi.',
  render: (t) => phone(t, { host: '192.168.137.1', content: `${wtop(null)}
    <h1 class="ph-h1">Tu es sur le Wi-Fi du PC de Dieu</h1>
    <div class="card netid" style="margin:8px 0 14px"><span class="ni">${I('wifi-high', 'bold')}</span><div><b>${FD}</b><span>Créé par FlowDrop, sans Internet</span></div></div>
    <div class="card">
      <div class="howto"><i class="hi ph ph-globe-simple"></i><div><b>Pas d’Internet, c’est normal</b><p>Tant que tu es sur ce Wi-Fi, les autres applis n’ont pas Internet. FlowDrop marche quand même.</p></div></div>
      <div class="howto"><i class="hi ph ph-warning-circle"></i><div><b>« Pas de connexion Internet »</b><p>iOS l’écrit sous le nom du Wi-Fi. Ignore-le et ne change pas de Wi-Fi.</p></div></div>
      <div class="howto"><i class="hi ph ph-arrow-u-up-left"></i><div><b>Après la séance</b><p>Réglages › Wi-Fi : reprends ton Wi-Fi habituel.</p></div></div>
    </div>
    <div class="push"><span class="wbtn primary">Continuer</span></div>` }) });
add({ id: 'b18', kind: 'phone', group: 'Réseau FlowDrop', title: 'Le téléphone a quitté le réseau FlowDrop', desc: 'Cas fréquent : iOS repart sur un Wi-Fi connu qui a Internet. La page, déjà chargée, le détecte et donne la marche à suivre avec le nom et le mot de passe. Safari ne peut pas ouvrir les Réglages Wi-Fi tout seul : on guide en 3 étapes.',
  render: (t) => phone(t, { host: '192.168.137.1', content: `${wtop('off')}
    <span class="state-ico" style="margin-top:4px">${I('wifi-slash', 'bold')}</span>
    <h1 class="ph-h1">Tu n’es plus sur ${FD}</h1>
    <p class="ph-lead">Ton iPhone est sûrement reparti sur un autre Wi-Fi.</p>
    <ol class="card olist">
      <li><span class="num">1</span><span>Ouvre Réglages › Wi-Fi</span></li>
      <li><span class="num">2</span><span>Choisis <b>${FD}</b><small>Mot de passe : <span class="mono" style="color:var(--text)">${FD_PW}</span></small></span></li>
      <li><span class="num">3</span><span>Reviens ici<small>La page se reconnecte toute seule.</small></span></li>
    </ol>
    <p class="small tnum" style="margin:12px 4px 0">Nouvel essai automatique dans 5 s. Ce que tu as déjà téléchargé reste dans Fichiers.</p>
    <div class="push"><span class="wbtn primary">Réessayer maintenant</span></div>` }) });

// ---------- écriture des planches ----------
const sheetScript = `<script>(function(){var h=location.hash;if(h.indexOf('#vignette')===0){document.body.classList.add('vignette',h.slice(-4)==='dark'?'only-dark':'only-light');}})();</script>`;
SCREENS.forEach((s, i) => {
  const dir = s.kind === 'pc' ? 'pc' : 'iphone';
  const prev = SCREENS[i - 1], next = SCREENS[i + 1];
  const href = (o) => `../${o.kind === 'pc' ? 'pc' : 'iphone'}/${o.id}.html`;
  const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${s.id.toUpperCase()} · ${s.title} · FlowDrop</title>
<link rel="stylesheet" href="../flowdrop.css?v=${CSS_V}">${ICONS}</head>
<body class="sheet">
<header class="sheet-head"><div class="ttl"><a href="../index.html">${I('arrow-left')}Toutes les maquettes</a><h1>${s.title}</h1><p><span class="code">${s.id.toUpperCase()} · ${s.kind === 'pc' ? 'Application PC' : 'Page web sur iPhone'} · ${s.group}</span><br>${s.desc}</p></div>
<nav class="nav-pn">${prev ? `<a href="${href(prev)}">${I('caret-left')}${prev.id.toUpperCase()}</a>` : ''}${next ? `<a href="${href(next)}">${next.id.toUpperCase()}${I('caret-right')}</a>` : ''}</nav></header>
<div class="stage"><figure class="light">${s.render('t-light')}<figcaption>Thème clair</figcaption></figure><figure class="dark">${s.render('t-dark')}<figcaption>Thème sombre</figcaption></figure></div>
${sheetScript}</body></html>`;
  writeFileSync(join(ROOT, dir, `${s.id}.html`), html);
});

// ---------- index ----------
const groups = [];
SCREENS.forEach((s) => { const k = s.kind + '|' + s.group; let g = groups.find((x) => x.k === k); if (!g) groups.push((g = { k, kind: s.kind, name: s.group, items: [] })); g.items.push(s); });
const card = (s) => {
  const dir = s.kind === 'pc' ? 'pc' : 'iphone';
  return `<a class="ix-card ${s.kind}" href="${dir}/${s.id}.html"><span class="thumb"><iframe loading="lazy" tabindex="-1" title="${s.title}" data-src="${dir}/${s.id}.html" src="${dir}/${s.id}.html#vignette-light"></iframe></span><span class="cap"><span class="cid">${s.id.toUpperCase()}</span>${s.title}</span></a>`;
};
const section = (kind, title, intro) => `<section class="ix-part"><h2>${title}</h2><p class="ix-intro">${intro}</p>${groups.filter((g) => g.kind === kind).map((g) => `<div class="ix-group"><h3>${g.name}</h3><div class="ix-grid">${g.items.map(card).join('')}</div></div>`).join('')}</section>`;
const index = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>FlowDrop · Maquettes de la refonte</title>
<link rel="stylesheet" href="flowdrop.css?v=${CSS_V}">${ICONS}
<style>
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font)}
.ix{max-width:1320px;margin:0 auto;padding:40px 32px 80px}
.ix-top{display:grid;grid-template-columns:1.3fr 1fr;gap:40px;align-items:start;padding-bottom:28px;border-bottom:1px solid var(--line)}
.ix-top h1{font:600 34px/1.1 var(--font-display);letter-spacing:-.02em;margin:10px 0 10px}
.ix-top .brand{display:flex;gap:8px;align-items:center;color:var(--text-2);font-weight:600}
.ix-top .brand .mark{width:22px;height:22px;color:var(--accent)}
.ix-top p{color:var(--text-2);margin:0 0 10px;max-width:62ch;line-height:1.55}
.dir{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-direction:column;gap:10px}
.dir li{display:grid;grid-template-columns:28px 1fr;gap:10px;line-height:1.5}
.dir i{font-size:20px;color:var(--accent-text);margin-top:2px}
.spec{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:18px}
.sw{display:flex;gap:8px;margin:6px 0 16px}
.sw span{flex:1;height:44px;border-radius:8px;border:1px solid var(--line);display:flex;align-items:flex-end;padding:4px 6px;font:11px var(--mono);color:var(--text-2)}
.typo{font-family:var(--font-display);font-size:26px;font-weight:600;letter-spacing:-.01em}
.toolbar{display:flex;gap:12px;align-items:center;margin:26px 0 0}
.ix-part h2{font:600 24px var(--font-display);margin:40px 0 4px}
.ix-intro{color:var(--text-2);margin:0 0 8px}
.ix-group h3{font-size:15px;margin:24px 0 12px;color:var(--text-2);font-weight:600}
.ix-grid{display:flex;flex-wrap:wrap;gap:20px}
.ix-card{text-decoration:none;color:var(--text);display:flex;flex-direction:column;gap:8px;width:312px}
.ix-card.phone{width:130px}
.thumb{display:block;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:var(--surface);position:relative}
.ix-card.pc .thumb{width:312px;height:204px}
.ix-card.phone .thumb{width:130px;height:281px;border-radius:18px}
.thumb iframe{border:0;transform-origin:0 0;pointer-events:none;position:absolute;left:0;top:0}
.ix-card.pc iframe{width:1040px;height:680px;transform:scale(.3)}
.ix-card.phone iframe{width:390px;height:844px;transform:scale(.3333)}
.ix-card:hover .thumb{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-soft)}
.cap{font-size:14px;font-weight:500;line-height:1.35}
.cid{font:12px var(--mono);color:var(--text-3);display:block}
.ix-logo{display:inline-flex;gap:12px;align-items:center;margin-top:12px;padding:14px 18px;border:1px solid var(--line);border-radius:12px;background:var(--surface);text-decoration:none;color:var(--text)}
.ix-logo .cap{margin-left:8px}
.ix-logo:hover{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-soft)}
@media (max-width:860px){.ix-top{grid-template-columns:1fr}}
</style></head>
<body class="t-light" id="b">
<div class="ix">
<header class="ix-top"><div>
<span class="brand">${MARK}FlowDrop</span>
<h1>Maquettes de la refonte</h1>
<p>${SCREENS.length} écrans, chacun en thème clair et sombre. Clique sur un écran pour le voir en grand. À valider avant tout développement.</p>
<ul class="dir">
<li>${I('compass')}<span><b>Une vraie appli de bureau.</b> Barre latérale Envoyer / Recevoir / Téléphones, comme les réglages de Windows 11 ou macOS. Trois destinations claires, et la place pour le mode Téléphone.</span></li>
<li>${I('circle-half')}<span><b>Bleu canard, et rien d’autre.</b> Une seule couleur d’accent sur des gris neutres. Elle marque l’action principale, la progression et le « c’est fait ». Le rouge est réservé aux erreurs.</span></li>
<li>${I('text-aa')}<span><b>La police du système.</b> Segoe UI Variable sur Windows, SF Pro sur Mac et iPhone : l’appli a l’air d’être chez elle. Chiffres alignés pour les tailles et pourcentages, police mono pour l’adresse et le code.</span></li>
<li>${I('circle-notch')}<span><b>L’anneau autour de l’avatar</b> est la signature : il porte l’attente, la progression et le résultat de chaque envoi, sans barre de plus.</span></li>
</ul></div>
<div class="spec">
<div class="lbl">Palette clair</div><div class="sw"><span style="background:#0b7a71;color:#fff">#0B7A71</span><span style="background:#e1f2ef">#E1F2EF</span><span style="background:#f4f5f6">#F4F5F6</span><span style="background:#16191c;color:#eceff1">#16191C</span><span style="background:#b8321f;color:#fff">#B8321F</span></div>
<div class="lbl">Palette sombre</div><div class="sw"><span style="background:#3fc8b7;color:#06231f">#3FC8B7</span><span style="background:#173a36;color:#b3bcc2">#173A36</span><span style="background:#15181b;color:#b3bcc2">#15181B</span><span style="background:#eceff1">#ECEFF1</span><span style="background:#ff8c7a;color:#2a1210">#FF8C7A</span></div>
<div class="lbl">Typographie</div><div class="typo">Envoyer à Jean-Baptiste</div><div class="mono" style="color:var(--text-2);margin-top:4px">${ADDR} · code ${PIN}</div>
<div class="lbl" style="margin-top:14px">Icônes</div><div style="font-size:24px;display:flex;gap:12px;color:var(--text-2)">${I('paper-plane-tilt')}${I('tray-arrow-down')}${I('device-mobile')}${I('broadcast')}${I('file-pdf')}${I('folder-simple')}</div><div class="small" style="margin-top:4px">Phosphor Icons (une seule famille)</div>
</div></header>
<div class="toolbar"><span class="lbl" style="margin:0">Vignettes</span><span class="seg" id="seg"><span class="on" data-t="light">${I('sun')}Clair</span><span data-t="dark">${I('moon')}Sombre</span></span></div>
<section class="ix-part"><h2>Logo</h2><p class="ix-intro">Trois pistes pour l’icône d’application et la marque, vues en barre des tâches, Dock, barre de titre et écran d’accueil iPhone.</p>
<a class="ix-logo" href="logos.html"><img src="logos/aller-retour/icone-app.svg" width="48" height="48" alt=""><img src="logos/onde-courte/icone-app.svg" width="48" height="48" alt=""><img src="logos/passage/icone-app.svg" width="48" height="48" alt=""><span class="cap"><span class="cid">LOGOS</span>Trois pistes de logo, à choisir</span></a></section>
${section('pc', 'Partie A · Application PC', 'Fenêtre 1040 × 680, redimensionnable (minimum conseillé 820 × 580 : la colonne des personnes passe alors sous la sélection).')}
${section('phone', 'Partie B · Page web sur iPhone (Safari)', 'Servie par le PC en mode Téléphone. Largeur 390 px, aucune installation.')}
</div>
<script>
document.querySelectorAll('#seg span').forEach(function(b){b.addEventListener('click',function(){
  var t=b.dataset.t;document.querySelectorAll('#seg span').forEach(function(x){x.classList.toggle('on',x===b)});
  document.getElementById('b').className='t-'+t;
  document.querySelectorAll('iframe[data-src]').forEach(function(f){f.src=f.dataset.src+'?t='+t+'#vignette-'+t;});
});});
</script>
</body></html>`;
writeFileSync(join(ROOT, 'index.html'), index);
console.log(SCREENS.length + ' écrans générés');
