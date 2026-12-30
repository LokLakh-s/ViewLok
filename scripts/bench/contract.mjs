// The torrent client as the season packs use it (servarr/qbittorrent.ts), from ViewLok's image itself: run by bench.py
// inside its container, against the bench's qBittorrent. Reads /tmp/qb.json (its address, account and a .torrent of
// the bench's), prints one line of JSON: what each step gave. Never prints the password.

import { readFileSync } from 'node:fs';
import { QbittorrentClient } from '/app/dist/servarr/qbittorrent.js';

const given = JSON.parse(readFileSync('/tmp/qb.json', 'utf8'));
const client = new QbittorrentClient(given.url, given.username, given.password);
const out = {};
const wait = async (what, test) => {
  for (let i = 0; i < 30; i++) {
    const t = await client.torrent(given.hash);
    if (t && test(t)) return t;
    await new Promise((done) => setTimeout(done, 1000));
  }
  throw new Error(`gave up waiting: ${what}`);
};
const STOPPED = /^(stopped|paused)/;

try {
  await client.addStopped(Buffer.from(given.torrent, 'base64'), given.category);
  // qBittorrent 5 checks a torrent's data first (checkingResumeData) before it says it is stopped.
  out.addedState = (await wait('added', (t) => !/^checking/.test(String(t.state)))).state;
  out.has = await client.has(given.hash);
  const files = await client.files(given.hash);
  out.files = files.map((f) => f.name);
  await client.filePriority(given.hash, files.filter((f) => f.name.endsWith('sample.mkv')).map((f) => f.index), 0);
  out.priorities = (await client.files(given.hash)).map((f) => f.priority);
  await client.start(given.hash);
  out.started = (await wait('started', (t) => !STOPPED.test(String(t.state)))).state;
  await client.stop(given.hash);
  out.stopped = (await wait('stopped', (t) => STOPPED.test(String(t.state)))).state;
  await client.remove(given.hash);
  for (let i = 0; i < 10 && (await client.has(given.hash)); i++) await new Promise((done) => setTimeout(done, 1000));
  out.gone = !(await client.has(given.hash));
  try {
    await new QbittorrentClient(given.url, given.username, `${given.password}-wrong`).torrents();
    out.refused = false;
  } catch (err) {
    out.refused = err.message;
  }
} catch (err) {
  out.error = err.message;
}
console.log(JSON.stringify(out));
