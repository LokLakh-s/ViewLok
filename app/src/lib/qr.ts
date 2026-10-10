// A QR code drawn without images nor SVG (the TV's sign-in, ui/TvSignIn.tsx): each row of modules as runs of light
// and dark, for a row of plain views. qrcode-generator (MIT, no dependency) encodes; medium error correction reads
// well from a phone at 2 or 3 metres.

import qrcode from 'qrcode-generator';

export interface QrRows {
  /** Modules per side. */
  size: number;
  /** Each row's runs, light first (possibly 0), then dark, light… */
  rows: number[][];
}

export function qrRows(text: string): QrRows {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const rows: number[][] = [];
  for (let r = 0; r < size; r++) {
    const runs: number[] = [];
    let dark = false;
    let length = 0;
    for (let c = 0; c < size; c++) {
      if (qr.isDark(r, c) === dark) length++;
      else {
        runs.push(length);
        dark = !dark;
        length = 1;
      }
    }
    runs.push(length);
    rows.push(runs);
  }
  return { size, rows };
}
