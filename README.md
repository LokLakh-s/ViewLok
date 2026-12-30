<div align="center">

<img src="desktop/icon.png" width="120" alt="ViewLok logo" />

# ViewLok

### Your Jellyfin, with requests, quotas and friends built in

A complete web client for [Jellyfin](https://jellyfin.org): watch, discover, request, follow your requests and share with
your friends, in one app for the web, Android, Windows, macOS and Linux. The successor of
[JellyCrowd](https://github.com/LokLakh-s/JellyCrowd), as an app of its own.

[![Jellyfin](https://img.shields.io/badge/Jellyfin-10.11%20%7C%2012-00A4DC?logo=jellyfin&logoColor=white)](https://jellyfin.org)
[![Docker](https://img.shields.io/badge/docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white)](docs/installation.md)
[![Apps](https://img.shields.io/badge/apps-web%20%7C%20Android%20%7C%20Windows%20%7C%20macOS%20%7C%20Linux-1fc4b3)](docs/apps.md)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

</div>

---

> [!TIP]
> Think **Jellyfin's web client + Overseerr + Tautulli**, as one app: your members watch, request and follow their
> requests in the same place, and you run the whole server from it.

> [!NOTE]
> **Coming from JellyCrowd?** ViewLok takes over its data (requests, quotas, groups, children, reviews, polls,
> notifications, settings): see [Coming from JellyCrowd](docs/from-jellycrowd.md).

ViewLok runs beside Jellyfin, in one Docker container. Jellyfin stays the server of your media: members sign in with
their Jellyfin account, videos go straight from Jellyfin to them, and Jellyfin's own apps keep working.

## 📸 Screenshots

<p align="center"><img src="docs/images/home.webp" alt="Home" width="90%" /></p>
<p align="center"><i>Home: where you left off, what's next, and the latest additions</i></p>

<p align="center"><img src="docs/images/title.webp" alt="A title's page" width="90%" /></p>
<p align="center"><i>A title's page</i></p>

<p align="center"><img src="docs/images/discover.webp" alt="Discover" width="90%" /></p>
<p align="center"><i>Discover: trending, new on each platform, the most requested, and "For you"</i></p>

<p align="center"><img src="docs/images/request.webp" alt="Requesting a series" width="90%" /></p>
<p align="center"><i>Requesting a whole series, a season or a few episodes</i></p>

<p align="center"><img src="docs/images/my-media.webp" alt="My media" width="90%" /></p>
<p align="center"><i>My media: your library, your requests on their way, your storage</i></p>

<p align="center"><img src="docs/images/admin-requests.webp" alt="Administration: requests" width="90%" /></p>
<p align="center"><i>Administration: the requests, and the downloads at the torrent client</i></p>

<p align="center"><img src="docs/images/admin-stats.webp" alt="Administration: statistics" width="90%" /></p>
<p align="center"><i>Administration: who watches what</i></p>

More in the [user guide](docs/user-guide.md) and the [admin guide](docs/admin-guide.md).

## ✨ Features

### 👤 For your members

- 🏠 **Home** - "Continue watching", "Next up" and the latest additions of each library. Each member picks the rows and
  their order.
- 🔎 **Search everything** - what is on your server, or the whole TMDB catalogue: films, series, actors, directors, with
  filters (genre, year, rating, language, country, streaming platform) kept on every device.
- 🧭 **Discover** - trending titles, what is new on each platform, the most requested on your server, sagas, and "For
  you" from what each member likes.
- 📥 **Requests** - a film, a whole series, a season or a few episodes, with a desired date for titles not out yet. The
  next season can be requested by itself as a member nears the end of a series.
- 📡 **Requests followed live** - queued, downloading with its progress, importing, available. The bell says when it is
  ready.
- 💾 **Storage quota** - a bar shows what a member's media take. A full quota makes new requests wait; they go on by
  themselves once there is room.
- 📚 **My media, Liked, To watch** - your library and your requests on their way, the titles you like (even those not on
  the server yet), and those set aside for later.
- 📅 **Calendar** - the films coming out, and the episodes of the series you follow.
- ▶️ **A complete player** - skip the intro and the credits, the next episode by itself, subtitles searched, styled and
  shifted without leaving the video, audio tracks, quality, speed, previews on the bar, the keyboard.
- 👫 **Friends** - become friends with a code or a link, recommend a title, watch together at the same time. Nobody sees
  anything of you unless you choose it.
- 🔔 **Notifications** - the bell for everything, and e-mail or ntfy for what you choose.
- ⭐ **Reviews and ratings**, **polls** and **announcements**.
- 🩹 **Report a problem** - on a title (subtitles, language, picture) or in general: the answer comes back to the bell.
- 🧒 **Children's profiles** - a child's own profile, with what suits their age, and a parent code to come back.
- 📊 **My activity** - what you watched and for how long, your history, yours to search or to clear.
- 🎨 **Yours** - themes (ready-made, or your colour on a dark or light background), English or French, the size of
  everything per kind of device.
- 📖 **A guide inside the app** - every screen explained, with its pictures.

### 🛠️ For admins

- ✅ **Approval queue** - approve or deny one request or many at once, or let them through by rules (size, genre, trusted
  members). Request for a member, straight from a title.
- 🤖 **Radarr, Sonarr and qBittorrent** - approved requests are sent and searched. The downloads tab shows each torrent's
  progress; retry it, remove it, or give a torrent by hand. Stalled downloads are searched again.
- 💾 **Quotas and storage** - a quota per member, per group or by default, counted at the real size once a title arrives.
  How long media are kept, shared ownership, and requests that wait when the disk is nearly full.
- 🧹 **Cleanup** *(off at first)* - the media nobody owns or requests any more, deleted from the library and from
  Radarr or Sonarr, in the libraries you choose, with a list of what would go first.
- 👥 **Users and groups** - Jellyfin's accounts, groups with shared settings and library access, devices, children's
  accounts.
- 📊 **Statistics and activity** - plays and watch time per member and per library, what is playing now, and a log of
  what happened.
- 🛡️ **Moderation** - reviews, reports answered in the member's notifications, polls, announcements.
- 🔀 **Notification channels** - e-mail, Discord, Telegram, ntfy, Gotify, Pushover, Slack or a webhook, per event.
- 🎨 **Your site** - your name, colour, logo and pictures in place of ViewLok's, in the app, the browser's tab, the
  sign-in page and the e-mails. Your own intro videos before a film.
- 🖥️ **Jellyfin's administration, inside** - libraries, metadata, playback and transcoding, trickplay, plugins and their
  repositories, scheduled tasks, logs, devices, API keys, networking, backups.
- 🩺 **Diagnostics and backups** - TMDB, Radarr, Sonarr and the data folder checked, the database copied every day.

### 📱 The apps

- 🌐 **Web** - served by ViewLok itself, at the address you give it.
- 🤖 **Android** - the same screens, and films or episodes downloaded to watch without the network.
- 🪟 **Windows**, 🍎 **macOS**, 🐧 **Linux** - the site in its own window, with a TV mode for the sofa and a controller
  (Steam Deck included).
- 📺 **TVs** - Jellyfin's TV apps sign in from ViewLok with Quick Connect.

Each app asks for your server's address at its first launch, and your server tells it when a new version is out. See
[The apps](docs/apps.md).

## 📦 Requirements

- **Jellyfin 10.11 or 12**
- **Docker** with Compose, on amd64 or arm64
- A free **[TMDB API key](https://www.themoviedb.org/settings/api)**, for the catalogue
- Optional: **Radarr** and **Sonarr** (with Prowlarr or your indexers) and **qBittorrent**, for requests that download
  by themselves
- Optional: an **SMTP** server, for the e-mails

## 🚀 Quick start

1. In Jellyfin: **Dashboard › API Keys › New API Key**, named ViewLok.
2. Take [docker-compose.yml](docker-compose.yml), and next to it write a file named `.env`:

   ```sh
   JELLYFIN_API_KEY=the key from step 1
   ```

3. In `docker-compose.yml`, set `JELLYFIN_URL` (Jellyfin as the container reaches it) and `JELLYFIN_PUBLIC_URL`
   (Jellyfin as your members' browsers reach it).
4. Start it:

   ```sh
   docker compose up -d
   ```

5. Open `http://<this machine>:8097`, sign in with a Jellyfin administrator's account, and give your TMDB API key in
   **Administration › ViewLok settings › General**.

The whole way, Radarr, Sonarr and https included: [Installing ViewLok](docs/installation.md).

## 📚 Documentation

| | |
|---|---|
| [Installing ViewLok](docs/installation.md) | from zero, step by step |
| [Every environment variable](docs/configuration.md) | and your site's name, look and intros |
| [Reverse proxy and https](docs/reverse-proxy.md) | Caddy, nginx |
| [Updating, backing up, restoring](docs/updating.md) | |
| [Coming from JellyCrowd](docs/from-jellycrowd.md) | its data imported |
| [The apps](docs/apps.md) | Android, Windows, macOS, Linux, TVs |
| [User guide](docs/user-guide.md) | what your members can do |
| [Admin guide](docs/admin-guide.md) | every page of the administration |
| [Troubleshooting](docs/troubleshooting.md) | the logs, and what usually goes wrong |

## ❓ FAQ

**Does it replace Jellyfin's web client?**
For your members, yes: everything they do is in ViewLok. Jellyfin's own web client stays where it is, for the first
setup of a server and the plugins' settings pages.

**Do Jellyfin's apps still work?**
Yes. ViewLok goes through Jellyfin's own API and accounts, and needs no plugin: Jellyfin's apps, its TV apps and the
others keep working as before.

**Where is my data?**
In one folder, `/data` in the container: a SQLite database, its daily copies and the logs. Nothing leaves your server
but what you set up (TMDB, Radarr, Sonarr, your notification channels).

**Does it send anything to you?**
No. No telemetry, no account, no tracking. Your server asks GitHub for the apps' new versions, once an hour at most.

## 🐛 Support and bug reports

Open an [issue](https://github.com/LokLakh-s/ViewLok/issues), with your ViewLok and Jellyfin versions and what the log
says ([Troubleshooting](docs/troubleshooting.md) tells where it is). A security problem: see [SECURITY.md](SECURITY.md).

## 🤝 Contributing

Pull requests and translations are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
cd gateway && npm ci && npm run typecheck && npm test
cd app && npm ci && npm run typecheck && npm test && npm run export:web
cd desktop && node --test test/unit.test.mjs
```

## 📜 Licence

[GNU AGPL v3](LICENSE) or later.
