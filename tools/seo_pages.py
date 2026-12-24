#!/usr/bin/env python3
"""Builds the pages Google can read for Anyuak Music, from the public song list in Firestore.

  /artists/                every artist
  /artist/<slug>/          one page per artist, with their songs
  /songs/ /gospel/ /comedy/ /podcasts/   one page per kind of listening
  /sitemap.xml             every page, for Google

Each page links into the app: /#a/<artist> opens the artist page, /#s/<id> opens a song.
Run by .github/workflows/seo.yml every day; it can also be run by hand: python3 tools/seo_pages.py
"""
import html, json, os, re, sys, unicodedata, urllib.parse, urllib.request, datetime, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://anyuakmusic.com'
PROJECT = 'anyuak-music'
BUCKET = 'anyuak-music.firebasestorage.app'
API = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/'
LEGACY = {}
try:
    s = open(os.path.join(ROOT, 'am-firebase.js'), encoding='utf-8').read()
    m = re.search(r'LEGACY\s*=\s*\{(.*?)\};', s, re.S)
    if m: LEGACY = dict(re.findall(r'"([0-9a-f]{32})":\s*"(\w+)"', m.group(1)))
except Exception: pass

def val(v):
    if not isinstance(v, dict): return v
    for k in ('stringValue', 'booleanValue'):
        if k in v: return v[k]
    if 'integerValue' in v: return int(v['integerValue'])
    if 'doubleValue' in v: return float(v['doubleValue'])
    if 'timestampValue' in v: return v['timestampValue']
    if 'nullValue' in v: return None
    if 'mapValue' in v: return {k: val(x) for k, x in v['mapValue'].get('fields', {}).items()}
    if 'arrayValue' in v: return [val(x) for x in v['arrayValue'].get('values', [])]
    return None

def fetch(col):
    out, tok = [], None
    while True:
        u = API + col + '?pageSize=300' + ('&pageToken=' + urllib.parse.quote(tok) if tok else '')
        with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'anyuakmusic-seo'}), timeout=60) as r:
            d = json.load(r)
        for doc in d.get('documents', []):
            f = {k: val(x) for k, x in doc.get('fields', {}).items()}
            f['id'] = doc['name'].rsplit('/', 1)[1]
            out.append(f)
        tok = d.get('nextPageToken')
        if not tok: return out

def akey(n):
    n = unicodedata.normalize('NFKD', str(n or ''))
    n = ''.join(c for c in n if not unicodedata.combining(c)).lower()
    return re.sub(r'[^a-z0-9]+', '', re.sub(r'^the\s+', '', n))

def slug(n):
    n = unicodedata.normalize('NFKD', str(n or ''))
    n = ''.join(c for c in n if not unicodedata.combining(c)).lower()
    return re.sub(r'-+', '-', re.sub(r'[^a-z0-9]+', '-', n)).strip('-') or 'artist'

def blob(i):
    if not i: return ''
    i = str(i)
    if re.match(r'^(https?:)', i): return i
    if i.startswith(('blob:', 'data:')): return ''
    if '/' in i: return f'https://firebasestorage.googleapis.com/v0/b/{BUCKET}/o/{urllib.parse.quote(i, safe="")}?alt=media'
    return f'{SITE}/media/{i}' + ('.' + LEGACY[i] if i in LEGACY else '')

def cat(s): return {'gospel': 'gospel', 'comedy': 'comedy', 'podcast': 'podcast'}.get(s.get('cat'), 'music')
def art(s): return s.get('artUrl') or (blob(s.get('art')) if s.get('art') else '')
def dur(s):
    d = int(s.get('dur') or 0)
    return f'{d // 60}:{d % 60:02d}' if d else ''
def iso(s):
    d = int(s.get('dur') or 0)
    return f'PT{d // 60}M{d % 60}S' if d else None
E = lambda x: html.escape(str(x or ''), quote=True)

def live(s):
    if s.get('hidden') or s.get('removed') or s.get('deleted') or s.get('pending'): return False
    if not (s.get('asset') or s.get('src')): return False
    if not (s.get('title') or '').strip(): return False
    r = s.get('releaseAt')
    try:
        if r and float(r) > datetime.datetime.now().timestamp() * 1000: return False
    except Exception: pass
    return True

CSS = r'''
:root{--bg:#f6f6f6;--card:#fff;--ink:#111;--ink2:#3c3c3c;--mute:#7c7c7c;--line:rgba(0,0,0,.08);--soft:#ececec;--inv:#111;--invt:#fff}
html.noir{--bg:#0b0a09;--card:#161412;--ink:#f1eee9;--ink2:#cfc9c1;--mute:#8f887f;--line:rgba(255,255,255,.08);--soft:#1f1c19;--inv:#f1eee9;--invt:#0b0a09}
*{box-sizing:border-box;margin:0}html{-webkit-text-size-adjust:100%}
body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,Inter,"Helvetica Neue",Arial,sans-serif;background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased;line-height:1.5;font-size:17px}
h1,h2,.brand{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",Roboto,Inter,sans-serif}
a{color:inherit;text-decoration:none}.wrap{max-width:1000px;margin:0 auto;padding:0 24px}
#nav{position:sticky;top:0;z-index:5;background:color-mix(in srgb,var(--bg) 82%,transparent);-webkit-backdrop-filter:saturate(1.8) blur(20px);backdrop-filter:saturate(1.8) blur(20px);border-bottom:1px solid var(--line)}
.nav-in{display:flex;align-items:center;justify-content:space-between;height:60px}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:17px;letter-spacing:-.02em}.brand img{width:30px;height:30px;border-radius:50%}
.nav-l{display:flex;align-items:center;gap:24px;font-size:14px;color:var(--ink2)}.nav-l a:not(.btn){display:none}@media(min-width:760px){.nav-l a:not(.btn){display:inline}}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:48px;padding:0 26px;border-radius:999px;background:var(--inv);color:var(--invt);font-weight:600;font-size:16px;transition:transform .2s}.btn:hover{transform:scale(1.03)}
.btn.sm{height:34px;padding:0 16px;font-size:14px}.btn svg{width:17px;height:17px}
.hero{display:flex;gap:32px;align-items:flex-end;padding:56px 0 36px;flex-wrap:wrap}
.art{width:210px;height:210px;border-radius:24px;overflow:hidden;background:var(--soft);flex:none;box-shadow:0 30px 60px -30px rgba(0,0,0,.45)}
.art.round{border-radius:50%}.art img{width:100%;height:100%;object-fit:cover;display:block}
.hero small{font-size:14px;font-weight:600;color:var(--mute)}
h1{font-size:clamp(38px,6.4vw,68px);line-height:1;font-weight:700;letter-spacing:-.04em;margin:8px 0 12px}
.lede{color:var(--mute);font-size:18px;max-width:36em;margin-bottom:22px}
.list{background:var(--card);border-radius:22px;padding:6px;margin:8px 0 40px;box-shadow:0 1px 0 rgba(0,0,0,.03),0 18px 40px -28px rgba(0,0,0,.25)}
.row{display:grid;grid-template-columns:28px 52px 1fr auto;gap:14px;align-items:center;padding:10px 14px;border-radius:16px;transition:background .15s}
.row:hover{background:var(--soft)}.row .n{color:var(--mute);font-size:15px;text-align:right;font-variant-numeric:tabular-nums}
.row .c{width:52px;height:52px;border-radius:10px;overflow:hidden;background:var(--soft)}.row .c img{width:100%;height:100%;object-fit:cover;display:block}
.row b{display:block;font-weight:600;font-size:16px;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row span.a{display:block;color:var(--mute);font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .d{color:var(--mute);font-size:14px;font-variant-numeric:tabular-nums}
h2{font-size:28px;font-weight:700;letter-spacing:-.03em;margin:8px 0 14px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:22px;margin:8px 0 48px}
.card{display:block}.card .art{width:100%;height:auto;aspect-ratio:1;border-radius:50%;box-shadow:0 18px 40px -26px rgba(0,0,0,.45)}
.card b{display:block;text-align:center;margin-top:12px;font-weight:600;font-size:15.5px;letter-spacing:-.01em}.card span{display:block;text-align:center;color:var(--mute);font-size:13.5px}
.pills{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 30px}.pills a{height:36px;padding:0 16px;border-radius:999px;display:inline-flex;align-items:center;font-size:14.5px;font-weight:600;background:var(--card);box-shadow:inset 0 0 0 1px var(--line)}
.pills a[aria-current]{background:var(--inv);color:var(--invt);box-shadow:none}
footer{border-top:1px solid var(--line);padding:28px 0 calc(28px + env(safe-area-inset-bottom));font-size:13px;color:var(--mute)}
.foot{display:flex;flex-wrap:wrap;gap:12px 22px;justify-content:space-between}.foot div{display:flex;flex-wrap:wrap;gap:8px 20px}
:root{--bead:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='10' viewBox='0 0 40 10'%3E%3Cpath d='M5 0l5 5-5 5-5-5z' fill='%23D9822B'/%3E%3Ccircle cx='15' cy='5' r='1.9' fill='%2317120E'/%3E%3Cpath d='M25 0l5 5-5 5-5-5z' fill='%230E6B66'/%3E%3Ccircle cx='35' cy='5' r='1.9' fill='%2317120E'/%3E%3C/svg%3E")}html.noir{--bead:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='10' viewBox='0 0 40 10'%3E%3Cpath d='M5 0l5 5-5 5-5-5z' fill='%23E9A04F'/%3E%3Ccircle cx='15' cy='5' r='1.9' fill='%23F1EAE0'/%3E%3Cpath d='M25 0l5 5-5 5-5-5z' fill='%2333A39B'/%3E%3Ccircle cx='35' cy='5' r='1.9' fill='%23F1EAE0'/%3E%3C/svg%3E")}html:not(.noir) body{background:#F5F1EA}h1::after{content:'';display:block;width:80px;height:10px;margin-top:16px;background:var(--bead) left center/40px 10px repeat-x}.btn svg{color:#D9822B}.pills a[aria-current]{box-shadow:inset 0 -3px 0 #D9822B}
@media(max-width:640px){.hero{padding-top:36px;gap:22px}.art{width:150px;height:150px}.row{grid-template-columns:22px 46px 1fr;gap:12px;padding:9px 10px}.row .c{width:46px;height:46px}.row .d{display:none}}
'''
PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>'
KINDS = [('songs', 'music', 'Anyuak songs', 'New and trending Anyuak (Anywaa) songs'),
         ('gospel', 'gospel', 'Anyuak gospel', 'Anyuak (Anywaa) gospel and worship songs'),
         ('comedy', 'comedy', 'Anyuak comedy', 'Anyuak (Anywaa) comedy'),
         ('podcasts', 'podcast', 'Anyuak podcasts', 'Anyuak (Anywaa) podcasts')]

def page(path, title, desc, body, ld, img=None):
    url = SITE + path
    og = f'<meta property="og:image" content="{E(img)}">' if img else f'<meta property="og:image" content="{SITE}/share.png">'
    pills = ''.join(f'<a href="/{p}/"{" aria-current=page" if path == "/" + p + "/" else ""}>{E(t)}</a>' for p, _, t, _ in KINDS) + f'<a href="/artists/"{" aria-current=page" if path == "/artists/" else ""}>Artists</a>'
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests">
<meta name="referrer" content="strict-origin-when-cross-origin">
<script>try{{if(window.top!==window.self)window.top.location.replace(window.self.location.href)}}catch(e){{document.documentElement.style.display="none"}}</script>

<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{E(title)}</title>
<meta name="description" content="{E(desc)}">
<link rel="canonical" href="{url}">
<meta name="theme-color" content="#F5F1EA">
<meta property="og:site_name" content="Anyuak Music"><meta property="og:type" content="website"><meta property="og:title" content="{E(title)}"><meta property="og:description" content="{E(desc)}"><meta property="og:url" content="{url}">{og}
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/svg+xml" href="/icon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>{CSS}</style>
<script>try{{if(localStorage.getItem('am-theme')==='noir')document.documentElement.classList.add('noir')}}catch(e){{}}</script>
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
</head>
<body>
<nav id="nav"><div class="wrap nav-in"><a class="brand" href="/" aria-label="Anyuak Music"><img src="/icon.svg" alt="" width="30" height="30">Anyuak Music</a>
<div class="nav-l"><a href="/songs/">Songs</a><a href="/gospel/">Gospel</a><a href="/artists/">Artists</a><a class="btn sm" href="/">Open the app</a></div></div></nav>
<main class="wrap">{body}<div class="pills">{pills}</div></main>
<footer><div class="wrap foot"><span>© {datetime.date.today().year} Anyuak Music · Made for the Anyuak (Anywaa) people, everywhere</span><div><a href="/">Open the app</a><a href="/about.html">About</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></div></div></footer>
</body>
</html>
'''

def rows(songs, show_artist=True):
    out = []
    for i, s in enumerate(songs, 1):
        a = art(s)
        out.append(f'<a class="row" href="/#s/{urllib.parse.quote(s["id"])}"><span class="n">{i}</span><span class="c">{f"<img src={chr(34)}{E(a)}{chr(34)} alt={chr(34)}{chr(34)} loading=lazy>" if a else ""}</span>'
                   f'<span><b>{E(s["title"])}</b>{f"<span class=a>{E(s[chr(95)+chr(97)])}</span>" if show_artist else ""}</span><span class="d">{dur(s)}</span></a>')
    return '<div class="list">' + ''.join(out) + '</div>'

def rec(s):
    r = {'@type': 'MusicRecording', 'name': s['title'], 'url': f'{SITE}/#s/{urllib.parse.quote(s["id"])}', 'byArtist': {'@type': 'MusicGroup', 'name': s['_a']}}
    if iso(s): r['duration'] = iso(s)
    if art(s): r['image'] = art(s)
    return r

def build(music, artists_reg):
    songs = [s for s in music if live(s)]
    reg = {akey(a.get('name') or a.get('id')): a.get('name') for a in artists_reg if a.get('name')}
    count = {}
    for s in songs:
        a = (s.get('artist') or '').strip()
        if a: count.setdefault(akey(a), {}).setdefault(a, 0); count[akey(a)][a] += 1
    canon = {k: max(v.items(), key=lambda x: (x[1], x[0][:1].isupper()))[0] for k, v in count.items()}
    for s in songs:
        a = (s.get('artist') or '').strip()
        s['_a'] = reg.get(akey(a)) or canon.get(akey(a)) or a or 'Anyuak artist'
        s['_p'] = int(s.get('plays') or 0)
    songs.sort(key=lambda s: (-s['_p'], s['title'].lower()))
    by = {}
    for s in songs:
        if s['_a'] != 'Anyuak artist': by.setdefault(s['_a'], []).append(s)
    for d in ['artist', 'artists'] + [k[0] for k in KINDS]:
        shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)
    urls, slugs = [], {}
    def write(path, text):
        fp = os.path.join(ROOT, path.strip('/'), 'index.html'); os.makedirs(os.path.dirname(fp), exist_ok=True)
        open(fp, 'w', encoding='utf-8').write(text); urls.append(path)
    # artist pages
    for name, ss in sorted(by.items(), key=lambda x: (-sum(s['_p'] for s in x[1]), x[0].lower())):
        sl = slug(name)
        while sl in slugs.values(): sl += '-2'
        slugs[name] = sl
        img = next((art(s) for s in ss if art(s)), '')
        kinds = sorted({cat(s) for s in ss}); kw = 'gospel songs' if kinds == ['gospel'] else 'comedy' if kinds == ['comedy'] else 'podcast' if kinds == ['podcast'] else 'songs'
        names = ', '.join(s['title'] for s in ss[:3])
        desc = f'Listen to {name} on Anyuak Music: {len(ss)} Anyuak {kw}' + (f', including {names}' if names else '') + '. Free to stream.'
        body = (f'<div class="hero"><div class="art round">{f"<img src={chr(34)}{E(img)}{chr(34)} alt={chr(34)}{E(name)}{chr(34)}>" if img else ""}</div><div><small>Anyuak artist</small><h1>{E(name)}</h1>'
                f'<p class="lede">{len(ss)} {"song" if len(ss) == 1 else "songs"} on Anyuak Music. Stream free on your phone or computer.</p>'
                f'<a class="btn" href="/#a/{urllib.parse.quote(name)}">{PLAY}Play on Anyuak Music</a></div></div>' + rows(ss, False))
        ld = {'@context': 'https://schema.org', '@type': 'MusicGroup', 'name': name, 'url': f'{SITE}/artist/{sl}/', 'genre': 'Anyuak music', 'track': [rec(s) for s in ss[:50]]}
        if img: ld['image'] = img
        write(f'/artist/{sl}/', page(f'/artist/{sl}/', f'{name} · Anyuak songs | Anyuak Music', desc, body, ld, img))
    # all artists
    cards = ''.join(f'<a class="card" href="/artist/{slugs[n]}/"><span class="art">{f"<img src={chr(34)}{E(next((art(s) for s in ss if art(s)), ""))}{chr(34)} alt={chr(34)}{chr(34)} loading=lazy>" if any(art(s) for s in ss) else ""}</span><b>{E(n)}</b><span>{len(ss)} {"song" if len(ss) == 1 else "songs"}</span></a>'
                    for n, ss in sorted(by.items(), key=lambda x: (-sum(s['_p'] for s in x[1]), x[0].lower())))
    write('/artists/', page('/artists/', 'Anyuak artists · Anyuak Music', f'Anyuak (Anywaa) artists on Anyuak Music: {", ".join(list(by)[:8])} and more. Listen free.',
                            f'<div class="hero"><div><small>Anyuak Music</small><h1>Anyuak artists</h1><p class="lede">Singers, gospel choirs, comedians and podcasters from the Anyuak community, in Gambella and everywhere Anyuak live.</p><a class="btn" href="/">{PLAY}Open Anyuak Music</a></div></div><div class="grid">{cards}</div>',
                            {'@context': 'https://schema.org', '@type': 'CollectionPage', 'name': 'Anyuak artists', 'url': f'{SITE}/artists/'}))
    # kinds
    for p, c, t, lede in KINDS:
        ss = [s for s in songs if cat(s) == c]
        if not ss: continue
        desc = f'{lede} on Anyuak Music: ' + ', '.join(f'{s["title"]} by {s["_a"]}' for s in ss[:3]) + '. Free to stream.'
        body = f'<div class="hero"><div><small>Anyuak Music</small><h1>{E(t)}</h1><p class="lede">{E(lede)}, from artists in Gambella and Anyuak communities around the world. Free on Anyuak Music.</p><a class="btn" href="/">{PLAY}Listen now</a></div></div>' + rows(ss[:100])
        write(f'/{p}/', page(f'/{p}/', f'{t} · Listen free | Anyuak Music', desc, body,
                             {'@context': 'https://schema.org', '@type': 'MusicPlaylist', 'name': t, 'url': f'{SITE}/{p}/', 'numTracks': len(ss), 'track': [rec(s) for s in ss[:50]]}))
    # sitemap
    today = datetime.date.today().isoformat()
    base = [('/', 'daily', '1.0'), ('/about.html', 'monthly', '0.8')] + [(u, 'daily', '0.8' if u in ('/songs/', '/gospel/', '/artists/') else '0.7') for u in urls if not u.startswith('/artist/')] + [(u, 'weekly', '0.6') for u in urls if u.startswith('/artist/')] + [('/privacy.html', 'yearly', '0.3'), ('/terms.html', 'yearly', '0.3')]
    sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{SITE}{u}</loc><lastmod>{today}</lastmod><changefreq>{f}</changefreq><priority>{pr}</priority></url>\n' for u, f, pr in base) + '</urlset>\n'
    open(os.path.join(ROOT, 'sitemap.xml'), 'w').write(sm)
    return len(songs), len(by), len(urls)

if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--sample':
        d = json.load(open(sys.argv[2])); res = build(d['music'], d.get('artists', []))
    else:
        res = build(fetch('music'), fetch('artists'))
    print('songs %d, artists %d, pages %d' % res)
