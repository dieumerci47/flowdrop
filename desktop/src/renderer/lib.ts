import { I, type IconWeight } from './icons';

export type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> | null = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v as Record<string, string>)) el.style.setProperty(p, val);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'number' ? String(c) : c);
  return el;
}

export function svgEl(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export { I };

export function fmtBytes(n: number): string {
  const u = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: i <= 1 ? 0 : 1 })} ${u[i]}`;
}

export function fmtTime(s: number | null): string {
  if (s === null || !isFinite(s)) return '';
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  const s = parts.length >= 2 ? parts[0][0] + parts[1][0] : name.trim().slice(0, 2);
  return (s || '?').toUpperCase();
}

export function ago(ts: number): string {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'À l’instant';
  if (m < 60) return `Depuis ${m} min`;
  return `Depuis ${Math.floor(m / 60)} h`;
}

const EXT_ICON: Record<string, string> = {
  pdf: 'file-pdf',
  jpg: 'file-image', jpeg: 'file-image', png: 'file-image', gif: 'file-image', webp: 'file-image', heic: 'file-image', heif: 'file-image', bmp: 'file-image', svg: 'file-image', avif: 'file-image',
  mp4: 'file-video', mov: 'file-video', mkv: 'file-video', avi: 'file-video', webm: 'file-video', m4v: 'file-video',
  doc: 'file-doc', docx: 'file-doc', odt: 'file-doc', rtf: 'file-doc',
  xls: 'file-xls', xlsx: 'file-xls', ods: 'file-xls', csv: 'file-csv',
  ppt: 'file-ppt', pptx: 'file-ppt', odp: 'file-ppt',
  m4a: 'file-audio', mp3: 'file-audio', wav: 'file-audio', flac: 'file-audio', ogg: 'file-audio',
  zip: 'file-zip', rar: 'file-zip', '7z': 'file-zip', tar: 'file-zip', gz: 'file-zip',
  txt: 'file-text', md: 'file-text',
  js: 'file-code', ts: 'file-code', py: 'file-code', c: 'file-code', cpp: 'file-code', java: 'file-code', html: 'file-code', css: 'file-code', json: 'file-code',
};

/** Pastille d'icône d'un fichier ou d'un dossier. */
export function ficon(name: string, isFolder = false): HTMLElement {
  const ext = name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '';
  return h('span', { class: 'ficon' + (isFolder ? ' folder' : '') }, I(isFolder ? 'folder-simple' : (EXT_ICON[ext] ?? 'file')));
}

export function ringSvg(pct: number | null, size = 64, r = 30, cls = ''): SVGElement {
  const c = 2 * Math.PI * r;
  const svg = svgEl('svg', { class: `ring ${cls}`.trim(), width: size, height: size, viewBox: `0 0 ${size} ${size}` });
  svg.append(svgEl('circle', { class: 'trk', cx: size / 2, cy: size / 2, r }));
  if (pct !== null) svg.append(svgEl('circle', { class: 'val', cx: size / 2, cy: size / 2, r, 'stroke-dasharray': `${(c * pct) / 100} ${c}` }));
  return svg;
}

export interface DevBadge {
  icon: string;
  weight?: IconWeight;
  cls?: string;
}

export function avatar(ini: string, opts: { size?: '' | 'sm' | 'md'; dev?: DevBadge | null; ring?: number | null; spin?: boolean } = {}): HTMLElement {
  const { size = '', dev = null, ring = null, spin = false } = opts;
  return h(
    'span',
    { class: `av ${size}`.trim() },
    ring !== null ? ringSvg(ring, 64, 30, spin ? 'spin' : '') : null,
    h('span', { class: 'disc' }, ini),
    dev ? h('span', { class: `dev ${dev.cls ?? ''}`.trim() }, I(dev.icon, dev.weight ?? '')) : null,
  );
}

export function btn(
  label: Child,
  opts: { cls?: string; icon?: string; weight?: IconWeight; onclick?: (e: MouseEvent) => void; title?: string; disabled?: boolean; aria?: string } = {},
): HTMLButtonElement {
  const b = h(
    'button',
    { class: `btn ${opts.cls ?? ''}`.trim(), type: 'button', title: opts.title, 'aria-label': opts.aria, onclick: opts.onclick },
    opts.icon ? I(opts.icon, opts.weight ?? '') : null,
    label,
  );
  if (opts.disabled) b.disabled = true;
  return b;
}

export function toggle(on: boolean, onchange: (v: boolean) => void, label: string): HTMLElement {
  const t = h('button', { class: 'toggle' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': label, type: 'button' });
  t.addEventListener('click', (e) => {
    e.stopPropagation();
    onchange(!on);
  });
  return t;
}

let toastTimer: number | undefined;
export function toast(msg: string): void {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), 3200);
}

export function copyAnim(b: HTMLElement): void {
  const old = [...b.childNodes];
  b.replaceChildren(I('check', 'bold'), 'Copié');
  setTimeout(() => b.replaceChildren(...old), 1400);
}
