Rulebook illustrations
======================

`rulebook/index.html` is the illustrated rulebook. Its board pictures (`rulebook/img/*.webp`) are real game
positions: each scene in `scenes*.js` sets up units and terrain, plays any actions through `SeizeEngine.apply`,
and the game's own board draws the result. `scene-lib.js` adds the gold/red annotation layer (board inches,
48 x 36) and works out the crop.

To regenerate:

1. Serve the site on 8174 (`.claude/launch.json` "protosite", or `python tools/serve.py 8174`).
2. Start a headless Edge with remote debugging:
   `msedge --headless=new --remote-debugging-port=9333 --user-data-dir=<temp dir> --window-size=1700,1300 about:blank`
3. In this folder:
   `node cdp.mjs goto http://127.0.0.1:8174/index.html 5000`
   `node cdp.mjs eval scene-lib.js`
   `./capture.sh fronts-flanks battlefield draft-pool draft-pick march loose charge-front charge-flank withdraw withdraw-after shoot shaken shaken-2 slowing forest-shoot hills`
   PNGs land in `out/`; convert to WebP (max 1600 px wide) into `rulebook/img/`.

The unit card picture is the card maker's blue canvas for Light Infantry (`card-maker/index.html`).
`cdp.mjs` needs Node 22+ (built-in WebSocket). Screenshots must not use captureBeyondViewport: it resizes the
page and the board refits.
