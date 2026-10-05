// What happened, kept on the member's computer in the app's folder (%APPDATA%\lokview-desktop on Windows,
// ~/.config/lokview-desktop on Linux): one dated line per event, the last 50 lines of each journal; a line the same
// as the one before is not written again (an hourly round, a crash looping). Read by hand when something went wrong
// (updates.log since the audit of 26/11/2026, PC3; launch.log since 01/12/2026, Steam's Game Mode, steam.js).

const fs = require('node:fs');
const path = require('node:path');

const LINES = 50;

/** A journal by its file's name: `record(what)` adds a line and never throws (a log that cannot be written changes nothing). */
function journal(name) {
  let last = null;
  return function record(what) {
    if (what === last) return;
    last = what;
    try {
      // Electron's, asked here: the modules that keep a journal load under plain Node too (test/unit.test.mjs).
      const { app } = require('electron');
      const file = path.join(app.getPath('userData'), name);
      let lines = [];
      try {
        lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      } catch {
        // None yet.
      }
      lines.push(`${new Date().toISOString()} ${what}`);
      fs.writeFileSync(file, `${lines.slice(-LINES).join('\n')}\n`);
    } catch {
      // The next line may be luckier.
    }
  };
}

/** An error's first line, short. */
const brief = (err) => String(err?.message ?? err).split('\n')[0].slice(0, 300);

module.exports = { journal, brief };
