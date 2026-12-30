"""ViewLok's bench (.github/workflows/bench.yml): its image against a throwaway server of a given Jellyfin version.

Usage: python3 bench.py --viewlok <image> --jellyfin <tag> --name <prefix> --out <folder> [--tmdb <fake_tmdb.mjs>]

Run by the CI (.github/workflows/public-bench.yml), never by hand on the server. Every container is the run's (its
names begin with the prefix), on a network of its own, without a published port; all of them, the network and the
volume are removed at the end. Calls are made from inside the Jellyfin container (curl). Passwords and API keys only
travel through files of mode 600, never the output.

The world: Jellyfin (jellyfin/jellyfin:<tag>), Radarr and Sonarr (linuxserver), the site's qBittorrent and a peer that
seeds (linuxserver qBittorrent, DHT, PEX and LSD off: they only meet each other), a fake TMDB (gateway/e2e/fake_tmdb.mjs),
and ViewLok, as its documentation sets it up (docs/installation.md): JELLYFIN_URL, JELLYFIN_API_KEY, JELLYFIN_PUBLIC_URL.

What it checks:
- ViewLok answers, its API under its prefix, a member and an administrator signed in with their Jellyfin accounts, a
  member refused the administrators' routes;
- the intros before a film: a video sent by an administrator (a member refused), told to the apps, read by ranges,
  removed;
- the settings: Radarr, Sonarr, the torrent client saved; Download/Test reaches Radarr and Sonarr;
- the catalogue through TMDB; a movie request added to Radarr, a season request to Sonarr (that season alone
  monitored); the movie's file in the library, seen by the watch: the request Available, the requester told;
- the torrents (decision 9), at a real qBittorrent: only the categories Radarr and Sonarr use there are listed, another
  tool's left out and out of reach; one downloading (its speed, its time left), one fetched from no one, one finished;
  each paused and resumed (qBittorrent 5's stopped states), one deleted with its files;
- the torrent client as the season packs use it (servarr/qbittorrent.ts, from the image itself): a .torrent added
  stopped, its files read and one left out, started, stopped, removed; a wrong password refused;
- in a real browser (browser.mjs, Playwright's image): a member signs in, sees the intro, then the film from Jellyfin
  (Jellyfin logs the playback), comes back to its page, finds their requests and a catalogue title; an administrator
  signs in and reads the settings, the intros, the torrents and the users; no page error, no answer of 500 or more;
- the move from JellyCrowd (docs/from-jellycrowd.md, step by step): its last release installed in Jellyfin, its base made
  through its own API (requests approved, denied and pending, a watchlist, a review, a report, a poll and its vote, an
  announcement, its notifications), then a dry run, the import, JellyCrowd disabled, and each of them read in ViewLok;
- installed by its documentation alone, from zero (--repo: the repository's docker-compose.yml and docs/): only the changes
  docs/installation.md asks for, its commands and docs/updating.md's run as they are written there; without its .env it
  stops with the problem in its log, with it Jellyfin's accounts sign in; a copy of its database taken out, then put back.
"""
import argparse
import base64
import hashlib
import json
import os
import random
import re
import secrets
import shutil
import subprocess
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("--viewlok", required=True)
parser.add_argument("--jellyfin", required=True)
parser.add_argument("--name", required=True)
parser.add_argument("--out", required=True)
# The repository: its docker-compose.yml and docs/ for the installation by the docs alone.
parser.add_argument("--repo")
parser.add_argument("--tmdb", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../gateway/e2e/fake_tmdb.mjs"))
args = parser.parse_args()
if not re.fullmatch(r"[0-9][0-9.]*", args.jellyfin) or not re.fullmatch(r"[a-z0-9][a-z0-9.-]*", args.name):
    raise SystemExit("bad --jellyfin or --name")

P = args.name
NET, VOL, DATA = f"{P}-net", f"{P}-media", f"{P}-data"
JF, RD, SN, QB, QS, TM, VL, IM, BR = (f"{P}-{x}" for x in ("jf", "rd", "sn", "qb", "qs", "tm", "vl", "im", "br"))
CONTAINERS = (JF, RD, SN, QB, QS, TM, VL, IM, BR)
# The installation by the docs alone: its Compose project, its container (and those its `docker compose run` makes).
DOC = f"{P}-doc"
DOC_PROJECT = re.sub(r"[^a-z0-9_-]", "-", DOC)  # a project's name takes no dot (the version's)
HERE = os.path.dirname(os.path.abspath(__file__))
WORK = tempfile.mkdtemp(prefix="viewlok-bench-")
os.chmod(WORK, 0o700)
os.makedirs(args.out, exist_ok=True)
SETUP = 'MediaBrowser Client="setup", Device="setup", DeviceId="setup", Version="1"'
APP = 'MediaBrowser Client="ViewLok", Device="bench", DeviceId="{}", Version="1.0.0"'
INCEPTION, SEVERANCE, SEVERANCE_TVDB = 27205, 95396, 371980
TOY_STORY, UP, MATRIX = 862, 14160, 603
# JellyCrowd's last release, as its users have it (its plugin's id never changes).
JELLYCROWD = "1.12.2.0"
JELLYCROWD_ID = "a1994160-4ea2-4d81-bd3c-ffe825700d98"
JELLYCROWD_ZIP = f"https://github.com/LokLakh-s/JellyCrowd/releases/download/v{JELLYCROWD}/jelly-crowd-v{JELLYCROWD}.zip"
FFMPEG = ("/usr/lib/jellyfin-ffmpeg/ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=320x240:rate=10 -f lavfi -i sine=frequency=440 -t 20 "
          "-c:v libx264 -preset ultrafast -c:a aac")
# Each container's share of the machine (the production's beside it).
LIMITS = {JF: ("1", "2g"), RD: ("0.5", "768m"), SN: ("0.5", "768m"), QB: ("0.5", "512m"), QS: ("0.5", "512m"), TM: ("0.25", "128m"), VL: ("0.5", "768m"), IM: ("0.5", "768m"), BR: ("1.5", "2g")}
# The browser half's (browser.mjs): Playwright's image, at the app's version of it (app/package.json).
PLAYWRIGHT = "1.63.0"
failures = []
report = open(os.path.join(args.out, "report.txt"), "w")


def say(line):
    print(line, flush=True)
    report.write(line + "\n")
    report.flush()


def sh(*a, check=True):
    """A command's output; a failure says what the command answered."""
    out = subprocess.run(a, capture_output=True, text=True)
    if check and out.returncode != 0:
        raise RuntimeError(f"{' '.join(a[:3])}…: exit {out.returncode}: {(out.stderr or out.stdout).strip()[-400:]}")
    return out.stdout


def pull(image):
    """An image, fetched before its first container (a registry may fail once)."""
    for attempt in range(3):
        if subprocess.run(["docker", "pull", "-q", image], capture_output=True, text=True).returncode == 0:
            return
        time.sleep(10 * (attempt + 1))
    sh("docker", "pull", "-q", image)


def secret(name, value=None):
    path = os.path.join(WORK, name)
    if value is not None:
        with open(path, "w") as f:
            f.write(value)
        os.chmod(path, 0o600)
        return value
    with open(path) as f:
        return f.read().strip()


def put(container, name, data):
    """A file of the run's into a container's /tmp (its contents never on a command line)."""
    path = os.path.join(WORK, f"put-{secrets.token_hex(4)}")
    with open(path, "wb") as f:
        f.write(data if isinstance(data, bytes) else data.encode())
    os.chmod(path, 0o600)
    sh("docker", "cp", path, f"{container}:/tmp/{name}")
    os.remove(path)


def curl(url, method="GET", body=None, headers=(), form=None, files=None, jar=None, raw=None):
    """An HTTP call made from inside the Jellyfin container; (status, json or text). `form`: url-encoded fields;
    `files`: multipart fields, a (filename, bytes) pair for a file; `raw`: a file of that container sent as the body."""
    a = ["docker", "exec", JF, "curl", "-s", "-m", "120", "-o", "/tmp/r", "-w", "%{http_code}", "-X", method]
    for h in headers:
        a += ["-H", h]
    if jar:
        a += ["-b", f"/tmp/{jar}", "-c", f"/tmp/{jar}"]
    if raw is not None:
        a += ["--data-binary", f"@{raw}"]
    elif body is not None:
        put(JF, "b", json.dumps(body))
        a += ["-H", "Content-Type: application/json", "--data-binary", "@/tmp/b"]
    elif form is not None:
        put(JF, "b", urllib.parse.urlencode(form))
        a += ["-H", "Content-Type: application/x-www-form-urlencoded", "--data-binary", "@/tmp/b"]
    elif files is not None:
        for i, (k, v) in enumerate(files.items()):
            if isinstance(v, tuple):
                put(JF, f"f{i}", v[1])
                a += ["-F", f"{k}=@/tmp/f{i};filename={v[0]}"]
            else:
                put(JF, f"f{i}", str(v))
                a += ["-F", f"{k}=</tmp/f{i}"]
    code = sh(*a, url, check=False).strip()
    sh("docker", "exec", JF, "sh", "-c", "rm -f /tmp/b /tmp/f*", check=False)
    if not code.isdigit() or code == "000":
        return 0, None
    text = sh("docker", "exec", JF, "cat", "/tmp/r", check=False)
    try:
        return int(code), json.loads(text) if text else None
    except json.JSONDecodeError:
        return int(code), text


def jf(method, path, body=None, auth="key"):
    if auth == "key":
        auth = f'MediaBrowser Token="{secret("api_key")}"'
    return curl(f"http://localhost:8096{path}", method, body, [f"Authorization: {auth}"] if auth else [])


def vl(method, path, who=None, body=None):
    return curl(f"http://{VL}:8080{path}", method, body, [f"Authorization: {who}"] if who else [])


def api(method, path, who=None, body=None):
    return vl(method, f"/lokview-api{path}", who, body)


def arr(c, method, path, body=None):
    port = 7878 if c == RD else 8989
    return curl(f"http://{c}:{port}/api/v3{path}", method, body, [f"X-Api-Key: {secret(c + '_key')}"])


def qb(c, method, path, form=None, files=None):
    return curl(f"http://{c}:8080/api/v2{path}", method, form=form, files=files, headers=[f"Referer: http://{c}:8080"], jar=f"{c}.jar")


def expect(name, cond, detail=""):
    say(f"  {'OK ' if cond else 'KO '} {name} {detail}".rstrip())
    if not cond:
        failures.append(name)
    return cond


def until(what, fn, timeout=180, every=3):
    """Polls fn until it returns something truthy; returns it (or None)."""
    end = time.time() + timeout
    while time.time() < end:
        try:
            value = fn()
        except Exception:  # noqa: BLE001 - a poll that fails is retried
            value = None
        if value:
            return value
        time.sleep(every)
    say(f"  .. gave up waiting for {what}")
    return None


def run(name, image, *command, options=(), env=(), start=True):
    """A container of the run's on its network, within its share of the machine."""
    cpus, memory = LIMITS[name]
    sh("docker", "create", "--name", name, "--network", NET, "--cpus", cpus, "--memory", memory, *options, *sum((["-e", e] for e in env), []), image, *command)
    if start:
        sh("docker", "start", name)


def ip_of(c):
    return sh("docker", "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", c).strip()


def sign_in(name, device):
    status, a = jf("POST", "/Users/AuthenticateByName", {"Username": name, "Pw": secret(f"{name}_pw")}, device)
    assert status == 200, f"sign-in of {name}: {status}"
    return f'{device}, Token="{a["AccessToken"]}"', a["User"]["Id"].replace("-", "")


# ---- torrents of the run's own: files of random bytes, their .torrent made here (no tracker)

def bencode(x):
    if isinstance(x, int):
        return b"i%de" % x
    if isinstance(x, str):
        x = x.encode()
    if isinstance(x, bytes):
        return b"%d:%s" % (len(x), x)
    if isinstance(x, list):
        return b"l" + b"".join(bencode(v) for v in x) + b"e"
    return b"d" + b"".join(bencode(k) + bencode(x[k]) for k in sorted(x)) + b"e"


PIECE = 256 * 1024


def torrent(name, files):
    """`files`: [(path in the torrent, size)], one with an empty path for a single-file torrent. Returns (the .torrent,
    its hash, {path on disk under the save folder: bytes})."""
    data = {}
    for path, size in files:
        data[f"{name}/{path}" if path else name] = random.Random(f"{name}/{path}").randbytes(size)
    joined = b"".join(data.values())
    pieces = b"".join(hashlib.sha1(joined[i:i + PIECE]).digest() for i in range(0, len(joined), PIECE))
    info = {"name": name, "piece length": PIECE, "pieces": pieces}
    if len(files) == 1 and not files[0][0]:
        info["length"] = files[0][1]
    else:
        info["files"] = [{"length": size, "path": path.split("/")} for path, size in files]
    return bencode({"info": info, "created by": "viewlok-bench", "creation date": int(time.time())}), hashlib.sha1(bencode(info)).hexdigest(), data


MIB = 1024 * 1024
PACK = torrent("Bench.Show.S01.1080p.WEB", [(f"Bench.Show.S01E0{i}.1080p.WEB.mkv", 3 * MIB) for i in (1, 2, 3)])
MOVIE_NAME = "Bench.Movie.2024.1080p.WEB.mkv"
MOVIE = torrent(MOVIE_NAME, [("", 24 * MIB)])
LOST = torrent("Bench.Lost.S02.1080p.WEB.mkv", [("", 2 * MIB)])
OTHER = torrent("some-distro-13.0-amd64.iso", [("", 1 * MIB)])
CONTRACT = torrent("Bench.Contract.S02.1080p.WEB", [("Bench.Contract.S02E01.mkv", MIB), ("Bench.Contract.S02E02.mkv", MIB), ("sample.mkv", 256 * 1024)])


def cleanup():
    docs = [c for c in sh("docker", "ps", "-aq", "--filter", f"name={DOC}", "--filter", f"name={DOC_PROJECT}", check=False).split() if c]
    sh("docker", "rm", "-f", "-v", *CONTAINERS, *docs, check=False)
    sh("docker", "network", "rm", NET, check=False)
    sh("docker", "volume", "rm", VOL, DATA, f"{DOC_PROJECT}_viewlok-data", check=False)


def install_jellycrowd():
    """JellyCrowd's release, its checksum checked, in the Jellyfin container's plugins before its first start."""
    def fetch(url):
        with urllib.request.urlopen(url, timeout=120) as r:
            return r.read()
    raw = fetch(JELLYCROWD_ZIP)
    md5 = re.search(r"[0-9a-f]{32}", fetch(JELLYCROWD_ZIP + ".md5").decode())
    assert md5 and hashlib.md5(raw).hexdigest() == md5.group(0), "JellyCrowd's zip: wrong checksum"
    plugins = os.path.join(WORK, "plugins")
    path = os.path.join(WORK, "jellycrowd.zip")
    with open(path, "wb") as f:
        f.write(raw)
    with zipfile.ZipFile(path) as z:
        z.extractall(os.path.join(plugins, f"JellyCrowd_{JELLYCROWD}"))
    # The folder itself into /config (a volume of the image's, there from the container's creation).
    sh("docker", "cp", plugins, f"{JF}:/config/")


def jellycrowd_plugin():
    """JellyCrowd as Jellyfin lists it among its plugins; None: not listed (or the list not given)."""
    _, plugins = jf("GET", "/Plugins")
    return next((x for x in plugins if str(x.get("Id", "")).replace("-", "") == JELLYCROWD_ID.replace("-", "")), None) if isinstance(plugins, list) else None


def import_jellycrowd(env_path, *more):
    """The import as docs/from-jellycrowd.md runs it: ViewLok's image beside its stopped container, JellyCrowd's files read
    only; (exit code, its report or None, its error output)."""
    out = subprocess.run(["docker", "run", "--rm", "--name", IM, "--network", NET, "--cpus", LIMITS[IM][0], "--memory", LIMITS[IM][1],
                          "--env-file", env_path, "--volumes-from", f"{JF}:ro", "-v", f"{DATA}:/data", args.viewlok,
                          "node", "dist/cli/import-jellycrowd.js", "--data", "/config/plugins/Jellyfin.Plugin.JellyCrowd",
                          "--config", "/config/plugins/configurations/Jellyfin.Plugin.JellyCrowd.xml", "--jellyfin", "--json", *more],
                         capture_output=True, text=True)
    try:
        return out.returncode, json.loads(out.stdout), out.stderr
    except json.JSONDecodeError:
        return out.returncode, None, (out.stderr or out.stdout)[-600:]


def qb_setup(c, save_path):
    """A linuxserver qBittorrent's first start: its temporary password read from its logs (never shown), a password of
    the run's set, DHT, PEX and LSD off, its rate limits applied to the local network."""
    logs = until(f"{c}'s temporary password", lambda: (lambda t: t if "temporary password" in t else None)(
        subprocess.run(["docker", "logs", c], capture_output=True, text=True).stdout), 120, 2)
    found = re.search(r"temporary password is provided for this session: (\S+)", logs or "")
    assert found, f"{c}: no temporary password"
    status, said = qb(c, "POST", "/auth/login", form={"username": "admin", "password": found.group(1)})
    assert status in (200, 204) and said != "Fails.", f"{c}: sign-in {status}"
    secret(f"{c}_pw", secrets.token_urlsafe(18))
    prefs = {"web_ui_password": secret(f"{c}_pw"), "dht": False, "pex": False, "lsd": False, "upnp": False, "listen_port": 6881,
             "random_port": False, "save_path": save_path, "temp_path_enabled": False, "limit_lan_peers": True, "queueing_enabled": False}
    status, _ = qb(c, "POST", "/app/setPreferences", form={"json": json.dumps(prefs)})
    assert status == 200, f"{c}: preferences {status}"
    status, said = qb(c, "POST", "/auth/login", form={"username": "admin", "password": secret(f"{c}_pw")})
    assert status in (200, 204) and said != "Fails.", f"{c}: sign-in with the run's password {status}"


def qb_torrents(c):
    _, ts = qb(c, "GET", "/torrents/info")
    return {t["hash"]: t for t in ts} if isinstance(ts, list) else {}


def download_client(c, category_field, category):
    """The site's qBittorrent as an *arr's download client, through its schema; Radarr or Sonarr tries it first."""
    _, schema = arr(c, "GET", "/downloadclient/schema")
    dc = next(x for x in schema if x["implementation"] == "QBittorrent")
    values = {"host": QB, "port": 8080, "username": "admin", "password": secret(f"{QB}_pw"), category_field: category}
    for f in dc["fields"]:
        if f["name"] in values:
            f["value"] = values[f["name"]]
    dc.update({"name": "qBittorrent", "enable": True, "priority": 1})
    status, said = arr(c, "POST", "/downloadclient", dc)
    return status in (200, 201), f"({status} {json.dumps(said)[:200] if status not in (200, 201) else ''})".replace(" )", ")")


# ---- ViewLok installed by its documentation alone: the repository's docker-compose.yml, the changes its docs ask for, their
# commands as they are written there (the bench's own changes in an override, which Compose reads by itself)

def compose(*a, check=True, shell=None):
    """`docker compose` in the folder the docs have set up, as their reader types it (`shell`: a line of the docs)."""
    env = {k: v for k, v in os.environ.items() if k != "JELLYFIN_API_KEY"}
    command = ["bash", "-euo", "pipefail", "-c", shell] if shell else ["docker", "compose", *a]
    out = subprocess.run(command, cwd=os.path.join(WORK, "doc"), capture_output=True, text=True, env=env, timeout=300)
    if check and out.returncode != 0:
        raise RuntimeError(f"{shell or ' '.join(command[:4])}: exit {out.returncode}: {(out.stderr or out.stdout).strip()[-400:]}")
    return out


def doc_block(page, heading, starts=""):
    """The first ```sh block under `heading` in the repository's docs/<page> (that starts so)."""
    with open(os.path.join(args.repo, "docs", page)) as f:
        section = f.read().split(f"\n{heading}\n", 1)[1].split("\n## ", 1)[0]
    blocks = [b for b in re.findall(r"```sh\n(.*?)```", section, re.S) if b.startswith(starts)]
    assert blocks, f"docs/{page}, {heading}: no command"
    return blocks[0]


def doc_healthy():
    return until("ViewLok's health (the docs')", lambda: sh("docker", "inspect", "-f", "{{.State.Health.Status}}", DOC, check=False).strip() == "healthy", 150, 3)


def doc_api(method, path, who=None, body=None):
    return curl(f"http://{DOC}:8080/lokview-api{path}", method, body, [f"Authorization: {who}"] if who else [])


def announced(text, admin):
    """The announcement set (a setting kept in the database), then read back as a member would."""
    _, snap = doc_api("GET", "/Admin/Settings", admin)
    doc_api("POST", "/Admin/Settings", admin, {"Ops": [{"kind": "set", "key": "AnnouncementText", "from": (snap or {}).get("AnnouncementText"), "to": text}]})
    return (doc_api("GET", "/Settings/Visibility", admin)[1] or {}).get("AnnouncementText")


def by_the_docs(admin, member):
    folder = os.path.join(WORK, "doc")
    os.makedirs(folder, mode=0o700)
    with open(os.path.join(args.repo, "docker-compose.yml")) as f:
        text = f.read()
    # docs/installation.md, step 2: the two addresses; and Jellyfin's service left out, as the file says when one runs.
    for name, pattern, to in (("JELLYFIN_URL", r"(- JELLYFIN_URL=)http://jellyfin:8096\n", rf"\g<1>http://{JF}:8096\n"),
                              ("JELLYFIN_PUBLIC_URL", r"(- JELLYFIN_PUBLIC_URL=)\S+\n", rf"\g<1>http://{JF}:8096\n"),
                              ("Jellyfin's service", r"\n  # Already have Jellyfin\? Leave this service out\.\n  jellyfin:\n(?:    .*\n)+", "\n")):
        text, n = re.subn(pattern, to, text)
        assert n == 1, f"docker-compose.yml: {name} not found as docs/installation.md says"
    with open(os.path.join(folder, "docker-compose.yml"), "w") as f:
        f.write(text)
    with open(os.path.join(folder, "docker-compose.override.yml"), "w") as f:
        f.write(f"""# The bench's own changes, none the docs ask for: its image, its names, its network, no published port.
name: {DOC_PROJECT}
services:
  viewlok:
    image: {args.viewlok}
    pull_policy: never
    container_name: {DOC}
    ports: !reset []
    cpus: 0.5
    mem_limit: 768m
    networks: [bench]
networks:
  bench:
    name: {NET}
    external: true
""")
    expect("docker compose there", compose("version", check=False).returncode == 0)
    # Started without its .env first: "A wrong setting stops ViewLok at start, with every problem listed in the log."
    start = doc_block("installation.md", "## 2. The container", "docker compose up")
    compose(shell=start.replace(" logs -f ", " logs "))
    refused = until("the problem in the log", lambda: "JELLYFIN_API_KEY is required" in compose("logs", "viewlok", check=False).stdout, 60, 2)
    expect("without its .env: it stops at start, the problem in its log", bool(refused))
    env_path = os.path.join(folder, ".env")
    with open(env_path, "w") as f:
        f.write(f"JELLYFIN_API_KEY={secret('api_key')}\n")
    os.chmod(env_path, 0o600)
    compose(shell=start.replace(" logs -f ", " logs "))
    expect("with it: healthy", bool(doc_healthy()))
    status, page = curl(f"http://{DOC}:8080/")
    expect("its web app", status == 200 and "<title>ViewLok" in str(page), f"({status})")
    status, visibility = doc_api("GET", "/Settings/Visibility", admin)
    expect("Jellyfin's administrator is ViewLok's", status == 200 and (visibility or {}).get("IsAdmin") is True, f"({status})")
    status, visibility = doc_api("GET", "/Settings/Visibility", member)
    expect("a member signed in, not an administrator", status == 200 and (visibility or {}).get("IsAdmin") is False, f"({status})")

    # docs/updating.md: a copy taken out, then put back. The day's copy comes 10 minutes after the start: asked here.
    expect("a setting saved", announced("Avant la copie.", admin) == "Avant la copie.")
    status, made = doc_api("POST", "/Diagnostics/Backup", admin)
    compose(shell=doc_block("updating.md", "## Backing up"))
    taken = os.listdir(os.path.join(folder, "viewlok-backups")) if os.path.isdir(os.path.join(folder, "viewlok-backups")) else []
    expect("the database copied, taken out as the docs say", status == 200 and (made or {}).get("File") in taken, f"({status} {taken})")
    expect("a setting changed after it", announced("Après la copie.", admin) == "Après la copie.")
    compose(shell=doc_block("updating.md", "## Restoring"))
    healthy = doc_healthy()
    after = (doc_api("GET", "/Settings/Visibility", member)[1] or {}).get("AnnouncementText")
    expect("put back as the docs say: the setting as it was at the copy", bool(healthy) and after == "Avant la copie.", repr(after))
    with open(os.path.join(args.out, "install-by-docs.log"), "w") as f:
        f.write(compose("logs", "--no-color", "viewlok", check=False).stdout)
    compose("down", "-v", check=False)


say(f"== ViewLok ({args.viewlok}) and Jellyfin {args.jellyfin}")
cleanup()
try:
    sh("docker", "network", "create", NET)
    sh("docker", "volume", "create", VOL)
    for image in (f"jellyfin/jellyfin:{args.jellyfin}", "lscr.io/linuxserver/radarr:latest", "lscr.io/linuxserver/sonarr:latest",
                  "lscr.io/linuxserver/qbittorrent:latest", "alpine"):
        pull(image)
    sh("docker", "run", "--rm", "-v", f"{VOL}:/media", "alpine", "sh", "-c",
       "mkdir -p /media/films /media/series /media/downloads /media/seed && chown -R 1000:1000 /media")
    linuxserver = ("PUID=1000", "PGID=1000", "TZ=Etc/UTC")
    media = ("--volume", f"{VOL}:/media")
    run(JF, f"jellyfin/jellyfin:{args.jellyfin}", options=media, start=False)
    install_jellycrowd()
    sh("docker", "start", JF)
    run(RD, "lscr.io/linuxserver/radarr:latest", options=media, env=linuxserver)
    run(SN, "lscr.io/linuxserver/sonarr:latest", options=media, env=linuxserver)
    for c in (QB, QS):
        run(c, "lscr.io/linuxserver/qbittorrent:latest", options=media, env=(*linuxserver, "WEBUI_PORT=8080", "TORRENTING_PORT=6881"))
    run(TM, args.viewlok, "/tmp/fake_tmdb.mjs", options=("--entrypoint", "node"), start=False)
    sh("docker", "cp", args.tmdb, f"{TM}:/tmp/fake_tmdb.mjs")
    sh("docker", "start", TM)

    say("== Jellyfin")
    until("Jellyfin's health", lambda: sh("docker", "exec", JF, "curl", "-s", "http://localhost:8096/health", check=False).strip() == "Healthy", 240, 2)
    time.sleep(3)
    _, info = jf("GET", "/System/Info/Public", auth=None)
    say(f"  Jellyfin {(info or {}).get('Version')}")
    jf("POST", "/Startup/Configuration", {"UICulture": "fr-FR", "MetadataCountryCode": "FR", "PreferredMetadataLanguage": "fr"}, SETUP)
    jf("GET", "/Startup/User", auth=SETUP)
    secret("bench-admin_pw", secrets.token_urlsafe(16))
    jf("POST", "/Startup/User", {"Name": "bench-admin", "Password": secret("bench-admin_pw")}, SETUP)
    jf("POST", "/Startup/RemoteAccess", {"EnableRemoteAccess": True, "EnableAutomaticPortMapping": False}, SETUP)
    jf("POST", "/Startup/Complete", auth=SETUP)
    admin_setup, _ = sign_in("bench-admin", SETUP)
    jf("POST", "/Auth/Keys?app=viewlok", auth=admin_setup)
    _, keys = jf("GET", "/Auth/Keys", auth=admin_setup)
    secret("api_key", [k for k in keys["Items"] if k["AppName"] == "viewlok"][0]["AccessToken"])
    for name, ctype, path in (("Films", "movies", "/media/films"), ("Séries", "tvshows", "/media/series")):
        jf("POST", f"/Library/VirtualFolders?name={urllib.parse.quote(name)}&collectionType={ctype}&refreshLibrary=false", {"LibraryOptions": {"PathInfos": [{"Path": path}]}})
    secret("bench-member_pw", secrets.token_urlsafe(16))
    jf("POST", "/Users/New", {"Name": "bench-member", "Password": secret("bench-member_pw")})
    member, member_id = sign_in("bench-member", APP.format("bench-member"))
    admin, admin_id = sign_in("bench-admin", APP.format("bench-admin"))

    say(f"== JellyCrowd {JELLYCROWD}: its base, made through its own API")
    plugin = until("Jellyfin's plugins", lambda: jellycrowd_plugin(), 60, 2)
    expect("JellyCrowd installed and running", bool(plugin) and plugin.get("Status") == "Active", f"({(plugin or {}).get('Version')} {(plugin or {}).get('Status')})")
    _, conf = jf("GET", f"/Plugins/{JELLYCROWD_ID}/Configuration")
    conf = {**(conf or {}), "RequireApproval": True, "CommentsEnabled": True}
    status, _ = jf("POST", f"/Plugins/{JELLYCROWD_ID}/Configuration", conf)
    expect("its settings: requests approved by hand, reviews on", status in (200, 204), f"({status})")

    def jc(method, path, who, body=None):
        return jf(method, f"/JellyCrowd{path}", body, who)

    made = {}
    for key, who, body in (
            ("toy", member, {"TmdbId": TOY_STORY, "MediaType": "movie", "Title": "Toy Story", "ReleaseDate": "1995-11-22"}),
            ("up", member, {"TmdbId": UP, "MediaType": "movie", "Title": "Up", "ReleaseDate": "2009-05-28"}),
            ("severance", member, {"TmdbId": SEVERANCE, "MediaType": "tv", "Title": "Severance", "Season": 2, "ReleaseDate": "2025-01-17"})):
        status, r = jc("POST", "/Requests", who, body)
        made[key] = (r or {}).get("Id") if isinstance(r, dict) else None
        expect(f"a request: {body['Title']}", status == 200 and bool(made[key]), f"({status} {json.dumps(r)[:160] if status != 200 else ''})".replace(" )", ")"))
    status, _ = jc("POST", f"/Requests/{made['toy']}/Approve", admin)
    expect("one approved", status == 200, f"({status})")
    status, _ = jc("POST", f"/Requests/{made['up']}/Deny", admin)
    expect("one denied", status == 200, f"({status})")
    for what, path, who, body in (
            ("a watchlist", "/Watchlist", member, {"TmdbId": MATRIX, "MediaType": "movie", "Title": "The Matrix", "ReleaseDate": "1999-03-30"}),
            ("a review", "/Comments", member, {"TmdbId": TOY_STORY, "MediaType": "movie", "Title": "Toy Story", "Text": "Un classique.", "Rating": 9}),
            ("a report", "/Reports", member, {"TmdbId": TOY_STORY, "MediaType": "movie", "Title": "Toy Story", "Message": "Le son est décalé.", "Type": "other"}),
            ("an announcement", "/Settings/Announcement", admin, {"Text": "Maintenance samedi.", "Level": "yellow"})):
        status, said = jc("POST", path, who, body)
        expect(what, status in (200, 204), f"({status} {json.dumps(said)[:160] if status not in (200, 204) else ''})".replace(" )", ")"))
    status, poll = jc("POST", "/Polls", admin, {"Question": "Le prochain marathon ?", "Options": ["Pixar", "Ghibli"]})
    options = [o.get("Id") for o in (poll or {}).get("Options", [])] if isinstance(poll, dict) else []
    expect("a poll", status == 200 and len(options) == 2, f"({status})")
    status, _ = jc("POST", f"/Polls/{(poll or {}).get('Id')}/Vote", member, {"OptionIds": options[:1]})
    expect("and a member's vote", status == 200, f"({status})")
    _, mine = jc("GET", "/Requests/Mine", member)
    states = {x.get("Title"): x.get("Status") for x in mine or []} if isinstance(mine, list) else {}
    expect("JellyCrowd says so itself", states == {"Toy Story": "Approved", "Up": "Denied", "Severance": "Pending"}, json.dumps(states))
    stores = sh("docker", "exec", JF, "ls", "/config/plugins/Jellyfin.Plugin.JellyCrowd", check=False).split()
    expect("its base on disk", all(f in stores for f in ("requests.json", "watchlist.json", "comments.json", "reports.json", "polls.json")), " ".join(stores))

    say("== ViewLok, as docs/installation.md sets it up, quiet beside JellyCrowd (docs/from-jellycrowd.md)")
    env_path = os.path.join(WORK, "vl.env")
    with open(env_path, "w") as f:
        f.write(f"JELLYFIN_URL=http://{JF}:8096\nJELLYFIN_API_KEY={secret('api_key')}\nJELLYFIN_PUBLIC_URL=http://{JF}:8096\n"
                f"TMDB_URL=http://{TM}:8099\nLOG_LEVEL=info\n")
    os.chmod(env_path, 0o600)
    quiet_path = os.path.join(WORK, "vl-quiet.env")
    shutil.copy(env_path, quiet_path)
    with open(quiet_path, "a") as f:
        f.write("VIEWLOK_ACTIVE=false\n")
    os.chmod(quiet_path, 0o600)
    run(VL, args.viewlok, options=("--env-file", quiet_path, "-v", f"{DATA}:/data"))
    expect("it starts with VIEWLOK_ACTIVE=false", bool(until("ViewLok's health", lambda: vl("GET", "/health")[0] == 200, 90, 1)))
    sh("docker", "stop", VL)
    code, dry, err = import_jellycrowd(quiet_path, "--dry-run")
    count = lambda rep, store: ((rep or {}).get("stores", {}).get(store) or {}).get("inserted")
    expect("the dry run: counts, nothing written", code == 0 and (dry or {}).get("dryRun") is True and count(dry, "requests.json") == 3,
           f"(exit {code}, {count(dry, 'requests.json')} requests{'' if dry else ', ' + err.strip()})")
    code, done, err = import_jellycrowd(quiet_path)
    counts = {s: count(done, s) for s in ("requests.json", "watchlist.json", "comments.json", "reports.json", "polls.json", "notifications.json")}
    expect("the import, for good: every store", code == 0 and counts["requests.json"] == 3 and all((counts[s] or 0) >= 1 for s in counts),
           f"(exit {code}, {json.dumps(counts)}{'' if done else ', ' + err.strip()})")
    expect("its settings taken, no user unknown", ((done or {}).get("settings") or {}).get("inserted", 0) > 0 and ((done or {}).get("users") or {}).get("unknown") == 0,
           json.dumps({"settings": ((done or {}).get("settings") or {}).get("inserted"), "unknown users": ((done or {}).get("users") or {}).get("unknown")}))
    status, _ = jf("POST", f"/Plugins/{JELLYCROWD_ID}/{JELLYCROWD}/Disable")
    sh("docker", "restart", JF)
    until("Jellyfin's health", lambda: sh("docker", "exec", JF, "curl", "-s", "http://localhost:8096/health", check=False).strip() == "Healthy", 240, 2)
    # Jellyfin says it is healthy before its API answers: asked until its list comes. A disabled plugin is listed as
    # such by Jellyfin 12, left out by 10.11; either way its routes are gone.
    listed = until("Jellyfin's plugins", lambda: (lambda r: r if isinstance(r[1], list) else None)(jf("GET", "/Plugins")), 60, 2)
    plugin = jellycrowd_plugin() if listed else None
    gone, _ = jf("GET", "/JellyCrowd/Settings/Visibility", None, member)
    expect("JellyCrowd disabled, Jellyfin restarted", status in (200, 204) and bool(listed) and (plugin or {}).get("Status") in (None, "Disabled") and gone == 404,
           f"({status}, listed {(plugin or {}).get('Status', 'no')}, its routes {gone})")
    sh("docker", "rm", "-f", VL)
    run(VL, args.viewlok, options=("--env-file", env_path, "-v", f"{DATA}:/data"))
    os.remove(env_path)
    os.remove(quiet_path)
    expect("ViewLok at work, in JellyCrowd's place", bool(until("ViewLok's health", lambda: vl("GET", "/health")[0] == 200, 90, 1)))
    _, mine = api("GET", "/Requests/Mine", member)
    states = {x.get("Title"): x.get("Status") for x in mine or []} if isinstance(mine, list) else {}
    expect("a member's requests, as JellyCrowd had them", states == {"Toy Story": "Approved", "Up": "Denied", "Severance": "Pending"}, json.dumps(states))
    _, every = api("GET", "/Requests", admin)
    pending = [x.get("Title") for x in every or [] if x.get("Status") == "Pending"] if isinstance(every, list) else []
    expect("the administrators' list", len(every or []) == 3 and pending == ["Severance"], f"({len(every or [])}, pending {pending})")
    _, watch = api("GET", "/Watchlist", member)
    expect("the watchlist", "The Matrix" in json.dumps(watch))
    _, reviews = api("GET", f"/Comments/movie/{TOY_STORY}", member)
    expect("the review", "Un classique." in json.dumps(reviews, ensure_ascii=False))
    _, reports = api("GET", "/Reports", admin)
    expect("the report", "Le son est décalé." in json.dumps(reports, ensure_ascii=False))
    _, polls = api("GET", "/Polls/Mine", member)
    expect("the poll and the vote", "Le prochain marathon ?" in json.dumps(polls, ensure_ascii=False))
    _, bell = api("GET", "/Notifications/Mine", member)
    expect("the notifications", "Toy Story" in json.dumps(bell, ensure_ascii=False))
    _, visibility = api("GET", "/Settings/Visibility", member)
    expect("the announcement", (visibility or {}).get("AnnouncementText") == "Maintenance samedi.", repr((visibility or {}).get("AnnouncementText")))
    _, snap = api("GET", "/Admin/Settings", admin)
    expect("JellyCrowd's settings: approval by hand", (snap or {}).get("RequireApproval") is True, repr((snap or {}).get("RequireApproval")))

    say("== ViewLok, at work")
    _, server = api("GET", "/server")
    expect("its API under its prefix, its name", isinstance(server, dict) and server.get("Name") == "ViewLok", json.dumps(server)[:200])
    status, page = vl("GET", "/")
    expect("its web app", status == 200 and "<title>ViewLok" in str(page))
    status, visibility = api("GET", "/Settings/Visibility", admin)
    expect("an administrator signed in with their Jellyfin account", status == 200 and (visibility or {}).get("IsAdmin") is True, f"({status})")
    status, visibility = api("GET", "/Settings/Visibility", member)
    expect("a member too, not an administrator", status == 200 and (visibility or {}).get("IsAdmin") is False, f"({status})")
    status, _ = api("GET", "/Admin/Settings", member)
    expect("a member refused the administrators' settings", status == 403, f"({status})")
    status, _ = api("GET", "/Torrents", member)
    expect("and the torrents", status == 403, f"({status})")

    say("== The intros before a film")
    # Two seconds of video made by Jellyfin's own ffmpeg, sent as the administration sends it (gateway: intros/routes.ts).
    sh("docker", "exec", JF, "/usr/lib/jellyfin-ffmpeg/ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi",
       "-i", "testsrc=duration=2:size=160x90:rate=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "/tmp/intro.mp4")
    size = int(sh("docker", "exec", JF, "stat", "-c", "%s", "/tmp/intro.mp4").strip())

    def send_intro(who, name):
        return curl(f"http://{VL}:8080/lokview-api/Intros", "POST", headers=(f"Authorization: {who}", "Content-Type: video/mp4",
                    f"X-Intro-Name: {urllib.parse.quote(name)}", "X-Intro-Duration: 2"), raw="/tmp/intro.mp4")

    status, _ = send_intro(member, "member.mp4")
    expect("a member cannot send one", status == 403, f"({status})")
    status, sent = send_intro(admin, "Bench intro.mp4")
    intro = ((sent or {}).get("Intros") or [{}])[0] if isinstance(sent, dict) else {}
    expect("an intro sent, kept as it came", status == 200 and intro.get("Name") == "Bench intro.mp4" and intro.get("Size") == size
           and intro.get("Type") == "video/mp4", f"({status} {json.dumps(sent)[:200]})")
    _, snap = api("GET", "/Admin/Settings", admin)
    api("POST", "/Admin/Settings", admin, {"Ops": [{"kind": "set", "key": "LocalIntrosEnabled", "from": (snap or {}).get("LocalIntrosEnabled"), "to": True}]})
    status, plays = api("GET", "/Settings/LocalIntros")
    expect("the apps told, without signing in", status == 200 and (plays or {}).get("Enabled") is True
           and [x.get("Id") for x in (plays or {}).get("Intros", [])] == [intro.get("Id")], f"({status} {json.dumps(plays)[:200]})")
    said = sh("docker", "exec", JF, "curl", "-s", "-m", "30", "-o", "/dev/null", "-w", "%{http_code} %{size_download}", "-H", "Range: bytes=0-99",
              f"http://{VL}:8080/lokview-api/Intros/File/{intro.get('Id')}", check=False).strip()
    expect("its video read by ranges", said == "206 100", f"({said})")
    # Removed after the browser has played it (the end of the bench).

    say("== qBittorrent: the site's and a peer")
    for c, save in ((QB, "/media/downloads"), (QS, "/media/seed")):
        qb_setup(c, save)
    _, version = qb(QB, "GET", "/app/version")
    say(f"  qBittorrent {version}")
    for c in (QB, QS):
        for category in ("radarr", "tv-sonarr", "linux"):
            qb(c, "POST", "/torrents/createCategory", form={"category": category, "savePath": ""})

    say("== Radarr and Sonarr")
    for c, folder in ((RD, "/media/films"), (SN, "/media/series")):
        conf = until(f"{c}'s config", lambda: sh("docker", "exec", c, "cat", "/config/config.xml", check=False) or None, 120)
        secret(f"{c}_key", re.search(r"<ApiKey>([^<]+)</ApiKey>", conf).group(1))
        until(f"{c}'s API", lambda: arr(c, "GET", "/system/status")[0] == 200, 180)
        status, _ = arr(c, "POST", "/rootfolder", {"path": folder})
        expect(f"{'Radarr' if c == RD else 'Sonarr'}: its root folder", status in (200, 201), f"({status})")
    ok, detail = download_client(RD, "movieCategory", "radarr")
    expect("Radarr reaches the site's qBittorrent (its download client)", ok, detail)
    ok, detail = download_client(SN, "tvCategory", "tv-sonarr")
    expect("Sonarr too", ok, detail)
    _, rp = arr(RD, "GET", "/qualityprofile")
    _, sp = arr(SN, "GET", "/qualityprofile")

    say("== the settings")
    _, snap = api("GET", "/Admin/Settings", admin)
    wanted = {
        "RequireApproval": False, "TmdbApiKey": "bench", "DownloadBackend": "servarr",
        "RadarrUrl": f"http://{RD}:7878", "RadarrApiKey": secret(f"{RD}_key"), "RadarrRootFolderPath": "/media/films", "RadarrQualityProfileId": rp[0]["id"],
        "SonarrUrl": f"http://{SN}:8989", "SonarrApiKey": secret(f"{SN}_key"), "SonarrRootFolderPath": "/media/series", "SonarrQualityProfileId": sp[0]["id"],
        "TorrentClientUrl": f"http://{QB}:8080", "TorrentClientUsername": "admin", "TorrentClientPassword": secret(f"{QB}_pw"),
    }
    status, said = api("POST", "/Admin/Settings", admin, {"Ops": [{"kind": "set", "key": k, "from": (snap or {}).get(k), "to": v} for k, v in wanted.items()]})
    expect("saved: Radarr, Sonarr, the torrent client", status == 200, f"({status} {json.dumps(said)[:200] if status != 200 else ''})".replace(" )", ")"))
    status, said = api("POST", "/Download/Test", admin)
    expect("Download/Test reaches Radarr and Sonarr", status == 204, f"({status} {json.dumps(said)[:200] if status != 204 else ''})".replace(" )", ")"))

    say("== the catalogue and the requests")
    status, found = api("GET", "/Catalog/Search?query=Inception", member)
    expect("the catalogue, through TMDB", status == 200 and "Inception" in json.dumps(found), f"({status})")
    status, r = api("POST", "/Requests", member, {"TmdbId": INCEPTION, "MediaType": "movie", "Title": "Inception", "ReleaseDate": "2010-07-15"})
    expect("a movie requested: approved", status == 200 and (r or {}).get("Status") == "Approved", f"({status} {json.dumps(r)[:200]})")
    movie = until("the movie in Radarr", lambda: (arr(RD, "GET", f"/movie?tmdbId={INCEPTION}")[1] or [None])[0], 120)
    expect("Radarr has it, monitored, in its root folder", bool(movie) and movie["monitored"] is True and movie["rootFolderPath"].rstrip("/") == "/media/films",
           json.dumps({k: (movie or {}).get(k) for k in ("monitored", "rootFolderPath")}))
    status, r = api("POST", "/Requests", member, {"TmdbId": SEVERANCE, "MediaType": "tv", "Title": "Severance", "Season": 1, "ReleaseDate": "2022-02-18"})
    expect("a season requested: approved", status == 200 and (r or {}).get("Status") == "Approved", f"({status} {json.dumps(r)[:200]})")
    series = until("the series in Sonarr", lambda: (arr(SN, "GET", f"/series?tvdbId={SEVERANCE_TVDB}")[1] or [None])[0], 120)
    time.sleep(30)  # Sonarr's asynchronous post-add
    seasons = {}
    if series:
        _, series = arr(SN, "GET", f"/series/{series['id']}")
        seasons = {s["seasonNumber"]: s["monitored"] for s in series["seasons"]}
    expect("Sonarr has it: that season alone monitored", seasons.get(1) is True and seasons.get(2) is False, json.dumps(seasons))
    # Where Radarr would import it, named so that Jellyfin knows it without asking TMDB.
    sh("docker", "exec", JF, "sh", "-c", f"set -e; D='/media/films/Inception (2010) [tmdbid-{INCEPTION}]'; mkdir -p \"$D\"; "
       f"{FFMPEG} \"$D/Inception (2010) [tmdbid-{INCEPTION}].mkv\"; chown -R 1000:1000 \"$D\"")
    jf("POST", "/Library/Refresh")
    available = until("the request Available", lambda: any(x["TmdbId"] == INCEPTION and x["Status"] == "Available" and x.get("JellyfinItemId")
                                                          for x in (api("GET", "/Requests/Mine", member)[1] or [])), 300, 5)
    expect("the movie's file in the library: the request Available", bool(available))
    bell = until("the bell", lambda: "Inception" in json.dumps(api("GET", "/Notifications/Mine", member)[1]), 60)
    expect("the requester told (the bell)", bool(bell))

    say("== the torrents, at a real qBittorrent")
    for name, (raw, _, data) in (("pack", PACK), ("movie", MOVIE), ("other", OTHER)):
        for path, content in data.items():
            local = os.path.join(WORK, "seed", path)
            os.makedirs(os.path.dirname(local), exist_ok=True)
            with open(local, "wb") as f:
                f.write(content)
    sh("docker", "cp", os.path.join(WORK, "seed") + "/.", f"{QS}:/media/seed/")
    sh("docker", "exec", QS, "chown", "-R", "1000:1000", "/media/seed")
    shutil.rmtree(os.path.join(WORK, "seed"))
    for raw, h, _ in (PACK, MOVIE, OTHER):
        qb(QS, "POST", "/torrents/add", files={"torrents": ("t.torrent", raw), "savepath": "/media/seed"})
    seeding = until("the peer seeding", lambda: all(qb_torrents(QS).get(h, {}).get("progress") == 1 for _, h, _ in (PACK, MOVIE, OTHER)), 120, 2)
    expect("the peer seeds the pack, the film and another tool's torrent", bool(seeding))
    for (raw, h, _), category, more in ((PACK, "tv-sonarr", {}), (MOVIE, "radarr", {"dlLimit": str(192 * 1024)}), (LOST, "tv-sonarr", {}), (OTHER, "linux", {})):
        qb(QB, "POST", "/torrents/add", files={"torrents": ("t.torrent", raw), "category": category, **more})
    until("the site's client has them", lambda: len(qb_torrents(QB)) == 4, 60, 2)
    peer = f"{ip_of(QS)}:6881"
    status, _ = qb(QB, "POST", "/torrents/addPeers", form={"hashes": "|".join(h for _, h, _ in (PACK, MOVIE, OTHER)), "peers": peer})
    expect("the peer given to the site's client", status == 200, f"({status})")

    def listed():
        status, v = api("GET", "/Torrents", admin)
        return {x["Hash"]: x for x in v["Items"]} if status == 200 and v.get("Configured") and v.get("Reachable") else None

    items = until("the site's torrents listed", listed, 60, 2) or {}
    expect("only the categories Radarr and Sonarr use there: another tool's left out", set(items) == {PACK[1], MOVIE[1], LOST[1]}, f"({len(items)} listed)")
    expect("no copy step at a plain qBittorrent", items and not any(x["Copy"] for x in items.values()))
    # Its progress counts whole pieces: a speed comes before it.
    downloading = until("the film downloading", lambda: (lambda x: x if x and x["Phase"] == "remote" and x["RemoteSpeed"] > 0 and x["RemoteProgress"] > 0 else None)((listed() or {}).get(MOVIE[1])), 90, 2)
    expect("the film downloading: its speed, its progress, its time left", bool(downloading) and 0 < downloading["RemoteProgress"] < 1 and (downloading["EtaSeconds"] or 0) > 0,
           json.dumps({k: (downloading or {}).get(k) for k in ("Phase", "RemoteProgress", "RemoteSpeed", "Seeds", "EtaSeconds")}))
    stalled = until("the lost one stalled", lambda: (lambda x: x if x and x["Stalled"] else None)((listed() or {}).get(LOST[1])), 90, 2)
    expect("one fetched from no one: stalled", bool(stalled), json.dumps({k: (stalled or {}).get(k) for k in ("Phase", "Stalled", "Seeds")}))
    done = until("the pack done", lambda: (lambda x: x if x and x["Phase"] == "done" else None)((listed() or {}).get(PACK[1])), 120, 2)
    expect("the pack finished", bool(done) and done["RemoteProgress"] == 1, json.dumps({k: (done or {}).get(k) for k in ("Phase", "RemoteProgress", "Stopped")}))
    for label, h in (("the film, downloading", MOVIE[1]), ("the pack, finished", PACK[1])):
        status, _ = api("POST", f"/Torrents/{h}/Stop", admin)
        stopped = until(f"{label} stopped", lambda: (lambda x: x if x and x["Stopped"] else None)((listed() or {}).get(h)), 30, 2)
        state = qb_torrents(QB).get(h, {}).get("state")
        expect(f"{label}: paused", status == 200 and bool(stopped), f"({status}, {state})")
        status, _ = api("POST", f"/Torrents/{h}/Start", admin)
        started = until(f"{label} started", lambda: (lambda x: x if x and not x["Stopped"] else None)((listed() or {}).get(h)), 30, 2)
        expect(f"{label}: resumed", status == 200 and bool(started), f"({status}, {qb_torrents(QB).get(h, {}).get('state')})")
    status, _ = api("POST", f"/Torrents/{OTHER[1]}/Stop", admin)
    expect("another tool's torrent out of reach", status == 404 and qb_torrents(QB).get(OTHER[1], {}).get("state") not in ("stoppedUP", "pausedUP", "stoppedDL", "pausedDL"), f"({status})")
    status, said = api("POST", f"/Torrents/{PACK[1]}/Delete", admin)
    gone = until("the pack gone", lambda: PACK[1] not in qb_torrents(QB)
                 and not sh("docker", "exec", QB, "sh", "-c", "ls /media/downloads/Bench.Show.S01.1080p.WEB 2>/dev/null", check=False).strip(), 30, 2)
    expect("one followed by no *arr deleted at the client, with its files", status == 200 and (said or {}).get("Outcome") == "removed" and bool(gone), f"({status} {(said or {}).get('Outcome')})")
    qb(QB, "POST", "/torrents/setDownloadLimit", form={"hashes": MOVIE[1], "limit": "0"})
    finished = until("the film done", lambda: (lambda x: x if x and x["Phase"] == "done" else None)((listed() or {}).get(MOVIE[1])), 120, 2)
    expect("the film finished, once its limit lifted", bool(finished))

    say("== the torrent client as the season packs use it (from the image)")
    put(VL, "qb.json", json.dumps({"url": f"http://{QB}:8080", "username": "admin", "password": secret(f"{QB}_pw"),
                                   "torrent": base64.b64encode(CONTRACT[0]).decode(), "hash": CONTRACT[1], "category": "tv-sonarr"}))
    with open(os.path.join(HERE, "contract.mjs"), "rb") as f:
        put(VL, "contract.mjs", f.read())
    out = subprocess.run(["docker", "exec", "-u", "0", VL, "node", "/tmp/contract.mjs"], capture_output=True, text=True)
    sh("docker", "exec", "-u", "0", VL, "rm", "-f", "/tmp/qb.json", "/tmp/contract.mjs", check=False)
    try:
        c = json.loads(out.stdout.strip().splitlines()[-1])
    except (IndexError, json.JSONDecodeError):
        c = {}
        say(f"  .. {out.stderr.strip()[-600:]}")
    expect("a .torrent added stopped", c.get("has") is True and str(c.get("addedState", "")).startswith(("stopped", "paused")), f"({c.get('addedState')})")
    expect("its files read", c.get("files") == ["Bench.Contract.S02.1080p.WEB/Bench.Contract.S02E01.mkv", "Bench.Contract.S02.1080p.WEB/Bench.Contract.S02E02.mkv",
                                               "Bench.Contract.S02.1080p.WEB/sample.mkv"], json.dumps(c.get("files")))
    expect("one left out", c.get("priorities") == [1, 1, 0], json.dumps(c.get("priorities")))
    expect("started, then stopped", c.get("started") not in (None, "") and not str(c.get("started")).startswith(("stopped", "paused"))
           and str(c.get("stopped", "")).startswith(("stopped", "paused")), f"({c.get('started')}, {c.get('stopped')})")
    expect("removed", c.get("gone") is True)
    expect("a wrong password refused", str(c.get("refused", "")).startswith("sign-in refused"), f"({c.get('refused')})")

    say("== In a browser: a member, then an administrator (browser.mjs)")
    item = next((x.get("JellyfinItemId") for x in (api("GET", "/Requests/Mine", member)[1] or []) if x.get("TmdbId") == INCEPTION), None)
    image = f"mcr.microsoft.com/playwright:v{PLAYWRIGHT}-noble"
    pull(image)
    run(BR, image, "sleep", "infinity", options=("--init", "--shm-size", "512m"))
    put(BR, "users.json", json.dumps({"member": {"name": "bench-member", "password": secret("bench-member_pw")},
                                      "admin": {"name": "bench-admin", "password": secret("bench-admin_pw")}}))
    with open(os.path.join(HERE, "browser.mjs"), "rb") as f:
        put(BR, "browser.mjs", f.read())
    out = subprocess.run(["docker", "exec", "-e", f"BASE=http://{VL}:8080", "-e", f"ITEM={item}", "-e", f"TORRENT={MOVIE_NAME}",
                          "-e", "USERS=/tmp/users.json", "-e", "OUT=/tmp/shots", BR, "bash", "-euo", "pipefail", "-c",
                          f"mkdir -p /tmp/d && cd /tmp/d && npm init -y >/dev/null && npm i -q playwright@{PLAYWRIGHT} >/dev/null 2>&1 "
                          "&& cp /tmp/browser.mjs . && node browser.mjs"], capture_output=True, text=True, timeout=900)
    sh("docker", "cp", f"{BR}:/tmp/shots", os.path.join(args.out, "browser"), check=False)
    try:
        seen = json.loads(out.stdout.strip().splitlines()[-1])
    except (IndexError, json.JSONDecodeError):
        seen = {}
        say(f"  .. {(out.stderr or out.stdout).strip()[-600:]}")
    expect("the browser ran", bool(seen.get("steps")), f"(exit {out.returncode})")
    for name, ok in (seen.get("steps") or {}).items():
        expect(name, ok is True, "" if ok is True else f"({ok})")
    expect("no page error, no answer of 500 or more", not seen.get("errors"), f"({'; '.join((seen.get('errors') or [])[:5])})")
    for line in (seen.get("console") or [])[:10]:
        say(f"  .. console: {line}")
    _, log = jf("GET", "/System/ActivityLog/Entries?limit=100")
    kinds = {e.get("Type") for e in (log or {}).get("Items", []) if e.get("ItemId", "").replace("-", "") == str(item).replace("-", "")}
    expect("Jellyfin saw the film played, then stopped", {"VideoPlayback", "VideoPlaybackStopped"} <= kinds, f"({', '.join(sorted(k for k in kinds if k)) or 'nothing'})")
    status, left = api("POST", f"/Intros/{intro.get('Id')}/Remove", admin)
    _, plays = api("GET", "/Settings/LocalIntros")
    expect("the intro removed: none plays", status == 200 and (left or {}).get("Intros") == [] and (plays or {}).get("Enabled") is False, f"({status})")

    say("== Installed by its documentation alone, from zero (docker-compose.yml, docs/installation.md, docs/updating.md)")
    if args.repo:
        by_the_docs(admin, member)
    else:
        say("  .. not run: no --repo")
except Exception as err:  # noqa: BLE001 - the bench stops there, said as a failure
    import traceback
    say(f"  KO  the bench stopped: {err}")
    traceback.print_exc()
    failures.append("the bench stopped")
finally:
    with open(os.path.join(args.out, "viewlok.log"), "w") as f:
        f.write(subprocess.run(["docker", "logs", VL], capture_output=True, text=True).stdout)
    cleanup()
    shutil.rmtree(WORK, ignore_errors=True)
    say(f"== {len(failures)} failure(s)" + (f": {', '.join(failures)}" if failures else ""))
    report.close()

raise SystemExit(1 if failures else 0)
