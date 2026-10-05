// What the app decides at start about its own update (updates.js), without Electron: plain Node runs it in
// test/unit.test.mjs.

/** "0.2.1" after "0.2.0"? */
function newer(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/**
 * The version to offer before the site, or null: `look()` is electron-updater's checkForUpdates. Never throws and
 * never waits more than `ms`: no network, a slow server or an error open the site at once, the hourly round looking
 * again later.
 */
async function lookAtStart(look, current, ms) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    const found = await Promise.race([Promise.resolve().then(look), late]);
    const version = found?.updateInfo?.version;
    return found?.isUpdateAvailable && typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) && newer(version, current)
      ? version : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { newer, lookAtStart };
