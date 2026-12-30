#!/usr/bin/env bash
# One version counter for the whole repository: each release takes the next number, given only to the parts it changes,
# so a part left alone keeps its own (its app is not rebuilt for nothing). VERSION holds the last number given.
#   scripts/version.sh minor|patch app gateway desktop
# app: the web app and the Android app (app/package.json, app/app.json); gateway: the server and the Docker image;
# desktop: the desktop apps. minor: something new; patch: a fix. Then the news (app/public/nouveautes.json, first entry)
# and NEWS_LATEST (app/src/lib/news.ts) take the app's number, and the tag v<number> starts the release (release.yml).
# Prints the number given.
set -euo pipefail
cd "$(dirname "$0")/.."
kind="${1:-}"; shift || true
[ "$kind" = minor ] || [ "$kind" = patch ] || { echo "usage: $0 minor|patch <app|gateway|desktop>..." >&2; exit 2; }
[ $# -gt 0 ] || { echo "$0: name the parts this release changes" >&2; exit 2; }
for part in "$@"; do
  case "$part" in app|gateway|desktop) ;; *) echo "$0: unknown part: $part" >&2; exit 2 ;; esac
done
IFS=. read -r major minor patch < VERSION
if [ "$kind" = minor ]; then minor=$((minor + 1)); patch=0; else patch=$((patch + 1)); fi
next="$major.$minor.$patch"
# package.json, its lock (the package's own entries), and for the app app.json's expo.version.
for part in "$@"; do
  NEXT="$next" PART="$part" node -e '
    const fs = require("fs");
    const edit = (file, change) => { const j = JSON.parse(fs.readFileSync(file, "utf8")); change(j); fs.writeFileSync(file, JSON.stringify(j, null, 2) + "\n"); };
    const v = process.env.NEXT, dir = process.env.PART;
    edit(`${dir}/package.json`, (j) => { j.version = v; });
    if (fs.existsSync(`${dir}/package-lock.json`)) edit(`${dir}/package-lock.json`, (j) => { j.version = v; if (j.packages && j.packages[""]) j.packages[""].version = v; });
    if (dir === "app") edit("app/app.json", (j) => { j.expo.version = v; });
  '
done
echo "$next" > VERSION
echo "$next"
