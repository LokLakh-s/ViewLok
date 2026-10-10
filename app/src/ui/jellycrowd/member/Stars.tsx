// Ratings as JellyCrowd shows them: five stars for a 1–10 note, each star two points
// (half-stars), gold on grey. A row to read (an average fills part of a star), and a row
// to rate: each half of a star is one choice, previewed under the mouse.

import { useState } from 'react';
import { View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { starFill } from '@/lib/jellycrowd/comments';
import { colors } from '../../theme';

const GREY = '#4b5a51';

function Star({ fill, size }: { fill: number; size: number }) {
  return (
    <View style={{ width: size, height: size }}>
      <Ionicons name="star" size={size} color={GREY} />
      {fill > 0 && (
        <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: `${fill}%`, overflow: 'hidden' }}>
          <Ionicons name="star" size={size} color={colors.gold} />
        </View>
      )}
    </View>
  );
}

/** A note to read, 0–10 (half-stars, an average fills part of one). */
export function StarRow({ value, size = 16, label }: { value: number; size?: number; label?: string }) {
  return (
    <View role="img" aria-label={label ?? t('member.reviews.rating', { value: Math.round(value * 10) / 10 })} style={{ flexDirection: 'row', gap: 1 }}>
      {[0, 1, 2, 3, 4].map((i) => <Star key={i} fill={starFill(value, i)} size={size} />)}
    </View>
  );
}

/** A note to give, 1–10: ten choices, two per star. */
export function StarInput({ value, onChange, size = 30 }: { value: number; onChange(v: number): void; size?: number }) {
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? value;
  return (
    <View role="radiogroup" aria-label={t('member.reviews.yours')} style={{ flexDirection: 'row', gap: 2 }} onPointerLeave={() => setPreview(null)}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={{ width: size, height: size }}>
          <Star fill={starFill(shown, i)} size={size} />
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' }}>
            {[1, 2].map((half) => {
              const v = i * 2 + half;
              return (
                <Pressable key={half} role="radio" aria-checked={value === v} accessibilityLabel={t('member.reviews.star', { value: v })}
                  onPress={() => onChange(v)} onHoverIn={() => setPreview(v)} onHoverOut={() => setPreview(null)}
                  style={{ flex: 1, cursor: 'pointer' } as object} />
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}
