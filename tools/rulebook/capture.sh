#!/bin/sh
# usage: capture.sh name [name...]   (scene-lib.js and scenes.js must be loaded)
cd "$(dirname "$0")"
node cdp.mjs eval scenes.js >/dev/null || exit 1; for f in scenes[2-9].js; do [ -f "$f" ] && node cdp.mjs eval "$f" >/dev/null; done
for n in "$@"; do
  node cdp.mjs eval -e "Scene.load(SCENES['$n']).then(r => JSON.stringify({phase:r.phase, log:r.log.slice(-3), units:r.units, errors:r.errors}))" || continue
  node cdp.mjs shot "out/$n.png" @crop
done
