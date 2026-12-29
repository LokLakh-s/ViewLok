# Admin guide

Jellyfin's administrators are ViewLok's. They find **Administration** in the menu: the pages are in four groups, what
is done every day first, then the members, the follow-up and the settings.

While a few things are left to set up, a band at the top of the administration gives one tip at a time (Radarr and
Sonarr, notifications, the disk, how long media are kept). **ViewLok settings › General** turns the tips off.

Before you change what ViewLok deletes, read [What ViewLok deletes](installation.md#what-viewlok-deletes).

## 📅 Every day

### Dashboard

<p align="center"><img src="images/admin-dashboard.webp" alt="Dashboard" width="90%" /></p>

The server at a glance: Jellyfin's and ViewLok's versions, the devices playing, the running tasks, the activity and
the alerts, the members over their quota, and ViewLok's own tasks (requests waiting for their release, deletions), to
run now. From here, scan every library, restart Jellyfin or shut it down.

### Requests

<p align="center"><img src="images/admin-requests.webp" alt="Requests" width="90%" /></p>

Every request, what waits for you first. Approve or deny one, or tick several and do it at once; a denial asks for a
confirmation, and the member is told. Tabs and filters sort them by state, kind and member; a request that
found nothing can be searched again, one at a time or all together.

From a title's page, **More** also requests it on behalf of a member.

Whether requests wait for you, and the rules that let some through by themselves (a size, genres, trusted members), are
in **ViewLok settings › Requests and quotas**.

### Downloads

<p align="center"><img src="images/admin-torrents.webp" alt="Downloads" width="90%" /></p>

A tab of Requests, with Radarr, Sonarr and qBittorrent set up: the torrents they sent and where each one stands
(progress, speed, sources, time left, stalled or failed). Each line's menu retries a download from the start, or
deletes it: Radarr or Sonarr then removes it, with its files, and searches for another version.

A show's request can also be given a torrent of your choice, by the link of its page at an indexer or by its hash: only
the requested season's files are downloaded, then Sonarr takes them as usual.

### Media

The library's media and their owners: size, owners, the last time anyone watched. Filter them (owned, no owner,
duplicates), tick some, then give them to members (it tells them), take them away (silently, and it frees their quota),
or delete them everywhere.

### Moderation

The members' reviews, to hide, show or delete, and their reports: answer one and the answer reaches the member's bell.
**ViewLok settings › General** turns the reviews on or off, and shows or hides their authors' names.

### Polls and announcements

A poll asks your members a question, with one answer or several, open until a date or until you close it; you see who
answered what, and choose whether its results are shared. An announcement is a band at the top of the app, green, yellow
or red, for everyone or for some groups, until a date or until you clear it.

## 👥 Members

### Users

<p align="center"><img src="images/admin-users.webp" alt="Users" width="90%" /></p>

Jellyfin's accounts, with their quota and their last activity. A user's page holds their Jellyfin settings (libraries,
rights, password, access schedule) and ViewLok's (quota, how long their media are kept, what they may request).

Its tabs:

- **Groups**: settings their members inherit, their libraries (applied at once), and the child mode: an age-filtered
  catalogue, no free search, no reviews, announcements or polls;
- **Children**: the child accounts and their parents;
- **Quotas and storage**: each member's quota and what their media take; the default quota, how long films and series
  are kept, and the share of the disk kept free.

<p align="center"><img src="images/admin-storage.webp" alt="Quotas and storage" width="90%" /></p>

### Devices

The phones, computers, browsers and TVs signed in to your Jellyfin, with their app and member: rename one, or delete it
(it comes back at its next sign-in).

### Statistics

<p align="center"><img src="images/admin-stats.webp" alt="Statistics" width="90%" /></p>

Plays and watch time per day, per library and per member, the most watched films and series, the most active members,
and what is playing now, over 7 days to all time. Each member has their own page.

## 🔎 Follow-up

### Logs

- **ViewLok's activity**: requests, approvals, deletions, settings changed, by whom;
- **Jellyfin's activity**: sign-ins, playbacks, plugin updates, tasks that failed;
- **Server files**: Jellyfin's log files, to read in the browser.

ViewLok's own log is in the container: see [Troubleshooting](troubleshooting.md).

### Scheduled tasks

Jellyfin's tasks (scanning the libraries, chapter images, cleaning the logs...): run one now, see its last result, and
change when it runs.

## ⚙️ Settings

### ViewLok settings

- **General**: the TMDB API key (without it, the catalogue is empty), the config mode that hides the catalogue and
  requests from members while you set things up, the reviews, the rate limits, the tips;
- **Requests and quotas**: approval and its automatic rules, how many requests per period, films and series offered,
  and whole series, seasons or episodes; the default quota; what ViewLok deletes, and when;
- **Download**: Radarr and Sonarr (their address as the ViewLok container reaches them, their API key, the quality
  profile and the folder), qBittorrent, and the recovery of stalled downloads;
- **Notifications**: e-mail (SMTP), Discord, Telegram, ntfy, Gotify, Pushover, Slack or a webhook, and the events each
  one gets;
- **Menu and intros**: your links in the menu, the guide offered or not, and your
  [intros before a film](configuration.md#intros-before-a-film);
- **Diagnostics**: checks TMDB, Radarr, Sonarr and the data folder, and says what is wrong.

Subtitles can also be translated while playing, by an [Ollama](https://ollama.com) server of yours (General).

### Jellyfin server

Jellyfin's own settings, without leaving ViewLok: **General** (the server's name, its language, its cache and metadata
folders, Quick Connect, how many scans at once), **Networking** and **Backups** of Jellyfin itself.

### Branding

Your site's name, colour, logo and pictures in place of ViewLok's: see
[Your site's name and look](configuration.md#your-sites-name-and-look).

### Libraries

Add, rename or remove a library and its folders, scan them, and their **Display**, **Metadata** and **NFO** settings.

### Playback

Jellyfin's **Transcoding** (hardware acceleration, codecs), **Resume** (when a video counts as started or watched),
**Streaming** (bitrate limits away from home) and **Trickplay** (the previews on the bar).

### Plugins

Jellyfin's plugins: install, update, turn off or remove them, and their **Repositories**. A plugin's own settings page
is written for Jellyfin's web client: ViewLok opens it there, in a new tab.

### API keys

Jellyfin's API keys: create one for another app, or revoke one. ViewLok's own key is among them.
