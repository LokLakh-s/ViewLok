// An intro's video seen in the administration, on the web (IntrosCard.tsx): the browser's own player. The Android
// app offers no preview (IntroPreview.native.tsx): the videos are sent and seen from a computer.

import { gatewayUrl } from '@/lib/config';
import { introUrl } from '@/lib/intros';

export function IntroPreview({ id, name }: { id: string; name: string }) {
  return (
    <video src={introUrl(gatewayUrl(), id)} controls autoPlay playsInline aria-label={name}
      style={{ width: '100%', maxWidth: 480, aspectRatio: '16 / 9', background: '#000', borderRadius: 8 }} />
  );
}
