// The screen stays on while something plays (a film watched without touching the mouse), and goes back to the
// system's rules once it pauses, ends or the window goes. Also once the page is gone (a crash, after which main.js
// loads it again) or another page is loaded in the window: a page that is gone never says it paused, and the screen
// stayed on until the app was closed (audit of 26/11/2026, PC2).

const { powerSaveBlocker } = require('electron');

let blocker = null;

function stop() {
  if (blocker !== null && powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker);
  blocker = null;
}

function watch(win) {
  const page = win.webContents;
  page.on('media-started-playing', () => {
    if (blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep');
  });
  page.on('media-paused', stop);
  page.on('render-process-gone', stop);
  // A new document in the window (a reload, the offline page, a sign-in page); the site's moves between its own
  // screens keep their document ('did-navigate-in-page') and leave a film playing alone.
  page.on('did-navigate', stop);
  win.on('closed', stop);
}

/** Whether the screen is kept on now (the tests read it). */
const active = () => blocker !== null && powerSaveBlocker.isStarted(blocker);

module.exports = { watch, active };
