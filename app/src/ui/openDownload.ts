// A download's link handed over (lib/downloads.ts): a download in place on the web (ViewLok's server names the
// file), the phone's browser on Android (it saves into « Téléchargements »).

import { Linking } from 'react-native';
import { isNative } from '@/lib/platform';

export function openDownload(url: string): void {
  if (isNative) {
    void Linking.openURL(url).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
