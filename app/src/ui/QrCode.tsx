// A QR code (lib/qr.ts) as plain views: dark on white, with its quiet zone, `size` points wide at most.

import { useMemo } from 'react';
import { View } from 'react-native';
import { qrRows } from '@/lib/qr';

/** The light border a reader needs around the code, in modules. */
const QUIET = 2;

export function QrCode({ text, size, label }: { text: string; size: number; label?: string }) {
  const qr = useMemo(() => qrRows(text), [text]);
  const cell = Math.max(1, Math.floor(size / (qr.size + 2 * QUIET)));
  return (
    <View role="img" aria-label={label} style={{ backgroundColor: '#ffffff', padding: cell * QUIET, borderRadius: cell }}>
      {qr.rows.map((runs, r) => (
        <View key={r} style={{ flexDirection: 'row', height: cell }}>
          {runs.map((length, i) => (length ? <View key={i} style={{ width: length * cell, height: cell, backgroundColor: i % 2 ? '#000000' : '#ffffff' }} /> : null))}
        </View>
      ))}
    </View>
  );
}
