// Where a sign-in leads once done: the page asked for first, if it is one of the app's.

export const DEFAULT_RETURN = '/';

/** Pages that make no sense to come back to once signed in. */
const NOT_A_DESTINATION = ['/login', '/auth'];

/**
 * A path inside the app, safe to navigate to: it starts with a single "/" (never
 * another site: "//host", "/\host"), and is not the sign-in pages themselves.
 * Anything else becomes the home page.
 */
export function safeReturnPath(path: unknown): string {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\\\u0000-\u001f]/.test(path)) {
    return DEFAULT_RETURN;
  }
  const pathname = path.split(/[?#]/, 1)[0] ?? '';
  if (NOT_A_DESTINATION.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return DEFAULT_RETURN;
  return path;
}
