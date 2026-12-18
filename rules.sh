#!/bin/bash
# Publishes Anyuak Music's Firestore security rules (the file next to this script) to Firebase.
set -e
P=anyuak-music
curl -sfL "https://raw.githubusercontent.com/jusedi612/anyuakmusic-site/main/firestore.rules?$(date +%s)" -o /tmp/am.rules
T=$(gcloud auth print-access-token)
H=(-H "Authorization: Bearer $T" -H "Content-Type: application/json" -H "x-goog-user-project: $P")
python3 -c "import json;print(json.dumps({'source':{'files':[{'name':'firestore.rules','content':open('/tmp/am.rules').read()}]}}))" > /tmp/am-body.json
curl -s -X POST "${H[@]}" "https://firebaserules.googleapis.com/v1/projects/$P/rulesets" -d @/tmp/am-body.json > /tmp/am-rs.json
RS=$(python3 -c "import json;d=json.load(open('/tmp/am-rs.json'));print(d.get('name',''))")
if [ -z "$RS" ]; then echo "RULES ERROR:"; cat /tmp/am-rs.json; exit 1; fi
curl -s -X PATCH "${H[@]}" "https://firebaserules.googleapis.com/v1/projects/$P/releases/cloud.firestore" \
  -d "{\"release\":{\"name\":\"projects/$P/releases/cloud.firestore\",\"rulesetName\":\"$RS\"}}" | head -c 300; echo
echo "ANYUAK RULES DONE"
