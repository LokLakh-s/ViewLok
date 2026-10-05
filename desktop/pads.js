// The controllers' batteries, for the TV mode (a member's ticket, 12/12/2026; the administrator's choice, 28/12/2026: a
// Steam Deck only, so Linux). A browser's Gamepad API has no battery; Linux gives each controller's in
// /sys/class/power_supply, a folder tied to its device (« 0005:057E:0330.0004 »: its bus, maker, product, and a number
// that grows at each connection), readable by anyone:
//   capacity        a percentage (hid-wiimote, hid-playstation, hid-steam, Bluetooth's own: hid-input);
//   capacity_level  a word only (hid-nintendo), here a percentage about.
// Reading a Wii U Pro's asks the controller itself: up to a second, never on the page's own thread.
//
// Steam Input shows its own pads instead of the controllers (28de:11ff, « … pad 0 »). What each one stands for is in the
// file Steam names in SteamVirtualGamepadInfo, as SDL reads it (SDL_steam_virtual_gamepad.c): « [slot 0] », then name=,
// VID=, PID=. Without it, the page shows no battery rather than another controller's.

const fs = require('node:fs/promises');
const path = require('node:path');

const SUPPLIES = '/sys/class/power_supply';
const DEVICE = /^[0-9a-f]{4}:([0-9a-f]{4}):([0-9a-f]{4})\.([0-9a-f]+)$/i;
const ABOUT = { Full: 100, High: 75, Normal: 50, Low: 20, Critical: 5 };

const text = (file) => fs.readFile(file, 'utf8').then((s) => s.trim(), () => '');

/** One supply's: null when it is no controller's (the computer's own) or says nothing. */
async function battery(folder) {
  const device = DEVICE.exec(path.basename(await fs.realpath(path.join(folder, 'device')).catch(() => '')));
  if (!device) return null;
  const [capacity, word, status] = await Promise.all(['capacity', 'capacity_level', 'status'].map((f) => text(path.join(folder, f))));
  const exact = /^\d{1,3}$/.test(capacity);
  const level = exact ? Math.min(100, Number(capacity)) : ABOUT[word];
  if (level === undefined) return null;
  return { vendor: device[1].toLowerCase(), product: device[2].toLowerCase(), order: parseInt(device[3], 16), level, exact, charging: status === 'Charging' };
}

/** The batteries of what is connected by HID (controllers, keyboards, mice), the first connected first. */
async function batteries(folder = SUPPLIES) {
  const names = await fs.readdir(folder).catch(() => []);
  const found = (await Promise.all(names.map((name) => battery(path.join(folder, name)).catch(() => null)))).filter(Boolean);
  found.sort((a, b) => a.order - b.order || a.level - b.level);
  // A controller with several (a pair): its lowest.
  return found.filter((b, i) => b.order !== found[i - 1]?.order).map(({ order, ...rest }) => rest);
}

/** What each of Steam Input's pads stands for. */
async function steamPads(file = process.env.SteamVirtualGamepadInfo) {
  const out = [];
  if (!file) return out;
  const hex = (value) => (/^(0x)?[0-9a-f]{1,4}$/i.test(value) ? Number(value).toString(16).padStart(4, '0') : null);
  let pad = null;
  for (const line of (await text(file)).split(/[\r\n\0]+/)) {
    const slot = /^\[slot (\d{1,3})\]/.exec(line);
    if (slot) {
      pad = { slot: Number(slot[1]), vendor: null, product: null, name: '' };
      out.push(pad);
      continue;
    }
    const [, key, value] = /^(\w+)=(.*)$/.exec(line) ?? [];
    if (!pad || !key) continue;
    if (key === 'name') pad.name = value.slice(0, 80);
    else if (key === 'VID') pad.vendor = hex(value);
    else if (key === 'PID') pad.product = hex(value);
  }
  return out.filter((p) => p.vendor && p.product);
}

let reading = null;
/** Both, one reading at a time. */
function controllers() {
  reading ??= Promise.all([batteries(), steamPads()])
    .then(([found, steam]) => ({ batteries: found, steam }))
    .finally(() => { reading = null; });
  return reading;
}

module.exports = { batteries, steamPads, controllers };
