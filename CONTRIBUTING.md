# Contributing

This repository is generated: each version is exported from the repository where ViewLok is developed, as one commit,
and the history before the first release brings the code in part by part. A pull request is welcome all the same: it is applied there, under your name, at the same paths, and comes out with the next
version. It is therefore closed here rather than merged.

Code, comments and commit messages are in English. The app's texts are in English and French
(`app/src/i18n/en`, `app/src/i18n/fr`), both complete.

## Translations

A new language is welcome. The app's texts are in `app/src/i18n/<language>/`, one file per part of the app, and the
server's notifications in `gateway/src/notify/strings.<language>.json`. Copy the English ones, translate them, and add
the language to `Lang` and `LANGS` in `app/src/i18n/index.ts`: the typecheck fails as long as a text is missing.

Before opening a pull request, run what the README lists under "Contributing".
