#!/usr/bin/env bash
# ViewLok's image started alone, without network: it answers, serves the app and its API, writes its database. Run by the CI
# (.github/workflows/ci.yml); against real Jellyfin servers: the bench (bench.yml).
#   scripts/ci/image-check.sh <image> <container name>
set -euo pipefail
image="$1" name="$2"
trap 'docker rm -f -v "$name" >/dev/null 2>&1 || true' EXIT

docker run -d --name "$name" --network none -e JELLYFIN_URL=http://127.0.0.1:9 -e JELLYFIN_API_KEY=none \
  -e JELLYFIN_PUBLIC_URL=https://jellyfin.example "$image" >/dev/null
fail() { echo "✗ $1" >&2; docker logs --tail 40 "$name" >&2; exit 1; }
ok() { echo "✓ $1"; }
# Within the container: no port is published.
get() { docker exec "$name" wget -q -O - "http://127.0.0.1:8080$1"; }
headers() { docker exec "$name" wget -S -q -O /dev/null --header 'Accept-Encoding: gzip' "http://127.0.0.1:8080$1" 2>&1; }

for _ in $(seq 60); do get /health >/dev/null 2>&1 && break; sleep 0.5; done
[ "$(get /health)" = '{"ok":true}' ] || fail 'the probe'
ok "answers ($(docker image inspect -f '{{.Size}}' "$image" | awk '{printf "%d MB", $1 / 1e6}'))"

page="$(get /)"
grep -q '<title>ViewLok' <<<"$page" || fail "the app's page"
[ "$(get /item/abc)" = "$page" ] || fail 'a deep link gives the page'
grep -qi "content-security-policy: .*https://jellyfin.example" <<<"$(headers /)" || fail "the page's security policy"
bundle="$(grep -o '/_expo/static/js/web/[^"]*\.js' <<<"$page" | head -n 1)"
[ -n "$bundle" ] || fail 'the page names its code'
grep -qi 'content-encoding: gzip' <<<"$(headers "$bundle")" || fail 'the code compressed'
ok "the app ($bundle)"

grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' <<<"$(get /version.txt)" || fail "the site's version"

server="$(get /lokview-api/server)"
grep -q '"Name":"ViewLok"' <<<"$server" && grep -q '"JellyfinUrl":"https://jellyfin.example"' <<<"$server" || fail "the API: $server"
ok 'the API, under its prefix'

[ "$(docker exec "$name" id -u)" = 1000 ] || fail 'not run as root'
docker exec "$name" test -s /data/lokview.db || fail 'the database'
docker exec "$name" sh -c '! command -v gcc && ! ls /app/test /app/src 2>/dev/null' >/dev/null || fail 'nothing but what runs'
ok 'the database; nothing but what runs'
