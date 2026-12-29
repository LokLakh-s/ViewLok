# Updating, backing up, restoring

## Updating

```sh
docker compose pull viewlok
docker compose up -d viewlok
```

The database is brought up to date at start. **It does not go back**: an older ViewLok refuses a newer database. Back up
first if you may want to return to the version you had.

A page left open loads the new version by itself, at a quiet moment. If it misses a file of the former version before that,
reload it.

The apps update apart: on Windows and Linux, the desktop app offers its new version at start; on a Mac and on Android, the
app says there is one and opens its download. An Android app never gets ahead of your server: it is offered only the version
your server has, or an older one. Your server asks GitHub for them, once an hour at most.

## Backing up

Everything is in `/data`: the database `lokview.db` (requests, quotas, settings and their secrets), its backups and the
logs. ViewLok copies the database every day to `/data/backups` and keeps the 7 latest copies. They are on the same disk:
take one elsewhere from time to time.

```sh
docker compose cp viewlok:/data/backups ./viewlok-backups
```

These files hold your API keys and passwords: keep them as you keep those.

## Restoring

```sh
docker compose stop viewlok
docker compose run --rm --no-deps --entrypoint sh viewlok -c \
  'ls /data/backups; cd /data && rm -f lokview.db-wal lokview.db-shm && cp "backups/$(ls backups | tail -n 1)" lokview.db'
docker compose up -d viewlok
```

This puts back the latest copy. For another one, write its name in place of `$(ls backups | tail -n 1)`.

A damaged database is moved aside and replaced by the latest copy on its own, at start; the log says so.
