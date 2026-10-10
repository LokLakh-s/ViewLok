// The platform and system a report comes from, on the web: the site in a browser, or in the desktop app (Electron).

export function system(): { platform: string; os: string } {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent ?? '';
  return { platform: /\bElectron\//.test(ua) ? 'desktop' : 'web', os: ua.slice(0, 200) };
}
