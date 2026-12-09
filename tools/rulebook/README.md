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
   `node cdp.mjs goto http://127.0.0.1:8174/game.html 5000`
   `node cdp.mjs eval scene-lib.js`
   `./capture.sh fronts-flanks battlefield draft-pool draft-pick march loose charge-lines hinge-1 hinge-2 slide-1 slide-2 charge-front charge-flank withdraw withdraw-after shoot flank-cancel slowing forest-shoot hills`
   PNGs land in `out/`; convert to WebP (max 1600 px wide) into `rulebook/img/`.

V5.3 (experimental): `rulebook/index-v5.3.html` is a copy of the rulebook with the V5.3 Charge and Withdraw. Its three
new pictures come from `scenes6.js` (scenes take `rules: 'v53'`; `scene-lib.js` passes `spec.rules`, default 'v5'):
`./capture.sh v53-charge-angle v53-withdraw v53-withdraw-after`, saved as `rulebook/img/v53-*.webp`.
Its PDF is `rulebook/Seize-the-Day-Rulebook-V5.3.pdf`: `node tools/rulebook/print-pdf.mjs http://127.0.0.1:8174/rulebook/index-v5.3.html <out.pdf>`, then the JPEG step below. The rest of its pictures are shared with V5.2, so a change to those sections needs making in both files.

The unit card picture is the card maker's blue canvas for Light Infantry (`card-maker/index.html`).
`cdp.mjs` needs Node 22+ (built-in WebSocket). Screenshots must not use captureBeyondViewport: it resizes the
page and the board refits.

PDF: with the site on 8174 and Edge on 9333, `node tools/rulebook/print-pdf.mjs` prints
`rulebook/index.html` (A4, print styles at the end of its `<style>`) to `rulebook/Seize-the-Day-Rulebook.pdf`.
Chrome embeds the pictures losslessly (about 23 MB). Shrink it with `python tools/rulebook/shrink-pdf.py <raw.pdf> <out.pdf>`:
each picture is scaled to at most 300 dpi at its printed size and saved as JPEG quality 88 with full colour detail
(4:4:4, so red and gold labels stay sharp); the unit cards keep their transparent corners. The V5.3 PDF comes to 3.1 MB.

Unit cards section: `rulebook/img/cards/*.webp` are the card maker's blue canvases (`#blue` in
`card-maker/index.html`), one per roster button, scaled to 640 px and saved as WebP. In print the cards use
`--h: 136px` (the largest that keeps the PDF on 11 pages); re-check the page count after adding units.

Strike section: `flank-cancel` (in `scenes7.js`) replaced the `shaken` / `shaken-2` pair. It has no text, only the arrow and
the green flank. Units meet corner-to-edge at odd angles (`touchAt` places each by its touching corner), and its `annot`
removes `reverse-label` so every card name reads towards its unit's front. `window.__flankCancel.shaken` should be false
(and true with the Spears removed).

V5.3 Multi-Edge (experimental, 2026-12-09): `rulebook/index-v5.3m.html` is a copy of the V5.3 rulebook with the Multi-Edge
rules (`v53m`): Edges replaces Fronts and flanks, the Charge loses the front-to-centre line (and its `charge-lines`
picture), the Withdraw example loses its line sentence, and Strike has the new Shaken rule with a corner example. Its new
pictures come from `scenes8.js`: `./capture.sh v53m-front v53m-edges v53m-flank-cancel v53m-withdraw-after`, saved as
`rulebook/img/v53m-*.webp` (PIL, WebP quality 88, max 1600 px). Each scene's annot records the engine's verdict:
`window.__edges` should be [true, false, true] and `window.__cancelM` { shaken: false, withoutSpears: true, spearsFront: true }.
The preview servers in the desktop app weren't reachable from the shell, so the capture used `python tools/serve.py 8179`.
No PDF yet.
Strike's rescue picture is `v53m-recast` (2026-12-09, replacing `v53m-flank-cancel` in this copy): Light Cavalry on the
Infantry's front-left corner, so the rescue only works by re-picking that corner's edge. Its layout came from an engine
search for no overlaps (cards at least 1.5" apart); `window.__recast` should be { shaken: false, withoutSpears: true,
holders: 'D:0 B:3 X:03', spearsFront: true }.
The "Two edges at once" example (`v53m-edges`, three Infantry) was removed from the page the same day as redundant with
the recast example; its scene and `rulebook/img/v53m-edges.webp` are kept but unused.

V5.3 No-Pivot Charge (experimental, 2026-12-09): `rulebook/index-v5.3n.html` is a copy of the V5.3 rulebook with a new Charge
section (`v53n`), no Withdraw (its section, menu link and Activating bullet are removed) and the contact exception reworded. Its pictures come from `scenes9.js`:
`./capture.sh v53n-charge v53n-line-up v53n-two`, saved as `rulebook/img/v53n-*.webp` (PIL, WebP
quality 88). Checks after each capture: `window.__npCharge` a hits edge 1 (side), b edge 0 (front), c has no charge;
`__npLine` { charged: true, round: 2, d: 8 }; `__npTwo.strike` ['e', 'f'].
The "Unit cards" menu link is left out (V5.3 has no such section). No PDF yet.
