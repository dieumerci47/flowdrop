// FlowDrop : 3 pistes de logo (phase maquette).
// Génère maquettes/logos/<piste>/icone-app.svg + marque.svg, et maquettes/logos.html.
// Lancer : node maquettes/_source/logos.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const f = (n) => +n.toFixed(2);

// Goutte à flancs droits : pointe T, centre C, rayon r (grille 16).
function drop([tx, ty], [cx, cy], r, bulge = 0.45) {
  const dx = tx - cx, dy = ty - cy, d = Math.hypot(dx, dy);
  const th = Math.atan2(dy, dx), a = Math.acos(r / d);
  const p1 = [cx + r * Math.cos(th + a), cy + r * Math.sin(th + a)];
  const p2 = [cx + r * Math.cos(th - a), cy + r * Math.sin(th - a)];
  // flancs légèrement bombés : point de contrôle au milieu du flanc, poussé vers l'extérieur
  const ctl = (p, sgn) => {
    const mx = (tx + p[0]) / 2, my = (ty + p[1]) / 2;
    const nx = -(p[1] - ty), ny = p[0] - tx, n = Math.hypot(nx, ny);
    return [mx + sgn * bulge * nx / n, my + sgn * bulge * ny / n];
  };
  const c1 = ctl(p1, -1), c2 = ctl(p2, 1);
  return `M${f(tx)} ${f(ty)}Q${f(c1[0])} ${f(c1[1])} ${f(p1[0])} ${f(p1[1])}A${r} ${r} 0 1 1 ${f(p2[0])} ${f(p2[1])}Q${f(c2[0])} ${f(c2[1])} ${f(tx)} ${f(ty)}Z`;
}

// Chaque piste : glyphe sur grille 16, en deux tons (p = principal, s = secondaire).
// `parts(p, s, ko)` rend le SVG intérieur ; ko = couleur de « découpe » (fond).
const PISTES = [
  {
    slug: 'aller-retour', nom: 'Aller-retour', lettre: 'A',
    phrase: 'Deux gouttes tête-bêche : un fichier part, un autre revient.',
    pourquoi: 'Garde la goutte d’aujourd’hui (continuité) et dit l’essentiel du produit : l’échange dans les deux sens, PC ↔ PC et PC ↔ iPhone. Formes pleines, aucune ligne fine : reste net en 16 px.',
    parts: (p, s) => `<path d="${drop([15, 4.6], [5.4, 4.6], 3.1)}" fill="${p}"/><path d="${drop([1, 11.4], [10.6, 11.4], 3.1)}" fill="${s}"/>`,
  },
  {
    slug: 'onde-courte', nom: 'Onde courte', lettre: 'B',
    phrase: 'Une goutte touche l’eau et ne fait qu’un seul rond : ça ne va pas loin.',
    pourquoi: 'Raconte « sans Internet, à portée de la salle » sans antenne ni ondes Wi-Fi. Un seul cercle, volontairement court : la portée locale. Le nom « Drop » devient littéral.',
    parts: (p, s, ko) => `<path d="M1.2 12.3a6.8 2.3 0 1 0 13.6 0a6.8 2.3 0 1 0 -13.6 0" fill="none" stroke="${s}" stroke-width="1.5"/><path d="${drop([8, 0.6], [8, 7.6], 3.5)}" fill="${p}" stroke="${ko}" stroke-width="1.6" paint-order="stroke"/>`,
  },
  {
    slug: 'passage', nom: 'Le passage', lettre: 'C',
    phrase: 'Deux appareils, et la goutte en train de passer de l’un à l’autre.',
    pourquoi: 'Montre le geste lui-même : d’un appareil à celui d’à côté, sans détour par un serveur. Les deux barres décalées évoquent deux écrans posés sur des tables voisines.',
    parts: (p, s, ko) => `<rect x="0.6" y="2.2" width="3" height="11.6" rx="1.5" fill="${s}"/><rect x="12.4" y="2.2" width="3" height="11.6" rx="1.5" fill="${s}"/><path d="${drop([2.6, 8], [10.6, 8], 3.3, 0.35)}" fill="${p}" stroke="${ko}" stroke-width="1.5" paint-order="stroke"/>`,
  },
];

const C = { teal: '#0B7A71', tealDeep: '#08675F', mint: '#9FE3D8', white: '#FFFFFF', tealDark: '#3FC8B7' };

// Glyphe dans une boîte de `size`, avec `pad` de marge, sur fond `bg` (pour la découpe).
const glyph = (pst, p, s, ko) => pst.parts(p, s, ko);

// Icône d'application 256 : tuile sarcelle, glyphe blanc + menthe.
function appIcon(pst) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <title>FlowDrop</title>
  <rect x="8" y="8" width="240" height="240" rx="56" fill="${C.teal}"/>
  <rect x="8.5" y="8.5" width="239" height="239" rx="55.5" fill="none" stroke="${C.tealDeep}" stroke-opacity=".6"/>
  <g transform="translate(48 48) scale(10)">${glyph(pst, C.white, C.mint, C.teal)}</g>
</svg>
`;
}
// Icône d'écran d'accueil iPhone 180 : pleine page (iOS arrondit lui-même).
function touchIcon(pst) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180"><rect width="180" height="180" fill="${C.teal}"/><g transform="translate(34 34) scale(7)">${glyph(pst, C.white, C.mint, C.teal)}</g></svg>`;
}
// Marque monochrome (barre de titre, favicon) : currentColor, découpe = var(--bg).
function mark(pst, cls = 'mark', ko = 'var(--side, #fff)') {
  return `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" aria-hidden="true">${glyph(pst, 'currentColor', 'currentColor', ko)}</svg>`;
}
const markFile = (pst) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16">
  <title>FlowDrop</title>
  ${glyph(pst, C.teal, C.teal, '#FFFFFF')}
</svg>
`;

for (const p of PISTES) {
  const dir = join(ROOT, 'logos', p.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'icone-app.svg'), appIcon(p));
  writeFileSync(join(dir, 'marque.svg'), markFile(p));
}

// ---------- page ----------
const img = (p, s) => `<img src="logos/${p.slug}/icone-app.svg" width="${s}" height="${s}" alt="">`;
const tuile = (p, s) => `<span class="tile" style="width:${s}px;height:${s}px">${img(p, s)}</span>`;
const dataUri = (svg) => 'data:image/svg+xml,' + encodeURIComponent(svg);
const ph = (n) => `<i class="ph ph-${n}" aria-hidden="true"></i>`;

// Voisins neutres (pas de vraies marques).
const voisinsWin = [['folder-simple', '#E8B931', '#5a4300'], ['globe', '#2F6FDE', '#fff'], ['note-pencil', '#6B7682', '#fff']];
const voisinsMac = [['smiley', '#3E8EF7', '#fff'], ['globe', '#F2F4F5', '#2F6FDE'], ['envelope-simple', '#3E8EF7', '#fff'], ['gear-six', '#8A9399', '#fff']];
const voisin = ([ic, bg, fg], s, r) => `<span class="nb" style="width:${s}px;height:${s}px;border-radius:${r}px;background:${bg};color:${fg};font-size:${s * 0.55}px">${ph(ic)}</span>`;

function taskbar(p, theme) {
  return `<div class="taskbar ${theme}"><span class="tb-start">${ph('windows-logo')}</span><span class="tb-search">${ph('magnifying-glass')}Rechercher</span>
  ${voisinsWin.map((v) => `<span class="tb-app">${voisin(v, 24, 5)}</span>`).join('')}
  <span class="tb-app on" title="FlowDrop">${img(p, 24)}<span class="tb-dot"></span></span>
  <span class="grow"></span><span class="tb-clock">10:24<br>13/12/2026</span></div>`;
}
function dock(p, theme) {
  return `<div class="dock ${theme}"><div class="dock-bar">${voisinsMac.slice(0, 2).map((v) => voisin(v, 48, 11)).join('')}
  <span class="dock-app">${img(p, 48)}<span class="dk-dot"></span><span class="dk-tip">FlowDrop</span></span>
  ${voisinsMac.slice(2).map((v) => voisin(v, 48, 11)).join('')}<span class="dk-sep"></span>${voisin(['trash', '#D9DEE2', '#5d666e'], 48, 11)}</div></div>`;
}
function titlebar(p, theme) {
  return `<div class="win-mini ${theme}"><div class="titlebar">${mark(p)}<span>FlowDrop</span><span class="grow"></span><span class="wc">${ph('minus')}</span><span class="wc">${ph('square')}</span><span class="wc close">${ph('x')}</span></div>
  <div class="win-body"><div class="side"><span class="ni on">${ph('paper-plane-tilt')}Envoyer</span><span class="ni">${ph('tray-arrow-down')}Recevoir</span><span class="ni">${ph('device-mobile')}Téléphones</span></div><div class="cnt"><b>Envoyer</b><span>Choisis des fichiers, puis clique sur une personne.</span></div></div></div>`;
}
function safari(p, theme) {
  const fav = (s) => `<img class="fav" src="${dataUri(markFile(p).replace(/#0B7A71/g, theme === 't-dark' ? '#3FC8B7' : '#0B7A71'))}" width="${s}" height="${s}" alt="">`;
  return `<div class="safari ${theme}"><div class="tabs"><span class="tab on">${fav(16)}<span>FlowDrop · Mode Téléphones</span></span><span class="tab">${ph('globe')}<span>Nouvel onglet</span></span></div>
  <div class="urlbar">${ph('lock-simple-open')}<span class="mono">192.168.43.27:8080</span></div></div>`;
}
function homescreen(p) {
  const apps = [['camera', '#3a4248', '#fff', 'Appareil photo'], ['image', '#ffffff', '#e2554c', 'Photos'], ['folder-simple', '#ffffff', '#2f7de0', 'Fichiers'], ['compass', '#ffffff', '#2f7de0', 'Safari']];
  const a = ([ic, bg, fg, l]) => `<span class="hs-app"><span class="hs-ic" style="background:${bg};color:${fg}">${ph(ic)}</span><span class="hs-l">${l}</span></span>`;
  return `<div class="home"><div class="hs-grid">${apps.map(a).join('')}
  <span class="hs-app"><img class="hs-ic" src="${dataUri(touchIcon(p))}" width="60" height="60" alt=""><span class="hs-l">FlowDrop</span></span>
  ${a(['calculator', '#1c1f22', '#ff9f0a', 'Calculette'])}${a(['note-pencil', '#ffffff', '#e8b931', 'Notes'])}${a(['clock', '#1c1f22', '#fff', 'Horloge'])}</div></div>`;
}

function section(p) {
  return `<section class="piste" id="${p.slug}">
<header class="p-head"><span class="p-l">${p.lettre}</span><div><h2>${p.nom}</h2><p class="p-phrase">${p.phrase}</p><p class="p-why">${p.pourquoi}</p></div>
<div class="p-files"><a href="logos/${p.slug}/icone-app.svg">${ph('file-svg')}icone-app.svg</a><a href="logos/${p.slug}/marque.svg">${ph('file-svg')}marque.svg</a></div></header>

<div class="row sizes">
  <div class="bg-l"><div class="lbl">Icône d’application · fond clair</div><div class="sz">${[256, 48, 32, 16].map((s) => `<figure>${tuile(p, s)}<figcaption>${s}</figcaption></figure>`).join('')}</div></div>
  <div class="bg-d"><div class="lbl">Fond sombre</div><div class="sz">${[256, 48, 32, 16].map((s) => `<figure>${tuile(p, s)}<figcaption>${s}</figcaption></figure>`).join('')}</div></div>
</div>

<div class="row marks">
  <div class="bg-l t-light"><div class="lbl">Marque seule</div><div class="mk">${[64, 32, 24, 16].map((s) => `<figure><span style="width:${s}px;height:${s}px;color:var(--accent);--side:var(--bg)">${mark(p, 'mk-svg', 'var(--bg)')}</span><figcaption>${s}</figcaption></figure>`).join('')}</div></div>
  <div class="bg-d t-dark"><div class="lbl">Marque seule</div><div class="mk">${[64, 32, 24, 16].map((s) => `<figure><span style="width:${s}px;height:${s}px;color:var(--accent);--side:var(--bg)">${mark(p, 'mk-svg', 'var(--bg)')}</span><figcaption>${s}</figcaption></figure>`).join('')}</div></div>
</div>

<div class="lbl">À la loupe : pixels réels, grossis 6 fois</div>
<div class="row loupe">${[['t-light', 16], ['t-light', 32], ['t-dark', 16], ['t-dark', 32]].map(([t, s]) => `<figure class="${t}"><canvas data-src="logos/${p.slug}/icone-app.svg" data-size="${s}" width="${s}" height="${s}" style="width:${s * 6}px;height:${s * 6}px"></canvas><figcaption>Icône ${s} px · ${t === 't-light' ? 'clair' : 'sombre'}</figcaption></figure>`).join('')}<figure class="t-light"><canvas data-mark="${p.slug}" data-size="16" width="16" height="16" style="width:96px;height:96px"></canvas><figcaption>Marque 16 px</figcaption></figure></div>
<div class="lbl">Barre des tâches Windows 11</div>
<div class="row two">${taskbar(p, 't-light')}${taskbar(p, 't-dark')}</div>
<div class="lbl">Dock macOS</div>
<div class="row two">${dock(p, 't-light')}${dock(p, 't-dark')}</div>
<div class="lbl">Barre de titre de FlowDrop</div>
<div class="row two">${titlebar(p, 't-light')}${titlebar(p, 't-dark')}</div>
<div class="lbl">Page iPhone : onglet Safari (favicon) et écran d’accueil (180 px)</div>
<div class="row iph">${safari(p, 't-light')}${safari(p, 't-dark')}${homescreen(p)}</div>
</section>`;
}

const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>FlowDrop · Trois pistes de logo</title>
<link rel="icon" href="logos/aller-retour/marque.svg">
<link rel="stylesheet" href="flowdrop.css?v=${Date.now().toString(36)}"><script src="https://unpkg.com/@phosphor-icons/web@2.1.1"></script>
<style>
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font)}
.lg{max-width:1240px;margin:0 auto;padding:36px 32px 90px}
.back{color:var(--text-2);text-decoration:none;display:inline-flex;gap:6px;align-items:center;font-size:14px}
.back:hover{color:var(--accent-text)}
.lg-top{display:grid;grid-template-columns:1.2fr 1fr;gap:40px;padding:14px 0 26px;border-bottom:1px solid var(--line)}
.lg-top h1{font:600 34px/1.1 var(--font-display);letter-spacing:-.02em;margin:0 0 10px}
.lg-top p{color:var(--text-2);line-height:1.55;margin:0 0 8px;max-width:62ch}
.cmp{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.cmp a{display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px 8px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface);text-decoration:none;color:var(--text);font-weight:600;font-size:14px}
.cmp a:hover{border-color:var(--accent)}
.cmp .cur{grid-column:1/-1;flex-direction:row;justify-content:center;font-weight:400;color:var(--text-2);padding:10px}
.cmp .cur .mark{width:16px;height:16px;color:var(--accent)}
.piste{padding:40px 0 10px;border-bottom:1px solid var(--line)}
.p-head{display:grid;grid-template-columns:44px 1fr auto;gap:16px;align-items:start;margin-bottom:22px}
.p-l{width:44px;height:44px;border-radius:12px;background:var(--accent-soft);color:var(--accent-text);display:grid;place-items:center;font:600 20px var(--font-display)}
.p-head h2{font:600 26px var(--font-display);margin:2px 0 6px;letter-spacing:-.01em}
.p-phrase{margin:0 0 6px;font-size:16px}
.p-why{margin:0;color:var(--text-2);line-height:1.55;max-width:70ch;font-size:14px}
.p-files{display:flex;flex-direction:column;gap:6px}
.p-files a{display:inline-flex;gap:6px;align-items:center;font:12px var(--mono);color:var(--text-2);text-decoration:none;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface)}
.p-files a:hover{border-color:var(--accent);color:var(--accent-text)}
.lbl{font-size:12px;font-weight:600;color:var(--text-3);text-transform:uppercase;letter-spacing:.06em;margin:18px 0 8px}
.row{display:grid;gap:14px}
.row.sizes,.row.marks,.row.two{grid-template-columns:1fr 1fr}
.row.iph{grid-template-columns:1fr 1fr 300px;align-items:start}
.bg-l,.bg-d{border-radius:12px;padding:6px 20px 18px;border:1px solid var(--line)}
.bg-l{background:#ffffff}.bg-d{background:#15181b;border-color:#30373c}
.bg-l .lbl{color:#646d75}.bg-d .lbl{color:#919ba2}
.sz,.mk{display:flex;align-items:flex-end;gap:26px}
.sz figure,.mk figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:6px}
.sz figcaption,.mk figcaption{font:11px var(--mono)}
.bg-l figcaption{color:#646d75}.bg-d figcaption{color:#919ba2}
.tile img{display:block}
.mk span{display:block}.mk-svg{width:100%;height:100%;display:block}
.sz figure:first-child .tile{width:160px!important;height:160px!important}.sz figure:first-child img{width:160px;height:160px}
.sz figure:first-child figcaption::after{content:" (affichée à 160)"}
/* barre des tâches */
.taskbar{display:flex;align-items:center;gap:4px;height:48px;padding:0 10px;border-radius:10px;font-size:12px;border:1px solid var(--line)}
.taskbar.t-light{background:#eef1f4;color:#1b1f22}.taskbar.t-dark{background:#202326;color:#eceff1;border-color:#30373c}
.taskbar>span{display:grid;place-items:center}
.tb-start,.tb-app{width:40px;height:40px;border-radius:6px;position:relative}
.tb-start{font-size:22px;color:#2f7de0}
.tb-search{display:flex!important;gap:6px;align-items:center;height:32px;padding:0 12px;border-radius:16px;margin:0 6px;font-size:12px;opacity:.85}
.t-light .tb-search{background:#fff;border:1px solid #dde1e4}.t-dark .tb-search{background:#2b2f33;border:1px solid #3a4146}
.tb-app.on{background:rgba(127,127,127,.16)}
.tb-dot{position:absolute;bottom:2px;left:50%;width:16px;height:3px;margin-left:-8px;border-radius:2px;background:var(--accent)}
.taskbar .grow{flex:1}.tb-clock{text-align:right;font-size:11px;line-height:1.3;display:block!important}
.nb{display:grid;place-items:center}
/* dock */
.dock{display:flex;justify-content:center;align-items:flex-end;padding:44px 12px 10px;border-radius:12px;border:1px solid var(--line)}
.dock.t-light{background:linear-gradient(#c9d6dd,#e6ecef)}.dock.t-dark{background:linear-gradient(#1e2a30,#11171a);border-color:#30373c}
.dock-bar{display:flex;align-items:flex-end;gap:8px;padding:6px 8px 8px;border-radius:18px}
.t-light .dock-bar{background:rgba(255,255,255,.55);border:1px solid rgba(255,255,255,.7)}.t-dark .dock-bar{background:rgba(40,46,50,.7);border:1px solid rgba(255,255,255,.08)}
.dock-app{position:relative;display:block;width:48px;height:48px}
.dock-app img{display:block}
.dk-dot{position:absolute;bottom:-6px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:50%}
.t-light .dk-dot{background:#2b3134}.t-dark .dk-dot{background:#e0e5e8}
.dk-tip{position:absolute;top:-34px;left:50%;transform:translateX(-50%);font-size:12px;padding:3px 9px;border-radius:6px;white-space:nowrap}
.t-light .dk-tip{background:#f4f5f6;color:#16191c;box-shadow:0 1px 3px rgba(0,0,0,.2)}.t-dark .dk-tip{background:#2b3134;color:#eceff1}
.dk-sep{width:1px;height:44px;margin:0 2px;align-self:center}
.t-light .dk-sep{background:rgba(0,0,0,.15)}.t-dark .dk-sep{background:rgba(255,255,255,.15)}
/* fenêtre mini */
.win-mini{border-radius:10px;overflow:hidden;border:1px solid var(--line);background:var(--bg);color:var(--text)}
.win-mini .titlebar{height:36px}
.win-body{display:flex;height:96px}
.win-body .side{width:150px;background:var(--side);padding:8px;display:flex;flex-direction:column;gap:2px;font-size:13px}
.ni{display:flex;gap:8px;align-items:center;padding:5px 8px;border-radius:6px;color:var(--text-2)}
.ni.on{background:var(--surface);color:var(--text);box-shadow:var(--shadow-1)}.ni.on i{color:var(--accent)}
.win-body .cnt{padding:14px 18px;display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--text-2)}
.win-body .cnt b{font:600 20px var(--font-display);color:var(--text)}
/* safari */
.safari{border-radius:12px;overflow:hidden;border:1px solid var(--line);background:var(--side);color:var(--text)}
.tabs{display:flex;gap:4px;padding:8px 8px 0}
.tab{display:flex;gap:7px;align-items:center;padding:7px 10px;border-radius:8px 8px 0 0;font-size:12px;color:var(--text-2);max-width:220px;white-space:nowrap;overflow:hidden}
.tab.on{background:var(--surface);color:var(--text)}.tab i{font-size:15px}
.fav{flex:none}
.urlbar{display:flex;gap:8px;align-items:center;margin:0;padding:12px 14px;background:var(--surface);font-size:13px;color:var(--text-2)}
.urlbar .mono{color:var(--text)}
/* écran d'accueil */
.home{border-radius:22px;padding:22px 18px;background:linear-gradient(160deg,#2c4a52,#7a9a8f 55%,#d9c9a8);}
.hs-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px 10px}
.hs-app{display:flex;flex-direction:column;align-items:center;gap:5px}
.hs-ic{width:56px;height:56px;border-radius:13px;display:grid;place-items:center;font-size:30px;overflow:hidden}
img.hs-ic{display:block}
.hs-l{font-size:11px;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.4)}
.reco{margin:34px 0 0;padding:20px 22px;border-radius:12px;background:var(--surface);border:1px solid var(--line);border-left:4px solid var(--accent);line-height:1.55}
.reco h2{font:600 20px var(--font-display);margin:0 0 6px}
.reco p{margin:0 0 6px;color:var(--text-2)}
.row.loupe{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end}
.loupe figure{margin:0;padding:12px;border-radius:12px;border:1px solid var(--line);background:var(--bg);display:flex;flex-direction:column;align-items:center;gap:6px}
.loupe canvas{image-rendering:pixelated;display:block}
.loupe figcaption{font:11px var(--mono);color:var(--text-3)}
@media (max-width:980px){.lg-top,.row.sizes,.row.marks,.row.two,.row.iph{grid-template-columns:1fr}}
</style></head>
<body class="t-light">
<div class="lg">
<a class="back" href="index.html">${ph('arrow-left')}Toutes les maquettes</a>
<header class="lg-top"><div>
<h1>Trois pistes de logo</h1>
<p>Aujourd’hui la barre de titre montre une goutte, et l’exécutable Windows a l’icône Electron par défaut. Voici trois directions, dessinées à la main en SVG, dans la charte validée : sarcelle <span class="mono">#0B7A71</span> en clair, <span class="mono">#3FC8B7</span> en sombre, rien d’autre.</p>
<p>Chaque piste a deux formes : <b>l’icône d’application</b> (tuile sarcelle, glyphe blanc et menthe <span class="mono">#9FE3D8</span>) pour la barre des tâches, le Dock et l’écran d’accueil ; et <b>la marque</b> (une seule couleur) pour la barre de titre et le favicon. Les tailles 16 et 32 sont affichées telles quelles, sans retouche : c’est là qu’on voit si ça tient.</p>
</div>
<div class="cmp">
${PISTES.map((p) => `<a href="#${p.slug}">${img(p, 72)}<span>${p.lettre} · ${p.nom}</span></a>`).join('')}
<span class="cur">Actuel :<svg class="mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2c2.7 3.1 4.6 5.7 4.6 8.3a4.6 4.6 0 0 1-9.2 0C3.4 6.9 5.3 4.3 8 1.2z" fill="currentColor"/><path d="M5.9 9.6a2.1 2.1 0 0 0 2.1 2.1" stroke="var(--bg)" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>la goutte seule, sans icône d’application</span>
</div></header>
${PISTES.map(section).join('\n')}
<div class="reco"><h2>Recommandation : B · Onde courte</h2>
<p>C’est la plus nette à toutes les tailles : à 16 px on voit encore une goutte posée sur un rond, sur fond clair comme sombre. Elle garde la goutte que l’appli montre déjà, et l’unique cercle dit « ça reste dans la salle » sans ressembler à une icône Wi-Fi. Dans le Dock et sur l’écran d’accueil, c’est la seule qui se reconnaît d’un coup d’œil à côté des autres applis.</p>
<p>A tient bien en 32 px et plus, mais en 16 px les deux gouttes se touchent presque et l’ensemble peut se lire comme un « S ». C raconte bien le geste, mais à petite taille elle devient « | ◂ | ».</p></div>
</div>
<script>
var MARKS=${JSON.stringify(Object.fromEntries(PISTES.map((p) => [p.slug, dataUri(markFile(p))])))};
document.querySelectorAll('canvas').forEach(function(c){
  var n=+c.dataset.size, im=new Image();
  im.onload=function(){var x=c.getContext('2d');x.fillStyle=getComputedStyle(c.parentNode).backgroundColor;x.fillRect(0,0,n,n);x.drawImage(im,0,0,n,n);};
  im.src=c.dataset.src||MARKS[c.dataset.mark];
});
</script>
</body></html>`;

writeFileSync(join(ROOT, 'logos.html'), html);
console.log('logos.html + ' + PISTES.length * 2 + ' SVG générés');
