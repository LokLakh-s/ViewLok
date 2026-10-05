// Steam's Game Mode (asked 01/12/2026, a member's ticket: ViewLok on a Steam Deck docked to the TV, a Steam Machine
// later). The AppImage is added to Steam as a "non-Steam game" and launched from Game Mode (SteamOS), where gamescope
// shows one window at a time over the whole screen and the member holds a controller. There, the window opens full
// screen, and its size is neither read nor kept: the one the desktop remembers stays as it was (main.js, bounds.js).
//
// How it is known: the variables Steam and gamescope put in what they launch. Valve documents none of them; the
// community reports SteamGamepadUI=1 in Game Mode (Steam's console interface, Big Picture's too), and gamescope gives
// its programs GAMESCOPE_WAYLAND_DISPLAY. launch.log (journal.js) keeps, at each start, which of them were there, so a
// first trial on a real Steam Deck says which hold. LOKVIEW_GAME_MODE=1 or 0 decides when they are wrong (Steam's
// launch options: `LOKVIEW_GAME_MODE=1 %command%`).
//
// SteamOS's system is read-only and replaced at each of its updates: the app never writes there. The AppImage lives
// in the member's home, updated in place (updates.js), its settings in ~/.config/lokview-desktop.

const { journal } = require('./journal');

/** The variables launch.log reports, their values short; LD_PRELOAD (Steam's overlay) and SteamVirtualGamepadInfo (pads.js) only as there or not. */
const REPORTED = ['SteamGamepadUI', 'SteamOS', 'SteamDeck', 'SteamAppId', 'GAMESCOPE_WAYLAND_DISPLAY', 'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'WAYLAND_DISPLAY', 'DISPLAY'];

/** Whether the app runs in Steam's Game Mode (or Big Picture), from its environment. */
function gameMode(env = process.env) {
  if (env.LOKVIEW_GAME_MODE === '1') return true;
  if (env.LOKVIEW_GAME_MODE === '0') return false;
  return env.SteamGamepadUI === '1' || Boolean(env.GAMESCOPE_WAYLAND_DISPLAY);
}

/** The launch's line: the version, the mode chosen and the variables found. */
function describe(version, env = process.env) {
  const found = REPORTED.filter((name) => env[name] !== undefined)
    .map((name) => `${name}=${String(env[name]).replace(/[^\w.:/-]/g, '?').slice(0, 40)}`);
  if (env.LD_PRELOAD) found.push('LD_PRELOAD=set');
  if (env.SteamVirtualGamepadInfo) found.push('SteamVirtualGamepadInfo=set');
  if (env.LOKVIEW_GAME_MODE !== undefined) found.push(`LOKVIEW_GAME_MODE=${env.LOKVIEW_GAME_MODE === '1' ? '1' : '0'}`);
  return [`start ${version}`, `game-mode=${gameMode(env) ? 'yes' : 'no'}`, ...found].join(' ');
}

/** launch.log: each start, the page's first load, the app's processes that died (a black screen's first clues). */
const record = journal('launch.log');

module.exports = { gameMode, describe, record };
