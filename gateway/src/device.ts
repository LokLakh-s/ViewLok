// The app's device, as Jellyfin reads it from the standard header:
//   Authorization: MediaBrowser Client="ViewLok", Device="Living room TV", DeviceId="…", Version="1.0.0"
// The gateway forwards the header itself, unchanged, to Jellyfin; it only parses it to
// refuse early a request Jellyfin could not tie to a device.

export interface DeviceInfo {
  client: string;
  device: string;
  deviceId: string;
  version: string;
}

// Jellyfin decodes the values like WebUtility.UrlDecode: "+" is a space, %XX a byte.
function urlDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

/**
 * The header's parameters (keys lowercased), or null when it is not a MediaBrowser
 * header. Like Jellyfin: "MediaBrowser" or "Emby" scheme, comma-separated key="value"
 * pairs, commas allowed inside quotes.
 */
export function parseAuthorizationHeader(header: string | undefined): Map<string, string> | null {
  const match = /^\s*(?:MediaBrowser|Emby)\s+(.*)$/is.exec(header ?? '');
  if (!match) return null;
  const params = new Map<string, string>();
  const pair = /\s*([A-Za-z][\w-]*)\s*=\s*(?:"([^"]*)"|([^,]*))\s*(?:,|$)/gy;
  const rest = match[1]!;
  let m: RegExpExecArray | null;
  while (pair.lastIndex < rest.length && (m = pair.exec(rest)) !== null) {
    params.set(m[1]!.toLowerCase(), urlDecode((m[2] ?? m[3] ?? '').trim()));
  }
  return params;
}

/** The four fields Jellyfin needs to register a device; null when any is missing or blank. */
export function deviceInfo(header: string | undefined): DeviceInfo | null {
  const params = parseAuthorizationHeader(header);
  if (!params) return null;
  const field = (name: string) => params.get(name)?.trim() ?? '';
  const info = { client: field('client'), device: field('device'), deviceId: field('deviceid'), version: field('version') };
  return info.client && info.device && info.deviceId && info.version ? info : null;
}
