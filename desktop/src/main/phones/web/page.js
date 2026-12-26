/* Page web FlowDrop (iPhone / Safari). Autonome : aucune ressource externe. ICONS est injecté avant ce script. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var pcMeta = document.querySelector('meta[name="fd-pc"]');
  var PC_DEFAULT = pcMeta ? pcMeta.getAttribute('content') || 'ce PC' : 'ce PC';
  // Nom du réseau FlowDrop créé par le PC (public : c'est un SSID diffusé) ; vide si la page n'est pas servie par ce réseau.
  var netMeta = document.querySelector('meta[name="fd-net"]');
  var NET_SSID = netMeta ? netMeta.getAttribute('content') || '' : '';
  function seenNet() { try { return window.localStorage.getItem('fd_netintro') === NET_SSID; } catch (e) { return false; } }
  function markNet() { try { window.localStorage.setItem('fd_netintro', NET_SSID); } catch (e) { /* ignore */ } }
  var SS = window.sessionStorage;
  var qs = new URLSearchParams(location.search);
  var TOKEN = qs.get('t') || '';
  if (TOKEN) {
    // Le jeton ne reste ni dans l'adresse ni dans l'historique.
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
  }

  var S = {
    view: 'boot',
    name: SS.getItem('fd_name') || '',
    code: '',
    token: TOKEN,
    session: SS.getItem('fd_session') || '',
    pc: PC_DEFAULT,
    pcFiles: [],
    others: [],
    relay: true,
    conn: 'ok',
    retryIn: 0,
    joinAbort: null,
    badCode: false,
    reason: '',
    queue: [],
    batch: '',
    xhr: null,
    cancelled: false,
    toast: null,
    fresh: {},
    seen: null,
    sheet: false,
    pendingDl: null,
    errMsg: '',
    net: null, // { ssid, pass } : donné par le PC une fois la demande acceptée (le mot de passe n'est jamais dans la page publique)
  };
  var es = null;
  var retryTimer = null;
  var wake = null;
  var renderTimer = null;

  // ───────── utilitaires ─────────
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, String(v));
      }
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function ic(name) {
    var s = h('span', { class: 'i', 'aria-hidden': 'true' });
    s.innerHTML = ICONS[name] || ''; // icônes embarquées, aucune donnée externe
    return s;
  }
  function fmt(n) {
    var u = ['o', 'Ko', 'Mo', 'Go', 'To'], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return n.toLocaleString('fr-FR', { maximumFractionDigits: i <= 1 ? 0 : 1 }) + ' ' + u[i];
  }
  function extOf(n) { var m = /\.([A-Za-z0-9]+)$/.exec(n); return m ? m[1].toLowerCase() : ''; }
  var IMG = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'avif', 'bmp'];
  var VID = ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm'];
  function isMedia(n) { var e = extOf(n); return IMG.indexOf(e) >= 0 || VID.indexOf(e) >= 0; }
  function fileIcon(n, folder) {
    if (folder) return 'folder-simple';
    var e = extOf(n);
    if (IMG.indexOf(e) >= 0) return 'file-image';
    if (VID.indexOf(e) >= 0) return 'file-video';
    var m = { pdf: 'file-pdf', doc: 'file-doc', docx: 'file-doc', ppt: 'file-ppt', pptx: 'file-ppt', zip: 'file-zip', rar: 'file-zip', m4a: 'file-audio', mp3: 'file-audio', wav: 'file-audio', txt: 'file-text' };
    return m[e] || 'file';
  }
  function ficon(n) { return h('span', { class: 'ficon' }, ic(fileIcon(n))); }
  function ini(n) { return (n.trim().slice(0, 1) || '?').toUpperCase(); }
  function rand() {
    var a = new Uint8Array(9);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'X-FlowDrop-Session': S.session }, opts.headers || {});
    opts.credentials = 'same-origin';
    return fetch(path, opts);
  }
  function go(view) { S.view = view; render(); }
  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () { renderTimer = null; render(); }, 120);
  }

  // ───────── briques d'écran ─────────
  var MARK = '<svg class="mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M15 4.6Q10.85 6.49 6.4 7.53A3.1 3.1 0 1 1 6.4 1.67Q10.85 2.71 15 4.6Z" fill="currentColor"/><path d="M1 11.4Q5.15 9.51 9.6 8.47A3.1 3.1 0 1 1 9.6 14.33Q5.15 13.29 1 11.4Z" fill="currentColor" fill-opacity=".55"/></svg>';
  function wtop(showPc) {
    var logo = h('span');
    logo.innerHTML = MARK;
    var chip = null;
    if (showPc) {
      chip = h('span', { class: 'pcchip' + (S.conn === 'ok' ? '' : ' off') }, h('span', { class: 'live' }), h('span', { class: 't' }, 'PC de ' + S.pc));
    }
    return h('div', { class: 'wtop' }, logo.firstChild, h('b', null, 'FlowDrop'), h('span', { class: 'grow' }), chip);
  }
  function back(label, to) {
    return h('button', { class: 'backl', onclick: function () { go(to); } }, ic('caret-left-bold'), label);
  }
  function wbtn(label, cls, onclick, icon) {
    return h('button', { class: 'wbtn ' + (cls || ''), onclick: onclick }, icon ? ic(icon) : null, label);
  }
  function ring(pct) {
    var c = 2 * Math.PI * 19;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '44'); svg.setAttribute('height', '44');
    ['trk', 'val'].forEach(function (k) {
      var ci = document.createElementNS(ns, 'circle');
      ci.setAttribute('class', k); ci.setAttribute('cx', '22'); ci.setAttribute('cy', '22'); ci.setAttribute('r', '19');
      if (k === 'val') ci.setAttribute('stroke-dasharray', (c * pct) / 100 + ' ' + c);
      svg.appendChild(ci);
    });
    return h('span', { class: 'ring-s', role: 'img', 'aria-label': pct + ' %' }, svg, String(pct));
  }
  function stateIco(kind, icon) { return h('span', { class: 'state-ico ' + kind }, ic(icon)); }

  // ───────── écrans ─────────
  function vBoot() { return h('div', { class: 'center-state' }, h('p', { class: 'small' }, 'Chargement…')); }

  // B17 : une seule fois, quand le PC a créé le réseau (avant le prénom).
  function vNetIntro() {
    return [
      wtop(false),
      h('h1', { class: 'ph-h1' }, 'Tu es sur le Wi-Fi du PC de ' + S.pc),
      h('div', { class: 'card netid', style: 'margin:8px 0 14px' }, h('span', { class: 'ni' }, ic('wifi-high-bold')), h('div', null, h('b', null, NET_SSID), h('span', null, 'Créé par FlowDrop, sans Internet'))),
      h('div', { class: 'card' },
        h('div', { class: 'howto' }, h('span', { class: 'hi' }, ic('globe-simple')), h('div', null, h('b', null, 'Pas d’Internet, c’est normal'), h('p', null, 'Tant que tu es sur ce Wi-Fi, les autres applis n’ont pas Internet. FlowDrop marche quand même.'))),
        h('div', { class: 'howto' }, h('span', { class: 'hi' }, ic('warning-circle')), h('div', null, h('b', null, '« Pas de connexion Internet »'), h('p', null, 'iOS l’écrit sous le nom du Wi-Fi. Ignore-le et ne change pas de Wi-Fi.'))),
        h('div', { class: 'howto' }, h('span', { class: 'hi' }, ic('arrow-u-up-left')), h('div', null, h('b', null, 'Après la séance'), h('p', null, 'Réglages › Wi-Fi : reprends ton Wi-Fi habituel.')))),
      h('div', { class: 'push' }, wbtn('Continuer', 'primary', function () { markNet(); go(S.token ? 'name' : 'code'); })),
    ];
  }

  function vName() {
    var input = h('input', { id: 'fd-name', class: 'winput', type: 'text', maxlength: '32', autocomplete: 'given-name', autocapitalize: 'words', enterkeyhint: 'go', value: S.name, 'aria-label': 'Ton prénom' });
    input.addEventListener('input', function () { S.name = input.value; btn.disabled = !input.value.trim(); });
    var btn = wbtn('Demander à rejoindre', 'primary', function () { join(); });
    btn.disabled = !S.name.trim();
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && input.value.trim()) join(); });
    setTimeout(function () { try { input.focus(); } catch (e) { /* ignore */ } }, 50);
    return [
      wtop(false),
      h('h1', { class: 'ph-h1' }, 'Rejoindre le PC de ' + S.pc),
      h('p', { class: 'ph-lead' }, 'Indique ton prénom pour que ' + S.pc + ' te reconnaisse sur son écran.'),
      h('div', { class: 'wfield' }, h('label', { for: 'fd-name' }, 'Ton prénom'), input, h('p', { class: 'help' }, 'Visible seulement pendant cette séance.')),
      h('div', { class: 'push' }, btn),
    ];
  }
  // La saisie du prénom a un id pour son label.
  function vCode() {
    var input = h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '4', autocomplete: 'one-time-code', 'aria-label': 'Code à 4 chiffres', value: S.code });
    var digits = h('div', { class: 'digits' + (S.badCode ? ' err' : '') });
    var btn = wbtn('Valider le code', 'primary', function () { submitCode(input.value); });
    function paint() {
      var v = input.value.replace(/\D/g, '').slice(0, 4);
      if (v !== input.value) input.value = v;
      S.code = v;
      digits.replaceChildren.apply(digits, [0, 1, 2, 3].map(function (i) { return h('span', { class: i === v.length ? 'cur' : '' }, v[i] || ''); }));
      btn.disabled = v.length !== 4;
    }
    input.addEventListener('input', function () { S.badCode = false; paint(); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && input.value.length === 4) submitCode(input.value); });
    paint();
    setTimeout(function () { try { input.focus(); } catch (e) { /* ignore */ } }, 50);
    var invalid = S.reason === 'invalid';
    return [
      wtop(false),
      stateIco(invalid ? 'bad' : '', invalid ? 'link-break-bold' : 'desktop'),
      h('h1', { class: 'ph-h1' }, invalid ? 'Ce lien ne marche plus' : 'Entre le code du PC'),
      h('p', { class: 'ph-lead' }, invalid
        ? 'Le code a peut-être changé sur le PC. Scanne à nouveau le QR code, ou tape le code affiché.'
        : 'Tape le code à 4 chiffres affiché sur l’écran du PC.'),
      h('div', { class: 'digits-wrap' }, digits, input),
      S.badCode ? h('p', { class: 'help err' }, ic('warning-circle-fill'), 'Ce code ne correspond pas. Regarde l’écran du PC.') : null,
      S.reason === 'too-many' ? h('p', { class: 'help err' }, ic('warning-circle-fill'), 'Trop d’essais. Attends une minute puis réessaie.') : null,
      h('div', { class: 'push' }, btn),
    ];
  }
  function vWait() {
    return [
      wtop(false),
      h('div', { class: 'center-state' },
        stateIco('wait', 'desktop'),
        h('h1', { class: 'ph-h1' }, 'En attente du PC'),
        h('p', { class: 'ph-lead' }, S.pc + ' doit accepter ta demande sur son ordinateur.'),
        h('div', { class: 'card', style: 'padding:14px 16px;width:100%' }, h('div', { class: 'small' }, 'Tu apparais comme'), h('b', { style: 'font-size:17px' }, S.name))),
      wbtn('Annuler la demande', 'ghost', function () { if (S.joinAbort) S.joinAbort.abort(); S.joinAbort = null; go(S.token || S.code ? 'name' : 'code'); }),
    ];
  }
  function vRefused() {
    var timeout = S.reason === 'timeout';
    return [
      wtop(false),
      h('div', { class: 'center-state' },
        stateIco('bad', 'x-bold'),
        h('h1', { class: 'ph-h1' }, timeout ? 'Pas de réponse' : 'Demande refusée'),
        h('p', { class: 'ph-lead' }, timeout
          ? 'Personne n’a répondu sur le PC de ' + S.pc + '. Préviens-le, puis réessaie.'
          : 'Le PC de ' + S.pc + ' n’a pas accepté. Vérifie avec lui que c’est bien toi, puis réessaie.')),
      wbtn('Réessayer', 'primary', function () { go(S.token || S.code ? 'name' : 'code'); }),
    ];
  }
  function vRemoved() {
    return [
      wtop(false),
      h('div', { class: 'center-state' },
        stateIco('bad', 'link-break-bold'),
        h('h1', { class: 'ph-h1' }, S.reason === 'removed' ? 'Tu as été déconnecté' : 'Cette séance est terminée'),
        h('p', { class: 'ph-lead' }, S.reason === 'removed'
          ? 'Le PC t’a retiré de la liste. Demande-lui de te laisser rejoindre à nouveau.'
          : 'Le lien a expiré ou le PC a été relancé. Scanne à nouveau le QR code, ou tape le nouveau code.')),
      wbtn('Rejoindre', 'primary', function () { forget(); S.reason = ''; go('code'); }),
    ];
  }

  function unseen(list) { return list.filter(function (f) { return f.state === 'none'; }).length; }
  function vHome() {
    var others = {};
    S.others.forEach(function (f) { others[f.from] = 1; });
    var names = Object.keys(others);
    var otherTxt = names.length === 0 ? 'Rien pour l’instant' : 'De ' + (names.length > 2 ? names.slice(0, 2).join(', ') + ' et ' + (names.length - 2) + ' autre' + (names.length > 3 ? 's' : '') : names.join(' et '));
    var pcN = S.pcFiles.length;
    var pick = h('input', { type: 'file', multiple: true, class: 'hidden', 'aria-hidden': 'true' });
    pick.addEventListener('change', function () { if (pick.files && pick.files.length) startUpload(Array.prototype.slice.call(pick.files)); pick.value = ''; });
    return [
      wtop(true),
      h('h1', { class: 'ph-h1' }, 'Salut ' + S.name),
      h('p', { class: 'ph-lead' }, 'Tu es connecté au PC de ' + S.pc + '.'),
      h('div', { class: 'stack' },
        h('button', { class: 'card action hero', onclick: function () { pick.click(); } },
          h('span', { class: 'ai' }, ic('paper-plane-tilt-fill')),
          h('div', null, h('b', null, 'Envoyer au PC'), h('span', { class: 's' }, 'Photos, vidéos, documents')),
          h('span', { class: 'chev' }, ic('caret-right-bold'))),
        h('button', { class: 'card action', onclick: function () { markSeen(); go('pc'); } },
          h('span', { class: 'ai' }, ic('desktop')),
          h('div', null, h('b', null, 'Fichiers du PC'), h('span', { class: 's' }, pcN === 0 ? 'Rien pour l’instant' : pcN + ' fichier' + (pcN > 1 ? 's' : '') + ' proposé' + (pcN > 1 ? 's' : '') + ' par ' + S.pc)),
          unseen(S.pcFiles) ? h('span', { class: 'badge' }, String(unseen(S.pcFiles))) : h('span', { class: 'chev' }, ic('caret-right-bold'))),
        S.relay ? h('button', { class: 'card action', onclick: function () { go('others'); } },
          h('span', { class: 'ai' }, ic('device-mobile')),
          h('div', null, h('b', null, 'Fichiers des autres téléphones'), h('span', { class: 's' }, otherTxt)),
          unseen(S.others) ? h('span', { class: 'badge' }, String(unseen(S.others))) : h('span', { class: 'chev' }, ic('caret-right-bold'))) : null),
      pick,
      h('div', { class: 'push note warn' }, ic('info'), h('span', null, 'Garde cette page ouverte pendant les transferts.')),
    ];
  }

  function dlRow(f, cls) {
    var right;
    var meta = fmt(f.size);
    var mcls = '';
    if (f.state === 'done') { right = h('span', { class: 'dl done', title: 'Téléchargé' }, ic('check-circle-fill')); meta += ' · téléchargé'; mcls = 'acc'; }
    else if (f.state === 'downloading') { right = ring(f.pct); meta = fmt(Math.round(f.size * f.pct / 100)) + ' sur ' + fmt(f.size); }
    else if (f.state === 'failed') {
      right = h('button', { class: 'dl', 'aria-label': 'Réessayer ' + f.name, onclick: function () { download(f); } }, ic('arrow-clockwise-bold'));
      meta = 'Arrêté à ' + f.pct + ' % · vérifie qu’il te reste ' + fmt(f.size) + ' de libre sur ton iPhone'; mcls = 'bad';
    }
    else {
      right = h('button', { class: 'dl', 'aria-label': 'Télécharger ' + f.name, onclick: function () { download(f); } }, ic('arrow-down-bold'));
      if (f.fresh) { meta = 'Nouveau · ' + meta; mcls = 'acc'; }
      else if (VID.indexOf(extOf(f.name)) >= 0) meta += ' · vidéo';
    }
    if (f.folder) meta += ' · dans ' + f.folder;
    return h('li', { class: 'wrow ' + (cls || '') }, ficon(f.name), h('div', { class: 'mid' }, h('div', { class: 'n' }, f.name), h('div', { class: 'm ' + mcls }, meta)), right);
  }
  function vPc() {
    var files = S.pcFiles.map(function (f) { return Object.assign({ fresh: !!S.fresh[f.id] }, f); });
    return [
      wtop(true),
      back('Accueil', 'home'),
      h('h1', { class: 'ph-h1' }, 'Fichiers du PC'),
      h('p', { class: 'ph-lead', style: 'margin-bottom:12px' }, 'Proposés par ' + S.pc + '. Touche la flèche pour télécharger.'),
      files.length
        ? h('ul', { class: 'card wlist' }, files.map(function (f) { return dlRow(f, S.fresh[f.id] && f.state === 'none' ? 'new' : ''); }))
        : h('div', { class: 'card', style: 'padding:18px' }, h('b', null, 'Rien pour l’instant'), h('p', { class: 'small', style: 'margin:4px 0 0' }, 'Les fichiers que le PC te propose apparaîtront ici, en direct.')),
      h('button', { class: 'link', style: 'margin:16px 4px 0', onclick: function () { S.sheet = true; render(); } }, ic('images'), 'Enregistrer une photo ou une vidéo dans Photos'),
      h('p', { class: 'small push', style: 'margin:12px 4px 0' }, 'Les fichiers téléchargés vont dans l’app Fichiers, dossier Téléchargements.'),
    ];
  }
  function vOthers() {
    var groups = {};
    var order = [];
    S.others.forEach(function (f) { if (!groups[f.from]) { groups[f.from] = []; order.push(f.from); } groups[f.from].push(f); });
    var body = order.length ? order.map(function (n) {
      return [h('div', { class: 'sec-t' }, h('span', { class: 'av' }, ini(n)), 'De ' + n), h('ul', { class: 'card wlist' }, groups[n].map(function (f) { return dlRow(f, ''); }))];
    }) : h('div', { class: 'card', style: 'padding:18px;margin-top:12px' }, h('b', null, 'Rien pour l’instant'), h('p', { class: 'small', style: 'margin:4px 0 0' }, 'Ce que les autres téléphones envoient au PC apparaîtra ici.'));
    return [
      wtop(true),
      back('Accueil', 'home'),
      h('h1', { class: 'ph-h1' }, 'Des autres téléphones'),
      h('p', { class: 'ph-lead', style: 'margin-bottom:4px' }, 'Envoyés au PC de ' + S.pc + ' par la classe.'),
      body,
      h('p', { class: 'small push', style: 'margin:16px 4px 0' }, 'Les fichiers téléchargés vont dans l’app Fichiers, dossier Téléchargements.'),
    ];
  }

  function totals() {
    var tot = 0, sent = 0, done = 0;
    S.queue.forEach(function (q) { tot += q.size; sent += q.state === 'done' ? q.size : q.sent; if (q.state === 'done') done++; });
    return { tot: tot, sent: sent, done: done, pct: tot ? Math.min(100, Math.round(sent / tot * 100)) : 100 };
  }
  function upRow(q) {
    var right, meta, cls = '', bar = null;
    if (q.state === 'done') { right = h('span', { class: 'dl done' }, ic('check-circle-fill')); meta = fmt(q.size) + ' · envoyé'; cls = 'acc'; }
    else if (q.state === 'active') { var p = q.size ? Math.round(q.sent / q.size * 100) : 0; right = ring(Math.min(99, p)); meta = fmt(q.sent) + ' sur ' + fmt(q.size); }
    else if (q.state === 'error') { right = h('span'); meta = 'Pas envoyé'; cls = 'bad'; }
    else { right = h('span', { class: 'small' }, 'En attente'); meta = fmt(q.size); }
    return h('li', { class: 'wrow' }, ficon(q.name), h('div', { class: 'mid' }, h('div', { class: 'n' }, q.name), h('div', { class: 'm ' + cls }, meta), bar), right);
  }
  function vSending() {
    var t = totals();
    return [
      wtop(true),
      h('h1', { class: 'ph-h1' }, 'Envoi au PC'),
      h('p', { class: 'ph-lead tnum', style: 'margin-bottom:8px' }, t.done + ' sur ' + S.queue.length + ' fichier' + (S.queue.length > 1 ? 's' : '') + ' · ' + t.pct + ' %'),
      h('div', { class: 'bar', style: 'margin:0 0 16px;height:6px' }, h('span', { style: 'width:' + t.pct + '%' })),
      h('ul', { class: 'card wlist' }, S.queue.map(upRow)),
      h('div', { class: 'note', style: 'margin-top:14px' }, ic('lock-simple-open'), h('span', null, h('b', null, 'Garde cette page ouverte.'), ' Si tu verrouilles l’iPhone ou changes d’appli, l’envoi s’arrête.')),
      h('div', { class: 'push', style: 'padding-top:14px' }, wbtn('Annuler l’envoi', 'danger', cancelUpload)),
    ];
  }
  function vSent() {
    var t = totals();
    return [
      wtop(true),
      stateIco('acc', 'check-bold'),
      h('h1', { class: 'ph-h1' }, 'C’est arrivé sur le PC'),
      h('p', { class: 'ph-lead' }, S.queue.length + ' fichier' + (S.queue.length > 1 ? 's' : '') + ' envoyé' + (S.queue.length > 1 ? 's' : '') + ' à ' + S.pc + ', ' + fmt(t.tot) + '.'),
      h('ul', { class: 'card wlist' }, S.queue.map(function (q) { return h('li', { class: 'wrow' }, ficon(q.name), h('div', { class: 'mid' }, h('div', { class: 'n' }, q.name), h('div', { class: 'm' }, fmt(q.size))), h('span')); })),
      h('div', { class: 'push stack', style: 'padding-top:14px' }, pickButton('Envoyer d’autres fichiers', 'primary'), wbtn('Retour à l’accueil', 'ghost', function () { go('home'); })),
    ];
  }
  function pickButton(label, cls) {
    var pick = h('input', { type: 'file', multiple: true, class: 'hidden', 'aria-hidden': 'true' });
    pick.addEventListener('change', function () { if (pick.files && pick.files.length) startUpload(Array.prototype.slice.call(pick.files)); pick.value = ''; });
    var b = wbtn(label, cls, function () { pick.click(); });
    return h('div', null, b, pick);
  }
  function vSendErr() {
    var left = S.queue.filter(function (q) { return q.state !== 'done'; });
    var cur = S.queue.filter(function (q) { return q.state === 'error'; })[0];
    return [
      wtop(true),
      stateIco('bad', 'warning-bold'),
      h('h1', { class: 'ph-h1' }, 'L’envoi s’est arrêté'),
      h('p', { class: 'ph-lead' }, S.errMsg || ('La connexion au PC a été coupée' + (cur ? ' pendant ' + cur.name : '') + '.')),
      h('ul', { class: 'card wlist' }, S.queue.map(function (q) { return h('li', { class: 'wrow' }, ficon(q.name), h('div', { class: 'mid' }, h('div', { class: 'n' }, q.name), h('div', { class: 'm ' + (q.state === 'done' ? 'acc' : 'bad') }, q.state === 'done' ? 'Arrivé sur le PC' : 'Pas envoyé')), h('span')); })),
      h('div', { class: 'push stack', style: 'padding-top:14px' },
        wbtn('Renvoyer les ' + left.length + ' fichier' + (left.length > 1 ? 's' : ''), 'primary', function () { retryUpload(); }),
        wbtn('Retour à l’accueil', 'ghost', function () { go('home'); })),
    ];
  }
  function vCancelled() {
    var done = S.queue.filter(function (q) { return q.state === 'done'; });
    var left = S.queue.length - done.length;
    var txt = done.length === 0
      ? 'Rien n’a été envoyé sur le PC.'
      : (done.length === 1 ? done[0].name + ' était déjà arrivé' : done.length + ' fichiers étaient déjà arrivés') + ' sur le PC. ' + (left > 1 ? 'Les ' + left + ' autres n’ont pas été envoyés.' : 'Le dernier n’a pas été envoyé.');
    return [
      wtop(true),
      h('div', { class: 'center-state' },
        stateIco('', 'x-bold'),
        h('h1', { class: 'ph-h1' }, S.reason === 'pc' ? 'Annulé par le PC' : 'Envoi annulé'),
        h('p', { class: 'ph-lead' }, txt)),
      h('div', { class: 'stack' }, pickButton('Choisir des fichiers', 'primary'), wbtn('Retour à l’accueil', 'ghost', function () { go('home'); })),
    ];
  }
  // B18 : le téléphone a quitté le réseau FlowDrop (souvent reparti sur un Wi-Fi connu qui a Internet).
  function vLostNet() {
    var ssid = S.net ? S.net.ssid : NET_SSID;
    var pass = S.net ? S.net.pass : '';
    return [
      wtop(true),
      stateIco('', 'wifi-slash-bold'),
      h('h1', { class: 'ph-h1' }, 'Tu n’es plus sur ' + ssid),
      h('p', { class: 'ph-lead' }, 'Ton iPhone est sûrement reparti sur un autre Wi-Fi.'),
      h('ol', { class: 'card olist' },
        h('li', null, h('span', { class: 'num' }, '1'), h('span', null, 'Ouvre Réglages › Wi-Fi')),
        h('li', null, h('span', { class: 'num' }, '2'), h('span', null, 'Choisis ', h('b', null, ssid), pass ? h('small', null, 'Mot de passe : ', h('span', { class: 'mono', style: 'color:var(--text)' }, pass)) : null)),
        h('li', null, h('span', { class: 'num' }, '3'), h('span', null, 'Reviens ici', h('small', null, 'La page se reconnecte toute seule.')))),
      h('p', { class: 'small tnum', style: 'margin:12px 4px 0' }, (S.retryIn > 0 ? 'Nouvel essai automatique dans ' + S.retryIn + ' s.' : 'Nouvel essai en cours…') + ' Ce que tu as déjà téléchargé reste dans Fichiers.'),
      h('div', { class: 'push' }, wbtn('Réessayer maintenant', 'primary', function () { checkNow(); })),
    ];
  }
  function vLost() {
    if (S.net || NET_SSID) return vLostNet();
    return [
      wtop(true),
      h('div', { class: 'center-state' },
        stateIco('', 'wifi-slash-bold'),
        h('h1', { class: 'ph-h1' }, 'Connexion au PC perdue'),
        h('p', { class: 'ph-lead' }, 'Le PC de ' + S.pc + ' est peut-être fermé, ou il a changé de Wi-Fi. Ce que tu as déjà téléchargé reste dans Fichiers.'),
        h('p', { class: 'small tnum' }, S.retryIn > 0 ? 'Nouvel essai automatique dans ' + S.retryIn + ' s' : 'Nouvel essai en cours…')),
      wbtn('Réessayer maintenant', 'primary', function () { checkNow(); }),
    ];
  }
  function sheetPhotos(onOk) {
    return [
      h('div', { class: 'dim-layer', onclick: onOk }),
      h('div', { class: 'sheet-ios', role: 'dialog', 'aria-label': 'Mettre dans Photos' },
        h('div', { class: 'grab' }),
        h('h2', null, 'Mettre dans Photos'),
        h('div', { class: 'howto' }, h('span', { class: 'hi' }, ic('image')), h('div', null, h('b', null, 'Une photo'), h('p', null, 'Touche-la pour l’ouvrir, puis ', h('span', { class: 'kbd' }, ic('export'), ' Partager'), ' et « Enregistrer l’image ».'))),
        h('div', { class: 'howto' }, h('span', { class: 'hi' }, ic('film-strip')), h('div', null, h('b', null, 'Une vidéo'), h('p', null, 'Touche ', h('span', { class: 'kbd' }, ic('arrow-circle-down')), ' dans la barre de Safari, ouvre la vidéo, puis ', h('span', { class: 'kbd' }, ic('export'), ' Partager'), ' et « Enregistrer la vidéo ».'))),
        h('div', { class: 'howto' }, h('span', { class: 'hi' }, ic('file-text')), h('div', null, h('b', null, 'Un document'), h('p', null, 'Il reste dans l’app Fichiers, dossier Téléchargements.'))),
        h('div', { style: 'margin-top:8px' }, wbtn('Compris', 'primary', onOk))),
    ];
  }

  // ───────── rendu ─────────
  function render() {
    var v = S.view;
    // Connexion perdue : écran dédié (sauf pendant un envoi, qui a sa propre alerte).
    if (S.conn === 'lost' && ['home', 'pc', 'others'].indexOf(v) >= 0) v = 'lost';
    var parts;
    switch (v) {
      case 'boot': parts = vBoot(); break;
      case 'netintro': parts = vNetIntro(); break;
      case 'name': parts = vName(); break;
      case 'code': parts = vCode(); break;
      case 'wait': parts = vWait(); break;
      case 'refused': parts = vRefused(); break;
      case 'removed': parts = vRemoved(); break;
      case 'home': parts = vHome(); break;
      case 'pc': parts = vPc(); break;
      case 'others': parts = vOthers(); break;
      case 'sending': parts = vSending(); break;
      case 'sent': parts = vSent(); break;
      case 'senderr': parts = vSendErr(); break;
      case 'cancelled': parts = vCancelled(); break;
      case 'lost': parts = vLost(); break;
      default: parts = vBoot();
    }
    var active = document.activeElement;
    var keep = active && active.tagName === 'INPUT' && v !== 'name' && v !== 'code';
    app.replaceChildren();
    add(app, parts);
    if (S.toast) {
      add(app, h('div', { class: 'toast', role: 'status' }, h('span', { class: 'ti' }, ic('file-arrow-down-fill')), h('div', { style: 'min-width:0' }, h('b', null, 'Nouveau fichier du PC'), h('span', { class: 's' }, S.toast.name + ' · ' + fmt(S.toast.size))), h('button', { onclick: function () { S.toast = null; markSeen(); go('pc'); } }, 'Voir')));
    }
    if (S.sheet) add(app, sheetPhotos(function () { S.sheet = false; SS.setItem('fd_tip', '1'); var p = S.pendingDl; S.pendingDl = null; render(); if (p) reallyDownload(p); }));
    void keep;
  }

  // ───────── connexion ─────────
  function forget() {
    S.session = ''; S.token = ''; S.code = '';
    SS.removeItem('fd_session');
    closeEvents();
  }
  function submitCode(code) {
    S.code = code; S.token = ''; S.badCode = false; S.reason = '';
    if (S.name.trim()) join(); else go('name');
  }
  function join() {
    S.name = S.name.trim().slice(0, 32);
    if (!S.name) return;
    SS.setItem('fd_name', S.name);
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    S.joinAbort = ctl;
    go('wait');
    var body = { name: S.name };
    if (S.token) body.token = S.token; else body.code = S.code;
    fetch('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined, credentials: 'same-origin' })
      .then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); })
      .then(function (r) {
        S.joinAbort = null;
        if (r.s === 200 && r.j.accepted) {
          S.session = r.j.session; S.pc = r.j.pc || S.pc; S.token = ''; S.code = ''; S.net = r.j.net || null;
          SS.setItem('fd_session', S.session);
          S.seen = null;
          openEvents();
          go('home');
        } else if (r.s === 200) {
          S.reason = r.j.reason === 'timeout' ? 'timeout' : 'declined';
          go('refused');
        } else if (r.s === 403) {
          S.reason = 'invalid'; S.badCode = !!(body.code); S.token = '';
          go('code');
        } else if (r.s === 429) {
          S.reason = r.j && r.j.error === 'too-many' ? 'too-many' : 'busy';
          go('code');
        } else { S.reason = 'declined'; go('refused'); }
      })
      .catch(function (e) {
        if (e && e.name === 'AbortError') return;
        S.joinAbort = null; S.reason = 'declined'; go('refused');
      });
  }

  // ───────── flux en direct ─────────
  function closeEvents() { if (es) { es.close(); es = null; } if (retryTimer) { clearInterval(retryTimer); retryTimer = null; } }
  function markSeen() { S.seen = {}; S.pcFiles.concat(S.others).forEach(function (f) { S.seen[f.id] = 1; }); }
  function openEvents() {
    closeEvents();
    es = new EventSource('/api/events');
    es.addEventListener('open', function () { setConn('ok'); });
    es.addEventListener('state', function (e) {
      var d = JSON.parse(e.data);
      S.pc = d.pc || S.pc; S.relay = d.relay; if (d.net) S.net = d.net;
      var firstTime = S.seen === null;
      var prev = {};
      S.pcFiles.forEach(function (f) { prev[f.id] = 1; });
      var added = d.pcFiles.filter(function (f) { return !prev[f.id] && f.state === 'none'; });
      S.pcFiles = d.pcFiles; S.others = d.others;
      if (firstTime) markSeen();
      if (added.length && !firstTime) {
        added.forEach(function (f) { S.fresh[f.id] = 1; });
        if (S.view !== 'sending') {
          S.toast = added[0];
          setTimeout(function () { S.toast = null; scheduleRender(); }, 6000);
        }
        setTimeout(function () { added.forEach(function (f) { delete S.fresh[f.id]; }); scheduleRender(); }, 8000);
      }
      if (S.view !== 'name' && S.view !== 'code') scheduleRender();
    });
    es.addEventListener('removed', function () { forget(); S.reason = 'removed'; go('removed'); });
    es.addEventListener('bye', function () { closeEvents(); setConn('lost'); });
    es.addEventListener('cancel', function (e) {
      var d = JSON.parse(e.data);
      if (S.view === 'sending' && d.batch === S.batch) { S.cancelled = true; if (S.xhr) S.xhr.abort(); S.reason = 'pc'; S.queue.forEach(function (q) { if (q.state !== 'done') q.state = 'error'; }); go('cancelled'); }
    });
    es.addEventListener('fail', function (e) {
      var d = JSON.parse(e.data);
      if (d.batch !== S.batch || (S.view !== 'sending' && S.view !== 'senderr')) return;
      if (S.view === 'senderr') { if (d.reason === 'no-space') { S.errMsg = 'Le disque du PC est plein : ton fichier n’a pas pu être enregistré. Demande de libérer de la place sur le PC, puis réessaie.'; render(); } return; }
      S.cancelled = true; if (S.xhr) S.xhr.abort();
      if (d.reason === 'no-space') S.errMsg = 'Le disque du PC est plein : ton fichier n’a pas pu être enregistré. Demande de libérer de la place sur le PC, puis réessaie.';
      S.queue.forEach(function (q) { if (q.state !== 'done') q.state = 'error'; });
      finishUpload('senderr');
    });
    es.addEventListener('error', function () { setConn('lost'); });
  }
  function setConn(c) {
    if (S.conn === c) return;
    S.conn = c;
    if (c === 'lost') startRetry();
    else if (retryTimer) { clearInterval(retryTimer); retryTimer = null; }
    render();
  }
  function startRetry() {
    if (retryTimer) clearInterval(retryTimer);
    S.retryIn = 5;
    retryTimer = setInterval(function () {
      S.retryIn--;
      if (S.retryIn <= 0) { S.retryIn = 5; checkNow(true); }
      if (S.conn === 'lost') render();
    }, 1000);
  }
  function checkNow(auto) {
    S.retryIn = 0;
    if (!auto) render();
    api('/api/me').then(function (r) {
      if (r.status === 401) { forget(); S.reason = 'expired'; S.conn = 'ok'; go('removed'); return; }
      if (!es || es.readyState === 2) openEvents();
      else if (es.readyState === 1) setConn('ok');
    }).catch(function () { if (S.conn === 'lost') { S.retryIn = 5; render(); } });
  }

  // ───────── téléchargement ─────────
  function download(f) {
    if (isMedia(f.name) && !SS.getItem('fd_tip')) { S.pendingDl = f; S.sheet = true; render(); return; }
    reallyDownload(f);
  }
  function reallyDownload(f) {
    var a = document.createElement('a');
    a.href = '/api/dl/' + encodeURIComponent(f.id);
    a.setAttribute('download', f.name);
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); }, 1000);
  }

  // ───────── envoi vers le PC ─────────
  function startUpload(files) {
    S.queue = files.map(function (f) { return { file: f, name: f.name || 'fichier', size: f.size, sent: 0, state: 'wait' }; });
    S.batch = rand(); S.cancelled = false; S.errMsg = '';
    keepAwake(true);
    window.onbeforeunload = function () { return 'Un envoi est en cours.'; };
    go('sending');
    next();
  }
  function retryUpload() {
    S.queue = S.queue.filter(function (q) { return q.state !== 'done'; }).map(function (q) { q.sent = 0; q.state = 'wait'; return q; });
    S.batch = rand(); S.cancelled = false; S.errMsg = '';
    keepAwake(true);
    window.onbeforeunload = function () { return 'Un envoi est en cours.'; };
    go('sending');
    next();
  }
  function keepAwake(on) {
    try {
      if (on && navigator.wakeLock && !wake) navigator.wakeLock.request('screen').then(function (l) { wake = l; }).catch(function () { /* ignore */ });
      else if (!on && wake) { wake.release(); wake = null; }
    } catch (e) { /* ignore */ }
  }
  function finishUpload(view) { window.onbeforeunload = null; keepAwake(false); S.xhr = null; go(view); }
  function next() {
    if (S.cancelled) return;
    var q = S.queue.filter(function (x) { return x.state === 'wait'; })[0];
    if (!q) {
      var bad = S.queue.some(function (x) { return x.state === 'error'; });
      return finishUpload(bad ? 'senderr' : 'sent');
    }
    var bytes = S.queue.reduce(function (a, x) { return a + x.size; }, 0);
    q.state = 'active'; q.sent = 0;
    var xhr = new XMLHttpRequest();
    S.xhr = xhr;
    xhr.open('PUT', '/api/upload?name=' + encodeURIComponent(q.name));
    xhr.setRequestHeader('X-FlowDrop-Session', S.session);
    xhr.setRequestHeader('X-FD-Batch', S.batch);
    xhr.setRequestHeader('X-FD-Batch-Count', String(S.queue.length));
    xhr.setRequestHeader('X-FD-Batch-Bytes', String(bytes));
    xhr.upload.onprogress = function (e) { if (e.lengthComputable) { q.sent = e.loaded; scheduleRender(); } };
    xhr.onload = function () {
      if (xhr.status === 200) { q.state = 'done'; q.sent = q.size; render(); next(); return; }
      q.state = 'error';
      if (xhr.status === 410) { S.cancelled = true; S.reason = 'pc'; S.queue.forEach(function (x) { if (x.state !== 'done') x.state = 'error'; }); return finishUpload('cancelled'); }
      if (xhr.status === 507) {
        var j = null; try { j = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
        S.errMsg = j && j.need ? 'Plus assez de place sur le PC : il faut ' + fmt(j.need) + ', il reste ' + fmt(j.free) + '. Demande de libérer de la place sur le PC, puis réessaie.' : 'Le disque du PC est plein. Demande de libérer de la place sur le PC, puis réessaie.';
      }
      else if (xhr.status === 401) { forget(); S.reason = 'expired'; return finishUpload('removed'); }
      else S.errMsg = '';
      S.queue.forEach(function (x) { if (x.state === 'wait') x.state = 'error'; });
      finishUpload('senderr');
    };
    xhr.onerror = function () {
      if (S.cancelled) return;
      q.state = 'error'; S.errMsg = '';
      S.queue.forEach(function (x) { if (x.state === 'wait' || x.state === 'active') x.state = 'error'; });
      finishUpload('senderr');
    };
    xhr.ontimeout = xhr.onerror;
    xhr.send(q.file);
  }
  function cancelUpload() {
    S.cancelled = true; S.reason = 'me';
    if (S.xhr) S.xhr.abort();
    S.queue.forEach(function (q) { if (q.state !== 'done') q.state = 'error'; });
    finishUpload('cancelled');
  }

  // ───────── démarrage ─────────
  function boot() {
    document.title = 'FlowDrop';
    if (S.session) {
      api('/api/me').then(function (r) {
        if (r.status === 200) return r.json().then(function (j) { S.name = j.name; S.pc = j.pc || S.pc; S.net = j.net || null; openEvents(); go('home'); });
        SS.removeItem('fd_session'); S.session = '';
        if (r.status === 401 && !S.token) S.reason = 'expired';
        go(S.token ? 'name' : (S.reason === 'expired' ? 'removed' : 'code'));
      }).catch(function () { S.conn = 'lost'; go('home'); startRetry(); });
      return;
    }
    if (NET_SSID && !seenNet()) { go('netintro'); return; }
    go(S.token ? 'name' : 'code');
  }
  boot();
})();
