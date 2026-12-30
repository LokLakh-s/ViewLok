# Troubleshooting

## 📜 Where to look

**The log.** ViewLok writes what it does, and every error, to the container's output:

```sh
docker compose logs --tail 200 viewlok
```

The same lines are kept in files, one per day, in `/data/logs/gateway-YYYY-MM-DD.log` (14 days, see
`LOG_RETENTION_DAYS`). They are JSON lines: one per request (app, version, device, member), one per playback (method,
why a video is transcoded), and the errors the apps send back (a broken screen, a playback that failed).
`LOG_LEVEL=debug` says more.

**The diagnostics.** Administration › ViewLok settings › Diagnostics checks TMDB, Radarr, Sonarr and the data folder,
and says what is wrong.

**The health.** `docker compose ps` shows ViewLok `healthy` once it answers. The address `/health` answers
`{"ok":true}`.

## 🚫 ViewLok does not start

A wrong setting stops ViewLok at start, with every problem listed in the log. The usual ones:

- **`JELLYFIN_API_KEY is required`**: the `.env` file is missing, not next to `docker-compose.yml`, or the variable is
  not passed to the container.
- **`/data` is not writable**: a folder of yours needs `chown 1000:1000`; a named volume needs nothing.
- **The database is newer than ViewLok**: you went back to an older version. The database does not go back: take the
  newer image again, or restore a copy made before the update ([Restoring](updating.md#restoring)).

A damaged database is moved aside and replaced by its latest daily copy, on its own, at start: the log says so.

## 🔒 Signing in

- **Signing in fails for everyone**: ViewLok cannot reach Jellyfin. `JELLYFIN_URL` is Jellyfin as the *container*
  reaches it, never `localhost` (the container itself): Jellyfin's service name when both are in the same compose file
  or Docker network, else its IP address.
- **"This Jellyfin is too old"**: ViewLok needs Jellyfin 10.11 or later. Update Jellyfin.
- **The sign-in page cannot find the server**: in the apps, give ViewLok's address with its port when it has one
  (`http://192.168.1.10:8097`), not Jellyfin's.
- **"Too many devices"**: an account opens on a limited number of devices at once. The sign-in page lists them: close
  the one no longer used.

## ▶️ Videos do not play

Videos go straight from Jellyfin to the member's browser or phone, through `JELLYFIN_PUBLIC_URL`:

- it must be reachable **from the member's device**, not only from the server;
- **ViewLok in https needs Jellyfin in https**: a browser refuses to call an `http://` address from an `https://`
  page;
- do not add a content security policy in your proxy: ViewLok sends its own, which allows `JELLYFIN_PUBLIC_URL`
  ([Reverse proxy and https](reverse-proxy.md#content-security-policy)).

A video that stutters: Settings › Playback on this device lowers the quality for that device. The log says why a video
is transcoded.

**The intros are skipped**: the browser refused to start their sound, as it does on a page opened from a link; open the
title and press Play. An intro that stops moving for 8 seconds, or that the device cannot play, is skipped too: convert
it ([Intros before a film](configuration.md#intros-before-a-film)).

## 📥 Requests

- **The catalogue is empty**: no TMDB API key (Administration › ViewLok settings › General).
- **Approved requests go nowhere**: Radarr and Sonarr are not set (Download), their address is not the one the
  *container* reaches, or `VIEWLOK_ACTIVE=false` is still in the environment (then ViewLok sends and deletes nothing).
- **A request waits "for the quota"**: the member's quota is full; it goes on by itself once there is room.
- **A request waits "for space"**: the media's disk is nearly full (`STORAGE_PATH`); it goes on by itself.
- **"Not found yet"**: Radarr or Sonarr found no release; it is searched again regularly, or now with Retry.

## 🌐 Behind a reverse proxy

- **Every member seems to come from the same address**, and they share one rate limit: set `TRUSTED_PROXIES`
  ([Reverse proxy and https](reverse-proxy.md)).
- **An intro video is refused when sent**: the proxy limits the size of a request; allow it, as the nginx example
  does.
- **A page left open misses a file after an update**: reload it.

## 🍎 🪟 The apps

macOS and Windows warn before a first launch, as the apps are not signed with a paid certificate: see
[The apps](apps.md).

## 🐛 Still stuck?

Open an [issue](https://github.com/LokLakh-s/ViewLok/issues) with your ViewLok and Jellyfin versions, how you run
them, and the lines of the log around the problem. Remove your addresses and keys from them first.
