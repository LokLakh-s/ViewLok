# Configuration

The environment holds what ViewLok needs to start. Everything else is set in the app: Administration › ViewLok settings.

| Variable | Default | What |
|---|---|---|
| `JELLYFIN_URL` | required | Jellyfin, as the container reaches it |
| `JELLYFIN_API_KEY` | required | a Jellyfin API key |
| `JELLYFIN_PUBLIC_URL` | empty | Jellyfin, as the members' browsers and phones reach it. Empty: the app looks for it, then asks |
| `SITE_URL` | empty | ViewLok's own address, for the buttons and the banner of the e-mails. Empty: they have none |
| `TZ` | UTC | the server's time zone: Jellyfin's access schedules, days and times in the logs |
| `TRUSTED_PROXIES` | `127.0.0.1` | the reverse proxies whose `X-Forwarded-For` is believed: addresses or networks, separated by commas. Empty: none |
| `STORAGE_PATH` | empty | a folder on the disk the media are on, as the container sees it: requests wait when that disk is nearly full (Administration › Users › Storage). Mounted read-only is enough. Empty: the disk is not looked at |
| `WATCH_JELLYFIN` | `true` | follows Jellyfin: what is in the library, what is being played. `false`: no history, nothing "already on the server", and ViewLok acts on nothing |
| `WATCH_LIBRARY_USER` | empty | a Jellyfin account (name or id) that sees every library: additions then show at once. Empty: within five minutes |
| `WATCH_SWEEP_MINUTES` | `5` | minutes between two looks at what is new in the library |
| `WATCH_FULL_SWEEP_MINUTES` | `60` | minutes between two looks at the whole library |
| `VIEWLOK_ACTIVE` | as `WATCH_JELLYFIN` | `false`: nothing is sent to Radarr or Sonarr, nothing is deleted, no scheduled task runs. To try ViewLok beside a plugin that still does it |
| `OMDB_API_KEY` | empty | an [OMDb](https://www.omdbapi.com/apikey.aspx) key: the shows' genres completed with IMDb's. **This writes the genres in Jellyfin.** Empty: untouched |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `LOG_RETENTION_DAYS` | `14` | days of log files kept in `/data/logs`. `0`: the container's output alone |
| `PORT`, `HOST` | `8080`, `0.0.0.0` | where the server listens, inside the container |
| `DATA_DIR` | `/data` | the database, its backups, the logs, your site's pictures and the intros' videos |
| `WEB_DIR` | `/app/web` | the web app's files. Empty: the server answers its API alone, at the root, for a web server in front that serves the app and passes `/lokview-api/` on without that prefix |

`/data` holds the settings' secrets and the members' data. It must be writable by the user 1000: a named volume is, a folder
of yours needs `chown 1000:1000`.

## Your site's name and look

Administration › Server › Branding, "Your site": the name your members see in place of ViewLok's (in the app, the browser's
tab, the sign-in page and the e-mails), its colour, and its pictures, each with the size it needs written beside it: the
logo (and one for light themes), the name drawn as a picture, the tab's icon, the e-mails' banner and the sign-in page's
background. They are kept in `/data/brand`. The apps installed on phones and computers keep ViewLok's icon and name on
the home screen, and show your site's brand once they reach it. The settings still say "With ViewLok" beside the
version, with a link to its code.

## Intros before a film

Administration › ViewLok settings › Menu and intros: videos of yours played before a film or a show's first episode, in
every ViewLok app (the site, phones, computers and TVs), never when a playback resumes, on a live channel or when watching
together. Send them from a computer, on the site: MP4 (H.264 and AAC) or WebM, up to 200 MB each, 10 at most. Each one
can be turned off, moved or removed; one of them at random or all in their order. They are kept in `/data/intros`.
Jellyfin's own apps do not play them.

They play as at the cinema: full screen, nothing over them, no pointer, and no key stops them (Escape still leaves the
player). **Skip the intro** only shows if you let members skip them. On Android, they play in landscape, the system's
bars hidden. A film never waits on an intro: one the device cannot play, or that stops moving for 8 seconds, is
skipped. So are they all when the browser refuses to start their sound, on a page opened from a link rather than with
Play: the player then asks for Play, as it does without an intro.

A video the browser cannot play (HEVC, an MKV) is refused before it is sent. Convert it first, for example:

```sh
ffmpeg -i video.mkv -c:v libx264 -c:a aac -movflags +faststart intro.mp4
```

Behind nginx, allow the size of such a video: see [Reverse proxy and https](reverse-proxy.md#nginx).
