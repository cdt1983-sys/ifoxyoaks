"""Adds new Hollyoaks "Global" episodes to episodes.json.

Looks at YouTube's public RSS feeds first and, because those are often down, at the
channel's public pages second. Titles are confirmed through YouTube's oEmbed endpoint.
Standard library only. Episodes are only ever added, never removed.
"""
import datetime as dt
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

FILE = "episodes.json"
FEED = "https://www.youtube.com/feeds/videos.xml?"
NS = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
MONTHS = {m: i + 1 for i, m in enumerate(
    "jan feb mar apr may jun jul aug sep oct nov dec".split())}


def get(url, tries=3):
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept-Language": "en"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403, 404) and n:
                raise
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(1.5 * (n + 1))
    raise OSError("no answer: " + url)


def parse_title(raw):
    """'Party! | Hollyoaks Global Ep6507 Tuesday 31st December 2024' -> parts"""
    m = re.match(r"(.*?)\s*(?:\||\bHollyoaks (?:Full )?(?:Global|Episode))(.*)", raw, re.S)
    head, tail = m.groups() if m and m.group(1) else (raw, raw)
    m = re.search(r"(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})", tail)
    date = None
    if m and m.group(2)[:3].lower() in MONTHS:
        try:
            date = dt.date(int(m.group(3)), MONTHS[m.group(2)[:3].lower()], int(m.group(1))).isoformat()
        except ValueError:
            pass
    ep = re.search(r"\bEp\.?\s*(\d{4,5})", tail)
    return head.strip(), date, int(ep.group(1)) if ep else None


def feed(query):
    root = ET.fromstring(get(FEED + query, tries=2))
    return [(e.findtext("yt:videoId", namespaces=NS), e.findtext("a:title", namespaces=NS) or "")
            for e in root.findall("a:entry", NS)]


def page(path):
    """[(id, title)] for every video or playlist shown on a public YouTube page, in order."""
    html = get("https://www.youtube.com/" + path).decode("utf-8", "replace")
    c = re.search(r'"externalId":"(UC[\w-]{22})"', html)
    if c:
        page.channel = c.group(1)
    m = re.search(r"var ytInitialData\s*=\s*(\{.*?\});</script>", html, re.S)
    if not m:
        raise OSError("no data in page " + path)
    out = {}

    def text(t):
        if isinstance(t, str):
            return t
        if isinstance(t, dict):
            return t.get("content") or t.get("simpleText") or "".join(r.get("text", "") for r in t.get("runs", []))
        return ""

    def walk(n):
        if isinstance(n, list):
            for v in n:
                walk(v)
        elif isinstance(n, dict):
            if "contentId" in n and "metadata" in n:
                meta = n["metadata"].get("lockupMetadataViewModel", {})
                out.setdefault(n["contentId"], text(meta.get("title")))
            elif "videoId" in n and "title" in n:
                out.setdefault(n["videoId"], text(n["title"]))
            for v in n.values():
                walk(v)

    walk(json.loads(m.group(1)))
    return list(out.items())


def oembed(vid):
    u = "https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(
        "https://www.youtube.com/watch?v=" + vid, safe="")
    return json.loads(get(u))


def is_episode(title):
    t = title.lower()
    return "global" in t and "hollyoaks" in t and "omnibus" not in t and re.search(r"\bep(isode)?\s*\d*", t)


def main():
    with open(FILE, encoding="utf-8") as f:
        data = json.load(f)
    before = json.dumps(data, sort_keys=True)
    eps = data["episodes"]
    known = {e["id"] for e in eps}
    ok = 0

    def add(vid, title):
        head, date, ep = parse_title(title)
        e = {"id": vid, "title": head, "date": date or dt.date.today().isoformat()}
        if ep:
            e["ep"] = ep
        eps.append(e)
        known.add(vid)
        print("new:", e)

    # 1. Has the channel started a new "Global Episodes" playlist, as it does each January?
    try:
        for pid, title in page("@Hollyoaks/playlists"):
            m = re.search(r"Global Episodes (\d{4})", title)
            if m and pid.startswith("PL") and m.group(1) not in data["playlists"]:
                data["playlists"][m.group(1)] = pid
                print("new playlist:", m.group(1), pid)
    except Exception as x:
        print("playlists page failed:", x)

    # 2. New videos in the latest playlist, then on the channel itself.
    latest = data["playlists"][max(data["playlists"])]
    cid = data["channel"] = data["channel"] or getattr(page, "channel", "")
    sources = [
        ("playlist feed", lambda: feed("playlist_id=" + latest)),
        ("playlist page", lambda: page("playlist?list=" + latest)),
        ("channel feed", lambda: feed("channel_id=" + cid)),
        ("channel page", lambda: page("@Hollyoaks/videos")),
    ]
    for name, load in sources:
        try:
            items = load()
            if not items:
                raise OSError("empty")
        except Exception as x:
            print(name, "failed:", x)
            continue
        ok += 1
        print(name, "ok:", len(items), "items")
        for vid, title in items:
            if len(vid) != 11 or vid in known or (title and not is_episode(title)):
                continue
            try:
                j = oembed(vid)
            except Exception as x:
                print("could not confirm", vid, x)
                continue
            if j.get("author_name") == "Hollyoaks" and is_episode(j["title"]):
                add(vid, j["title"])

    # Newest first. Python's sort is stable, so playlist order settles ties.
    eps.sort(key=lambda e: e.get("date") or "0000", reverse=True)
    if json.dumps(data, sort_keys=True) != before:
        with open(FILE, "w", encoding="utf-8") as f:
            f.write('{\n"channel": %s,\n"playlists": %s,\n"episodes": [\n' % (
                json.dumps(data["channel"]), json.dumps(data["playlists"])))
            f.write(",\n".join(json.dumps(e, ensure_ascii=False) for e in eps))
            f.write("\n]\n}\n")
    print(len(eps), "episodes, sources that answered:", ok)
    if not ok:
        sys.exit("YouTube did not answer. Will try again on the next run.")


if __name__ == "__main__":
    main()
