#!/bin/bash
# Lets the Anyuak Music player stream songs from Firebase Storage (CORS for GET/HEAD).
set -e
gcloud config set project anyuak-music >/dev/null 2>&1
cat > /tmp/am-cors.json <<'J'
[{"origin":["*"],"method":["GET","HEAD"],"responseHeader":["Content-Type","Content-Length","Content-Range","Accept-Ranges","Range","Cache-Control"],"maxAgeSeconds":3600}]
J
gcloud storage buckets update gs://anyuak-music.firebasestorage.app --cors-file=/tmp/am-cors.json
gcloud storage buckets describe gs://anyuak-music.firebasestorage.app --format="json(cors_config)"
echo "ANYUAK CORS DONE"
