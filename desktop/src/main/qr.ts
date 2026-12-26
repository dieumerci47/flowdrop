import QRCode from 'qrcode';
import type { PhoneQr } from '@shared/types';

/** QR code sous forme de tracé SVG (un module = 1 unité). `level` : tolérance aux erreurs (le logo central en consomme un peu). */
export function buildQr(text: string, level: 'M' | 'Q' = 'M'): PhoneQr {
  const q = QRCode.create(text, { errorCorrectionLevel: level });
  const { size, data } = q.modules;
  let d = '';
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!data[y * size + x]) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < size && data[y * size + x + run]) run++;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { size, path: d };
}
