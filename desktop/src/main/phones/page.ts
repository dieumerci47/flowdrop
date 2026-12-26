import crypto from 'node:crypto';
import css from './web/page.css?raw';
import js from './web/page.js?raw';
import { pageIcons } from './icons';

export interface BuiltPage {
  bytes: Buffer;
  csp: string;
}

let cache: { key: string; page: BuiltPage } | null = null;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Crect x='8' y='8' width='240' height='240' rx='56' fill='%230B7A71'/%3E%3Cg transform='translate%2848 48%29 scale%2810%29'%3E%3Cpath d='M15 4.6Q10.85 6.49 6.4 7.53A3.1 3.1 0 1 1 6.4 1.67Q10.85 2.71 15 4.6Z' fill='%23fff'/%3E%3Cpath d='M1 11.4Q5.15 9.51 9.6 8.47A3.1 3.1 0 1 1 9.6 14.33Q5.15 13.29 1 11.4Z' fill='%239FE3D8'/%3E%3C/g%3E%3C/svg%3E";

/**
 * Page web servie aux téléphones : un seul document, CSS et JS en ligne, aucune ressource externe.
 * Le script est autorisé par son empreinte (CSP) ; le nom du PC et, si la page est servie sur le réseau FlowDrop, le nom de ce réseau passent par des balises <meta> (donc hors du script).
 */
export function buildPage(pcName = '', netSsid = ''): BuiltPage {
  const key = `${pcName}\u0000${netSsid}`;
  if (cache && cache.key === key) return cache.page;
  const script = `var ICONS=${JSON.stringify(pageIcons)};\n${js}`.replace(/\r\n/g, '\n'); // CRLF lu comme LF par le navigateur : l'empreinte CSP doit suivre
  const hash = crypto.createHash('sha256').update(script, 'utf8').digest('base64');
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<meta name="fd-pc" content="${esc(pcName)}">
<meta name="fd-net" content="${esc(netSsid)}">
<title>FlowDrop</title>
<link rel="icon" href="${FAVICON}">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${css}</style></head>
<body><div id="app"></div>
<script>${script}</script></body></html>`;
  const page: BuiltPage = {
    bytes: Buffer.from(html, 'utf8'),
    csp: `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
  cache = { key, page };
  return page;
}
