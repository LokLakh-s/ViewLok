// The window comes back where it was and as large, maximised or not. A place on a screen no longer connected is
// dropped (the window would open out of sight): the size is kept, the system places it.

const { app, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT = { width: 1280, height: 800 };
const file = () => path.join(app.getPath('userData'), 'window.json');

/** Whether a rectangle overlaps a screen's work area enough to be grabbed (100 px). */
function visible(b) {
  return screen.getAllDisplays().some(({ workArea: w }) =>
    b.x + b.width - 100 >= w.x && b.x + 100 <= w.x + w.width && b.y >= w.y - 50 && b.y + 50 <= w.y + w.height);
}

/** The window's saved size and place, as BrowserWindow options, and whether it was maximised. */
function load() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    return { bounds: DEFAULT, maximized: false };
  }
  const size = Number.isInteger(saved.width) && Number.isInteger(saved.height) && saved.width >= 360 && saved.height >= 480
    ? { width: saved.width, height: saved.height } : DEFAULT;
  const place = Number.isInteger(saved.x) && Number.isInteger(saved.y) && visible({ ...size, x: saved.x, y: saved.y }) ? { x: saved.x, y: saved.y } : {};
  return { bounds: { ...size, ...place }, maximized: saved.maximized === true };
}

/** Keeps the window's size and place when it closes (the normal ones when it is maximised). */
function watch(win) {
  win.on('close', () => {
    try {
      fs.writeFileSync(file(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
    } catch {
      // Not kept: the default size next time.
    }
  });
}

module.exports = { load, watch };
