# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately instead, from this repository's
**Security** tab: **Report a vulnerability**. Only the maintainers see it.

Say what an attacker can do, on which version, and how to reproduce it. You get an answer within a week, and the fix
comes out as a new version as soon as it is ready; you are credited in its notes unless you prefer not to be.

## Supported versions

Only the latest release gets security fixes: update with `docker compose pull` ([Updating](docs/updating.md)).

## What ViewLok keeps

`/data` holds the settings' secrets (your Jellyfin, Radarr, Sonarr and notification keys) and the members' data. Keep
its backups as you keep those keys. ViewLok never sends them anywhere but to the services you set them for.
