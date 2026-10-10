// The header Jellyfin reads the client, the device and the session from:
//   Authorization: MediaBrowser Client="ViewLok", Device="Firefox (Linux)", DeviceId="…", Version="0.1.0", Token="…"
// Jellyfin 12 refuses the old X-Emby-Authorization header (docs/SPIKE-LECTURE-WEB.md,
// pitfall 12). It URL-decodes every value, so values are URL-encoded here: a quote or a
// comma in a device name cannot break the header.

export interface DeviceInfo {
  client: string;
  device: string;
  deviceId: string;
  version: string;
}

export function buildAuthorizationHeader(device: DeviceInfo, token?: string | null): string {
  const fields: [string, string][] = [
    ['Client', device.client],
    ['Device', device.device],
    ['DeviceId', device.deviceId],
    ['Version', device.version],
  ];
  if (token) fields.push(['Token', token]);
  return `MediaBrowser ${fields.map(([k, v]) => `${k}="${encodeURIComponent(v)}"`).join(', ')}`;
}
