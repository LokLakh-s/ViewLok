// Versions "x.y.z" compared (the site's, the desktop app's, the Android app's): pure, importable by the tests.

/** "0.18.0" after "0.17.0"? */
export function newer(a: string, b: string): boolean {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
