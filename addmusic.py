"""My music: builds the music page's playlists from my monthly Spotify playlists.

Each month I make a Spotify playlist whose description has the month's short
name in it ("oct", "nov", ...). The music page plays MP3s stored on ImageKit
(like the photos), using the song list from Spotify.

  1. python addmusic.py
       Finds last month's playlist and saves its songs and album covers to
       music/YYYY-MM/ (playlist.json + covers/).
  2. Put that month's MP3s in music/add/
       Any file name that has the song's title in it works.
  3. python addmusic.py --upload
       Matches the MP3s in music/add/ to the songs, uploads them to ImageKit
       (folder /music/YYYY-MM), and moves them to music/YYYY-MM/mp3/ on this
       computer only. Then push to GitHub so the page updates.

Other ways to run it:
    python addmusic.py 2026-09            get a specific month's playlist
    python addmusic.py --upload 2026-09   upload into a specific month
                                          (default: the newest month)
    python addmusic.py --build            just rewrite music_data.js
    python addmusic.py --pick "23 and"    if several playlists mention the
                                          month, use the one with this in its name

Spotify: the first run opens Spotify in the browser to log in; the login is
kept in .spotify_token.json (in .gitignore - never commit it). The Spotify app
must list http://127.0.0.1:8888/callback under Redirect URIs
(developer.spotify.com > Dashboard > the app > Settings).

ImageKit: uses the same private key as addphotos.js, from .imagekit_private_key
in your user folder or the IMAGEKIT_PRIVATE_KEY environment variable.
"""

import base64
import datetime
import hashlib
import html
import http.server
import json
import os
import re
import secrets
import shutil
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import webbrowser

# Same Spotify app as the old music page
CLIENT_ID = "afec5ed606f54c1a9a0d6b82360168ac"
REDIRECT_URI = "http://127.0.0.1:8888/callback"
SCOPES = "playlist-read-private"
LOGIN_TIMEOUT_S = 300

IK_KEY_FILE = os.path.join(os.path.expanduser("~"), ".imagekit_private_key")
IK_UPLOAD_URL = "https://upload.imagekit.io/api/v1/files/upload"
IK_FILES_URL = "https://api.imagekit.io/v1/files"

ROOT = os.path.dirname(os.path.abspath(__file__))
MUSIC_DIR = os.path.join(ROOT, "music")
ADD_DIR = os.path.join(MUSIC_DIR, "add")
TOKEN_FILE = os.path.join(ROOT, ".spotify_token.json")
DATA_FILE = os.path.join(ROOT, "music_data.js")
AUDIO_EXTS = (".mp3", ".m4a", ".ogg", ".wav")

MONTHS = ["jan", "feb", "mar", "apr", "may", "jun",
          "jul", "aug", "sep", "oct", "nov", "dec"]
MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July",
               "August", "September", "October", "November", "December"]


def fail(message):
    raise SystemExit("\n" + message + "\n")


# ---------------------------------------------------------------------------
# Spotify login (Authorization Code with PKCE - no client secret needed)
# ---------------------------------------------------------------------------

def post_form(url, fields):
    data = urllib.parse.urlencode(fields).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req) as resp:
        return json.load(resp)


def load_token():
    try:
        with open(TOKEN_FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def save_token(tok):
    tok["expires_at"] = time.time() + tok.get("expires_in", 3600)
    old = load_token() or {}
    if "refresh_token" not in tok and "refresh_token" in old:
        tok["refresh_token"] = old["refresh_token"]
    with open(TOKEN_FILE, "w") as f:
        json.dump(tok, f)
    return tok


def login_in_browser():
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    state = secrets.token_urlsafe(16)
    url = "https://accounts.spotify.com/authorize?" + urllib.parse.urlencode({
        "client_id": CLIENT_ID,
        "response_type": "code",
        "redirect_uri": REDIRECT_URI,
        "scope": SCOPES,
        "code_challenge_method": "S256",
        "code_challenge": challenge,
        "state": state,
    })
    result = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if not self.path.startswith("/callback"):
                self.send_response(404)
                self.end_headers()
                return
            query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            result["code"] = query.get("code", [None])[0]
            result["state"] = query.get("state", [None])[0]
            result["error"] = query.get("error", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            msg = "Logged in. You can close this tab." if result["code"] else "Login failed: %s" % result["error"]
            self.wfile.write(("<p style='font:16px Tahoma'>%s</p>" % html.escape(msg)).encode())

        def log_message(self, *args):
            pass

    parsed = urllib.parse.urlparse(REDIRECT_URI)
    server = http.server.HTTPServer((parsed.hostname, parsed.port), Handler)
    server.timeout = 1
    print("Opening Spotify to log in. If nothing opens, go to:\n" + url)
    webbrowser.open(url)
    deadline = time.time() + LOGIN_TIMEOUT_S
    while "code" not in result and time.time() < deadline:
        server.handle_request()
    server.server_close()

    if "code" not in result:
        fail("No login came back from Spotify within %d minutes. If Spotify showed\n"
             "\"Invalid redirect URI\", add %s to the app's Redirect URIs." % (LOGIN_TIMEOUT_S // 60, REDIRECT_URI))
    if not result.get("code"):
        fail("Spotify login failed: %s" % result.get("error"))
    if result.get("state") != state:
        fail("Spotify login failed: the reply didn't match (state mismatch). Try again.")
    try:
        return save_token(post_form("https://accounts.spotify.com/api/token", {
            "client_id": CLIENT_ID,
            "grant_type": "authorization_code",
            "code": result["code"],
            "redirect_uri": REDIRECT_URI,
            "code_verifier": verifier,
        }))
    except urllib.error.HTTPError as e:
        fail("Spotify login failed: %s %s" % (e.code, e.read().decode(errors="replace")))


def get_token():
    tok = load_token()
    if tok and tok.get("expires_at", 0) > time.time() + 60:
        return tok["access_token"]
    if tok and tok.get("refresh_token"):
        try:
            return save_token(post_form("https://accounts.spotify.com/api/token", {
                "client_id": CLIENT_ID,
                "grant_type": "refresh_token",
                "refresh_token": tok["refresh_token"],
            }))["access_token"]
        except urllib.error.HTTPError:
            pass  # refresh no longer valid: log in again
    return login_in_browser()["access_token"]


class Spotify:
    def __init__(self):
        self.token = get_token()

    def get(self, url):
        if not url.startswith("http"):
            url = "https://api.spotify.com/v1" + url
        for attempt in range(5):
            req = urllib.request.Request(url, headers={"Authorization": "Bearer " + self.token})
            try:
                with urllib.request.urlopen(req) as resp:
                    return json.load(resp)
            except urllib.error.HTTPError as e:
                if e.code == 429:  # rate limited: wait as asked
                    time.sleep(int(e.headers.get("Retry-After", "2")) + 1)
                    continue
                if e.code == 401 and attempt == 0:  # token expired mid-run
                    os.remove(TOKEN_FILE)
                    self.token = get_token()
                    continue
                raise
        fail("Spotify kept refusing requests (rate limited). Try again later.")

    def paged(self, url):
        while url:
            page = self.get(url)
            yield from page.get("items", [])
            url = page.get("next")

    def playlist_items(self, playlist_id):
        # Newer API name first, older one as a fallback
        for path in ("/playlists/%s/items?limit=100", "/playlists/%s/tracks?limit=100"):
            try:
                return list(self.paged(path % playlist_id))
            except urllib.error.HTTPError as e:
                if e.code not in (403, 404):
                    raise
        fail("Couldn't read the playlist's songs from Spotify.")


# ---------------------------------------------------------------------------
# Finding and saving a month's playlist
# ---------------------------------------------------------------------------

def last_month():
    prev = datetime.date.today().replace(day=1) - datetime.timedelta(days=1)
    return prev.year, prev.month


def describes_month(description, year, month):
    """True if the description names this month (and this year, if it has a year)."""
    text = html.unescape(description or "").lower()
    pattern = r"\b(%s|%s)\b" % (MONTHS[month - 1], MONTH_NAMES[month - 1].lower())
    if month == 9:
        pattern = r"\b(sep|sept|september)\b"
    if not re.search(pattern, text):
        return False
    years = re.findall(r"\b(?:19|20)(\d\d)\b|'(\d\d)\b", text)
    return not years or any(int(a or b) == year % 100 for a, b in years)


def pick_playlist(sp, year, month):
    me = sp.get("/me")
    mine = [p for p in sp.paged("/me/playlists?limit=50")
            if p and p.get("owner", {}).get("id") == me["id"]]
    found = [p for p in mine if describes_month(p.get("description"), year, month)]
    if not found:
        fail("None of your %d playlists has '%s' in its description." % (len(mine), MONTHS[month - 1]))
    if PICK:  # --pick "part of the name"
        named = [p for p in found if PICK.lower() in p["name"].lower()]
        if len(named) == 1:
            return named[0]
        print("--pick \"%s\" matches %d of them." % (PICK, len(named)))
    if len(found) == 1:
        return found[0]
    print("More than one playlist mentions %s %d:" % (MONTH_NAMES[month - 1], year))
    for i, p in enumerate(found, 1):
        print("  %d. %s  -  %s" % (i, p["name"], html.unescape(p.get("description") or "")))
    if not sys.stdin.isatty():
        fail("Run it again with  --pick \"part of the playlist name\"  to choose one.")
    while True:
        answer = input("Which one? [1-%d] " % len(found)).strip()
        if answer.isdigit() and 1 <= int(answer) <= len(found):
            return found[int(answer) - 1]


def safe_name(text):
    text = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", text)
    return re.sub(r"\s+", " ", text).strip(" .")[:120]


def pick_image(images, want=300):
    if not images:
        return None
    return sorted(images, key=lambda im: abs((im.get("width") or want) - want))[0]["url"]


def download(url, path):
    if os.path.exists(path):
        return
    try:
        with urllib.request.urlopen(url) as resp, open(path, "wb") as f:
            f.write(resp.read())
    except (urllib.error.URLError, OSError) as e:
        print("  couldn't download a cover (%s)" % e)


def month_folder(key):
    return os.path.join(MUSIC_DIR, key)


def read_month(key):
    with open(os.path.join(month_folder(key), "playlist.json"), encoding="utf-8") as f:
        return json.load(f)


def write_month(meta):
    with open(os.path.join(month_folder(meta["month"]), "playlist.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1, ensure_ascii=False)


def fetch_month(year, month):
    sp = Spotify()
    playlist = pick_playlist(sp, year, month)
    key = "%d-%02d" % (year, month)
    folder = month_folder(key)
    os.makedirs(os.path.join(folder, "covers"), exist_ok=True)
    os.makedirs(ADD_DIR, exist_ok=True)
    print("%s: \"%s\"" % (key, playlist["name"]))

    # Keep the uploads from a previous run of this month
    old_audio = {}
    if os.path.exists(os.path.join(folder, "playlist.json")):
        old_audio = {t.get("url"): t.get("audio") for t in read_month(key)["tracks"] if t.get("audio")}

    cover = None
    url = pick_image(playlist.get("images"), 300)
    if url:
        download(url, os.path.join(folder, "cover.jpg"))
        cover = "cover.jpg"

    tracks = []
    for entry in sp.playlist_items(playlist["id"]):
        t = entry.get("item") or entry.get("track")
        if not t or t.get("type", "track") != "track":
            continue  # podcast episodes and removed songs
        album = t.get("album") or {}
        artists = [a["name"] for a in t.get("artists", []) if a.get("name")]
        song = {
            "title": t.get("name") or "Unknown",
            "artists": artists,
            "album": album.get("name") or "",
            "duration_ms": t.get("duration_ms") or 0,
            "url": (t.get("external_urls") or {}).get("spotify"),
            "cover": None,
        }
        img = pick_image(album.get("images"), 640)
        if img and album.get("id"):
            name = "covers/%s.jpg" % album["id"]
            download(img, os.path.join(folder, name))
            song["cover"] = name
        song["file_hint"] = safe_name("%02d - %s - %s" % (len(tracks) + 1, ", ".join(artists) or "Unknown", song["title"])) + ".mp3"
        if song["url"] in old_audio:
            song["audio"] = old_audio[song["url"]]
        tracks.append(song)

    write_month({
        "month": key,
        "name": playlist["name"],
        "description": html.unescape(playlist.get("description") or ""),
        "url": (playlist.get("external_urls") or {}).get("spotify"),
        "cover": cover,
        "tracks": tracks,
    })
    print("Saved %d songs to music/%s/playlist.json" % (len(tracks), key))
    print("Next: put the MP3s in music/add/ and run  python addmusic.py --upload")


# ---------------------------------------------------------------------------
# Matching MP3s to songs
# ---------------------------------------------------------------------------

def norm(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"\(.*?\)|\[.*?\]|- .*remaster.*", " ", text)  # "(feat. X)", "[Live]", "- 2011 Remaster"
    return " " + re.sub(r"[^a-z0-9]+", " ", text).strip() + " "


def match_files(tracks, files):
    """Give each song the audio file whose name best fits it: {track index: file}."""
    left = {f: norm(os.path.splitext(f)[0]) for f in files}
    matched = {}
    # Exact suggested names first, then title + artist, then title alone
    for rule in ("hint", "title+artist", "title"):
        for i, t in enumerate(tracks):
            if i in matched:
                continue
            title = norm(t["title"])
            artist = norm(t["artists"][0]) if t["artists"] else " "
            for f, n in left.items():
                ok = (rule == "hint" and os.path.splitext(f)[0] == os.path.splitext(t["file_hint"])[0]) or \
                     (rule == "title+artist" and title.strip() and title in n and artist in n) or \
                     (rule == "title" and title.strip() and title in n)
                if ok:
                    matched[i] = f
                    del left[f]
                    break
    return matched, sorted(left)


# ---------------------------------------------------------------------------
# ImageKit
# ---------------------------------------------------------------------------

def imagekit_auth():
    key = os.environ.get("IMAGEKIT_PRIVATE_KEY")
    if not key and os.path.exists(IK_KEY_FILE):
        with open(IK_KEY_FILE) as f:
            key = f.read()
    key = (key or "").strip()
    if not key:
        fail("No ImageKit private key found. Put it in %s (one line, nothing else)." % IK_KEY_FILE)
    if not key.startswith("private_"):
        fail("The key in %s doesn't look like a private key (they start with \"private_\")." % IK_KEY_FILE)
    return "Basic " + base64.b64encode((key + ":").encode()).decode()


def imagekit_files(auth, folder):
    """{name: url} of the files already in an ImageKit folder."""
    files = {}
    skip = 0
    while True:
        url = "%s?%s" % (IK_FILES_URL, urllib.parse.urlencode({"path": folder, "type": "file", "limit": 1000, "skip": skip}))
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": auth})) as resp:
                page = json.load(resp)
        except urllib.error.HTTPError as e:
            fail("ImageKit said no (%s): %s\nCheck the private key." % (e.code, e.read().decode(errors="replace")[:200]))
        for f in page:
            files[f["name"]] = f["url"]
        if len(page) < 1000:
            return files
        skip += 1000


def imagekit_upload(auth, path, name, folder):
    boundary = "----addmusic" + secrets.token_hex(12)
    fields = {"fileName": name, "folder": folder, "useUniqueFileName": "false", "overwriteFile": "false"}
    body = b""
    for k, v in fields.items():
        body += ("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n" % (boundary, k, v)).encode()
    with open(path, "rb") as f:
        data = f.read()
    body += ("--%s\r\nContent-Disposition: form-data; name=\"file\"; filename=\"%s\"\r\n"
             "Content-Type: application/octet-stream\r\n\r\n" % (boundary, name)).encode() + data + b"\r\n"
    body += ("--%s--\r\n" % boundary).encode()
    req = urllib.request.Request(IK_UPLOAD_URL, data=body, method="POST", headers={
        "Authorization": auth,
        "Content-Type": "multipart/form-data; boundary=" + boundary,
    })
    try:
        with urllib.request.urlopen(req) as resp:
            result = json.load(resp)
    except urllib.error.HTTPError as e:
        try:
            message = json.loads(e.read()).get("message")
        except ValueError:
            message = None
        raise RuntimeError(message or "HTTP %s" % e.code)
    return result["url"]


def clean_ik_name(name):
    """Names ImageKit accepts: letters, numbers, dot, dash, underscore."""
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"_+", "_", re.sub(r"[^\w.-]", "_", name)).strip("_")


def upload_month(key):
    if not os.path.exists(os.path.join(month_folder(key), "playlist.json")):
        fail("There's no music/%s/playlist.json yet. Run  python addmusic.py %s  first." % (key, key))
    os.makedirs(ADD_DIR, exist_ok=True)
    files = [f for f in os.listdir(ADD_DIR) if f.lower().endswith(AUDIO_EXTS)]
    if not files:
        fail("music/add/ is empty. Put the MP3s for %s in there first." % key)

    meta = read_month(key)
    todo = [t for t in meta["tracks"] if not t.get("audio")]
    matched, extras = match_files(todo, files)
    if not matched:
        fail("None of the files in music/add/ match a song in %s that still needs one." % meta["name"])

    print("\n%s (%s): %d file(s) matched" % (meta["name"], key, len(matched)))
    for i, f in sorted(matched.items()):
        print("  %-45s -> %s" % (f[:45], todo[i]["title"]))
    if extras:
        print("Not matched (they stay in music/add/; rename them to include the song title):")
        for f in extras:
            print("  " + f)
    if "--yes" not in sys.argv and input("\nUpload these to ImageKit? [y/N] ").strip().lower() != "y":
        fail("Nothing uploaded.")

    auth = imagekit_auth()
    folder = "/music/" + key
    online = imagekit_files(auth, folder)
    keep = os.path.join(month_folder(key), "mp3")
    os.makedirs(keep, exist_ok=True)
    done = 0
    for i, f in sorted(matched.items()):
        t = todo[i]
        n = meta["tracks"].index(t) + 1
        ext = os.path.splitext(f)[1].lower()
        name = clean_ik_name("%02d %s - %s" % (n, ", ".join(t["artists"]), t["title"]))[:100] + ext
        print("  %s ... " % name, end="", flush=True)
        try:
            t["audio"] = online[name] if name in online else imagekit_upload(auth, os.path.join(ADD_DIR, f), name, folder)
        except (RuntimeError, urllib.error.URLError) as e:
            print("failed (%s), left in music/add/" % e)
            continue
        write_month(meta)  # save after each one, so a later failure loses nothing
        shutil.move(os.path.join(ADD_DIR, f), os.path.join(keep, f))
        done += 1
        print("done")
    print("\nUploaded %d of %d. Push to GitHub so the music page updates." % (done, len(matched)))


# ---------------------------------------------------------------------------
# music_data.js
# ---------------------------------------------------------------------------

def build():
    playlists = []
    if os.path.isdir(MUSIC_DIR):
        for key in sorted(os.listdir(MUSIC_DIR), reverse=True):
            if not os.path.exists(os.path.join(month_folder(key), "playlist.json")):
                continue
            meta = read_month(key)
            base = "music/" + key + "/"
            songs = [{
                "title": t["title"],
                "artist": ", ".join(t["artists"]),
                "album": t.get("album", ""),
                "duration": round(t.get("duration_ms", 0) / 1000),
                "cover": base + t["cover"] if t.get("cover") else None,
                "file": t.get("audio"),
            } for t in meta["tracks"]]
            have = sum(1 for s in songs if s["file"])
            print("music/%s: %d of %d songs uploaded" % (key, have, len(songs)))
            year, month = (int(x) for x in key.split("-"))
            playlists.append({
                "id": key,
                "name": meta.get("name") or key,
                "month": "%s %d" % (MONTH_NAMES[month - 1], year),
                "url": meta.get("url"),
                "cover": base + meta["cover"] if meta.get("cover") else None,
                "songs": songs,
            })

    with open(DATA_FILE, "w", encoding="utf-8") as f:
        f.write("// Made by addmusic.py from the music/ folder. Run it again instead of editing this file.\n")
        f.write("const MUSIC = " + json.dumps({"playlists": playlists}, indent=1, ensure_ascii=False) + ";\n")
    print("Wrote music_data.js (%d playlist%s)" % (len(playlists), "" if len(playlists) == 1 else "s"))


def newest_month():
    months = sorted((k for k in os.listdir(MUSIC_DIR) if re.match(r"^\d{4}-\d\d$", k)
                     and os.path.exists(os.path.join(month_folder(k), "playlist.json"))), reverse=True) \
        if os.path.isdir(MUSIC_DIR) else []
    if not months:
        fail("No months yet. Run  python addmusic.py  first.")
    return months[0]


def parse_month(text):
    m = re.match(r"^(\d{4})-(\d{1,2})$", text)
    if not m or not 1 <= int(m.group(2)) <= 12:
        fail("Give the month as YYYY-MM, e.g. 2026-09")
    return int(m.group(1)), int(m.group(2))


PICK = None


def main():
    global PICK
    args = [a for a in sys.argv[1:] if a != "--yes"]
    if "--pick" in args:
        i = args.index("--pick")
        if i + 1 >= len(args):
            fail("--pick needs part of a playlist name, e.g.  --pick \"23 and\"")
        PICK = args[i + 1]
        del args[i:i + 2]
    if args and args[0] in ("-h", "--help"):
        print(__doc__)
        return
    if args and args[0] == "--build":
        pass
    elif args and args[0] == "--upload":
        upload_month("%d-%02d" % parse_month(args[1]) if len(args) > 1 else newest_month())
    else:
        fetch_month(*(parse_month(args[0]) if args else last_month()))
    build()


if __name__ == "__main__":
    main()
