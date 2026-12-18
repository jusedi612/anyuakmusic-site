#!/usr/bin/env python3
"""One-time: make the owner an admin and move the first songs, playlist and plays to their new account.
Run in Google Cloud Shell:  python3 migrate.py <new uid>"""
import json, subprocess, sys, urllib.request, urllib.parse
OLD = 'u_0ecjF_RATE420AeuwPa0bg'
NEW = sys.argv[1]
TOKEN = subprocess.check_output(['gcloud', 'auth', 'print-access-token']).decode().strip()
BASE = 'https://firestore.googleapis.com/v1/projects/anyuak-music/databases/(default)/documents/'

def val(v):
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, str): return {'stringValue': v.replace(OLD, NEW)}
    if v is None: return {'nullValue': None}
    if isinstance(v, list): return {'arrayValue': {'values': [val(x) for x in v]}}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: val(x) for k, x in v.items()}}}
    raise TypeError(type(v))

def put(path, data):
    req = urllib.request.Request(BASE + urllib.parse.quote(path, safe='/'), method='PATCH',
        data=json.dumps({'fields': {k: val(x) for k, x in data.items()}}).encode(),
        headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
    urllib.request.urlopen(req).read()
    print('saved', path)

put('admins/' + NEW, {'by': NEW, 'role': 'owner'})
src = json.load(urllib.request.urlopen('https://raw.githubusercontent.com/jusedi612/anyuakmusic-site/main/tools/first-data.json'))
for col, docs in src.items():
    for d in docs:
        data = d['data']
        if col == 'pls' and 'private' not in data: data['private'] = False
        put(col + '/' + d['id'].replace(OLD, NEW), data)
print('done')
