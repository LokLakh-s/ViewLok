# Contributing

ViewLok is developed here. A pull request is welcome: the CI (`.github/workflows/ci.yml`) runs on it, then it is
reviewed and merged here.

Code, comments and commit messages are in English. The app's texts are in English and French
(`app/src/i18n/en`, `app/src/i18n/fr`), both complete.

## Translations

A new language is welcome. The app's texts are in `app/src/i18n/<language>/`, one file per part of the app, and the
server's notifications in `gateway/src/notify/strings.<language>.json`. Copy the English ones, translate them, and add
the language to `Lang` and `LANGS` in `app/src/i18n/index.ts`: the typecheck fails as long as a text is missing.

Before opening a pull request, run what the README lists under "Contributing".
