# Coming from JellyCrowd

ViewLok takes over JellyCrowd's data: requests and who owns what, quotas, groups, children's accounts, watchlists, reviews,
reports, polls, notifications, history and settings, the keys and passwords among them. JellyCrowd's files are only read.

Do it on a new ViewLok, before setting anything: a line already in ViewLok is never replaced.

1. Install ViewLok ([installation.md](installation.md)) with `LOKVIEW_ACTIVE=false` in its environment, so that it does not
   act beside the plugin. Start it once, then stop it: `docker compose stop viewlok`.

2. Try the import. It writes nothing and prints counts. Replace `/path/to/jellyfin/config` with Jellyfin's configuration
   folder on your machine:

   ```sh
   docker compose run --rm --no-deps -v /path/to/jellyfin/config/plugins:/plugins:ro viewlok \
     node dist/cli/import-jellycrowd.js \
       --data /plugins/Jellyfin.Plugin.JellyCrowd \
       --config /plugins/configurations/Jellyfin.Plugin.JellyCrowd.xml \
       --jellyfin --dry-run
   ```

3. The same without `--dry-run` imports for good.

4. In Jellyfin, Dashboard › Plugins: disable JellyCrowd and restart Jellyfin. Both must never act at the same time: each would
   send and delete on its own.

5. Remove `LOKVIEW_ACTIVE=false`, then `docker compose up -d viewlok`, and look at Administration › ViewLok settings ›
   Diagnostics.

Things to know:

- **JellyCrowd's setting that removes empty shows comes with the rest**, on if it was on there: see
  [What ViewLok deletes](installation.md#what-viewlok-deletes).
- **The adaptive quota is gone**: each member has the quota set for them, for their group, or the default one.
- JellyCrowd kept films and series for the same time. ViewLok has a time for each: yours is taken for both, in
  Administration › Users › Storage.
- **JellyCrowd's intros folder is not read**: send its videos again in Administration › ViewLok settings › Menu and intros
  ([Intros before a film](configuration.md#intros-before-a-film)). Its switches (films, first episodes, at random, not to be
  passed) come with the rest; the intros stay off until a video is there.
- **The "webhook" and "script" download backends are not kept**: with one of them, ViewLok sends nothing until you choose
  Radarr and Sonarr, or none, in Download.
- JellyCrowd's detection of intros and credits stays in the plugin. With JellyCrowd disabled, another plugin has to provide them,
  such as [Intro Skipper](https://github.com/intro-skipper/intro-skipper).
