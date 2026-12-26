// Icônes Phosphor intégrées au build : le SVG est dans le code, rien n'est chargé depuis Internet.
const regular = import.meta.glob(
  '../../node_modules/@phosphor-icons/core/assets/regular/{paper-plane-tilt,tray-arrow-down,device-mobile,pencil-simple,laptop,desktop,files,folder-simple,folder-open,x,plus,cell-signal-high,app-window,arrow-left,caret-right,stop-circle,copy,arrows-clockwise,shield-check,qr-code,info,wifi-high,broadcast,file,file-pdf,file-image,file-video,file-doc,file-audio,file-ppt,file-zip,file-xls,file-text,file-code,file-csv,wifi-slash,trash,power,eye,eye-slash,question,gear-six,cell-signal-slash,globe-simple,arrow-clockwise,warning}.svg',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const bold = import.meta.glob(
  '../../node_modules/@phosphor-icons/core/assets/bold/{broadcast,check,x,arrow-down,plus,wifi-high,wifi-slash,minus,qr-code,eye,eye-slash,circle-notch,warning,arrow-clockwise,stop-circle}-bold.svg',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const fill = import.meta.glob(
  '../../node_modules/@phosphor-icons/core/assets/fill/{paper-plane-tilt,tray-arrow-down,device-mobile,warning-circle}-fill.svg',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

const ICONS: Record<string, string> = {};
for (const group of [regular, bold, fill]) {
  for (const [path, svg] of Object.entries(group)) {
    ICONS[path.slice(path.lastIndexOf('/') + 1, -4)] = svg;
  }
}

export type IconWeight = '' | 'bold' | 'fill';

/** Élément <i class="ph"> contenant le SVG Phosphor (taille = 1em, couleur = currentColor). */
export function I(name: string, weight: IconWeight = ''): HTMLElement {
  const key = weight ? `${name}-${weight}` : name;
  const el = document.createElement('i');
  el.className = 'ph';
  el.setAttribute('aria-hidden', 'true');
  const svg = ICONS[key] ?? ICONS['file'];
  // SVG statiques issus du paquet @phosphor-icons/core, jamais de données externes.
  el.innerHTML = svg.replace(/<svg [^>]*>/, '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">');
  return el;
}
