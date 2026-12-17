#!/bin/bash
# Run in Google Cloud Shell: puts the latest site on Firebase Hosting (anyuak-music.web.app).
set -e
rm -rf ~/am && git clone -q --depth 1 https://github.com/jusedi612/anyuakmusic-site ~/am
cd ~/am && firebase deploy --only hosting --project anyuak-music --non-interactive
