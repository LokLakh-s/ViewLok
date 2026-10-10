// The native app's device name for Jellyfin: the phone's model and its system ("Pixel 9 (Android)").

import { Platform } from 'react-native';
import { brand } from '@/brand';

export function deviceName(): string {
  const model = (Platform.constants as { Model?: string }).Model?.trim();
  const system = Platform.OS === 'android' ? 'Android' : Platform.OS;
  return model ? `${model} (${system})` : `${brand.name} (${system})`;
}
