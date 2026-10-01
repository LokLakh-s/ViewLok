// The member's language, declared to ViewLok's server so that their notifications come in it
// (decided 02/10/2026: each member's own language; gateway: POST Notifications/Mine/Language).
// Best-effort, once per session token.

import { currentLang } from '@/i18n';
import { jellycrowd } from '.';

let declaredFor: string | null = null;

export async function declareLanguage(token: string): Promise<void> {
  if (declaredFor === token) return;
  declaredFor = token;
  try {
    await jellycrowd.post('/Notifications/Mine/Language', { Language: currentLang() });
  } catch {
    declaredFor = null;
  }
}
