"""Adds new Hollyoaks "Global" episodes to episodes.json.

Uses YouTube's public RSS feeds to spot new uploads and its oEmbed endpoint for
titles. Standard library only. Episodes are only ever added, never removed.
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
    head, _, tail = raw.partition("|")
    if not tail:
        head, tail = raw, raw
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
    root = ET.fromstring(get(FEED + query))
    channel = root.findtext("a:entry/yt:channelId", namespaces=NS) or ""
    items = [(e.findtext("yt:videoId", namespaces=NS),
              e.findtext("a:title", namespaces=NS) or "",
              (e.findtext("a:published", namespaces=NS) or "")[:10])
             for e in root.findall("a:entry", NS)]
    return channel, items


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

    def add(vid, title, published):
        if not vid or vid in known:
            return
        head, date, ep = parse_title(title)
        e = {"id": vid, "title": head, "date": date or published}
        if ep:
            e["ep"] = ep
        eps.append(e)
        known.add(vid)
        print("new:", e)

    # 1. The yearly "Global Episodes" playlists. Everything in them counts.
    for year, pid in sorted(data["playlists"].items(), reverse=True)[:2]:
        try:
            channel, items = feed("playlist_id=" + pid)
            ok += 1
            data["channel"] = data["channel"] or channel
            for it in items:
                add(*it)
        except Exception as x:
            print("playlist feed", year, "failed:", x)

    # 2. The channel's own uploads. Catches new episodes when a new year's playlist starts.
    cid = data["channel"]
    for q in ("channel_id=" + cid, "playlist_id=UULF" + cid[2:]) if cid else ():
        try:
            _, items = feed(q)
            ok += 1
            for it in items:
                if is_episode(it[1]):
                    add(*it)
        except Exception as x:
            print("channel feed failed:", x)

    # 3. Fill in any missing titles.
    for e in eps:
        if e.get("title"):
            continue
        try:
            u = "https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(
                "https://www.youtube.com/watch?v=" + e["id"], safe="")
            j = json.loads(get(u))
            head, date, ep = parse_title(j["title"])
            e["title"] = head
            if date:
                e["date"] = date
            if ep:
                e["ep"] = ep
        except Exception as x:
            print("title for", e["id"], "failed:", x)

    # Newest first. Python's sort is stable, so playlist order settles ties.
    eps.sort(key=lambda e: e.get("date") or "0000", reverse=True)
    if json.dumps(data, sort_keys=True) != before:
        with open(FILE, "w", encoding="utf-8") as f:
            f.write('{\n"channel": %s,\n"playlists": %s,\n"episodes": [\n' % (
                json.dumps(data["channel"]), json.dumps(data["playlists"])))
            f.write(",\n".join(json.dumps(e, ensure_ascii=False) for e in eps))
            f.write("\n]\n}\n")
    print(len(eps), "episodes, feeds that answered:", ok)
    if not ok:
        sys.exit("No YouTube feed answered. Will try again on the next run.")


if __name__ == "__main__":
    main()
