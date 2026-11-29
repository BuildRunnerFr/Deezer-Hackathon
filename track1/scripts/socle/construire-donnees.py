#!/usr/bin/env python3
"""Construit data/socle/*.json (à la racine du dépôt, ignoré par git) depuis l'API publique https://api.deezer.com (sans clé).
Ces fichiers nourrissent l'accueil, la bibliothèque et les pages préparées de la réplique ; le serveur les sert sous /socle/data/.

Lancer une fois depuis la racine du dépôt :  python3 -I track1/scripts/socle/construire-donnees.py
Les liens d'extraits (preview) expirent au bout de ~15 min : data.js les renouvelle
à la lecture (JSONP sur /track/<id>), donc relancer ce script n'est utile que pour
rafraîchir les contenus.
"""
import json, os, sys, time, urllib.parse, urllib.request

API = "https://api.deezer.com"
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "data", "socle")
_last = [0.0]


def get(path, **params):
    url = API + path + ("?" + urllib.parse.urlencode(params) if params else "")
    for attempt in range(5):
        wait = 0.13 - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "replique-locale"}), timeout=30) as r:
            d = json.load(r)
        if isinstance(d, dict) and d.get("error"):
            if d["error"].get("code") == 4:  # quota
                time.sleep(2)
                continue
            print("ERREUR", url, d["error"], file=sys.stderr)
            return None
        return d
    return None


def track(t):
    if not t or t.get("type") != "track":
        return None
    al = t.get("album") or {}
    return {
        "id": t["id"],
        "title": t.get("title") or t.get("title_short"),
        "version": t.get("title_version") or "",
        "duration": t.get("duration", 0),
        "explicit": bool(t.get("explicit_lyrics")),
        "rank": t.get("rank", 0),
        "preview": t.get("preview", ""),
        "artist": {"id": t["artist"]["id"], "name": t["artist"]["name"]},
        "contributors": [c["name"] for c in t.get("contributors", [])][:3],
        "album": {"id": al.get("id"), "title": al.get("title", ""), "md5": al.get("md5_image") or t.get("md5_image", "")},
        "added": t.get("time_add"),
    }


def md5_of(url):
    # .../images/artist/<md5>/250x250-...
    try:
        return url.split("/images/")[1].split("/")[1]
    except Exception:
        return ""


def artist_short(a):
    return {"id": a["id"], "name": a["name"], "fans": a.get("nb_fan", 0), "md5": md5_of(a.get("picture_medium", ""))}


def playlist_short(p):
    return {
        "id": p["id"], "title": p["title"], "tracks": p.get("nb_tracks", 0), "fans": p.get("fans", 0),
        "md5": p.get("md5_image") or md5_of(p.get("picture_medium", "")),
        "pictureType": p.get("picture_type", "playlist"),
        "user": (p.get("creator") or p.get("user") or {}).get("name", ""),
    }


def album_short(a):
    return {
        "id": a["id"], "title": a["title"], "md5": a.get("md5_image") or md5_of(a.get("cover_medium", "")),
        "artist": (a.get("artist") or {}).get("name", ""), "release": a.get("release_date", ""),
        "explicit": bool(a.get("explicit_lyrics")), "type": a.get("record_type", "album"),
    }


ARTISTS = {
    "jul": 1191615, "souf": 523462, "gims": 4429712, "lartiste": 1670355, "ma2x": 4346637,
    "ninho": 5542343, "blackm": 4494623, "keenv": 152369, "ridsa": 1651095, "soprano": 13011,
    "aya": 8909272, "tate": 13817211, "plk": 1479842, "vianney": 5835993,
}
PLAYLISTS = {
    "chill-relax": 1290316405, "bleu-blanc-hits-2020": 1139670951, "tandem": 1682657281,
    "carre-vip-2010": 10039276362, "rap-marseille": 1351827495, "titres-du-moment": 53362031,
    "tas-capte": 13134487943, "rapstars": 3272614282, "100-jul": 6051368644, "actu-rap": 1071669561,
    "nouveautes-vendredi": 1478649355,
}
# Accueil « Mixes inspirés par » : (titre, artiste) relevés sur la capture 01
MIXES = [("VIVE LA MONNAIE", "GIMS"), ("PARISIENNE", "GIMS"), ("Parfum quartier", "Jul"),
         ("OCÉAN DE PROBLÈMES", "Ninho"), ("Là c'est die", "Ridsa"), ("Ma Reine", "Souf"),
         ("Je suis fou", "Vianney"), ("Ça c'est fait", "Souf"), ("Sex Friend", "Ma2x")]
# File d'attente de la capture 08
QUEUE = [("Housewife", "Tate McRae"), ("Flower In A Hurricane", "Justice"), ("Nouméa", "Jok'air"),
         ("BbY WOW", "KAROL G"), ("Chaussures Roses", "TeddyBear"), ("Somebody That I Used To Know ARTBAT", "Artbat"),
         ("J'assume", "RnBoi"), ("Babydoll", "Jamie Miller"), ("Movin' To The Sun", "HUGEL"),
         ("Te rencontrer encore", "ESTL"), ("Soon Gaëtan Roussel", "Mosimann"), ("Jamais", "Joseph Kamel"),
         ("Wagyu", "Mauvais djo")]


def find_track(title, artist):
    d = get("/search", q=f'{title} {artist}', limit=10)
    if not d or not d.get("data"):
        return None
    norm = lambda s: s.lower().replace("’", "'")
    for t in d["data"]:
        if norm(artist) in norm(t["artist"]["name"]) and norm(title.split(" ")[0]) in norm(t["title"]):
            return t
    return d["data"][0]


def main():
    os.makedirs(OUT, exist_ok=True)
    artists = {}
    for key, aid in ARTISTS.items():
        a = get(f"/artist/{aid}")
        top = get(f"/artist/{aid}/top", limit=20) or {"data": []}
        related = get(f"/artist/{aid}/related", limit=12) or {"data": []}
        pls = get(f"/artist/{aid}/playlists", limit=6) or {"data": []}
        albums = get(f"/artist/{aid}/albums", limit=24) or {"data": []}
        artists[aid] = {
            **artist_short(a), "key": key, "albumsCount": a.get("nb_album", 0),
            "top": [x for x in (track(t) for t in top["data"]) if x],
            "related": [artist_short(r) for r in related["data"]],
            "playlists": [playlist_short(p) for p in pls["data"]],
            "albums": [album_short(al) for al in albums["data"]],
        }
        print("artiste", a["name"], len(artists[aid]["top"]))
    artists[1191615]["status"] = ("Nouvo son \"Ma préférée\" avec J Balvin dispo ma team 🫶🇫🇷🇨🇴🕺 "
                                  "Bientot l'album \"Rien à prouver\" le 4 décembre 👽🔥")

    playlists = {}
    for key, pid in PLAYLISTS.items():
        p = get(f"/playlist/{pid}")
        tr = get(f"/playlist/{pid}/tracks", limit=100) or {"data": []}
        playlists[pid] = {
            **playlist_short(p), "key": key, "description": p.get("description", ""),
            "duration": p.get("duration", 0), "modDate": p.get("mod_date", ""),
            "creatorId": (p.get("creator") or {}).get("id"),
            "creatorMd5": md5_of((get(f"/user/{(p.get('creator') or {}).get('id')}") or {}).get("picture_small", "")) if (p.get("creator") or {}).get("id") else "",
            "list": [x for x in (track(t) for t in tr["data"]) if x],
        }
        print("playlist", p["title"], len(playlists[pid]["list"]))

    mixes = [track(find_track(t, a)) for t, a in MIXES]
    queue = [track(find_track(t, a)) for t, a in QUEUE]
    chart = get("/chart/0/tracks", limit=40) or {"data": []}
    chart_tracks = [track(t) for t in chart["data"]]

    # Recherche « aya nakamura » préparée comme sur la capture 07b
    aya_tracks = get("/search", q="aya nakamura", limit=25) or {"data": []}
    kiffeuse = get("/album/1153491231")
    aya_pls = get("/search/playlist", q="aya nakamura", limit=12) or {"data": []}
    aya_albums = get("/search/album", q="aya nakamura", limit=12) or {"data": []}
    search_presets = {
        "aya nakamura": {
            "best": {"artist": 8909272, "album": album_short(kiffeuse) | {"artist": "Leto, Aya Nakamura"} if kiffeuse else None},
            "tracks": [track(t) for t in aya_tracks["data"]],
            "playlists": [playlist_short(p) for p in aya_pls["data"]],
            "albums": [album_short(a) for a in aya_albums["data"]],
        }
    }

    home = {
        "favoriteArtists": [ARTISTS[k] for k in ("souf", "gims", "lartiste", "ma2x", "ninho", "blackm", "jul", "keenv", "ridsa", "soprano")],
        "mixes": [m for m in mixes if m],
        # « Pour toi » : mixes générés par Deezer (couleur, titre, 3 artistes, sous-titre)
        "forYou": [
            {"title": "Rap Français", "color": "#c69cff", "artists": [523462, 4429712, 1651095], "line": "Avec Soprano, Keen' V, Souf, RIDSA"},
            {"title": "Rap FR", "color": "#a9a6ff", "artists": [1191615, 4429712, 5542343], "line": "Avec Bouss, Jul, GIMS, Ninho"},
            {"title": "Rap Français", "color": "#a5f3ef", "artists": [13011, 1191615, 1670355], "line": "Avec Soprano, Jul, Lartiste, Ninho"},
            {"title": "Fête Pop", "color": "#f6f58a", "artists": [13011, 152369, 4494623], "line": "Avec Soprano, Keen' V, GIMS, Black M"},
            {"title": "Rap Français", "color": "#f0784f", "artists": [523462, 1670355, 4494623], "line": "Avec Souf, Lartiste, GIMS, Black M"},
        ],
        "moods": ["Flow", "Good vibes", "Motivation", "Soirée", "Chill", "Tristesse", "Love", "Focus"],
        "playlistsForYou": [PLAYLISTS[k] for k in ("bleu-blanc-hits-2020", "tandem", "carre-vip-2010", "rap-marseille", "titres-du-moment", "tas-capte")],
        "chart": [c for c in chart_tracks if c],
    }
    pc = playlists[PLAYLISTS["chill-relax"]]
    library = {
        "user": {"name": "unaite-06", "initial": "U"},
        "favorites": {"list": pc["list"][:3], "updated": "27/11/2026"},
        "playlists": ["history", PLAYLISTS["chill-relax"], "favorites", "mp3", "toptracks"],
        "sidebarPlaylists": [PLAYLISTS["nouveautes-vendredi"], PLAYLISTS["chill-relax"]],
        "albums": [album_short(a) for a in [get("/album/" + str(x)) for x in []] if a],
        "artists": [ARTISTS[k] for k in ("blackm", "gims", "jul", "keenv", "lartiste", "ma2x", "ninho", "ridsa", "soprano", "souf")],
        "queue": [q for q in queue if q] + [c for c in chart_tracks if c][:20],
    }
    ab = get("/search/album", q="Après Minuit RnBoi", limit=3)
    if ab and ab.get("data"):
        library["albums"] = [album_short(ab["data"][0])]

    # Contributeurs (« Arley, Descend ») : seule la route /track/<id> les donne.
    seen = {}
    def enrich(t):
        if not t: return
        if t["id"] not in seen:
            full = get(f"/track/{t['id']}") or {}
            seen[t["id"]] = [c["name"] for c in full.get("contributors", [])][:3]
        t["contributors"] = seen[t["id"]]
    for t in pc["list"][:14]: enrich(t)
    for t in library["favorites"]["list"]: enrich(t)
    for t in library["queue"][:16]: enrich(t)
    for pr in search_presets.values():
        for t in pr["tracks"][:10]: enrich(t)
    # Fans des playlists listées sur les pages d'artistes (/artist/<id>/playlists ne les donne pas)
    fans_cache = {pid: pl["fans"] for pid, pl in playlists.items()}
    for a in artists.values():
        for pl in a["playlists"][:3]:
            if pl["id"] not in fans_cache:
                fans_cache[pl["id"]] = (get(f"/playlist/{pl['id']}") or {}).get("fans", 0)
            pl["fans"] = fans_cache[pl["id"]]

    def dump(name, obj):
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        print("écrit", name, os.path.getsize(os.path.join(OUT, name)), "octets")

    dump("artists.json", artists)
    dump("playlists.json", playlists)
    dump("home.json", home)
    dump("library.json", library)
    dump("search.json", search_presets)


if __name__ == "__main__":
    main()
