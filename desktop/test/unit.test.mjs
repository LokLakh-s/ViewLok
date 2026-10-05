// What needs no window: Steam's Game Mode known from the environment (steam.js) and its line in launch.log, the
// update at start (startup.js), the member's server (server.js), who may ask what (site.js), the controllers' batteries
// (pads.js). Plain Node (`node --test test/unit.test.mjs`), run before each build.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { gameMode, describe } = require('../steam.js');

test('Game Mode: Steam\'s console interface or gamescope; LOKVIEW_GAME_MODE decides', () => {
  assert.equal(gameMode({}), false, 'a desktop');
  assert.equal(gameMode({ SteamDeck: '1', SteamOS: '1' }), false, 'a Steam Deck\'s desktop mode says SteamDeck too');
  assert.equal(gameMode({ SteamGamepadUI: '1' }), true);
  assert.equal(gameMode({ SteamGamepadUI: '0' }), false);
  assert.equal(gameMode({ GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0' }), true);
  assert.equal(gameMode({ GAMESCOPE_WAYLAND_DISPLAY: '' }), false);
  assert.equal(gameMode({ SteamGamepadUI: '1', LOKVIEW_GAME_MODE: '0' }), false);
  assert.equal(gameMode({ LOKVIEW_GAME_MODE: '1' }), true);
  assert.equal(gameMode({ SteamGamepadUI: '1', LOKVIEW_GAME_MODE: 'yes' }), true, 'anything else: the variables');
});

test('launch.log\'s line: the version, the mode, the variables found, LD_PRELOAD only as there', () => {
  assert.equal(describe('0.84.0', {}), 'start 0.84.0 game-mode=no');
  assert.equal(
    describe('0.84.0', { SteamGamepadUI: '1', SteamOS: '1', SteamDeck: '1', SteamAppId: '0', GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0', LD_PRELOAD: '/home/deck/.local/share/Steam/x.so', HOME: '/home/deck' }),
    'start 0.84.0 game-mode=yes SteamGamepadUI=1 SteamOS=1 SteamDeck=1 SteamAppId=0 GAMESCOPE_WAYLAND_DISPLAY=gamescope-0 LD_PRELOAD=set');
  assert.equal(describe('0.84.0', { LOKVIEW_GAME_MODE: '1' }), 'start 0.84.0 game-mode=yes LOKVIEW_GAME_MODE=1');
  assert.equal(describe('1.0.0', { XDG_CURRENT_DESKTOP: 'KDE plasma\nX'.repeat(10) }), `start 1.0.0 game-mode=no XDG_CURRENT_DESKTOP=${'KDE?plasma?X'.repeat(4).slice(0, 40)}`,
    'a value kept short, on one line');
});

const { lookAtStart, newer } = require('../startup.js');

test('versions compared part by part', () => {
  assert.equal(newer('0.88.0', '0.85.0'), true);
  assert.equal(newer('0.85.0', '0.85.0'), false);
  assert.equal(newer('0.9.0', '0.10.0'), false, 'numbers, not text');
  assert.equal(newer('1.0.0', '0.99.9'), true);
});

test('at start: a newer version found is offered before the site; anything else opens the site at once', async () => {
  const found = (version, isUpdateAvailable = true) => () => Promise.resolve({ isUpdateAvailable, updateInfo: { version } });
  assert.equal(await lookAtStart(found('0.88.0'), '0.85.0', 1000), '0.88.0');
  assert.equal(await lookAtStart(found('0.85.0'), '0.85.0', 1000), null, 'the same version');
  assert.equal(await lookAtStart(found('0.84.0'), '0.85.0', 1000), null, 'an older one (a server behind)');
  assert.equal(await lookAtStart(found('0.88.0', false), '0.85.0', 1000), null, 'electron-updater says none');
  assert.equal(await lookAtStart(found('0.88.0; rm'), '0.85.0', 1000), null, 'not a version');
  assert.equal(await lookAtStart(() => Promise.resolve(null), '0.85.0', 1000), null, 'no answer (a copy from the source)');
  assert.equal(await lookAtStart(() => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED')), '0.85.0', 1000), null, 'no network');
  assert.equal(await lookAtStart(() => { throw new Error('sync'); }, '0.85.0', 1000), null, 'a throw');
  const t0 = Date.now();
  assert.equal(await lookAtStart(() => new Promise(() => {}), '0.85.0', 150), null, 'a server that never answers');
  assert.ok(Date.now() - t0 < 1000, 'not waited for longer than asked');
});

const server = require('../server.js');

test('the address typed: https first on the Internet, http first at home, the address\' root', () => {
  assert.deepEqual(server.addressesOf(' films.example.com/ '), ['https://films.example.com', 'http://films.example.com']);
  assert.deepEqual(server.addressesOf('192.168.1.10:8097'), ['http://192.168.1.10:8097', 'https://192.168.1.10:8097']);
  assert.deepEqual(server.addressesOf('nas'), ['http://nas', 'https://nas']);
  assert.deepEqual(server.addressesOf('nas.local'), ['http://nas.local', 'https://nas.local']);
  assert.deepEqual(server.addressesOf('HTTPS://Films.Example.com/login?x=1#y'), ['https://films.example.com']);
  for (const no of ['', '  ', 'two words', 'file:///etc/passwd', 'javascript://x', 'ftp://films.example.com']) assert.deepEqual(server.addressesOf(no), [], no);
});

test('the server: the one that says what it is, at the address it answers from; nothing else', async () => {
  const answers = (by) => async (url) => {
    const said = by[url];
    if (said === undefined) throw new Error('net::ERR_CONNECTION_REFUSED');
    return { ok: said.ok ?? true, url: said.url ?? url, json: async () => { if (said.body === undefined) throw new Error('not JSON'); return said.body; } };
  };
  const body = { JellyfinId: 'x', Version: '1.0.0', JellyfinUrl: null };
  const at = (origin) => `${origin}/lokview-api/server`;
  assert.equal(await server.find('films.example.com', answers({ [at('https://films.example.com')]: { body } })), 'https://films.example.com');
  assert.equal(await server.find('films.example.com', answers({ [at('http://films.example.com')]: { body } })), 'http://films.example.com', 'http when https does not answer');
  assert.equal(await server.find('http://films.example.com', answers({ [at('http://films.example.com')]: { body, url: at('https://films.example.com') } })), 'https://films.example.com', 'sent to https');
  assert.equal(await server.find('films.example.com', answers({ [at('https://films.example.com')]: {} })), '', 'a page that is not JSON');
  assert.equal(await server.find('films.example.com', answers({ [at('https://films.example.com')]: { body: { ok: true } } })), '', 'another server');
  assert.equal(await server.find('films.example.com', answers({ [at('https://films.example.com')]: { ok: false, body } })), '', 'an error');
  assert.equal(await server.find('films.example.com', answers({})), '', 'none');
});

test('the server kept between two launches; a file damaged or absent: the first launch again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-server-'));
  try {
    assert.equal(server.kept(dir), '');
    server.keep(path.join(dir, 'app'), 'http://nas:8097');
    assert.equal(server.kept(path.join(dir, 'app')), 'http://nas:8097');
    fs.writeFileSync(path.join(dir, 'app', 'server.json'), '{"server":"file:///etc"}');
    assert.equal(server.kept(path.join(dir, 'app')), '');
    fs.writeFileSync(path.join(dir, 'app', 'server.json'), '{');
    assert.equal(server.kept(path.join(dir, 'app')), '');
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('what comes from a page of the app\'s own, and from the site: no other', () => {
  const site = require('../site.js');
  const file = path.resolve('offline.html');
  const from = (url) => ({ senderFrame: { url } });
  assert.equal(site.asksFrom(from(`${pathToFileURL(file)}?url=x`), file), true);
  assert.equal(site.asksFrom(from(`${pathToFileURL(path.resolve('update.html'))}`), file), false);
  assert.equal(site.asksFrom(from('https://films.example.com/offline.html'), file), false);
  assert.equal(site.asksFrom({ senderFrame: null }, file), false);
  site.use('https://films.example.com');
  assert.equal(site.asks(from('https://films.example.com/login')), true);
  assert.equal(site.asks(from('https://films.example.com.evil.example/')), false);
  assert.equal(site.asks(from(`${pathToFileURL(file)}`)), false);
  assert.equal(site.shownHere('file:///etc/passwd'), false);
});

test('the update screen\'s requests: from its own file only, on Windows too (0.88.0 ignored both buttons there)', () => {
  const site = require('../site.js');
  const from = (url) => ({ senderFrame: { url } });
  const windows = 'C:\\Users\\Prénom X\\AppData\\Local\\Programs\\desktop-app\\resources\\app.asar\\update.html';
  const page = 'file:///C:/Users/Pr%C3%A9nom%20X/AppData/Local/Programs/desktop-app/resources/app.asar/';
  assert.equal(site.asksFrom(from(`${page}update.html?version=0.96.0&go=1`), windows, true), true);
  assert.equal(site.asksFrom(from(`${page}update.html`), windows.replace('C:', 'c:'), true), true, 'the drive\'s letter in lower case');
  assert.equal(site.asksFrom(from(`${page}offline.html`), windows, true), false);
  const linux = '/tmp/.mount_app/resources/app.asar/update.html';
  assert.equal(site.asksFrom(from(`file://${linux}?version=0.96.0`), linux, false), true);
  assert.equal(site.asksFrom(from('https://films.example.com/update.html'), linux, false), false);
  assert.equal(site.asksFrom({ senderFrame: null }, linux, false), false);
});

const pads = require('../pads.js');

/** A folder as /sys/class/power_supply: each supply's files, `device` a link to its device's folder. */
async function supplies(list) {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const root = await fs.mkdtemp(path.join((await import('node:os')).tmpdir(), 'desktop-pads-'));
  await fs.mkdir(path.join(root, 'supply'));
  for (const [name, { device, ...files }] of Object.entries(list)) {
    const folder = path.join(root, 'supply', name);
    await fs.mkdir(folder);
    for (const [file, value] of Object.entries(files)) await fs.writeFile(path.join(folder, file), `${value}\n`);
    if (!device) continue;
    await fs.mkdir(path.join(root, 'devices', device), { recursive: true });
    await fs.symlink(path.join(root, 'devices', device), path.join(folder, 'device'));
  }
  return { root, folder: path.join(root, 'supply'), done: () => fs.rm(root, { recursive: true }) };
}

test('the controllers\' batteries: in the order they were connected, a word about, the computer\'s own left out', async () => {
  const s = await supplies({
    BAT1: { capacity: '80', status: 'Discharging', device: 'PNP0C0A:00' },
    AC: { online: '1' },
    'wiimote_battery_00:11:22:33:44:55': { capacity: '78', scope: 'Device', device: '0005:057E:0330.000A' },
    'ps-controller-battery-aa:bb': { capacity: '45', status: 'Charging', device: '0005:054C:0CE6.0003' },
    nintendo_switch_controller_battery_1: { capacity_level: 'Low', status: 'Discharging', device: '0005:057E:2009.0011' },
    'hid-silent-battery': { status: 'Unknown', device: '0005:045E:0B13.0012' },
  });
  try {
    assert.deepEqual(await pads.batteries(s.folder), [
      { vendor: '054c', product: '0ce6', level: 45, exact: true, charging: true },
      { vendor: '057e', product: '0330', level: 78, exact: true, charging: false },
      { vendor: '057e', product: '2009', level: 20, exact: false, charging: false },
    ]);
    assert.deepEqual(await pads.batteries(`${s.folder}/none`), [], 'no such folder: none');
  } finally { await s.done(); }
});

test('what Steam Input\'s pads stand for: Steam\'s own file; none without it', async () => {
  const s = await supplies({ x: { info: '[slot 0]\nname=Steam Deck Controller\nVID=0x28de\nPID=0x1205\ntype=steam\nhandle=0x1\n[slot 1]\nname=Wii U Pro\nVID=0x057e\nPID=0x0330\n[slot 2]\nname=nothing known' } });
  try {
    assert.deepEqual(await pads.steamPads(`${s.folder}/x/info`), [
      { slot: 0, vendor: '28de', product: '1205', name: 'Steam Deck Controller' },
      { slot: 1, vendor: '057e', product: '0330', name: 'Wii U Pro' },
    ]);
    assert.deepEqual(await pads.steamPads(''), []);
    assert.deepEqual(await pads.steamPads(`${s.folder}/none`), []);
  } finally { await s.done(); }
});
