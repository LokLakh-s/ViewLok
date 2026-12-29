# Installing ViewLok

ViewLok runs beside Jellyfin, in one Docker container: the web app and its server, on one port. Jellyfin stays the
server of your media and keeps its own web interface.

You need:

- **Jellyfin 10.11 or later**;
- Docker with Compose;
- a free [TMDB API key](https://www.themoviedb.org/settings/api), for the catalogue members request from;
- optional: Radarr, Sonarr, Prowlarr and a torrent client, for requests that download by themselves.

## 1. A Jellyfin API key

In Jellyfin: Dashboard › API Keys › New API Key. Name it ViewLok.

This key can do everything on your Jellyfin. Keep it in the `.env` file, never in a file you share.

## 2. The container

Take [docker-compose.yml](../docker-compose.yml), and next to it write a file named `.env`:

```sh
JELLYFIN_API_KEY=the key from step 1
```

Then set two addresses in `docker-compose.yml`. They are often different:

| Variable | Whose view | Example |
|---|---|---|
| `JELLYFIN_URL` | the ViewLok container's | `http://jellyfin:8096` |
| `JELLYFIN_PUBLIC_URL` | a member's browser or phone | `https://jellyfin.example.com`, or `http://192.168.1.10:8096` at home |

Videos go straight from Jellyfin to the member, hence the second one. If you leave it out, the app tries the address it was
opened at, on port 8096, then asks the member.

```sh
docker compose up -d
docker compose logs -f viewlok
```

A wrong setting stops ViewLok at start, with every problem listed in the log.

Open `http://<this machine>:8097` and sign in with a Jellyfin account. Jellyfin's administrators are ViewLok's.

> **ViewLok in https needs Jellyfin in https.** A browser refuses to call an `http://` address from an `https://` page.

Members can also install the apps for Windows, macOS, Linux and Android: Settings › PC app and phone. At its first launch, an
app asks for the address of your ViewLok. In a home without https, `http://192.168.1.10:8097` works in the apps too.

## 3. The first settings

In ViewLok, with an administrator's account: Administration › ViewLok settings.

1. **General**: the TMDB API key. Without it, the catalogue is empty.
2. **Download**: where approved requests go. With Radarr and Sonarr, their address **as the ViewLok container reaches
   them**, their API key, the quality profile and the folder.
3. **Requests and quotas**: whether requests wait for your approval (they do at first). The default quota and how long
   media are kept are in Administration › Users › Storage.
4. **Notifications**: e-mail, Discord, Telegram, ntfy, Gotify, Pushover, Slack or a webhook. The bell in the app always works.
5. **Diagnostics**: checks TMDB, Radarr, Sonarr and the data folder, and says what is wrong.

## What ViewLok deletes

On a new installation, nothing of your existing library goes by itself. Three settings delete media, all under
Requests and quotas:

- a media a member asked to delete goes after a delay (24 hours);
- **Media nobody owns** (no library ticked at first): in the ticked libraries, what no member owns or requests is deleted.
  Ticking a library puts everything in it that nobody requested up for deletion: look at "See what would be deleted" first;
- **the shows in which Jellyfin sees no episode** (off at first): deleted with their folder. Leave it off if some of your
  files are not recognised by Jellyfin: their show looks empty, and they would go with it.

**How long media are kept** (Administration › Users › Storage, never ends at first) deletes no file by itself: when the time is up,
the media stops counting in its member's quota and is nobody's. It goes only if its library is ticked under "Media nobody owns".

## When the disk is nearly full

Give ViewLok a look at the media's disk, and new requests wait instead of filling it, then go on by themselves once there is
room: mount the folder in the `viewlok` service and name it in `STORAGE_PATH`, as the example `docker-compose.yml` shows. The share
kept free (10% at first) is in Administration › Users › Storage.

## Skipping intros and credits

ViewLok reads Jellyfin's media segments. Any plugin that provides them works, such as
[Intro Skipper](https://github.com/intro-skipper/intro-skipper).

## Next

- [Reverse proxy and https](reverse-proxy.md)
- [Every environment variable](configuration.md)
- [Updating, backing up, restoring](updating.md)
- [Coming from JellyCrowd](from-jellycrowd.md)
- [The apps](apps.md)
- [Admin guide](admin-guide.md)
- [Troubleshooting](troubleshooting.md)
