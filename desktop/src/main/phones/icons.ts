// Icônes Phosphor intégrées au build (SVG embarqués dans le code, rien n'est chargé depuis Internet).

const regular = import.meta.glob(
  '../../../node_modules/@phosphor-icons/core/assets/regular/{desktop,device-mobile,info,images,image,film-strip,file-text,export,arrow-circle-down,lock-simple-open,folder-simple,file-image,file-video,file-pdf,file-doc,file-ppt,file-zip,file-audio,file,globe-simple,warning-circle,arrow-u-up-left}.svg',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const bold = import.meta.glob(
  '../../../node_modules/@phosphor-icons/core/assets/bold/{caret-left,caret-right,link-break,x,check,arrow-down,arrow-clockwise,warning,wifi-slash,wifi-high}-bold.svg',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;
const fill = import.meta.glob(
  '../../../node_modules/@phosphor-icons/core/assets/fill/{warning-circle,paper-plane-tilt,check-circle,file-arrow-down}-fill.svg',
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

/** nom -> balise <svg> (nom = fichier Phosphor sans l'extension, ex. "caret-left-bold"). */
export const pageIcons: Record<string, string> = {};
for (const group of [regular, bold, fill]) {
  for (const [path, svg] of Object.entries(group)) {
    const name = path.slice(path.lastIndexOf('/') + 1, -4);
    pageIcons[name] = svg.replace(/<svg [^>]*?viewBox="0 0 256 256"[^>]*>/, '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">');
  }
}
