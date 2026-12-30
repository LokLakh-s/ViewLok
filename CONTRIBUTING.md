# Contributing

ViewLok is developed here. A pull request is welcome: the CI (`.github/workflows/ci.yml`) runs on it, then it is
reviewed and merged here.

Code, comments and commit messages are in English. The app's texts are in English and French
(`app/src/i18n/en`, `app/src/i18n/fr`), both complete.

## Translations

A new language is welcome. The app's texts are in `app/src/i18n/<language>/`, one file per part of the app, and the
server's notifications in `gateway/src/notify/strings.<language>.json`. Copy the English ones, translate them, and add
the language to `Lang` and `LANGS` in `app/src/i18n/index.ts`: the typecheck fails as long as a text is missing.

## Tests

What the CI runs on a pull request (`.github/workflows/ci.yml`), on your machine:

```sh
cd gateway && npm ci && npm run typecheck && npm test
cd app && npm ci && npm run typecheck && npm test && npm run export:web
cd desktop && node --test test/unit.test.mjs
cd app && npm run test:e2e   # Playwright in a throwaway Docker container, every server mocked
```

The CI runs the essential end-to-end tests, plus the test files your changes edit; `[full e2e]` in the last
commit's message runs them all, with the desktop app's first launch and the Android app's build. The bench
(`.github/workflows/bench.yml`, `scripts/bench/`) tries the Docker image against real, throwaway Jellyfin servers: run
by hand, or by `[bench]` in the last commit's message.

## Versions

One number for the repository (`VERSION`), given only to the parts a version changes:
`scripts/version.sh patch|minor app gateway desktop`. Each version has its entry at the top of
`app/public/nouveautes.json`, in English and French, and `NEWS_LATEST` (`app/src/lib/news.ts`) takes its number: it is
the app's What's new, and the release's notes. The tag `v<version>` builds and publishes the release
(`.github/workflows/release.yml`).
