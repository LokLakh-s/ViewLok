// The database schema, as an ordered list of migrations. A database records the last one
// applied in PRAGMA user_version; opening it applies the newer ones, each in a transaction.
// Never edit a migration once released: add a new one. The bricks' tables are theirs (db.ts, migrateBrick): versions 1,
// 14, 21, 23 and 26 went to their bricks on 14/11/2026 (version 28).
//
// Conventions: Jellyfin ids (users, items, libraries) and JellyCrowd ids are stored as 32
// lowercase hexadecimal digits (normalizeId); times as ISO 8601 UTC text; booleans as 0/1;
// lists as JSON text. Field meanings come from JellyCrowd 1.6.0.0 (commit 69d5fcb), whose
// models are cited as JC/Models/<file>:<lines> (docs/sortie-jellycrowd/).

import type { Database } from 'better-sqlite3';

export interface Migration {
  version: number;
  name: string;
  sql: string;
  /** What SQL alone cannot decide, run after it in the same transaction. */
  run?: (db: Database) => void;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 2,
    name: 'members: requests, quotas, social, notifications, preferences, history, settings',
    sql: `
      -- Requests (JC/Models/RequestRecord.cs:8-149). What a member owns ("My media") is a
      -- request with status 'Available' (1-demandes §0): there is no separate table.
      CREATE TABLE requests (
        id                    TEXT PRIMARY KEY,
        user_id               TEXT NOT NULL,
        tmdb_id               INTEGER NOT NULL,
        media_type            TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
        title                 TEXT NOT NULL,      -- captured at request time
        poster_path           TEXT,               -- TMDB relative path
        release_date          TEXT,               -- as captured (ISO date text)
        season                INTEGER,            -- null: movie or whole show
        episode               INTEGER,            -- null: whole season, show or movie
        estimated_episodes    INTEGER,            -- episodes still to download; null reads as 1 (RequestRecord.cs:55-61)
        present_episodes      INTEGER NOT NULL DEFAULT 0,
        progress_at           TEXT,               -- when present_episodes last grew
        status                TEXT NOT NULL CHECK (status IN ('Pending', 'Approved', 'Denied', 'Available')),
        held_for_quota        INTEGER NOT NULL DEFAULT 0,  -- meaningful for Pending only
        requested_at          TEXT NOT NULL,
        desired_at            TEXT,               -- defers the dispatch
        decided_at            TEXT,
        decided_by            TEXT,               -- the deciding administrator
        jellyfin_item_id      TEXT,
        available_at          TEXT,               -- start of the ownership expiry countdown
        deletion_requested_at TEXT,
        dispatched_at         TEXT,
        dispatch_error        TEXT,
        dispatch_attempted_at TEXT,
        not_found_notified_at TEXT
      );
      CREATE INDEX requests_user ON requests (user_id);
      CREATE INDEX requests_title ON requests (media_type, tmdb_id);
      CREATE INDEX requests_status ON requests (status);

      -- Per-member overrides (JC/Models/UserQuotaOverride.cs:10-45). Null: fall back to the
      -- group, then the global setting. quota_bytes 0 means unlimited. JellyCrowd's
      -- PluginAccess has no counterpart (3-jellyfin-donnees-reglages §5 E).
      CREATE TABLE quota_overrides (
        user_id                 TEXT PRIMARY KEY,
        quota_bytes             INTEGER,
        can_request             INTEGER,
        auto_approve            INTEGER,
        max_requests_per_period INTEGER
      );

      -- Groups (JC/Models/UserGroup.cs:13-58). Ordered: a member's group is the first one
      -- listing them (JC/Services/RequestPolicy.cs:42-54). The legacy ChildMode/ChildMaxAge
      -- become child accounts on import (JC/Services/ChildAccountPolicy.cs:66-82).
      CREATE TABLE user_groups (
        id                      TEXT PRIMARY KEY,
        position                INTEGER NOT NULL,
        name                    TEXT NOT NULL,
        quota_bytes             INTEGER,
        can_request             INTEGER,
        auto_approve            INTEGER,
        max_requests_per_period INTEGER,
        library_ids             TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE user_group_members (
        group_id TEXT NOT NULL REFERENCES user_groups (id) ON DELETE CASCADE,
        user_id  TEXT NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY (group_id, user_id)
      );
      CREATE INDEX user_group_members_user ON user_group_members (user_id);

      -- Child accounts (JC/Models/ChildAccount.cs:12-25): max_age 0 (all ages), 10, 12 or 16.
      CREATE TABLE child_accounts (
        user_id TEXT PRIMARY KEY,
        max_age INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE child_parents (
        child_id  TEXT NOT NULL REFERENCES child_accounts (user_id) ON DELETE CASCADE,
        parent_id TEXT NOT NULL,
        position  INTEGER NOT NULL,
        PRIMARY KEY (child_id, parent_id)
      );

      -- "To watch" (JC/Models/WatchlistEntry.cs:8-48), one entry per member and title
      -- (JC/Services/JsonWatchlistStore.cs:42-49).
      CREATE TABLE watchlist (
        id           TEXT PRIMARY KEY,
        user_id      TEXT NOT NULL,
        tmdb_id      INTEGER NOT NULL,
        media_type   TEXT NOT NULL,
        title        TEXT NOT NULL,
        poster_path  TEXT,
        release_date TEXT,
        added_at     TEXT NOT NULL,
        UNIQUE (user_id, media_type, tmdb_id)
      );

      -- Reviews (JC/Models/MediaComment.cs:8-41). rating 1-10, 0 = none. No uniqueness:
      -- the API keeps one per member and title (AddOrUpdateAsync, JsonMediaCommentStore.cs:54-93)
      -- but the store's AddAsync (:33-52) appends, so older data may hold several.
      CREATE TABLE reviews (
        id         TEXT PRIMARY KEY,
        media_type TEXT NOT NULL,
        tmdb_id    INTEGER NOT NULL,
        title      TEXT NOT NULL DEFAULT '',
        user_id    TEXT NOT NULL,
        user_name  TEXT NOT NULL DEFAULT '',   -- captured at writing time
        text       TEXT NOT NULL DEFAULT '',
        rating     INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        hidden     INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX reviews_title ON reviews (media_type, tmdb_id);
      CREATE INDEX reviews_user ON reviews (user_id);

      -- Reports (JC/Models/MediaReport.cs:11-47). A general report has media_type '' and
      -- tmdb_id 0.
      CREATE TABLE reports (
        id             TEXT PRIMARY KEY,
        media_type     TEXT NOT NULL DEFAULT '',
        tmdb_id        INTEGER NOT NULL DEFAULT 0,
        title          TEXT NOT NULL DEFAULT '',
        user_id        TEXT NOT NULL,
        user_name      TEXT NOT NULL DEFAULT '',
        message        TEXT NOT NULL,
        type           TEXT NOT NULL DEFAULT 'other',
        created_at     TEXT NOT NULL,
        resolved       INTEGER NOT NULL DEFAULT 0,
        admin_response TEXT NOT NULL DEFAULT ''
      );

      -- Polls (JC/Models/Poll.cs:12-53, PollOption.cs:9-15, PollVote.cs:11-24). group_ids
      -- empty: everyone. One vote per member, which a new vote replaces.
      CREATE TABLE polls (
        id           TEXT PRIMARY KEY,
        question     TEXT NOT NULL,
        multi_choice INTEGER NOT NULL DEFAULT 0,
        show_results INTEGER NOT NULL DEFAULT 1,
        created_at   TEXT NOT NULL,
        closes_at    TEXT,
        closed       INTEGER NOT NULL DEFAULT 0,
        closed_at    TEXT,
        group_ids    TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE poll_options (
        id       TEXT PRIMARY KEY,
        poll_id  TEXT NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        text     TEXT NOT NULL
      );
      CREATE TABLE poll_votes (
        poll_id    TEXT NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
        user_id    TEXT NOT NULL,
        user_name  TEXT NOT NULL DEFAULT '',
        option_ids TEXT NOT NULL DEFAULT '[]',
        voted_at   TEXT NOT NULL,
        PRIMARY KEY (poll_id, user_id)
      );

      -- The bell (JC/Models/UserNotification.cs:9-39). ref_id: the poll a 'Poll'
      -- notification opens.
      CREATE TABLE notifications (
        id          TEXT PRIMARY KEY,
        user_id     TEXT NOT NULL,
        event       TEXT NOT NULL,
        title       TEXT NOT NULL DEFAULT '',
        message     TEXT NOT NULL DEFAULT '',
        poster_path TEXT,
        ref_id      TEXT,
        created_at  TEXT NOT NULL,
        read        INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX notifications_user ON notifications (user_id, created_at);

      -- A member's preferences (JC/Models/UserNotificationPrefs.cs:9-76): personal delivery,
      -- history visibility, next season, version (original, dubbed, subtitled) and subtitle
      -- languages. No row: the defaults (enabled, everything else off).
      CREATE TABLE member_prefs (
        user_id                     TEXT PRIMARY KEY,
        enabled                     INTEGER NOT NULL DEFAULT 1,
        email                       TEXT,
        ntfy_topic                  TEXT,
        notify_available_unreleased INTEGER NOT NULL DEFAULT 0,
        notify_available_released   INTEGER NOT NULL DEFAULT 0,
        notify_decisions            INTEGER NOT NULL DEFAULT 0,
        notify_quota_expiry         INTEGER NOT NULL DEFAULT 0,
        history_hidden              INTEGER NOT NULL DEFAULT 0,
        auto_request_next_season    INTEGER NOT NULL DEFAULT 0,
        language_preference         TEXT NOT NULL DEFAULT '' CHECK (language_preference IN ('', 'original', 'dubbed', 'subtitled')),
        subtitle_languages          TEXT NOT NULL DEFAULT '[]'
      );

      -- Removed from "Continue watching" (JC/Models/HiddenResumeEntry.cs:10-25): a movie, or
      -- a whole show through series_id.
      CREATE TABLE hidden_resume (
        user_id   TEXT NOT NULL,
        item_id   TEXT NOT NULL,
        series_id TEXT,
        title     TEXT NOT NULL DEFAULT '',
        hidden_at TEXT NOT NULL,
        PRIMARY KEY (user_id, item_id)
      );

      -- Viewing history (JC/Models/PlaybackRecord.cs:10-52), names captured at play time.
      CREATE TABLE playback_history (
        id           TEXT PRIMARY KEY,
        user_id      TEXT NOT NULL,
        user_name    TEXT NOT NULL DEFAULT '',
        item_id      TEXT NOT NULL,
        item_name    TEXT NOT NULL DEFAULT '',
        item_type    TEXT NOT NULL DEFAULT '',
        series_name  TEXT NOT NULL DEFAULT '',
        series_id    TEXT NOT NULL DEFAULT '',
        season       INTEGER,
        episode      INTEGER,
        client       TEXT NOT NULL DEFAULT '',
        library_name TEXT NOT NULL DEFAULT '',
        played_at    TEXT NOT NULL,   -- start of the viewing
        minutes      REAL NOT NULL DEFAULT 0
      );
      CREATE INDEX playback_history_user ON playback_history (user_id, played_at);
      CREATE INDEX playback_history_time ON playback_history (played_at);

      -- The activity log of the administration (JC/Models/ActivityEntry.cs:8-30).
      CREATE TABLE activity_log (
        id       TEXT PRIMARY KEY,
        at       TEXT NOT NULL,
        level    TEXT NOT NULL DEFAULT 'info',
        category TEXT NOT NULL DEFAULT 'system',
        user     TEXT,              -- display name of the member concerned, if any
        message  TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX activity_log_time ON activity_log (at);

      -- Seasons already requested automatically, never twice (JC/Models/AutoRequestEntry.cs:9-21).
      CREATE TABLE auto_requests (
        user_id TEXT NOT NULL,
        tmdb_id INTEGER NOT NULL,
        season  INTEGER NOT NULL,
        at      TEXT NOT NULL,
        PRIMARY KEY (user_id, tmdb_id, season)
      );

      -- Adaptive quota state (JC/Models/UserActivity.cs:11-42, DailyWatch.cs, AdaptiveTier.cs).
      CREATE TABLE adaptive_quota (
        user_id            TEXT PRIMARY KEY,
        last_seen_at       TEXT,
        tier               TEXT NOT NULL DEFAULT 'Base' CHECK (tier IN ('Floor', 'Base', 'Ceiling')),
        probation_start_at TEXT,
        frozen_quota_bytes INTEGER
      );
      CREATE TABLE adaptive_daily_watch (
        user_id TEXT NOT NULL,
        day     TEXT NOT NULL,   -- UTC day, yyyy-MM-dd
        minutes REAL NOT NULL,
        PRIMARY KEY (user_id, day)
      );

      -- ViewLok's own settings (settings.ts), one JSON value per key; absent keys take
      -- their default.
      CREATE TABLE settings (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- Each run of the JellyCrowd import (jellycrowd-import/), with its counts.
      CREATE TABLE import_runs (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        started_at  TEXT NOT NULL,
        finished_at TEXT NOT NULL,
        source      TEXT NOT NULL,
        report      TEXT NOT NULL
      );
    `,
  },
  {
    version: 3,
    name: 'library index and Jellyfin watch state',
    sql: `
      -- What Jellyfin's library holds, by TMDB id (library/index.ts). Rebuilt by the
      -- sweeps; nothing here is authoritative. Virtual (missing) episodes are left out.
      CREATE TABLE library_items (
        item_id        TEXT PRIMARY KEY,
        type           TEXT NOT NULL CHECK (type IN ('Movie', 'Series', 'Season', 'Episode')),
        name           TEXT NOT NULL DEFAULT '',
        tmdb_id        INTEGER,   -- movies and series only: a season's TMDB id is another id space
        series_id      TEXT,      -- seasons and episodes
        season_id      TEXT,      -- episodes
        season_number  INTEGER,   -- seasons (IndexNumber) and episodes (ParentIndexNumber)
        episode_number INTEGER,   -- episodes (IndexNumber)
        size_bytes     INTEGER,   -- movies and episodes: the size of the item's own media source
        synced_at      TEXT NOT NULL
      );
      CREATE INDEX library_items_tmdb ON library_items (type, tmdb_id);
      CREATE INDEX library_items_series ON library_items (series_id, season_number, episode_number);

      -- Small state of the Jellyfin watch (last sweeps…).
      CREATE TABLE watch_state (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    version: 4,
    name: 'members: plugin access, notification language, server keys',
    sql: `
      -- PluginAccess after all (step 2: the app hides the catalogue with it): true always shows
      -- ViewLok's member features, false never, null follows HiddenFromUsers
      -- (JC/Models/UserQuotaOverride.cs:45, UserGroup.cs:38; JC/Services/RequestPolicy.cs:95-110).
      ALTER TABLE quota_overrides ADD COLUMN plugin_access INTEGER;
      ALTER TABLE user_groups ADD COLUMN plugin_access INTEGER;

      -- The language the member's app declared for their notifications (a ViewLok addition):
      -- a two-letter code, null when unknown.
      ALTER TABLE member_prefs ADD COLUMN language TEXT;

      -- Keys the server makes for itself (e.g. the one behind the settings' secret fingerprints).
      CREATE TABLE server_keys (
        name  TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    version: 5,
    name: 'child accounts: their own provider account, devices handed to a child',
    sql: `
      -- The provider's account a child signs in with, lowercased; null: profile only
      -- (docs/COMPTES-ENFANTS.md). One child per account. created_at: when ViewLok made it a child.
      ALTER TABLE child_accounts ADD COLUMN provider_username TEXT;
      ALTER TABLE child_accounts ADD COLUMN created_at TEXT;
      CREATE UNIQUE INDEX child_accounts_provider ON child_accounts (provider_username);

      -- A parent's device on which a child's profile was opened: no adult session opens there
      -- again on an provider session older than locked_at (kids/, signin.ts).
      CREATE TABLE child_device_locks (
        device_id TEXT PRIMARY KEY,   -- the parent's DeviceId
        parent_id TEXT NOT NULL,
        child_id  TEXT NOT NULL,
        locked_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 6,
    name: 'the parent code that protects going back from a child profile',
    sql: `
      -- A parent's 4-digit code (decided 02/10/2026, docs/COMPTES-ENFANTS.md): an scrypt hash and its
      -- salt, never the code; the wrong codes in a row, and until when they lock it (kids/pin.ts).
      CREATE TABLE parent_pins (
        user_id      TEXT PRIMARY KEY,
        hash         TEXT NOT NULL,
        salt         TEXT NOT NULL,
        failures     INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        updated_at   TEXT NOT NULL
      );
    `,
  },
  {
    version: 7,
    name: 'the subtitle mode a member had before the VOSTFR',
    sql: `
      -- The member's Jellyfin SubtitleMode when their version became VOSTFR (which sets it to Always), put back
      -- when they leave it (decided 02/10/2026; JellyCrowd left Always). Null: nothing kept.
      ALTER TABLE member_prefs ADD COLUMN subtitle_mode_before TEXT;
    `,
  },
  {
    version: 8,
    name: 'what subtitle tracks say once read',
    sql: `
      -- A text subtitle track read by ViewLok's server (subtitles/): its language when the file says none, and
      -- whether it is for the deaf (SDH). signature: codec, title, language, external - the same track, should
      -- the indexes shift (an external file added comes first).
      CREATE TABLE subtitle_insights (
        item_id          TEXT NOT NULL,
        media_source_id  TEXT NOT NULL,
        stream_index     INTEGER NOT NULL,
        signature        TEXT NOT NULL,
        language         TEXT,
        hearing_impaired INTEGER NOT NULL,
        analyzed_at      TEXT NOT NULL,
        PRIMARY KEY (item_id, media_source_id, stream_index)
      );
    `,
  },
  {
    version: 9,
    name: 'the notice before an ownership lapses',
    sql: `
      -- The owner was told their ownership lapses soon (decided 03/10/2026, ExpiryWarningDays). available_at: the
      -- request's AvailableAt when they were told; a renewal moves it, so the next period is told again.
      CREATE TABLE expiry_warnings (
        request_id   TEXT PRIMARY KEY,
        available_at TEXT NOT NULL,
        warned_at    TEXT NOT NULL
      );
    `,
  },
  {
    version: 10,
    name: 'since when a library item is owned by nobody',
    sql: `
      -- The unowned cleanup deletes an item once nobody has wanted it for DeletionRetentionHours (as JellyCrowd 1.10):
      -- an ownership taken away or lapsed leaves time to give it to someone. Forgotten when it is wanted again or gone.
      CREATE TABLE unowned_since (
        item_id TEXT PRIMARY KEY,
        since   TEXT NOT NULL
      );
    `,
  },
  {
    version: 11,
    name: 'a dispatch failing for long, a movie without a release date',
    sql: `
      -- JellyCrowd 1.7: a request that keeps failing to reach Radarr/Sonarr is retried at a growing interval, from
      -- when it started failing; a movie TMDB lists no date for yet waits for one (searching it is pointless).
      ALTER TABLE requests ADD COLUMN dispatch_failing_since TEXT;
      ALTER TABLE requests ADD COLUMN awaiting_release_date INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 12,
    name: 'TMDB shows Sonarr files as seasons of another series',
    sql: `
      -- JellyCrowd 1.8 (servarr/series-mapping.ts): TMDB lists "Monster: The Lizzie Borden Story" as a show of its own,
      -- TVDB (which Sonarr follows) as season 4 of "Monster". seasons: [{"TmdbSeason":1,"SonarrSeason":4}, …].
      CREATE TABLE series_mappings (
        tmdb_id    INTEGER PRIMARY KEY,
        tvdb_id    INTEGER NOT NULL,
        tvdb_title TEXT,
        seasons    TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX series_mappings_tvdb ON series_mappings (tvdb_id);
      -- A series' TVDB id (ProviderIds.Tvdb): where a mapped show's seasons are found in the library.
      ALTER TABLE library_items ADD COLUMN tvdb_id INTEGER;
      CREATE INDEX library_items_tvdb ON library_items (type, tvdb_id);
    `,
  },
  {
    version: 13,
    name: "« J'aime » on titles not on ViewLok",
    sql: `
      -- A title of the catalogue a member likes while it is not on ViewLok (social/likes.ts, asked 15/10/2026): one row
      -- per member and title, its name and poster as the app sent them. Once the title is on ViewLok, the like becomes
      -- Jellyfin's favorite there and the row goes.
      CREATE TABLE likes (
        user_id      TEXT NOT NULL,
        media_type   TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
        tmdb_id      INTEGER NOT NULL,
        title        TEXT NOT NULL,
        poster_path  TEXT,
        release_date TEXT,
        added_at     TEXT NOT NULL,
        PRIMARY KEY (user_id, media_type, tmdb_id)
      );
      CREATE INDEX likes_title ON likes (media_type, tmdb_id);
    `,
  },
  {
    version: 15,
    name: 'e-mails at all',
    sql: `
      -- Whether a member's notifications go by e-mail at all (asked 16/10/2026): with the account's e-mail as the
      -- default address, a blank one no longer turns e-mail off; this does (ntfy and the bell stay).
      ALTER TABLE member_prefs ADD COLUMN by_email INTEGER NOT NULL DEFAULT 1;
    `,
  },
  {
    version: 16,
    name: "a report's season, episode and item",
    sql: `
      -- JellyCrowd 1.11 (16/10/2026): a report filed from a Jellyfin page keeps the season and episode it is about
      -- (NULL: the whole title, or the whole season) and that page's item (32 hex, '' when none), so the
      -- administrators' queue names "Dark · S2E5" and opens it.
      ALTER TABLE reports ADD COLUMN season INTEGER;
      ALTER TABLE reports ADD COLUMN episode INTEGER;
      ALTER TABLE reports ADD COLUMN item_id TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    version: 17,
    name: "series' genres",
    sql: `
      -- The series whose genres ViewLok looked at (genres/job.ts, asked 17/10/2026: TMDB's "Science-Fiction &
      -- Fantastique" cut with IMDb's genres). written = 1: ViewLok saved (and locked) them; that save gave the series'
      -- rating to its seasons and episodes, so the rating it had then is kept, to save it again when it changes.
      CREATE TABLE series_genres (
        item_id         TEXT PRIMARY KEY,
        written         INTEGER NOT NULL,
        official_rating TEXT,
        custom_rating   TEXT,
        checked_at      TEXT NOT NULL
      );
    `,
  },
  {
    version: 18,
    name: 'downloads of the day',
    sql: `
      -- The files a member downloaded (downloads/, asked 20/10/2026: a number a day, Paris time), one row per item
      -- and day: the same file again that day (a resumed download) is not counted twice.
      CREATE TABLE downloads (
        user_id  TEXT NOT NULL,
        day      TEXT NOT NULL,
        item_id  TEXT NOT NULL,
        first_at TEXT NOT NULL,
        PRIMARY KEY (user_id, day, item_id)
      );
    `,
  },
  {
    version: 19,
    name: 'how long a member keeps their media',
    sql: `
      -- The member's choice (requests/keep.ts, decided 20/10/2026), in days, for all their media; NULL: the general
      -- time (MediaExpiryDays). Bounded by MediaKeepMinDays and MediaKeepMaxDays when it is read.
      ALTER TABLE member_prefs ADD COLUMN keep_days INTEGER;
    `,
  },
  {
    version: 20,
    name: 'friends',
    sql: `
      -- Friends (social/friends.ts, decided 20/10/2026: ViewLok's own, by code). Each member's code (given
      -- to whom they choose) and what they show their friends: what they like, what they watch (nothing by default).
      CREATE TABLE friend_profiles (
        user_id       TEXT PRIMARY KEY,
        code          TEXT NOT NULL UNIQUE,
        share_likes   INTEGER NOT NULL DEFAULT 0,
        share_watched INTEGER NOT NULL DEFAULT 0,
        created_at    TEXT NOT NULL
      );
      -- One row per pair, the smaller id first.
      CREATE TABLE friendships (
        a          TEXT NOT NULL,
        b          TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (a, b)
      );
      CREATE INDEX friendships_b ON friendships (b);
      -- A title recommended to a friend: once a day per title and friend.
      CREATE TABLE recommendations (
        from_user  TEXT NOT NULL,
        to_user    TEXT NOT NULL,
        media_type TEXT NOT NULL,
        tmdb_id    INTEGER NOT NULL,
        sent_at    TEXT NOT NULL
      );
      CREATE INDEX recommendations_pair ON recommendations (from_user, to_user, media_type, tmdb_id);
    `,
  },
  {
    version: 22,
    name: 'playlist shares',
    sql: `
      -- Playlists shared with friends (social/playlists.ts, 20/10/2026): Jellyfin keeps the share (read only), ViewLok
      -- who shared which with whom, to show friends' playlists and take a share back when two members stop being friends.
      -- revoke: the friendship is over, the owner's next call takes the share back in Jellyfin (only the owner may).
      CREATE TABLE playlist_shares (
        playlist_id TEXT NOT NULL,
        owner_id    TEXT NOT NULL,
        friend_id   TEXT NOT NULL,
        shared_at   TEXT NOT NULL,
        revoke      INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (playlist_id, friend_id)
      );
      CREATE INDEX playlist_shares_friend ON playlist_shares (friend_id);
      CREATE INDEX playlist_shares_owner ON playlist_shares (owner_id, revoke);
    `,
  },
  {
    version: 24,
    name: 'episodes of one file',
    sql: `
      -- The last episode a file holds (IndexNumberEnd: 2 for S01E01-E02), null for one episode (library/index.ts,
      -- 30/10/2026: a season with a double first episode waited as "12 of 13"). Filled by the next full sweep.
      ALTER TABLE library_items ADD COLUMN episode_number_end INTEGER;
    `,
  },
  {
    version: 25,
    name: 'releases of liked titles',
    sql: `
      -- « Sorties de ce que j'aime » (social/liked-releases.ts, 10/11/2026): on for everyone (the bell), by e-mail and ntfy
      -- when ticked, like the other kinds.
      ALTER TABLE member_prefs ADD COLUMN liked_releases INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE member_prefs ADD COLUMN notify_liked_releases INTEGER NOT NULL DEFAULT 0;
      -- What each member was told, once each: "tv:1399:s9:announced:2027-03-12" (a moved date is told again),
      -- "tv:1399:s9:released", "movie:693134:released".
      CREATE TABLE liked_release_alerts (
        user_id TEXT NOT NULL,
        alert   TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        PRIMARY KEY (user_id, alert)
      );
    `,
  },
  {
    version: 27,
    name: 'bad media',
    sql: `
      -- « Mauvais média » (requests/bad-media.ts, 12/11/2026): a file Radarr or Sonarr downloaded that a member says is
      -- the wrong one. Its torrent blocklisted there, the file deleted, another searched; the report kept to undo it.
      CREATE TABLE bad_media (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        reporter_id      TEXT NOT NULL,
        -- wrong_title, language, quality, broken.
        reason           TEXT NOT NULL,
        note             TEXT,
        -- The title (TMDB) and, for a show, the episode reported (TMDB's numbering, as the requests).
        media_type       TEXT NOT NULL,
        tmdb_id          INTEGER NOT NULL,
        title            TEXT NOT NULL,
        season           INTEGER,
        episode          INTEGER,
        poster_path      TEXT,
        -- The Jellyfin item reported, and for an episode its series (still there once the file is gone).
        item_id          TEXT NOT NULL,
        series_item_id   TEXT,
        -- radarr or sonarr, its movie's or series' id; the files taken out (JSON: [{fileId, episodeIds, season,
        -- episode, path, jellyfinPath, deleted}]).
        backend          TEXT NOT NULL,
        backend_id       INTEGER NOT NULL,
        files            TEXT NOT NULL,
        -- The torrent: its name, its hash (the download id), its grab in the history (marked failed).
        source_title     TEXT NOT NULL,
        download_id      TEXT NOT NULL,
        grab_id          INTEGER NOT NULL,
        -- Who had asked for it (JSON list of user ids), told and allowed to undo.
        owner_ids        TEXT NOT NULL,
        -- searching (another is looked for), replaced (one came), cancelled.
        status           TEXT NOT NULL,
        error            TEXT,
        created_at       TEXT NOT NULL,
        replaced_at      TEXT,
        cancelled_at     TEXT,
        cancelled_by     TEXT
      );
      CREATE INDEX bad_media_status ON bad_media (status);
      CREATE INDEX bad_media_reporter ON bad_media (reporter_id);
    `,
  },
  // 28: a brick's.
  {
    version: 29,
    name: 'notification-relay',
    sql: `
      -- A bell entry's id where a brick relays it (bricks.ts, Hooks.bell), so that reading or clearing it here marks it
      -- read there.
      ALTER TABLE notifications ADD COLUMN relay_id INTEGER;
    `,
  },
  {
    version: 30,
    name: 'subtitle-translations',
    sql: `
      -- Subtitles translated by the local LLM while a member watches (asked 17/11/2026, subtitles/translator.ts): one
      -- per video and language. The source's cues and their translations are kept as they come, so that a restart
      -- carries on; the file Jellyfin keeps once deposited is what makes ViewLok call the track "(auto)".
      CREATE TABLE subtitle_translations (
        item_id          TEXT NOT NULL,
        language         TEXT NOT NULL,
        media_source_id  TEXT NOT NULL,
        source_index     INTEGER NOT NULL,
        source_language  TEXT,
        model            TEXT NOT NULL,
        -- running, done (deposited), failed, replaced (a French track came: the file was removed).
        status           TEXT NOT NULL,
        -- JSON: the source's cues [{ start, end, text, italic }], the translations by cue (null: not yet), and the
        -- cues' indexes in the order they were translated (what a player asks for since its last call).
        cues             TEXT NOT NULL,
        translated       TEXT NOT NULL,
        done_order       TEXT NOT NULL,
        path             TEXT,
        error            TEXT,
        created_by       TEXT NOT NULL,
        created_at       TEXT NOT NULL,
        finished_at      TEXT,
        PRIMARY KEY (item_id, language)
      );
      CREATE INDEX subtitle_translations_status ON subtitle_translations (status);
    `,
  },
  // 31, 32: bricks'.
  {
    version: 33,
    name: 'storage',
    sql: `
      -- A request held because the media's disk is nearly full (quota/space.ts); held_for_quota is set with it, so
      -- that it resumes as the quota's do.
      ALTER TABLE requests ADD COLUMN held_for_space INTEGER NOT NULL DEFAULT 0;
      -- Media are kept 30 days by default (was 90): those already there are kept at least 7 more days, with the usual
      -- notice, rather than lapsing at once (ExpiryNotBefore, requests/keep.ts).
      UPDATE settings SET value = '30' WHERE key = 'MediaExpiryDays' AND value = '90';
      INSERT INTO settings (key, value, updated_at)
        SELECT 'ExpiryNotBefore', '"' || strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days') || '"', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE EXISTS (SELECT 1 FROM requests WHERE status = 'Available')
        ON CONFLICT (key) DO NOTHING;
    `,
  },
  {
    version: 34,
    name: 'keep_by_kind',
    sql: `
      -- Films and series each have their time (decided 11/12/2026, requests/keep.ts): the general one is also the longest a
      -- member may choose (films 30 days, series 45). A member's choice now counts for their films; their series follow
      -- the series' time until they choose one.
      ALTER TABLE member_prefs ADD COLUMN keep_series_days INTEGER;
      -- Those who had chosen longer than the films' time: their films are kept at least 7 more days, with the usual
      -- notice, rather than lapsing at once (ExpiryNotBefore moved later, never earlier).
      INSERT INTO settings (key, value, updated_at)
        SELECT 'ExpiryNotBefore', '"' || strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days') || '"', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE EXISTS (SELECT 1 FROM member_prefs WHERE keep_days > 30)
        ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
          WHERE settings.value = 'null' OR excluded.value > settings.value;
      UPDATE member_prefs SET keep_days = NULL WHERE keep_days >= 30;
    `,
  },
  // 35: a brick's.
  {
    version: 36,
    name: 'mapped_cards',
    sql: `
      -- The Jellyfin cards written for a show filed as a season of another series (library/mapped-cards.ts): what was
      -- written (its kind and a digest), and for a series what it said before (JSON), to give it back.
      CREATE TABLE mapped_cards (
        item_id    TEXT PRIMARY KEY,
        card       TEXT NOT NULL,
        before     TEXT,
        written_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 37,
    name: 'released_titles',
    sql: `
      -- The titles ViewLok let go of itself (requests/store.ts): an ownership lapsed, deleted, taken away, a request
      -- cancelled or denied. The unowned cleanup's guard against a lost request store counts only the others.
      CREATE TABLE released_titles (
        media_type  TEXT NOT NULL,
        tmdb_id     INTEGER NOT NULL,
        released_at TEXT NOT NULL,
        PRIMARY KEY (media_type, tmdb_id)
      );
    `,
  },
  {
    version: 38,
    name: 'request_home_release',
    sql: `
      -- A movie's expected release at home (digital or physical; else its cinema release plus 90 days), from TMDB
      -- (requests/movie-release.ts). Since 21/12/2026 a movie is searched from its cinema release: it is "not found"
      -- only 14 days after this one.
      ALTER TABLE requests ADD COLUMN home_release_at TEXT;
    `,
  },
  {
    version: 39,
    name: "the bricks' own migrations",
    sql: `
      -- The version each brick's own tables are at (bricks.ts, db.ts migrateBrick): a brick's migrations are its own
      -- (14/11/2026); the core's stay in PRAGMA user_version. Versions 1, 14, 21, 23, 26, 28, 31, 32 and 35 were
      -- bricks' (a part of 33 too): a database that has them keeps their tables, each brick takes them on as they are.
      CREATE TABLE brick_versions (
        brick   TEXT PRIMARY KEY,
        version INTEGER NOT NULL
      );
    `,
  },
  {
    version: 40,
    name: "the relay's column under its own name",
    sql: '',
    // Until 15/12/2026, version 29 named it after the one relay there was: such a database's is renamed.
    run(db) {
      const columns = db.prepare('SELECT name FROM pragma_table_info(?)').all('notifications') as { name: string }[];
      const old = columns.find((c) => c.name.endsWith('ntfy_id'));
      if (old) db.exec(`ALTER TABLE notifications RENAME COLUMN ${old.name} TO relay_id`);
    },
  },
];

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;
