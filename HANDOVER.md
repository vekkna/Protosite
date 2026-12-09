Handover notes
==============

Read this first if you are picking the project up. `GUIDED-PLAY.md` has the
architecture and the rules interpretations; this file has the current state,
how to measure things, what has been tried, and what to do next.

Last updated: 2026-12-09 (V5.3 No-Pivot Charge variant `v53n`; V5.3 Placed Charge variant `v53h`; 2026-12-08: V5.3 Straight Charge variant `v53s`; before that, 2026-12-07: hard AI strength and speed: stopAfter, probeSpread, drill0Face, parallel play-outs in workers; see the run log. V5.3 is the home-page game). Branch `codex/rules-guided-play`. The rules-engine /
AI / guided-play work is committed; the card-maker and PDF work is not.

What exists
-----------

- A rules-enforced browser game (open `game.html` through a static server; `index.html` is now a small landing page
  linking the pitch sheet `pitch/index.html`, the rulebook `rulebook/index.html` and the game, for GitHub Pages:
  `Start Seize the Day.bat` runs `tools/serve.py 8173 --open`, and `.claude/launch.json`
  runs it on 8174). `tools/serve.py` sends `Cache-Control: no-cache`: with plain
  `python -m http.server` a browser kept a stale `unit-artwork.js` next to a new
  `app.js` and AI games hung on "Preparing battlefield" (2026-11-20).
- `engine.js`: headless rules engine. Source of truth for all game state.
- `guided-play.js`: the game client (board gestures to engine actions, panel,
  overlays, AI turn runner). Exposes `GuidedPlay`.
- `ai.js`: the AI opponent (`SeizeAI`). `ai-worker.js` runs it in a Web Worker.
- `game-record.js` + `tools/replay.js` (2026-12-07): every local game in the browser is recorded (start state,
  seed, every engine action, AI reasons and top options, the player's notes) in localStorage. The toolbar's
  Notes button (page icon) lets the designer name the game, comment on any turn and download the log as JSON.
  Played through `tools/serve.py`, each game is also saved after every move to `logs/<name>.json` in the project,
  so the designer can just say a game's name (`node tools/replay.js --list` shows them).
  `node tools/replay.js <name or log.json> --to=2:1` rebuilds the game, checks it matches, stops at round 2's middle
  window and asks the current hard AI what it would do there. To examine an AI mistake from a real game, ask
  the designer for the log instead of rebuilding the position from a screenshot. Details in GUIDED-PLAY.md.
- `app.js`: older tabletop renderer, lobby, save/resume, PeerJS networking.
  Large and DOM-centred; the client talks to it through a few hooks.
- Rules source: the Google Doc linked in `rules url.txt`. `game-rules.html` is a
  copy made on 2026-11-16. The doc changes; re-check it before trusting the
  engine.
  `rules url.txt` now holds only the current (V5) doc. Latest text copy:
  `docs/rules-doc-2026-11-27.txt`, now implemented in V5.1: Withdraw lines up
  flush and centred on the contact; deployment may not touch another unit; a
  charge that can only touch the target's corner (after trying to slide) is not
  allowed; 16 units is the default game. Designer ruling the same day, not yet
  in the doc: a Withdraw may face the enemy (march back, half Pace) or face away
  (march forwards, full Pace, rear exposed). Details in GUIDED-PLAY.md.
  `RULES_CSV_URL` in `app.js` is an old keyword-tooltip sheet, not the rules
  doc; it returns HTTP 400.
- Unit stats source: the Google Sheet linked in `stats sheet url.txt` (tab
  gid 0; new sheet from 2026-11-27, 20 units) is authoritative. The browser game
  (`SHEET_URL` in `app.js`), the card maker (`SOURCE` in `card-maker/server.py`)
  and the Battle Outcomes calculator (`Battle Outcomes Site/sheet-import.js`)
  read it live. Footprint column: L = landscape card (88x63 mm), P = portrait
  (63x88); the old codes SW/SN are still accepted as aliases for older saves and
  card-maker edits. A `*` on Speed means the unit ignores slowing terrain
  (engine `paceStar`, already implemented).
  Unit artwork: `unit-artwork.js` maps each unit to a file in `images/`. The
  seven units added with the new sheet (Pike Phalanx, Longbowmen, Handgunners,
  Chariots, Bombard, Volley Gun, War Wagon) use hand-drawn white silhouettes
  `images/unit-*.svg` (placeholders until real art; an `Icon` cell in the sheet
  overrides them). Regenerate with `python card-maker/make-unit-icons.py images`;
  its `FIT` scales keep each drawing inside the tapering card shield (checked by
  rendering both formats and colours: no art pixels on the cream background).
  Older sheet images that spilled (Infantry, Spears, Crossbows, Halberds,
  Light Cavalry, Fanatics) get a default card scale from `cardScales` in
  `unit-artwork.js`, keyed by image file (the image files are untouched, so a
  re-import keeps the fit). A scale saved in a unit's card-maker edits still
  wins. Handgunners art is a matchlock arquebus. `card-maker/server.py` sends `Cache-Control: no-cache` so the
  browser never runs a stale `studio.js` against a changed sheet.
  Under a static server (VS Code Live Server, any host) there is no
  `/api/units`, so `studio.js` reads the sheet CSV directly in the browser, then
  `unit-cards-source.csv`. PDF export still needs `server.py`; ZIP export works
  anywhere.
  `unit-cards-source.csv` is a snapshot used by the headless tools and tests
  and as the offline fallback for the card maker and the game. Refresh it with
  `node tools/sync-stats.js` after the sheet changes. If the sheet can't be
  reached, the game uses its browser cache, then this snapshot, then
  `FALLBACK_DEFAULT_UNITS` in `app.js`. `tests/roles-stats.test.js` fails
  when that built-in list drifts from the snapshot, so copy the new values
  into it after a sync. Every new game or board reset reloads the sheet.
  Designer decision (2026-11-18): a resumed or rejoined game keeps the stats
  it started with (they are stored in the save), so a battle never changes
  mid-game and both online players share the same numbers.
- Illustrated rulebook (2026-11-29): `rulebook/index.html` + `rulebook/img/*.webp`, the V5.2 Google Doc text
  word for word with a picture or worked example at each of its "TODO example" spots. Board pictures are real
  positions staged and resolved by the engine and drawn by the game's board; `tools/rulebook/README.md` says how
  to regenerate them (headless Edge over DevTools, no Playwright needed). Published as a private claude.ai
  artifact. Doc mismatches found while writing it, not yet raised in the doc: the draft says "all 12 units" with
  a 16-card pool; the doc's win rule (half the enemy's starting units routed) differs from `routsToLose`
  (3 left or half); the sheet says Speed/Drill where the rules say Pace/Mobility.

Modes: shared screen (two humans), online (PeerJS room code), and Play the AI
(landing page; human is Player 1 at the bottom, AI is Player 2).

How to check things
-------------------

    node --test tests/*.test.js          all unit tests (142; ~1.5 min, mostly the whole
                                         hard-v-hard smoke games; add
                                         --test-name-pattern=... for quick runs)
    node tools/bench.js current          hard-level speed on 60 fixed positions, and
                                         how many choices match v5 (--ref=vN)
    node tools/positions.js hard v1      positional suite, one or more players
    node tools/selfplay.js 40 hard v1    whole-game match, sides swapped per seed
    node tools/selfplay.js 40 hard v1 --offset=100    same, on fresh seeds
    node tools/selfplay.js 2 hard hard --verbose      print every AI decision

Player specs for the tools: `easy`, `normal`, `hard` (current `ai.js`),
`random`, `brawler` (always attacks or walks forward), `passive` (never acts),
and any frozen AI in `tools/baselines/ai-<name>.js` (see "Freezing AI
versions" below). Weight
overrides: `hard:approach=0.03,reply=0.8`.

Freezing AI versions
--------------------

Every AI version that is kept gets frozen as a numbered file, so that any later
change can be measured against it:

    tools/baselines/ai-v1.js   first AI
    tools/baselines/ai-v2.js   + engine-checked enemy replies (replyThreat)
    tools/baselines/ai-v3.js   + terrain-aware draft; the AI before round planning
    tools/baselines/ai-v4.js   + comboChallenger (combined attacks on one target)
    tools/baselines/ai-v5.js   + round play-out at hard level (playOut / roundValue)
    tools/baselines/ai-v6.js   v5 + the exact speed-ups; the AI before the Reform rules variant
    tools/baselines/ai-v7.js   v6 + Reform / Reform Variant / V3 support; the AI before V3 tuning
    tools/baselines/ai-v8.js   the V3-tuned AI as committed (ad3886b); the AI before V4 support
    tools/baselines/ai-v9.js   v8 + reading V4 correctly (c66fefb/c953539); the AI before V4 tuning
    tools/baselines/ai-v10.js  v9 + closeCharge + midCharge (V4 tuning, 2026-11-21)
    tools/baselines/ai-v11.js  v10 + V4 extra-pivot turns in plansFor (2026-11-25); the AI before pivotMove/fixedShots
    tools/baselines/ai-v12.js  v11 + pivotMove + fixedShots (2026-11-25 work, frozen 2026-11-26); the AI before V5 support
    tools/baselines/ai-v14.js  the AI as of 2026-11-30 (V5.2 tuning, draftMix, bidSmart...); the AI before V5.3 Camps support
    tools/baselines/ai-v15.js  the AI as of 2026-12-04 (V5.3 Camps, V5.5 bidCardCost); the AI before V5.5 hand values (bidHands)
    tools/baselines/ai-v16.js  v15 + V5.5 bid-card hand values (bidHands, bidLaterMin 0.5), 2026-12-04
    tools/baselines/ai-v17.js  the AI as of 2026-12-05 (V5.3 trapping rule etc.); the AI before passBest / lastTurnMargin
    tools/baselines/ai-v18.js  v17 + passBest + lastTurnMargin 0 (2026-12-06); the AI before pathPull / flankSetup / stronger pull
    tools/baselines/ai-v19.js  v18 + hard: stopAfter, probeSpread, drill0Face, nextPlay .5, probe 16, thinkMs 4500, parallel play-outs and lookahead (2026-12-07; 73-26 v v18 at 20 s)
    tools/baselines/ai-v20.js  v19 + V5.3 Multi-Edge awareness (another session, 2026-12-08), hard thinkMs 3000 (2026-12-09; baseline for Multi-Edge tests)

Rules:

1. Before changing the AI's behaviour, check that the newest `ai-vN.js`
   matches the current `ai.js` (apart from the require path). If it does
   not, freeze the current one first.
2. Make the change in `ai.js`, behind a `DEFAULTS` weight where possible
   (`combos`, `playout`, `planner`), so `0` gives the previous behaviour.
3. Measure the new `ai.js` against the newest frozen version with both tools:
   `node tools/positions.js hard vN` and at least 100 games of
   `node tools/selfplay.js 100 hard vN --offset=<fresh seeds>`. Use an offset
   not already in the run log, so that no seeds are reused.
4. If the change is kept, freeze it as the next number and add a line to the
   list above and to the run log. If it is not kept, switch it off by
   default and say so in the run log.

To freeze (N = next number):

    sed "s#require('./engine')#require('../../engine')#" ai.js > tools/baselines/ai-vN.js
    node -e "require('./tools/baselines/ai-vN.js')"

Never edit a frozen file. Any frozen version can be played by name in both
tools (`v3`, `v4:combos=0`, ...). Whole-game results are noisy: 40 games
gives about +/-16 points on the win rate, 100 games about +/-10, so use the
positional suite for quick feedback and at least 100 games for a claim of
strength.

Consulting Astra
----------------

"Astra" is the designer's name for a second AI reviewer: OpenAI's Codex CLI,
running the model and medium reasoning effort set in
`%USERPROFILE%\.codex\config.toml`, with this project folder trusted. It is
used as a second opinion on designs, diffs and puzzling results, not to write
code. Its earlier reviews are in `docs-astra-review-round-planning.md` and
summarised in this file. Consult it before a large design step, and when a
measured result is surprising.

How to run it (Git Bash; the exe is not on PATH):

    CODEX="/c/Users/vekkna/AppData/Local/OpenAI/Codex/bin/5449c1f0f26f1f98/codex.exe"
    "$CODEX" exec -C . -s read-only "$(cat prompt.txt)" < /dev/null > astra-out.txt 2>&1

- `-s read-only` keeps it from editing files; also say "read-only, do not
  edit files" in the prompt.
- **`< /dev/null` is required.** Without it `codex exec` prints "Reading
  additional input from stdin..." and waits forever for input when run from
  a script or a background job. (In PowerShell use `$null | & $codex exec ...`.)
- The output file contains its whole working log; its answer is the last
  block after a line reading `codex`:
  `awk '/^codex$/{buf=""} {buf=buf"\n"$0} END{print buf}' astra-out.txt`
- It reads the repository itself, so the prompt needs only: what changed and
  where (function names), the measured results, and a few numbered questions
  with a word limit. It takes a few minutes; run it in the background.
- The folder name in the exe path is a version hash and changes when Codex
  updates; find the current one with
  `ls /c/Users/vekkna/AppData/Local/OpenAI/Codex/bin/*/codex.exe`.

How the AI works
----------------

`SeizeAI.choose(state, player, options)` returns a list of engine actions.

1. It only looks at `SeizeEngine.observe(state, player)`: dice seed zeroed,
   opponent's unrevealed bid removed, terrain below the top tile hidden. Dice
   results can be fixed (`forcedStrain`, `forcedDie`) only in such states.
2. Command phase, `chooseCommand`:
   - `plansFor(unit)` builds whole activations: hold, rally, strike, and for
     each candidate facing (current, at each nearby enemy's centre, sides and
     rear, directly away, +/-45/90) the pivot, then shoot, or move by several
     fractions of the limit, or charge and strike, optionally ending with a turn
     to face the nearest enemy. Every step is applied through the engine, so
     only legal plans survive.
   - `scorePlan` averages `evaluate` over the dice outcomes of the plan's
     attack (exact distribution from the engine) and keeps a "typical" outcome
     state.
   - The top 5 get a one-activation lookahead (`lookahead` weight).
   - The top `probe` (8) and the pass option are re-scored: the evaluation's
     rough threat term is replaced by `replyThreat`, which generates the
     enemy's real attack plans with the engine from the resulting position.
   - It passes if its best option doesn't beat passing by `passMargin` (on its last turn of the round, by
     `lastTurnMargin`, 0); normal and easy then sample only among options that beat passing (`passBest`).
   - `comboChallenger` (`combos: 1`): if two or more commands remain, the
     best attack by each unit on each target that another unit can also
     attack (frontal and flank contact kept apart) challenges the choice.
     Challenger and current choice are valued the same way: the average over
     every dice result of the first attack (`outcomesOf(plan, 1e-4)`) of the
     best attack still to come this turn or stopping (memoised by exact state
     key, never crossing into another turn), plus the usual `replyThreat`
     correction after the first activation. It wins only by `passMargin`.
     This is what lets a weak flanker charge first so that the heavy hitter's
     strike also gets the outflank dice.
   - Hard level only, `playOut` / `roundValue` (`playout: 1`): the probe step
     instead plays the rest of the round out for each leading option and for
     passing. Each exact dice result of the option is followed by both sides
     greedily taking their best single activation with typical dice, each
     later attack credited with its true average (`playoutAdj`). The end of
     the round is valued with `evaluate` plus next-round `replyThreat`, and
     options that roll dice now get `resolveFirst`. The lookahead bonus is
     not added (the play-out contains the follow-ups), and `comboChallenger`
     uses the same valuation. This is what lets the Master Tactician keep a
     command for its second turn.
3. `evaluate` (in `assess`): strain and routs for both sides (curved so late
   strain counts more, plus progress to the rout threshold), a rough geometric
   estimate of attacks each side could still make (`pairThreat`,
   `threatTotal`), and a small pull towards the enemy that grows with the round
   number so that games do not stall.
4. Bidding, `chooseBid`: a payoff matrix over all bid pairs from a rough
   estimate of each side's best attacks, solved for a mixed strategy by
   fictitious play. Not based on playing rounds out.
5. Draft, `chooseDraft`:
   - Pick: stat-derived `unitAppeal` plus `terrainWorth` of the best legal spot
     for the top tile on that unit (drafting a unit decides where the tile
     goes), plus a little noise.
   - `terrainWorth(state, me, type, point)`: hills are good near my zone and
     bad near theirs; impassable and slowing ground is good in the enemy's
     half; cover favours whichever side is being out-shot; a blocked wing
     favours the side with fewer fast units. Army make-up is read from the
     units drafted so far.
   - Place: the legal spot with the highest `terrainWorth`, nudged towards
     lanes in front of deployed enemy units for obstacles.
   - Deploy, `deployScore`: fast units to the wings; what terrain lies in the
     lane ahead (hills good, impassable or slowing bad for movers, cover bad
     for shooters); expected strain exchanged with enemy units already
     deployed opposite; staying near friends, but not so close to a friend
     or the side edge that it can't pivot (`deployRoom`, added 2026-11-19;
     `deployRoom=0` packs units flush as before). Over 20 seeds the share of
     units deployed unable to pivot 45° both ways fell from 130/240 to 6/240.
   - Auto-draft (engine `automaticDeployment`, not the AI) also picks the
     nearest spot that leaves pivot room (`deploymentCramp`): 221/240 stuck
     before, 0/240 after. Covered by a test in tests/engine.test.js.
   - `draftSmart: 0` restores the first version (`chooseDraftSimple`) for
     comparison.

Nothing names a unit or hard-codes a stat. Weights are in `DEFAULTS`.

What has been measured
----------------------

- v1 (first AI, frozen in `tools/baselines/ai-v1.js`): 6-0 v random, 12-0 v
  brawler, 8-0 v passive in about 6.5 rounds. Switching off all its threat
  terms made no measurable difference (14-13 over 30 games), i.e. its
  positional judgement was not doing anything.
- A tactical test found v1 valued a threatened attack above making it
  (potential attacks were counted for this round and next). Fixed by taking the
  larger of the two and weighting it below 1.
- Current AI (v1 plus `replyThreat`): positional suite 8/8 against v1's 6/8
  (v1 leaves a flank open and walks a lone unit into two enemies). Whole games
  against v1 over two runs on different seeds: 74-42 with 4 unfinished in 120
  games, 64% of decided games (+/-9), so the improvement is real.
- Terrain-aware draft (pick, placement, deployment) v the original draft
  with the same battle AI: 47-47 with 6 unfinished over 100 games (50% +/-10).
  No measurable gain in strength. It does behave as intended in set positions
  (four tests in `tests/ai.test.js`: hill on its own side, swamp in the enemy's
  way, no deploying movers behind impassable ground), so the likely reading is
  that the hand-set terrain values are too small or wrong to matter, or that
  the battle AI does not yet exploit terrain. Kept on because it looks more
  sensible to a human opponent; treat its values as unproven.
- Aggression weights (`approach` 0.012 to 0.06, `chanceNow`, `nextRound`) made
  no difference to how fast it beats the passive bot; about 6-7 rounds looks
  close to the floor given unit speeds.
- Combination challenger (2026-11-17), v v3: 52-44 with 4 unfinished over
  100 games (54% +/-10), 157 v 124 ms per decision. No measurable gain in
  whole games, but it solves pin-then-flank and order-matters (combinations
  3/6 -> 5/6, positional still 8/8) at little cost, so it is on.
  A first, broader version (exact two-step value for the top 6 plus all
  combination candidates, with move follow-ups, replacing the lookahead) went
  43-53 at 3x the cost and was dropped. Astra's reading: v3 already finds
  ordinary follow-ups, order-dependent combinations are rare, and wider
  search amplifies evaluation error, made worse because the follow-up was
  valued but the threat correction was still taken after the first
  activation only.
- Speed: roughly 0.1-0.15 s per decision in Node (0.2-0.3 s with two
  shooters able to fire on shared targets).

Known weaknesses and gaps
-------------------------

- Bidding is a rough estimate, and the AI does not plan to hold commands back
  for the Master Tactician's second turn except through the pass comparison.
- No planning across a whole round: it chooses one activation at a time with
  one step of lookahead. Combined attacks happen by accident.
- `replyThreat` assumes the enemy's attacks are independent and looks only at
  attacks, not at enemy moves that set up next round.
- Draft terrain values are hand-set priors (see `terrainWorth`), not learned;
  the AI does not consider which tile its pick leaves face up for the
  opponent, and it always deploys at the front edge of its zone.
- The positional suite has 8 positions and the current AI passes all of them,
  so it no longer discriminates. Add harder positions before the next change.
- Difficulty levels are not validated as a ladder (hard v easy not measured).
- Not tested: a real two-machine online game, Player 2's flipped board view,
  touch input. Online play sends whole snapshots and does not validate the
  other side's moves.
- The pivot check samples whole degrees with half a pixel of clearance. This
  cannot let a unit pass through anything, but can refuse a legal turn by under
  a degree.

Suggested next steps
--------------------

1. Play it. A few human games will show which weaknesses matter; add each
   mistake you see as a position in `tools/positions.js`.
2. Round-level planning: beam search over the sequence of activations in a
   turn instead of one at a time. A full implementation plan, with test
   positions and acceptance criteria, is in `PLAN-ROUND-PLANNING.md`.
3. Bidding from rollouts (phase 2 of the same plan).
4. Tune `DEFAULTS` automatically with the self-play tool once the above is in.

Open rules questions for the designer
-------------------------------------

Listed in `GUIDED-PLAY.md`. The two that change play most: whether a unit in a
forest can shoot or be shot, and whether "hard to shoot" comes from Mobility 3+
(stat list) or the Defence asterisk (combat section; this is what is coded).

Unit balance study (2026-11-17)
-------------------------------

720 normal-v-normal games (seeds 5000-5359, sides swapped), per-unit stats from
attack/rout events plus a logistic regression of the winner on unit-count
difference (coefficient SE about 0.1). Strongest: Spears (+0.28, Def 6 is
very hard to strain), Fanatics (+0.25, ~5 strain per strike, most kills),
Archers (+0.24, range 24). Weakest: Mounted Archers (-0.26; they almost never
shoot, because moving and shooting are both the activation's one action).
Drill 0 melee units fight rarely (attacks per unit: Heavy Infantry 0.5,
Halberds 0.9, Heavy Cavalry 1.1, against 2+ for Drill 1+ melee units), since
they cannot pivot and still move, and a pivot mid-move forbids a charge.
Crossbows are not hurt by Drill 0 (180-degree arc, they stand still). Light
Infantry never used its 1*/4 shot. Caveats: normal AI, not hard; the pool
shuffle in `tools/selfplay.js` (`sort(() => rnd() - 0.5)`) is biased, so
Heavy Infantry appeared 832 times and Cavalry 555. Run before the 2026-11-17
sheet update (Light Infantry range 8, Archers 20, Crossbows 20, Mounted
Archers Def 3*), so it describes the old stats. That study also missed the
events of all but the last engine step of each AI decision, so its damage
totals are undercounts (the win regression is unaffected).

Second study (2026-11-18), on the sheet with Fanatics Melee 6 and one copy
each of Halberds, Lancers and Crossbows (23 cards; the sheet's total row says
21 and the rules say 24). 720 normal and 300 v4 games, with a fair pool
shuffle and every engine event captured. The spread is much tighter. Spears
stay strongest (+0.26 normal, +0.53 v4), Mounted Archers weakest (-0.17,
-0.35); Light Cavalry is strong under v4 (+0.22) because it hunts shooters.
Cavalry and Light Cavalry rout first (about twice their share of first
routs, round 5-6). Heavy Infantry still makes only 0.7 attacks a game.
Armies with 3 shooters win about 40%. Tweak test (normal AI): Drill 1 on
Heavy Cavalry overshoots (+0.33), Spears Def 5 overshoots the other way
(-0.17), Mounted Archers range 16 helps (-0.17 to -0.10).
Second tweak (Spears Def 5 Melee 3, Heavy Infantry Drill 1, Heavy Cavalry
Drill 1 Melee 3, Mounted Archers 3/16, Fanatics Melee 7), 720 normal and
300 v4 games: the flattest set so far under the normal AI (every unit
within +/-0.19, Spears 0.00), but under v4 Spears fall to -0.29 and
Fanatics rise to +0.20; Mounted Archers still -0.14/-0.15.

Rules variant: Reform (2026-11-17)
----------------------------------

The designer's new rules doc (`rules url.txt`, doc id 1Nj4...) removes Rally,
replaces Extra Pivot with Reform (the action: face any direction) and allows
pivots only during a Move; a charge is allowed if every pivot came before the
unit started moving. It is a switchable variant: `createGame({ rules: 'reform' })`
(default `'classic'`, unchanged). Code: `reformRules`, `pivotLimit(s,u,act,reform)`
and the `pivot` branch of `commandAction` in `engine.js` (a Reform is a pivot
action with `reform: true`, up to 180 either way, same clearance as a pivot);
`plansFor` (Reform plans for turns beyond 90 x Mobility; continuing a Move a
pivot started) and `pairGeometry` (no turn-and-shoot) in `ai.js`. Tests:
`tests/reform-rules.test.js`.

In the browser: a Rules toggle (Classic / Reform) on the landing page sets the
rules for new games and is remembered in localStorage (`seize-the-day-rules`);
a game keeps the rules it was created with (they are in its state, so saves
and online games carry them). When Reform is available, choose it and drag a
unit's ↻ handle to Reform (corners until 2026-11-21). A direct handle drag pivots within the ordinary limit,
or Reforms beyond it when legal. The drag label indicates when a turn starts
a Move or uses the action to Reform.

Interpretations (confirm with the designer): a pivot with no action yet starts
a Move, so the unit can no longer shoot or strike; a 0-inch Move with pivots is
legal; Reform needs clearance, so not while touching an enemy; pivots after
moving are allowed but forbid a charge.

Rules variant: V3 (2026-11-18, called Skirmishers until 2026-11-19)
--------------------------------------------------------------------

`rules: 'v3'` (`v3Rules` in engine.js; `normalizeRules` maps the old
'skirmishers' to it) is Reform plus the changes below. Charging follows the
Reform Variant: any pivot in the activation, even before moving, rules out a
charge (designer's correction, 2026-11-19). (1) A unit may pivot any number of times in a row;
only its position after the last pivot of the run matters (within the
battlefield, not overlapping a unit or impassable terrain). A pivot may end
overlapping only if a later pivot can still reach a clear facing
(`pivotEndError`); the activation then has `overlap: true`, which blocks moving
and `endActivation` until a pivot ends clear, and lets the unit keep pivoting
while touching an enemy. Reform is one turn, so it must end clear. `pivotScan`
keeps scanning past obstacles and returns `blocked: {left,right}` spans and
`chain` (another pivot follows); `pivotAllowed`, `pivotOverlap`, `nearestPivot`,
`overlapAt` in `engine.js`. Guided play shows the card turning through the
obstacle; on the last pivot it settles on the nearest clear facing, otherwise
it may stop overlapping and End activation is disabled. The AI drops plans
that stop overlapping.
(2) Unlike the Reform Variant, no unit may pass through friendly units
(`friendlyPassage` is Reform Variant only; a Pace asterisk still ignores slowing terrain). Rules page:
`game-rules.html?rules=v3` (Reform Variant text plus `v3-only` /
`not-v3` overrides). Tests at the end of `tests/reform-rules.test.js`.

(3) Line of sight (designer, 2026-11-20): one unobstructed straight line from the
centre of the shooter's front edge to the centre of one of the target's edges that the
shooter can see, not passing through blocking terrain or a unit. The target blocks too, so
only edges facing the shooter count (the firing point lies outside that edge's line; an
edge seen exactly side-on doesn't count). There is no cover modifier
(`COVER_DICE` was removed). `shotCheck` collects the blockers inside the sight fan
(the old all-of-it test; none means a clear shot) and then tests the four lines to
the facing edges' centres. Other blockers are the same as in the other rule sets (units
unless the shooter is elevated, concealing terrain, elevated terrain neither unit is on). The AI's `clearShot` now only says shot or no shot.
Firing arc and range are unchanged (target still wholly in front).

Interpretation: a move segment of a Pace-asterisk unit must still end clear of
friends (no pivoting while overlapping a friend mid-crossing).

Also fixed in both rule sets (found by Astra): turning during a Move into
slowing terrain now counts as entering it (sets the 4-inch cap, or the turn
stops short of the terrain once the unit has moved more than 4").

Measured with `tools/rules-compare.js` / `tools/rules-merge.js`, same seeds
both ways (normal 5001-5200, hard 7001-7024):

                          classic normal  reform normal  classic hard  reform hard
    mean rounds (p10/50/90)  9.8 (6/9/14)  8.1 (6/8/11)  10.8 (6/9/16)  7.8 (5/7/11)
    unfinished by round 30         5/200          0/200          1/24          0/24
    attacks per rout                5.90           4.39          6.20          4.54
    shots per game                   5.8            4.3           5.8           4.5
    Reform share of activations        -           3.3%             -          2.2%

Per unit (normal, ~180 fielded each, win% SE about 4): Heavy Cavalry 40 -> 46%
(Reforms in 19% of its activations), Lancers 42 -> 48%, Mounted Archers 48 -> 40%
(rout rate 52 -> 69%), Spears' strain dealt 4.0 -> 2.3 per unit. Rally was 13%
of classic activations (21% for Mounted Archers). Caveat: the AI's weights were
tuned under classic rules.

Rules variant: V4 (2026-11-21)
------------------------------

`rules: 'v4'`, from the new Google Doc (first line of `rules url.txt`; the V3 doc is the
second line). Rules page: `game-rules-v4.html` (its own file, not overrides in
`game-rules.html`; boxed notes give the app's readings). Landing-page button "V4".
V4 is V3 with these differences. `v3Rules(s)` is true for V4 too. Each difference has
its own helper in engine.js, all exported: `v4Rules`, `reformAction`, `rallyAllowed`,
`hillsSlow`, `explodingSixes`, `ignoresSlowing`, `spent`, `shaken`.

- No Reform, no Rally, no 5-strain attack limit, hills don't slow.
- No bonus dice for 6s: `strainDist(pool, tn, explode)`; `attackPreview` and
  `resolveAttack` pass `explodingSixes(s)`.
- A Pace asterisk does nothing (designer, 2026-11-21). The sheet dropped Light Infantry's
  asterisk the same day.
- Pivots never rule out a charge. Charge facing (rules doc, 2026-11-25, replacing the front-line test): at the very
  start of the Manoeuvre, a line from the charger's front-edge centre to the target's centre; if it crosses the
  target's front edge (corners included) only the front may be contacted. `lineThroughFront`, `chargeFrontOnly`;
  the start pose is `act.startPose`, set by the first pivot or move (BattleUX `facing` sets it for previews).
  Guided play draws that line to each enemy in reach and a gold front edge where only the front is open.
- Pivots may not touch another unit or blocking terrain (rules doc, 2026-11-25; V3 still sweeps through).
  `pivotThrough(s)` is true for V3 only. Read as: impassable terrain and the edge stop a turn too. Something
  already touching may be turned away from but not into (designer, 2026-11-25): in V4 such obstacles are tested for
  overlap (`limitOf` in `pivotScan`) instead of the 0.5 px clearance, so flush units can't turn either way but a
  corner touch blocks one way only.
- Moving in contact (rules doc, 2026-11-25): a unit touching an enemy's front (corners included) can't Manoeuvre
  unless it belongs to the Master Tactician and moves backwards (`frontHeld`). Touching only flanks or rears holds
  nothing. The MT unit may pivot first where it has room (designer); `act.heldBack`, set when the Manoeuvre starts,
  keeps the whole Manoeuvre backwards even if the pivot took it out of contact.
- No firing arc in V4 (designer, 2026-11-25): only the sight line counts, and the shooter's own card blocks it, so
  no line goes backwards. `shotArcError(s, u, v)` is the cheap pre-check (range only in V4). `pivotScan` now has soft
  obstacles (passed through, can't stop on: all of them in V3) and hard ones (stop the turn).
- Range (rules doc, 2026-11-25): measured along the sight line, from the shooter's front-edge centre to the centre
  of a target edge it can see; that edge centre must be within Range (`shotCheck`).
- Strike, and a charge's contact, may be against any touching enemy (designer,
  2026-11-21). `canStrikeAt` keeps the front-only test for `'v3'` only.
- Shaken: a unit can't strike (not even a charge's free strike) while an enemy's front edge
  touches its flank and that enemy isn't touching another unit of the Shaken unit's side (any
  contact; designer, 2026-11-21, replacing "unless that enemy is Shaken itself"). The flank
  test is `touchesFront(enemy, unit) && touchesFlank(unit, enemy)`. `unitOptions` returns
  `shaken`, and the orders panel shows a note. The AI measured as v10 used the old rule.
- "Turn to face" has been removed from the doc (2026-11-25); not modelled. A paragraph saying it counted as a
  charge was briefly in the doc that day.
- A unit that doesn't move forwards or backwards may pivot one additional time (rules doc,
  2026-11-25), so a Drill 0 unit can turn in place, including an MT unit turning to face a
  flanker. `pivotsAllowed` (Mobility + 1 until the unit has moved) and `extraPivotUsed` (no move
  after that extra pivot) in engine.js; the AI's `plansFor` considers turns of 90 x (Mobility + 1).
- In the doc but with no effect: Obscuring terrain (no sample terrain has it) and "higher" units (the doc points to a
  Height section it doesn't have; no dice).

AI: v8 frozen first, then small changes so the AI reads V4 correctly. `pairGeometry` counts
no contact strike by a Shaken unit. Shooter facing estimates use `reformAction`, not
`reformRules`. Attack values use `explodingSixes`. Terrain and deployment treat hills as
slowing only in V3, and Pace asterisks only outside V4. Tests: `tests/v4-rules.test.js`.

V4 tuning (2026-11-21, frozen as v10). Under V4, v9 against itself left 32 of 80 games
unfinished at round 30: armies ended up a fraction of an inch apart and both passed for
ever (V4 has no round limit and no bonus dice). Two causes, both fixed in `ai.js`:

- `closeCharge` (all rule sets): `plansFor` only made forward moves when `forward.max > 0.3`,
  so a charge of under 0.3" was never planned and units left that close never charged.
  It now also plans a charge of any length. The classic positions suite is unchanged
  (7/8, 5/6, the same two known failures as v9).
- `midCharge` (V4 only): pivots no longer cost the charge, so `midMoveCharges` adds plans
  that advance, pivot towards an enemy's centre, flanks or rear, then charge. This is
  what produces flank charges that leave the target Shaken.
- Tried and switched off (no measurable gain once the two above were in): `urgency` (a
  side level or behind on routs discounts its own losses late in a battle) and
  `stuckDraft` (draft penalty for Drill-0 units, which can never turn in V4).

`tools/v4-probe.js` plays V4 games and counts charges, flank charges, mid-Move pivot charges,
strikes, shots and Shaken units per side (it steps through each decision's actions because
the engine keeps only the last action's events).

Rules variant: V5 (2026-11-26), V5.1 (2026-11-27), now V5.2 (2026-11-28)
-------------------------------------------------------------------------

V5.2 (designer, 2026-11-28; `docs/rules-v5.2-2026-11-28.txt`) is V5.1 plus one change: an unengaged unit chooses
Charge, or March, Shoot or both in either order, finishing one before starting the other, with no extra pivot for not
moving. Engine: `canShootNow`, `act.shot`, `act.marchDone` (details in GUIDED-PLAY.md). Shown as V5.2; internal name
still 'v5', so V5.1 is no longer playable. AI weight `marchShoot` (on): plans March then Shoot (after advances, backs
and advance+face), Shoot then March (`pending.after`: back off, turn away and march off, or advance; applied by
`resolvePending`), and `pairGeometry` counts a shooter's threat out to Pace + Range. Tests in `tests/v5-rules.test.js`.


`rules: 'v5'`, shown to players as V5.1. Sources: the V5 Google Doc (first line of `rules url.txt`; text copy
`docs/rules-v5-2026-11-26.txt`) and the V5.1 movement rules the designer pasted in chat (`docs/rules-v5.1-2026-11-27.txt`),
plus rulings in chat: the charger slides to the centre of the edge, flank strikes reroll misses once. Rules page
`game-rules-v5.html`; landing-page button "V5.1". The internal name stayed 'v5' so saves still load. Details in
GUIDED-PLAY.md. In short: V4's shooting, Shaken, dice and terrain (`v4Rules` is true for it; V4-only movement tests
`v4Only`), hills slow units entering them, and new movement (`v5Rules`): March (Mobility pivots at any point, one more
if it doesn't move, no contact with anything), Charge (start line through the target's front: front only; else any edge, since 2026-11-28; hinge flush, slide to the edge's
centre, free strike at the target, may touch no other unit), no Reform, Withdraw (Master Tactician's unit touching one
enemy: face its edge, march back as far as it can, out of contact), engaged units otherwise only Strike, and a strike
on a flank rerolls its misses once. Tests: `tests/v5-rules.test.js`. All unit cards were wide (SW, now called L) on the sheet at that time.

Open questions for the designer (sent with the V5 review, 2026-11-26): see the run log entry of that day.

AI for V5 (2026-11-26; V5.1 adjustments 2026-11-27: Mobility pivots for charges in `pairGeometry`, `midCharge` and the
extra pivot on in V5.1, Withdraw plans = withdraw, optionally then face the nearest enemy): v12 frozen first. New weights, both on: `v5Aim` (plansFor aims charges at points along each
enemy's one chargeable edge, offers a Reform where a pivot would touch something, and plans Withdraws: face the enemy,
then back out of contact by the least, half or the most it can) and `v5Threat` (pairGeometry: a charge allows one pivot whatever the Mobility,
and a charge or strike on a flank rerolls misses). `midCharge` and the extra-pivot turns are V4-only now.
`tools/v4-probe.js` takes `--rules=v5` and also counts Reforms and face-abouts.

Run log
-------

- 2026-12-09 (V5.3 No-Pivot Charge, `v53n`): designer asked for a V5.3 variant where a charger can't pivot at all, even at
  the start, and may meet whatever edge it touches, wherever it started. Any pivot this activation rules the charge out;
  no front-only line. Details and readings in GUIDED-PLAY.md. Checked on the board (flank charge by dragging; a 4-degree
  pivot refuses it; enemy reach lane). Tests: tests/v53n-rules.test.js (9); full suite 358/359 (the failure is the
  existing roles-stats sheet/fallback mismatch). Normal v normal, 20 games, same seeds (offset 52000, bids 1-6, tile
  1.5), V5.3 then v53n: charges 154 / 155 (front 83 / 104, flanks 56 / 35, rear 15 / 16), charges that Shake 74 / 47,
  strikes 355 / 428, shots 465 / 527, rounds 301 / 319, games unfinished at the round cap 2 / 1. The AI isn't tuned for
  it. Later the same day the designer allowed a charge to end touching two enemies (V5.3 refuses it), since the charger
  can't angle to avoid one; the free strike is against either (app's reading). The figures above predate that; it
  hadn't come up in 8 games (0 refusals against 239 available charges).
  ai.js changes are all behind `noPivotCharge`, so no new frozen version.
  Illustrated rulebook the same day: `rulebook/index-v5.3n.html`, a copy of the V5.3 one with Charge
  and the contact exception rewritten, and three new pictures (tools/rulebook/README.md). Its "Unit cards" menu link is
  removed because the section it pointed to isn't there; index-v5.3.html and index-v5.3m.html still have that dead link.
  Later the same day the designer removed Withdraw from this variant and its rulebook: an engaged unit can only Strike.
  Normal v normal, 20 games, same seeds (52000+, bids 1-6, tile 1.5, 16 units), with Withdraw then without: rounds
  276 / 264, charges 156 / 135, strikes 415 / 443, shots 548 / 492, average bid 4.71 / 4.76, withdrawing moves 19 / 0,
  unfinished games 0 / 0. No pair of engaged units was ever mutually Shaken (which would lock both) at a round's end.
  Tests: 10 in v53n-rules.test.js; full suite 360/361 (same roles-stats failure).

- 2026-12-09 (V5.3 Placed Charge, `v53h`): designer asked for a V5.3 variant where chargers end flush with the
  charged edge, even after touching only that edge's corner, to fix the open problem in the v53s entry below (Mobility 0
  facing an enemy flank square-on, front-only by the centre line, runs into the flank). Versions the same day:
  (1) hinge about the contact with the swing checked for room; (2) the designer judged it unfair that a charger close to
  the target could be refused for lack of room to swing where one further back could not: place it flush instead,
  covering as much of the edge as possible; (3) designer's wording: place it with the two points that first touched as
  close together as possible, and only the edge the line crosses is legal; (4, current) as 3 but with V5.3's legal
  edges back (front only if the line crosses the front, else any edge), the designer finding it easier. Current rule:
  "The charge must end its move touching a legal edge, or one of its corners; it may touch other parts of the target as
  well. Then place your unit flush against that edge, with the two points that first touched as close together as
  possible. If there's no room, or only corner-to-corner contact is possible, the charge is not allowed." Then (same
  day) the charger chooses when the contact reaches more than one legal edge (only where any edge is legal): a corner
  gives two, and a flush flank contact overhanging both corners gives flank, front and rear. Probe (4,000 random
  charges): 33% of all charges offer a choice (front+flank 394, flank+rear 913; any-edge, one edge reached 1,509; front
  only 1,184). Engine: `charge.options` [{edge, pose}] (smaller turn first, the default), `move.chargeEdge` picks one;
  legalActions lists each. AI tries each (moves list, v53Aim path; planKey includes the edge). Board: a drag or Up key
  into such a charge outlines each place with its edge's name and the panel asks (Its front / Its rear / ... / Cancel;
  Escape cancels): `pendingCharge`, `askChargeEdge`, `drawChargeChoice`. Checked in the browser on a built position.
  Placement isn't movement (no Pace, slowing or path check). Engine: `placedCharge(s)`, `placeChargeAt` (from
  `chargeAt`), `contactPoints`, `flushAngle`. Button "V5.3 Placed" under game.html?options. Tests:
  tests/v53h-rules.test.js (11); full suite 349/350 (the failure is the existing roles-stats sheet/fallback mismatch).
  Engine probe, 4,000 random charger/target/bystander positions where the run meets the target: v53h allows exactly the
  charges V5.3 allows (26 refused by both: front-only, flank met away from the front's corner; the square-on Mob 0 case
  is rare in random positions). AI not retuned. Normal v normal, 20 games, same seeds: V5.3 52 charges in 194 rounds;
  version 2 (cover the most) 54; version 3 78 in 158; version 4 78 in 160 (front 46, flanks 24, rear 8); with the
  choice 80 in 154 (front 42, flanks 24, rear 14). So the rise comes
  with closest-points placement, not the legal edges. Not looked into. Discussed: the line rule is the same as
  extending the target's diagonals through its corners and seeing which zone the charger's front-centre is in (rays from
  the centre through the corners bound exactly the points whose line to the centre crosses each edge); 45-degree corner
  lines would differ (same zones for every card shape). No rulebook copy yet.

- 2026-12-09 (V5.3 Multi-Edge rulebook): designer playtested `v53m` ("feels fine so far") and asked for an illustrated
  rulebook copy to judge its simplicity: `rulebook/index-v5.3m.html` (see tools/rulebook/README.md). Words outside
  captions: Charge 159 -> 71, Withdraw 99 -> 80, Strike 42 -> 126 (the Shaken sentence 27 -> 40 words plus a 75-word
  corner example), whole book 2,243 -> 2,222. game.html's "Rulebook (V5.3)" link still points at the V5.3 copy.
  Same day, designer's rewording (same rule, the engine is unchanged): "Your unit is shaken while enemy fronts touch two
  or more of its edges. Ignore any enemy that another friendly front is touching. Shaken units can't strike." plus a
  tie-break note "An enemy touching only your corner counts as touching whichever of that corner's edges you prefer."
  Now in index-v5.3m.html (Edges: front edge including both front corners) and the in-game rules text.
  Later the same day, two more v53m-only rule changes (designer): (1) no declared charge target: a charge stops at its
  first enemy contact, may end touching several enemies (roomError enemiesOk), and its free strike may be against any
  enemy it touches (chargeTargetOnly); (2) every slowing feature works like a hill: it slows a unit entering it, not one
  that started its activation in it (hillsOf lists slowing features under v53m; ai.js tempoPair startCap/endCap follow).
  Tests in tests/v53m-rules.test.js. Rulebook cuts with them: the Shaken reroll moved into Strike (a shaken unit is
  always engaged, so it can never be shot), Withdraw's two repeated sentences, the Charge's "does not line up, slide or
  pivot" wording, Slowing's "this means that" sentence; the hill example became "Charging out of cover".
  Full suite: 338/339; the failure (roles-stats: fallback stats vs unit-cards-source.csv) fails without these changes too.
- 2026-12-08 (V5.3 Multi-Edge, `v53m`): designer proposed replacing flanks: a unit is Shaken when the fronts of two or
  more enemies touch it on different edges, ignoring any enemy another of its side touches with its front; Charges are
  ordinary forward Marches ending on contact, any edge (no front-to-centre line). Engine: `multiEdge`, `frontContactEdge`,
  `multiEdgeHolders`, `chargeEdges(from, target, s)`. Corners: an enemy front that meets the unit only at a corner counts on both
  edges that join there (`frontContactEdges`); a shared stretch of an edge counts on that edge only (`nearLength`), so a
  flush flank contact overlapping both corners is still the flank. Shaken unless one edge is touched by every counted
  front (`multiEdgeShaken`; final reading, see below). The first version used the edge facing the attacker most squarely. AI: tempo and pair threat
  credit a reroll only when a friend's front already holds another edge. Button "V5.3 Multi-Edge" on game.html?options.
  Tests: tests/v53m-rules.test.js (7). Engine probes (no self-play, designer asked for reasoning, not play-outs): in ~4,900
  sampled charges 54% end corner-on (two target edges), and V5.3's front-only rule blocks only 0.5% of them. A lone flank
  charge loses its V5.3 bonus (Cavalry v Infantry: 2.22 expected strain and no strike back -> 1.33 and 2.00 back).
  Same sample, edge each charge counts on: most-squarely rule front 25% / flank 49% / rear 26%; option 2 36 / 29 / 35.
  Probe of a unit pinned by a real charge from its front arc, then charged by a second unit from a random direction
  (1,500 each, landscape and portrait pinners): Shaken 99% under option 1, 86% under option 2, 83% under V5.3. So under
  option 1 "different edges" almost never matters; "Shaken if two enemy fronts touch it" would play nearly the same.
  Designer rejected that ("two units charging the same face together would now Shake": a big cost), and then option 1
  for the same reason: two chargers both on the front face (from the front arc, 2,000 pairs) Shake 89% under option 1
  (one usually lands corner-only), 0% under option 2, 0% under V5.3. Designer's own reading, now the variant's rule (2026-12-08): "Shaken
  when two or more enemy fronts touch it, unless one edge (its corners included) is touched by all of them" (framed as
  two edges under attack at once, not flanks). Equivalent to "two of them share no edge" (brute-forced over every
  family of up to 5 contacts). Options 1 and 2 stay behind `s.cornerRule = 'anyEdges'` / `'frontRear'` (no UI). Same-face 0%; pinned from the front then
  charged from anywhere 77% (option 2 85%, V5.3 82%), from the side 77% (86%, 80%), from behind 94% (100%, 100%). The
  drop is mostly a pinner that touches only the front corner, which then shares the flank with a flanker on that side.
  `tools/flank-study.js` (records each charge's edge and Shaken attacks per game) was written but its run was stopped.
- 2026-12-08 (V5.3 Straight Charge, `v53s`): designer asked for a variant of V5.3 changing only the Charge: range is
  the shortest distance between the units at the start (Pace, 4" through slowing terrain), never re-measured; pivot up
  to Mobility, then straight forwards into a legal edge; anything hit first means no charge. Details and the app's
  readings in GUIDED-PLAY.md. 7 new tests (tests/v53s-rules.test.js); full suite 320/321 (the failure is the
  existing Crossbows Ranged sheet/fallback mismatch in roles-stats.test.js, not this change). AI not retuned: normal
  vs normal it charged 28 times in 6 games against 32 under V5.3. Designer's answers the same day: the run is not
  capped at Pace, and slowing is judged on the charger's lane (the area its straight run sweeps), not the range line,
  which also removes "which shortest line do I measure along". Still open: March-then-charge and
  charge-around-obstacles are gone in this variant. Later the same day the designer made range and edges one
  measurement: the aim line from the charger's front-edge centre towards the target's centre, up to the target
  (`aimLine`); edge legality is unchanged, range is a little shorter. 9 tests now; AI charged 38 times in 6 games.
  Unit links draw this aim line (amber when it meets the target's front). Third revision, same day: the line to the
  target's centre may cross nothing but the target (not the charger itself either, so nothing behind its front edge,
  including enemies level with its flanks), slowing is judged on the line, and a charger pivots once at most (none
  with Mobility 0). 12 tests; AI charged 30 times in 6 games. Links turn red when blocked, dashed when slowed.
  Illustrated examples in docs/straight-charge-example/ (first set: aim line; clear-line/: this revision).
  Open problem found by the designer (V5.3 and V5.3 Straight): a charger facing an enemy's flank square-on, with its
  front-centre just ahead of the enemy's front line, is front-only (the centre line crosses the front) but a straight
  move meets the flank, so with Drill 0 it can't charge at all. Drill 1+ dodges it with a pointless 5 deg twist that
  hits the front corner (a front charge). Fix awaiting the designer's choice. 2026-12-09: the V5.3 Placed Charge variant
  (`v53h`, above) is the designer's candidate fix: it charges the front, placed flush on it.
- 2026-12-07 (hard AI passed all 5 commands in round 2; "make him much much stronger", up to 5 s a decision):
  designer's position rebuilt as `tools/scenes.js round2` (`node tools/scenes.js round2 hard:<weights> --mt=p1|p2`).
  Diagnosis: the hard play-out valued acting by the AI's own greedy follow-up blunders, the candidate moves were too
  few and too alike, and a Drill 0 unit that could only pivot was never offered the pivot (no activation started, so
  the plan was dropped). New ai.js options, all 0 = as v18:
  - `stopAfter`: a play-out after each candidate may also stop (pass the rest of the round); the better counts.
  - `probeSpread`: the best-first probes are spread across units, not spent on one unit's near-identical moves.
  - `drill0Face`: offer a pivot-only plan for a unit that can't move (Drill 0 blocked units can turn to move later).
  - `tempo` (+ tempo1-3, tempoBack, tempoFar, readyFrac): eval credit for activations needed to reach an enemy edge
    (path round terrain, slowing caps, Drill 0 turns); `edgeMoves` (stop just outside an enemy's reach), `terrainAim`
    (face along terrain), `nextPlay`/`nextMT`/`nextOther` (play the next round's attacks out as both MTs),
    `fastDice` (three dice bands in play-outs; only 8% faster, off).
  Hard v v18 (hard), V5.3 home set-up, `tools/unused.js`:
    stopAfter+probeSpread, 40 games (offset 30000)                         21-18
    + tempo, 40 games (30000)                                               17-22
    + tempo, tempoFar .05, edgeMoves, terrainAim, drill0Face, 60 (30100)    21-39
    stopAfter+probeSpread+drill0Face, 60 (30200)                            31-28
    the same + thinkMs 4500, probe 12, 60 (30300)                           39-21
  Normal v v18@normal, 200 games:  drill0Face (31000) 108-92;  + tempo package (31200) 85-115.
  Reading: positional credit (tempo, edges, terrain) hurts; search breadth and time help. The tempo code stays, off.
  Speed (designer: "speed up, by any means"; changed moves acceptable if they buy speed):
  - duelMemo keys are integers (nested maps), the choice unchanged.
  - Parallel hard search: `chooseParallel(state, player, options, runTasks)` + `runTask` split chooseActivation into
    `activationLead` (setup, pass value) and the per-option play-outs, which are independent. `ai-worker.js` starts
    min(8, cores-1) nested helper workers in the browser; `tools/perf/pool.js` does the same with worker_threads.
    `tests/ai-parallel.test.js`: the parallel path must choose exactly what `choose` does (and falls back to it if
    helpers fail). `tools/perf/parallel-check.js` compares the two on cached positions: 12/12 identical, 2.9x faster
    under load.
  - `E.shaken` is cached per position in the geometry cache (pairGeometry asked it for every pair): ~24% off the
    play-outs, the same 24 choices on `tools/perf/positions53.js 24 --ref=...`.
  - The lookahead in activationLead costs ~2 s per decision (lookWidth 0: 170 ms). It is now split out
    (leadScore -> lookGain per option -> leadRest), and chooseParallel runs the lookGains on the helpers too
    (task kind 'look'); 8/8 identical to choose, 5.3x faster than choose with 8 workers (under load).
  - Engine `autoEnd` (after every action) asked for all the unit's options, attack previews included, to learn
    whether any was left; `anythingLeft` stops at the first one (same test). Exact touching test: a separating gap
    over TOUCH + 1e-6 settles it before the vertex-to-edge distances; pointSeg without allocations (same arithmetic).
  - ai.js: the per-position geometry key is a number signature (hashed, compared in full on a hit) instead of a text
    key; `moveLim` asks the engine for one move limit instead of all options where only that is used.
  - Each step checked with `tools/perf/positions53.js 24 --ref=<picks>` (the same 24 choices) and the tests.
  - The browser page itself: no long tasks while the AI plays; starting a game ~220 ms, auto-draft ~270 ms. The time
    a player waits is the AI's thinking plus the deliberate pauses in guided-play.js runAI (150-1000 ms an action).
  20 s single-threaded thinking (about what 4.5 s gets with 8 helper workers) v v18, 60 games each:
    + nextPlay .5, probe 16 (offset 30400)                                  41-19   unused 1.10 v 1.65
    + probe 20, lookWidth 0 (30500)                                         33-27   (the lookahead is worth its 2 s)
  Hard's defaults are now stopAfter 1, probeSpread 1, drill0Face 1, nextPlay 0.5, probe 16, thinkMs 4500 (LEVELS.hard).
  Confirmation on fresh seeds: hard:thinkMs=20000 v v18, 100 games, offset 30600: 73-26 (unused 1.07 v 1.66).
  Frozen as tools/baselines/ai-v19.js (the new baseline).
  Timing after the speed-ups, machine otherwise idle (`tools/perf/timing.js`, 24 cached positions, 8 helpers):
  no time limit, mean 0.9 s a decision (median 0.7, 90% 1.8, max 3.1); one thread 3.6 s mean. So hard's 4.5 s limit
  rarely binds and the 20 s single-thread match runs above were close to unlimited search (19 match jobs slow a
  thread about 5x). Deadline: the helpers (and the one-thread loop) no longer start a play-out that the ones so far
  say won't finish in time. `playMax` (default 0 = all) caps the options played out, a load-free amount of thinking
  for strength-v-time tests.
  Strength tests, both sides with no time limit (thinkMs 0, so the machine's load can't change the result), v v19:
    S1 probe 32, lookWidth 8 (60 games, offset 30700)        lost: the session ended before it finished (no result)
    S3 nextPlay 1 (60 games, offset 30800)                   lost, as S1
  hard's thinkMs is now 3000 (designer, 2026-12-07: 3 s is the maximum wanted).
  Does more search find better moves? (2026-12-08, 78 cached V5.3 positions, both thinkMs 0, scratchpad oracle1.js):
  hard v hard playing out every candidate (probe 999), same evaluator. Different choice in 43/78; by the play-out's own
  value the all-candidates choice was better by a median ~0.4 (several >1). Hard's pruning (probe 16 + each unit's best,
  ranked by the one-activation score + lookahead) drops moves the play-out rates higher: withdraws, advance-then-shoot,
  advance+face. Caveat: taking the best of ~100 values also picks up the play-out's errors (the optimizer's curse), so
  the gap overstates the real gain; only games can say. Playing out everything costs ~9x the time.

- 2026-12-06 (positional work, v18 baseline): designer asked for the positional fix suggested by the unused-commands
  study below. All normal v v18@normal, 200 games each (+-7), V5.3 home set-up (`tools/unused.js`, offsets 24000-25600).
  The engine's V5.3 rules changed while these ran (trapping rule and slowing-on-entry reverted by the designer); both
  sides always played the same engine.
    pathPull 1 + flankSetup 1                 95-104   unused 0.93 v 0.95
    pathPull only                              93-102
    flankSetup only                            99-99
    both + approach 0.012 (normal's is 0.006)  99-101   unused 0.90 v 0.94, games ~8% shorter
    both + approach 0.024                     104-96    unused 0.85 v 1.02, games ~15% shorter
    both + approach 0.048                      59-140   (too aggressive: a cliff between 0.024 and 0.048)
    nextAttacks 5 (count 5 attacks next round, not 3)   96-100  (kept at 3)
    support 0.15 (cost of a lone unit near a charging enemy)  88-105  (off)
  - `pathPull` (ai.js `pathDist`/`pathGraph`): standoffCost measures centre distances round impassable terrain
    (discs widened by 1.3", 12 waypoints each, Floyd per layout, gaps narrower than a card closed). 20,000 blocked
    queries take ~35 ms.
  - `flankSetup`: in V5.3 pairGeometry credits the Shaken reroll to a charge whose start line misses the target's
    front (it can meet a flank, which Shakes the target). The geometry cache key now includes it, so two AIs with
    different settings in one process don't share answers.
    confirmation, both + approach 0.024, fresh seeds (offset 25600)  78-119  (pooled with the first run 182-215, 46%)
  Nothing measured a gain, so pathPull, flankSetup and support are off by default (0) and nextAttacks stays 3: ai.js
  plays exactly as v18. The code stays for later work. The hard-level check was stopped once the normal confirmation
  failed. Reading: the AI's quiet moves aren't held back by where it thinks it should go; better distances, flank
  credit, more counted attacks or a stronger pull don't turn spare commands into wins. What might: planning across
  two rounds (where units stand when the next bid is unknown), or coordinating several units in one turn.
  Astra could not be consulted: its Codex config names `gpt-6.2-sol`, which the Codex CLI refuses on the ChatGPT
  account.
- 2026-12-06 (multi-unit coordination, v18 baseline): designer asked to try coordinating several units. Threat
  estimates counted each unit's best blow alone, from the target's strain now, so two units that could both reach one
  enemy scored two first blows, never a combined rout. New options (ai.js, both 0 = as v18):
  - `focus` (`focusTotal`, called from threatTotal): attacks are assigned one at a time, best first, each valued
    against the exact strain distribution the attacks already assigned to its target are expected to cause (capped
    at a rout; each attacker once; later attacks discounted by `focusDecay`, 0.85).
  - `focusReply`: the same for the enemy's engine-checked replies (replyThreat), from each enemy unit's best plan per
    target and its real strain distribution.
  Normal v v18@normal, V5.3 home set-up (`tools/unused.js`, offsets 600-1200):
    focus 1                       104-92, then 99-97 on fresh seeds   (pooled 203-189, 52%)
    focus 1, focusDecay 1         100-97
    focus 1 + focusReply 1        103-93, then 203-193 on 400 fresh   (pooled 306-286, 52%)
    unused commands unchanged (0.96-1.00 a round v 0.98-1.01)
  All four runs together 609-572 (51.6%, about one standard error): the only idea of the day that never lost a fresh
  set, but no proven gain, so both are off and ai.js plays as v18. If revisited: a hard-level check (its play-out
  leaves use assess, where focus may count for more) or ~1000 more games at normal. Reading: valuing combined blows
  doesn't make spare commands useful either; what's left is planning across two rounds.

- 2026-12-06 (V5.3+: slowing on entry reverted): designer reverted the 2026-12-03 rule: a unit in slowing terrain
  (forest, field) is slowed whether it starts there or enters it. Hills, as in V5.2, slow only a unit entering one, not
  one that starts on it. Engine: `hillsOf` records only elevated features again and `slows` no longer spares slowing
  features a V5.3+ unit started in. Updated: app.js terrain tooltip (one text for all V5), the V5.3 summary in
  guided-play.js, tests/v53-terrain-shaken.test.js (start-in-field is capped at 4″; new hill test), GUIDED-PLAY.md.
  Rulebook: the designer's own edits (Slowing trait, hill row in the terrain table); I fixed the Slowing example
  ("It can move its full Pace in its next activation" -> limited to 4″ then too) and added "Charging onto and off a
  hill" (`v53-hill-charge*`, scenes6.js): Cavalry 5″ from Infantry on a hill can't charge (entering caps it at 4″);
  the Infantry, starting on the hill, charges the full 5″. Engine-checked: Cavalry forward max 4 (stop 'slow'), Infantry
  charge 5.03″. 305 of 306 tests pass (the CSV fallback check).

- 2026-12-06 (V5.3+: flank-only trapping reverted): designer reverted the 2026-12-05 rule: a unit touching only an
  enemy's flank is trapped too, unless it is the Master Tactician's. Only the MT's units can Withdraw (March out of
  contact). `freeWithdraw` is back to `u.owner === s.master`; `engagedText` (V5.3) now reads "Engaged: this unit can
  only Strike (only the Master Tactician’s units can March away)." Updated: the V5.3 summary in guided-play.js, the
  game-rules-v5.html note, tests/v53-rules.test.js (the flank-only unit is now trapped when not MT, free when MT),
  GUIDED-PLAY.md. Rulebook (rulebook/index-v5.3.html): the last old-rule reference removed (engaged-unit choices), and
  every "may" changed to "can" (designer: clearer and consistent); PDF not rebuilt. The AI needed no change
  (current ai.js has no frontHeld check; tools/baselines/ai-dev.js still skips flank-only units in bid valuation,
  as a frozen copy). 304 of 305 tests pass (CSV fallback check: the designer's uncommitted stat edits in
  unit-cards-source.csv aren't yet in app.js's FALLBACK_DEFAULT_UNITS). Self-play V5.3 normal v normal, 6 games: 3-3,
  none unfinished.
  Withdraw pictures redone (`tools/rulebook/scenes6.js`, `./capture.sh v53-withdraw v53-withdraw-after`; designer: keep
  it simple, one pivot): the Spears charge the MT's Infantry's flank at an angle (corner contact). "Before" labels the
  Spears "Not the Master Tactician's: can only Strike" and the Infantry "can Strike or Withdraw"; "after" shows the
  Infantry 3″ back, out of contact, then one 45° pivot, with the Spears' charge line (dashed) now crossing its front edge
  (gold): no flank charge. Found by an engine search: backing off alone leaves the flank open (lineThroughFront false),
  45° closes it. Example text gained a sentence on the charge line.

- 2026-12-06 (unused commands, V5.3 home set-up): designer: "the computer player often passes with plenty of commands;
  either it is mistaken in passing, or it should have bid lower." Measured with `tools/unused.js` (bids 1-6, 1.5x
  terrain, 16 units). Before: normal and hard both leave ~1.4-1.6 commands a round unused, in ~80% of rounds.
  Breakdown (normal, 12 games, scratch script): 1.18 a round are chosen passes on the last turn of the round; bids above
  the units left 0.06; units that can do nothing 0.12. Causes found:
  1. Normal-level bug: the temperature-sampled option was compared with passing, so it passed in rounds where its best
     option clearly beat passing. Fixed (`passBest: 1`): decide pass-or-act on the best option, sample only among
     options that beat passing. vs v17@normal 49-51 (100 games, offset 23000), unused 1.39 -> 1.25.
  2. Most remaining passes are near-ties: non-attacking moves score within ~0.02 of passing (positional terms are tiny;
     units behind impassable terrain see no gain from walking round it, as the pull is straight-line). New
     `lastTurnMargin: 0`: on its last turn of the round (not MT, or MT's second turn) an option need only beat
     passing, not passing + passMargin. Normal, 100 games each vs normal: margin 0 51-48 (unused 1.23 -> 0.94);
     -0.3 41-57; always act (-99) 51-48 (0.69). So spending the commands neither helps nor hurts this AI: they are
     worth ~nothing to it, because it can't yet turn quiet moves into a better position.
  3. Bidding lower is worse: `maneuver` (bid value of a command with no attack) 0.02: 46-50; 0: avg bid 2.3 instead of
     4.7, unused 0.36, but 43-55. Kept at 0.08. (Agrees with the designer's earlier ruling: fix play, not bids.)
  Hard (play-out level; temperature 0, so only lastTurnMargin applies): new hard vs v17 32-26 (60 games, offset 23600),
  unused 1.60 -> 1.52: hard's passes come from its round play-out, which values passing higher by real margins.
  Hard forced to act on its last turn (`hard:lastTurnMargin=-99`) vs hard: 28-30 (60 games, offset 23700), unused
  1.55 -> 0.75. Neutral again, so hard's passes aren't costing it games either. Kept: passBest 1, lastTurnMargin 0.
  Not frozen as v18 (no measured strength change); v17 is the baseline. Scratch scripts (pass log, round-end breakdown)
  were not kept; `tools/unused.js` is the measure.
  The real fix is positional: an evaluation that rewards quiet moves (path distance round impassable terrain, moving
  units up together, flanking set-ups) so commands have something to buy.

- 2026-12-05 (V5.3+: only a front traps): designer: "A unit that touches an enemy's front is trapped, unless you are
  the MT. Touching only an enemy's flank does not trap you." `freeWithdraw` now also lets a non-MT unit March out of
  contact when `!frontHeld(s, u)` (no enemy's front touches it); the trapped message is `engagedText`. The AI's
  `escapes53` already keys off `withdrawFree`, so it uses this with no change. New test in tests/v53-rules.test.js.
  Illustrated V5.3 rulebook (rulebook/index-v5.3.html) brought up to date: Trapped bullet, Withdraw text and example,
  Shaken-target reroll instead of flank attack (and the dice example), slowing only on entry, 16-card pool only, bids
  1–6 on ordinary dice (no d8s). No new pictures. PDF rebuilt (11 pages). 304 of 305 tests pass (CSV fallback check).

- 2026-12-05 (two 12-03 rules withdrawn): designer removed "a unit in rough terrain is Shaken" and "a unit off a hill
  counts as Shaken when struck from one / charged by a unit that started on one". Left from 12-03: slowing only on entry,
  and attacks on a Shaken unit reroll misses. Engine, AI threat estimate, terrain tooltip, rules notes page and the
  V5.3 description updated; tests rewritten to check the two rules are gone. Note: V5.x has no height dice, so hills now
  only block sight and slow units entering them. 303 of 304 pass (the CSV fallback check, as below).

- 2026-12-05 (home page is V5.3 only): designer asked for one game on the home page: V5.3, bids 1–6, 8 units a side
  (16-card draft), 1.5x terrain, and no choice but AI difficulty. game.html wraps the Rules and Bids buttons in a hidden
  `#landing-options`; guided-play.js `syncRules` then forces v53, bid cap 6 (still never above the units you have left,
  `E.bidMax`) and 16 units. `game.html?options` shows the block again and offers V5.2, V5.3, V5.4 and V5.5. The landing
  page's rulebook link now goes only to the V5.3 rulebook. The designer also restated "a unit attacking a Shaken unit may
  reroll all misses once": already in since 2026-12-03 (below), but rulebook/index-v5.3.html still has the old flank
  reroll and none of the 12-03 terrain rules. Checked in the browser: home page shows difficulty only; a solo game
  starts V5.3 with 16 cards and a bid max of 6. 304 of 305 tests pass; the fail is the fallback-stats-vs-CSV check,
  from the uncommitted unit-cards-source.csv edit that was already in the working tree.

- 2026-12-04 (V5.5 AI understands bid cards, v16): v15's flat `bidCardCost` made it bid 1 nearly every round (one
  command a round, always Master Tactician). New `bidHands` in `chooseBid`: each bid pair also gets the worth of the
  hands left (`handValues`, value iteration over all hand pairs; see GUIDED-PLAY.md), scaled by a command's worth now,
  floored at `bidLaterMin` (0.5) so cards aren't spent freely while the armies are still apart. A typical cycle is
  5, 4 or 3, then the 1 to refill. Hard level, V5.5, 16 units:
    bidHands, bidLaterMin 0 vs v15                 47-53   (47% +-10)   seeds 7101-7150
    bidHands, bidLaterMin 0 vs hard:bidFixed=1     40-19   (68% +-12)   seeds 7201-7230
    bidLaterMin 0.5 vs v15                         37-23 and 59-40, pooled 96-63 (60% +-8)   seeds 7301-7330, 7401-7450
    bidLaterMin 0.5 vs bidLaterMin 0               55-44   (56% +-10)   seeds 7501-7550
  The hand model is very sensitive to `bidHandMT` (Master Tactician's worth in a later round): at 2 it opens with 3 or
  5, at 4 it opens with the 1 nearly half the time. Untuned; the next thing to try. Results in `tmp/ai/v55-*.txt`.

- 2026-12-04 (V5.5 refill): designer changed when V5.5 bid cards come back: instead of when one card is left in hand,
  a player picks up all discards at the end of a round in which they bid their 1 (engine `nextTurn`). Tests in
  tests/v55-rules.test.js now play rounds through to clean-up.

- 2026-12-03 (terrain 1.5 times as big): designer asked for terrain twice as big, then 1.5 times the original instead.
  app.js `terrainDiameterPx` is now 1.5 times a unit card's long side (~5.2″ across, was ~3.5″), which the game passes to the engine as `tileSize`. The balance
  and self-play tools (tools/balance/study*.js, tools/selfplay.js) still use one card's length (`SIZE.L[0]`), so their
  results are for the old size until they are changed.

- 2026-12-03 (V5.3+ terrain and Shaken): designer gave four new rules for V5.3 and later (v53, v53c, v54, v55, i.e.
  `v53Rules`): slowing terrain only slows the activation a unit enters it; any attack on a Shaken unit rerolls misses
  (replacing the flank reroll); a unit off high terrain counts as Shaken when struck from it or charged by a unit that
  started its activation on it; a unit in rough terrain is Shaken unless Pace*. Details and readings in GUIDED-PLAY.md.
  7 new tests (tests/v53-terrain-shaken.test.js), 303 pass.

- 2026-12-03 (V5.5, bid cards, lose at 4 units): designer asked for V5.5 = V5.3 (no knockback) except (1) bids come
  from a hand of cards 1-5: bid one simultaneously, discard it; only when one card is left in hand do the discards
  return, and (2) a side loses when it is down to 4 units. Internal name `v55`, V5.5 button on the game page; details
  in GUIDED-PLAY.md. 7 new tests (tests/v55-rules.test.js), 296 pass.

- 2026-12-02 (V5.4, knockback): designer asked for a playtest rule set: V5.3 plus "when a unit suffers strain from
  shooting, it moves that many inches directly away from the shooter, without changing its orientation, stopping before
  it hits any obstacle". Internal name `v54`, V5.4 button on the game page; details and open readings in GUIDED-PLAY.md.
  8 new tests (tests/v54-rules.test.js), 288 pass. Checked in the browser: an AI-v-AI game reached a Crossbows shot
  that drove a Volley Gun back 2" with the label and log line shown. `study5.js --rules=v54` accepted. The balance run
  `sheet14v53ai` (V5.3, new AI) was paused for this at 18 chunks (~180 games); resume with the same command
  (`node tools/balance/run5.js sheet14v53ai 1 1000 --jobs=18 --rules=v53`).

- 2026-12-02 (sheet sync `sheet14`, counter-aware AI): sheet changed Infantry Melee 3→4, Spears Melee 2→3, Cavalry
  Def 3→4, Halberds Def 4→5, Heavy Cavalry Def 6→5, Lancers Melee 2*→3*, Mounted Archers Drill 3→2 Def 3→2,
  Blunderbusses Drill 1→0, Volley Gun 5/16→4*/12, War Wagon Melee 1→2. app.js fallback updated, 280 tests pass.
  Designer's intended relations now: fast > missile > foot > fast (heavies exempt), AP > high Def > normal Def > AP.
  `counters5.js` has both triangles (classes fast/missile/foot2, AP2/highDef2/normalDef, plus unit-level terms).
  A 2000-game run `sheet14v53` was paused at ~360 games (old AI) when the designer asked that the AI play to counters
  first; don't pool those games with later tags.
  AI changes (ai.js, all on by default; normal v normal, V5.3, tools/selfplay.js, 12-card drafts):
    draftStrength 0.5  draft adds each unit's average `duel` (24" apart) against every other card in the game
    draftCounter 0.5   ...and its average duel against the enemy's cards drafted so far (counter-picking)
                       both vs the old draft: 98-62 (61%) on fresh seeds; draftStrength 1 alone 113-47 (71%), but
                       0.5+0.5 beat draftStrength 1 alone 89-71 (56%); 1+1 vs 0.5+0.5 79-81. Most of the gain is the
                       better all-round valuation; counter-picking adds a little on top (draftCounter 0.5 alone lost
                       71-89 to draftStrength 0.5 alone).
    standoff 0.1       replaces the plain pull to the nearest enemy: each unit heads for its best target (nearest after
    counterMove 4      crediting counterMove inches per point of one-blow strain edge, `edgeOf`), a shooter to its Range
                       from it rather than into contact (designer: archers shouldn't walk at foot), and a unit pays
                       standoff x the duel it would lose for standing within two moves of a melee enemy that beats it.
                       vs the same draft without it: 262-217 over 480 games (55%, z 2.1); 0.03 55%, 0.3 44% (too
                       timid, games a round longer); counterMove 2 and 8 no different from 4 (78-82 each).
  Tried and dropped: a pull to the best target with no standoff (counterMove 4: 46%, 8: 50%; duel-based 52%, 48%).
  Not yet checked at hard level. The AI's own 24" duel matrix (scratch script) shows foot beating shooters one on one
  in every pairing (a shooter can't stop a walker before contact), cavalry beating shooters, and Infantry/Halberds
  beating Cavalry; Heavy Infantry beats everything.

- 2026-12-01 (V5.3 quick screen `sheet13v53`, designer's triangle-1 changes): designer's intent is missiles scare
  foot, cavalry race to missiles, cavalry fear foot (heavies exempt: Drill 0 is their price). Sheet changed Cavalry
  Melee 3→4 and Def 4→3, Archers 3/14 Def 3 → 3/18 Def 2, Crossbows 2*/12 Def 4 → 2*/18 Def 3, Lancers Def 4→3,
  Light Infantry Melee 2→3, Light Cavalry Melee 2→3 (local CSV had been edited part-way; synced from the sheet).
  app.js fallback updated, 280 tests pass. Paper check (expected strain, 24" approach): Infantry walks in carrying
  2.5 (Archers) / 3.3 (Crossbows), was 1.5 / 2.0 at range 14 (range 18 is the step that adds a shot on Pace 6 foot;
  16 adds none); Cavalry carries 0.7-1.0 and routs Archers in 2.1 rounds, Crossbows 2.6; Light Cavalry 2.8 / 3.5;
  Cavalry v Infantry and v Spears -0.7 a round. Lancers (Pace 11) take a full extra shot that Cavalry (Pace 12) doesn't.
  500 games, V5.3, normal AI, seeds 1-250, 0 rejected, mean 10.2 rounds. Lifts all within 1.4 SE: Infantry +2.7,
  Halberds +2.5, Volley Gun +1.7 ... Archers -3.0, Mounted Archers -3.3, Bombard -4.3±3.2. Against `sheet12v53`:
  Cavalry -3.3→+0.8, Infantry -1.7→+2.7, Halberds -0.9→+2.5, Light Cavalry -1.2→+0.2 (dealt 4.1→5.0); Archers
  -0.4→-3.0 (dealt 5.9→5.7: range 18 didn't help them under the normal AI), Bombard -0.7→-4.3, Blunderbusses
  +3.1→-1.5, War Wagon +2.9→-0.4. Counters (counters5, fitted together): shooters>foot +0.9, cav>shooters -1.3,
  foot>cav +1.5, AP>highDef +0.1, none past 1 SE (sheet12v53: -0.7, +0.9, +0.9, +0.9). Narrow: Lancers>highDef
  -5.6 (z -2.4: Lancers lose to heavies), Crossbows>highDef +3.9 (z 1.6). A big run is needed to see the counters.

- 2026-12-01 (V5.3 quick screen `sheet13v53`, resumed after a PC crash; 500 unique games): sheet changed Cavalry
  Melee 3→4, Crossbows range 12→14, Light Infantry Melee 2→3, Light Cavalry Melee 2→3. app.js fallback updated, 280
  tests pass. 0 rejected. ai.js had another session's uncommitted deployment experiment during the run, all switched
  off by default (deployDuel/Reserve/Geo/Random 0), so play matched v14. Range +2.7 (Infantry) to −4.3 (Bombard), none
  past 1.4 SE. Cavalry −3.3→+0.8, Light Cavalry −1.2→+0.2. Most shooters now in the lower half (Archers −3.0, Mounted
  Archers −3.3, Bombard −4.3), but within noise.
- 2026-12-01 (V5.3 deployment AI): designer saw the AI set Heavy Infantry straight across from their Bombard, and
  asked that the AI deploy with the enemy's deployment (and cards still to come) in mind. The AI already did: the
  match-up term in `deployScore` scores one blow each way (`exchange`), and HI's Melee 10 v Def 2 tops it. By the dice
  that is right in V5.3 (no exploding sixes: a Bombard does at most 2 strain a shot and gets ~3 shots before HI
  charges, so HI always arrives and routs it). Added, all OFF by default (no gain measured):
    deployDuel   approach-and-blows duel per pair (`duel`: shots while closing, half a shot in the charge round,
                 then 3 rounds of blows), replaces `exchange` when on
    deployReserve with deployDuel: pay half the gap to the best undrafted card's duel against the same enemy
    deployRandom experiments only: deploy in a random legal lane (draft and terrain unchanged)
  Normal v normal, V5.3, 320 games each (`tools/selfplay.js`, 10 jobs of 32, offsets 11000+/13000+/15000+):
    deployDuel=0.3 (1-round blows)       157-162 (49.2%)
    deployDuel=0.6 (1-round blows)       150-169 (47.0%)
    deployDuel=0.4 (3-round blows)       142-178 (44.4%)
    deployDuel=0.4,deployReserve=1       148-172 (46.2%)
    deployRandom=1                       137-183 (42.8%)   deployment is worth ~7 points: not shallow
  Melee length probe (40 games, normal v normal, V5.3; rounds a pair was seen in contact): 278 melees, mean 2.9,
  median 2-3; 169 ended in a rout (mean 3.0), 84 by moving apart (mean 2.4). So a 3-round cap is realistic.
  Duel model at 24" (AI's strain/rout values; + = good for attacker): HI v Archers 4.9, Crossbows 4.6, Bombard 4.3;
  Light Cavalry 0.5 / 0.2 / 0.9 (Melee 2 can't rout in 3 rounds). Designer's intent: light cavalry runs down missiles,
  AP fire kills high Defence. Single changes that restore it in the model: LC Melee 3 (v Archers 2.3, v Bombard 4.1)
  or 4 (4.1 / 4.8); Bombard Shoot 3* (HI duel 3.1) or 4* (0.9). Not screened yet.
  Then `deployGeo` (OFF by default): board facts per enemy already deployed, from three centre-to-centre lines
  (sight: concealing tiles, hills neither end is on; paths: impassable tiles): my shooter's expected strain per shot
  at enemies it can see within Range + 2 moves of each, minus each enemy shooter's at me, and minus half my net melee
  edge where impassable ground blocks a would-be fight (within 3 moves of each). Normal v normal, V5.3, offset 17000+:
    deployGeo=0.3   153-167 (47.8%)
    deployGeo=0.6   169-150 (53.0%)
    deployGeo=0.6   149-171 (46.6%)   offset 19000+; pooled 318-321 (49.8%)
    deployGeo=1     153-167 (47.8%)   offset 19000+
  No gain at any weight, so it stays off. With deployRandom costing only ~7 points, the room left for smarter
  deployment against this battle AI looks small; the battle AI may not exploit lanes the deployment sets up.

- 2026-12-01 (V5.3 quick screen `sheet12v53`): designer nerfed missiles after playtesting (they felt very strong):
  Archers Shoot 4/14→3/14, Crossbows 3*/12→2*/12. app.js fallback updated. 500 games, V5.3, normal AI, seeds 1-250,
  0 rejected. Archers +3.3→−0.4 (strain dealt 7.3→5.9), Crossbows +2.2→−1.6 (6.1→4.6). Whole roster within +4.0
  (Volley Gun) to −3.3 (Cavalry), none past 1.3 SE. Counter tests (counters5.js): nothing significant. The
  designer's playtest impression vs these AI numbers: the normal AI may underuse shooters; a hard-AI run would test that.
- 2026-12-01 (V5.3 quick screen `sheet11v53`): sheet changed Spears Pace 5→6, Light Infantry Melee 1→2,
  Blinderbusses Shoot 6/8→8/8. 500 games, V5.3, normal AI, seeds 1-250, 0 rejected. Tightest spread so far, every
  lift within ±4 and none past 1.6 SE: War Wagon +3.8±3.1, Archers +3.3 ... Spears −0.6 (was −3.7), Blinderbusses +0.9
  (was −5.9), Light Infantry −2.8 (was −3.0, but strain dealt 3.0→4.6 and routs dealt 0.31→0.48), Lancers −3.4±2.1.
  Ready for a 2,000-game + hard-AI confirmation if the designer settles on this version.
- 2026-12-01 (V5.3 quick screen `sheet10v53`): sheet changed Heavy Cavalry Pace 12→10, Mounted Archers Drill 2→3,
  Fanatics Def 3→2, Bombard range 24→20; app.js fallback updated, 280 tests pass. 500 games, V5.3, normal AI, seeds
  1-250, 0 rejected. Tightest spread so far, no unit past 2 SE: Crossbows +4.2±2.2, Heavy Cavalry +3.6, Archers +3.0
  ... Fanatics −1.8 (was +9.3), Mounted Archers −1.4 (was −4.8), Spears −3.7, Blinderbusses −5.9±3.1 (unchanged, was
  +1.0: likely noise). Next step if the designer settles: 2,000-game run plus a hard-AI run.
- 2026-12-01 (V5.3 quick screen `sheet9v53`, new double-sided terrain deck): sheet now has Blinderbusses (was
  Handgunners) Shoot 6/8 (was 5*/8) and Mounted Archers range 10→8; app.js fallback and counters5.js AP list updated,
  280 tests pass. 500 games, V5.3, normal AI, seeds 1-250, 0 rejected. Lifts: Fanatics +9.3±3.0, Bombard +6.6, Heavy
  Cavalry +3.3 ... Heavy Infantry −3.5, Spears −4.1, Halberds −4.2, Mounted Archers −4.8±2.3. Pooled with `sheet8v53`
  (1,000 games; Heavy units Def 6 in both): Fanatics +8.6±2.0 (clearly too strong), Heavy Cavalry −0.4±1.5 and Heavy
  Infantry −0.6±1.5 (now average: they rout rarely, ~21-27%, but still activate only half the time), Light Infantry
  −4.5±1.6, Mounted Archers −5.3±1.5 (pool mixes their range 10 and 8).
- 2026-11-30 (sheet sync + V5.3 quick screen `sheet8v53`): sheet changed Crossbows range 14→12, Heavy Infantry and
  Heavy Cavalry Def 5→6, Mounted Archers Pace 8→10, Volley Gun Pace 3→2, War Wagon Shoot 3*→2*. CSV + app.js fallback
  updated, 280 tests pass. `study5.js` gained `--rules=v5|v53` (default v5) and records `rules` per game. 500 games,
  V5.3, normal AI, seeds 1-250, 0 rejected. Lifts: Volley Gun +7.0±3.1, Fanatics +5.8, Heavy Infantry +2.9, Light Cavalry
  +2.7, Spears +2.3 ... Heavy Cavalry −3.9, Mounted Archers −6.7±2.2, Light Infantry −8.2±2.4. Rules and stats changed
  together, so shifts from `sheet7` (V5.2) can't be split between them. The `wdr` column reads 0 under V5.3: its free
  withdraws aren't separate 'withdraw' actions, so study5 doesn't count them.
- 2026-11-30 (sheet sync + balance quick screen `sheet7`): sheet changed Spears Drill 1→2, Mounted Archers Def 2*→3,
  Fanatics Def 2→3; `unit-cards-source.csv` and `FALLBACK_DEFAULT_UNITS` in app.js updated, 280 tests pass. 500 games,
  V5.2 rules, normal AI, seeds 1-250 (same as `sheet6`), 0 rejected actions. Lifts: Volley Gun +9.6±3.2, War Wagon
  +7.2, Crossbows +6.4±2.2, Archers +4.4, Handgunners +4.4, Fanatics +3.0 (was 0.0), Bombard +2.0 ... Spears −3.3 (was
  −4.0), Heavy Cavalry −3.6, Light Infantry −4.3 (unchanged stats, was +0.4: noise/interaction), Mounted Archers −4.9
  (was +0.1; rout% 54→68), Heavy Infantry −5.5±2.2. Not yet confirmed with mirror tests.
- 2026-11-30 (V5.3 back on the site): designer asked for V5.3 to be playable again, no camps, with unit interpenetration
  (V5.3 already has V5.2's Loose Formation pass-through; nothing changed there). game.html has a "Rules" row again
  (`setup-rules`, `data-only-rules="v5 v53"`, buttons V5.2 and V5.3, links to both illustrated rulebooks);
  landing-simple.css now shows the v5 and v53 buttons. V5.3 Camps stays hidden. `.claude/launch.json` gained
  `protosite-4` (port 8177). `tools/v4-probe.js` now counts V5.3 Withdraws (log line "withdraws, marching").
  AI for V5.3, normal v normal, 320 games each (`tools/selfplay.js`, 16 parallel jobs, offsets 3000+ / 5000+):
    v53Escape=1 (new escape plans)            164-156  (51.2% +-5.5)
    v53Aim=1 (more charge aims, mid-March too) 155-165  (48.4%)
    both                                       164-156  (51.2%)
    bidEscape 1 / bidMT 2.2 / nextRound 0.5 / threatNow 0.7:  160-160 / 162-158 / 164-156 / 163-157
  Nothing measurable, so both new switches are off and no weight changed. Probe, 40 games: V5.3 has more charges
  (132 v 112), more flank charges (42 v 24) and Withdraws (25 v 17) than V5.2. Level gaps carry over: normal v easy
  V5.3 117-43 (V5.2 112-47), hard v normal V5.3 53-43 (V5.2 48-48), offset 7000. The AI's skill transfers: its plans
  are engine-checked, so V5.3 charge poses and free withdraws come through without V5.3-specific code.
- 2026-11-30 (public site): the game moved to `game.html`; `index.html` is a landing page (pitch, rulebook, game) for GitHub
  Pages. On the game page the rules and unit-count buttons, the Rulebook buttons and "Saved on this device" are gone; only
  difficulty is chosen. With no rules group on the page guided-play.js forces V5.2, and with no unit buttons 16 units
  (remembered choices are overwritten). The engine still has every rule set; restore the `setup-rules` block to offer them.
- 2026-11-30 (later): Designer: "forget camps for now"; V5.2 is the only playable rule set again. index.html marks the
  rules group `data-only-rules="v5"` and landing-simple.css hides every rules button but V5.2, so new games are V5.2
  whatever was remembered. V5.3 and V5.3 Camps stay in the engine, AI and tests (their buttons are still in index.html,
  hidden); to offer them again, add them back to `data-only-rules` and to that CSS rule. The in-game Rulebook button
  still opens `game-rules-v5.html`, not the illustrated `rulebook/index.html`.
- 2026-11-30: Experimental V5.3 Camps (`rules: 'v53c'`, landing button "V5.3 Camps"; `data-only-rules="v5 v53 v53c"`
  and landing-simple.css shows it). First version (camp placed after deployment, won by holding it at the end of a
  round) was replaced the same day by the designer's rulebook revision (`rulebook/index-v5.3.html`) plus chat: win by
  destroying the enemy camp, a Defence 4* landscape card centred against the back edge of each deployment zone,
  attacked like a unit. Details in GUIDED-PLAY.md. Tests: `tests/v53c-camps.test.js`; all 280 pass.
  App's reading, accepted by the designer in chat: a side with no units left loses ("you can destroy the defenceless
  camp at your leisure"); the designer hopes wiping out the enemy isn't the dominant strategy.
  AI: froze the AI before camp support as `ai-v14.js` (v13 no longer matched `ai.js`); v14 can't play v53c (it counts
  the camp in its army and over-bids). Baseline for tuning: the current AI with its camp weights flattened, so the camp
  is an ordinary target (`normal:campStrain=2,campWin=5,campRace=0,campPull=0,campGuard=0`, "blind"). Normal level,
  new v blind:
    campStrain 20, campWin 60, campRace 0.15, campPull 0.02 (first cut)   18-19 (3 unfinished), offset 200
    same, campPull 0                                                       14-21 (5), offset 200
    campPull 0.05, campRace 0.3                                            10-26 (4), offset 600
    campStrain 8                                                           19-16 (5), offset 600
    campStrain 12, campWin 40                                              21-15 (4), offset 600
    campStrain 12, campWin 40, campPull 0                                  26-26 (8), offset 800
    same, campRace 0.05  (kept as default)                                 28-24 (8), offset 800
    same, campRace 0, campGuard 0                                          26-28 (6), offset 800
  Reading: valuing the camp much above an ordinary target, or marching on it, gets units caught (a unit touching the
  camp is engaged) and the army wiped out; the blind AI wins mostly by routing everything (17-20 of its wins per 60),
  the camp AI mostly by burning the camp. Nothing measured clearly beats fighting well and taking the camp when it's
  open; the kept weights are level with that and different in style. Ending balance in these games: about 55% camp,
  45% wipe-out, 13% unfinished at 30 rounds, so wipe-out is a real strategy but not dominant.
  Hard level, new v blind, 24 games (offsets 1000-1009): 12-9 (3 unfinished); new won 8 by camp, 4 by wipe-out.
  Camp toughness (designer asked, 2026-11-30): normal v normal, 40 games each, offset 1200, `--camp-def=N`
  (createGame option `campDefence`, experiments only): Def 4* 32 camp / 8 wipe-out, avg 16.2 rounds; Def 2* 36 camp /
  4 wipe-out, avg 13.7 rounds (camp wins 12.6). Plain V5.3 normal v normal: avg 8.2 rounds (10 games, offset 50).
  Fixes found on the way: a V5.3 AI hang (a plan could end in a Withdraw still touching an enemy, which the engine won't
  let end; `plansFor`'s `add` now drops those; affects plain V5.3 too). Bid gains now count attacks on camps.
  `tools/selfplay.js`: --verbose prints how each game was won; `name@level` plays a frozen AI at another level
  (`v14@normal`); DUMP=<file> saves the state when a player makes no progress. `.claude/launch.json` gained
  `protosite-3` (port 8176). No rulebook pictures for camps yet.
- 2026-12-09: New terrain tile faces, for all rules versions (designer wanted 5 to 7 features a game): `E.TERRAIN_TILES` is
  hills|forest, hills|mountain, forest|swamp, field|mountain, field|swamp, hills|open, forest|open, 9x open|open, so
  5/6/7 features come up 25/50/25% of the time. With fewer than 16 units, `shuffledTerrainDeck` leaves out that many
  open|open tiles, keeping 5 to 7. The rulebooks say 16 tiles and give no mix, so they needed no change. Balance
  results from before this date used more terrain (8.5 features on average). Test: `tests/terrain-tiles.test.js`.
- 2026-11-30: Terrain deck became the 16 double-sided tiles (designer's spec) (faces replaced 2026-12-09, above): `E.TERRAIN_TILES` and
  `E.shuffledTerrainDeck(random, n)` in engine.js, used by app.js `createShuffledTerrainDeck`, tools/selfplay.js and
  study5.js `--terrain=normal`. Tiles: hills|forest, field|swamp, 3x hills|open, 3x forest|open, 3x mountain|open,
  2x field|open, 2x swamp|open, 1x open|open. Each is shuffled with a random side up; only the top face matters.
  17 feature faces of 32: 8.5 features in a 16-unit game (sd 1.8, ~5-12), 6.4 with 12 units; hills and forest
  slightly commoner (designer asked). A measured check found every drawn tile could be placed (60 AI drafts of an
  all-feature 16-tile deck), so placement failures don't lower the count. Balance results from before this date used
  the old deck (10 features + 10 blanks, cut to the army size). The three UI tests that eval app.js now set
  `global.SeizeEngine`, as game.html loads engine.js first.
- 2026-11-29: Experimental V5.3 (`rules: 'v53'`, landing button "V5.3" next to V5.2; index.html now marks the group
  `data-only-rules="v5 v53"` and guided-play.js keeps the remembered choice if it is listed). Designer, in chat: a Charge
  just ends its move on contact (no align, slide or pivot); a Withdraw is a plain March out of contact, any way the
  unit likes, Master Tactician only. Details in GUIDED-PLAY.md. AI deliberately not updated until the designer has
  tried it. Tests: `tests/v53-rules.test.js`; all 271 pass. Designer confirmed: Withdraw allowed when touching several enemies; a withdrawing unit may not Shoot or Charge. `.claude/launch.json` gained `protosite-2` (port 8175) for a
  second session's preview.
  Rulebook for it: `rulebook/index-v5.3.html` (copy of the V5.2 rulebook; Activating, Charge and Withdraw rewritten;
  hinge/slide pictures replaced by `img/v53-charge-angle.webp` (a whole charge: march, pivot round a swamp, stop on corner contact), Withdraw pictures by
  `img/v53-withdraw*.webp`, all from `tools/rulebook/scenes6.js`). Published as a private artifact (https://claude.ai/artifact/7wvJFgw7fZjd3AGQR5eVKD, separate from the V5.2 one). PDF: `rulebook/Seize-the-Day-Rulebook-V5.3.pdf` (10 pages, ~3.8 MB; `node tools/rulebook/print-pdf.mjs <url of index-v5.3.html> <out>`, then `python tools/rulebook/shrink-pdf.py <raw> <out>`).
- 2026-11-29: Landing page made plain for pitching to publishers: no hero illustration (`images/campaign-valley.webp`) and
  no wordmark icon. Done only by `landing-simple.css`, linked last in index.html; field-interface.css and the images are
  untouched. To bring the art back, delete that `<link>`.
  Same file hides the tagline, the rules summary (#rules-description) and every rules button but V5.2. index.html marks the
  rules group `data-only-rules="v5"`, and guided-play.js then sets V5 on load whatever is saved, so new games are V5.2.
  To offer all rule sets again, remove that attribute and the two matching rules at the end of landing-simple.css.
- 2026-11-27: End-of-battle popup (`renderEndScreen` in guided-play.js, `.gp-end` styles in guided-play.css): Victory / Defeat
  (or "Player N is victorious" on a shared screen), both sides' routed counts, Main menu (`exitToLanding`) and View battlefield.
  Deployment: the picked unit stays outlined and glows, the rest of the undrafted pool fades (`gp-has-pick`); the playable terrain tile pulses
  (glow only under prefers-reduced-motion, which this machine's browser reports).
  Landing page "Units" choice, 12 or 16 (`GuidedPlay.setArmySize` / `armySize()`, localStorage `seize-the-day-army-size`): sets the
  draft pool in `createDefaultUnits` and the terrain deck length in `createShuffledTerrainDeck` (app.js; the top 12 of the 16 tiles with 12 units). Headless tools still use 12.
  Defeat rule (all variants): a side loses when down to 3 units or half its starting size, whichever is lower
  (`E.routsToLose`; 6 a side: 3 routs, as before; 8 a side: 5 routs). AI and the "routed x / y" display use it; rules pages updated.
  Bid buttons: a grid, fewest rows of at most 7, as even as possible.
  Landing page "Bids" choice (2026-12-03): 1–units (the rules: up to the units left), 1–4 or 1–6, even with 16 units
  (`GuidedPlay.setBidCap` / `bidCap()`, localStorage `seize-the-day-bid-cap`, 0 = no cap). Stored in the game as `s.bidCap`
  (createGame option `bidCap`); `E.bidMax(s, p)` = min(units left, cap) is used by bidAction, legalActions, the AI's bid matrix and the bid buttons.
- 2026-11-26: V5 rules added (see "Rules variant: V5"). Stats sheet synced: Heavy Infantry Melee 8, Light Infantry
  Drill 4, Light Cavalry 3/3/3/12 (now shoots), Crossbows 2*/18, Mounted Archers Quantity 0 (out of the pool);
  `FALLBACK_DEFAULT_UNITS` copied. `tools/selfplay.js` and `tools/balance/study.js` read Quantity 0 as 0 (it was 1).
  AI: v12 frozen, then `v5Aim` and `v5Threat`. NOT measured: the designer stopped the measurement (rules likely to
  change soon; playtesting by hand). Only checked: tests, the classic positions suite (same 2 known failures), and
  single hard games (new v new, v12 v v12, new v v12 on 6 seeds both ways; all finish in 7-17 rounds, about 1-3 min).
  Do not freeze v13 until it is measured. Warning: `tools/v4-probe.js 10 hard ...` ran for 6+ hours without finishing
  under V5 (workers at ~2 GB each, so probably cache growth in a long process); one game per process was fine
  (scratch script game1.js, not kept). Use fewer games per process.
  Astra could not be consulted: Codex refused the model in `%USERPROFILE%\.codex\config.toml` (`gpt-6.2-sol`, "not
  supported when using Codex with a ChatGPT account").
  Open questions sent to the designer with the V5 review: see the reply of 2026-11-26 (problems list in that chat;
  the main ones are also boxed notes in game-rules-v5.html).

- 2026-11-25 (later): V4 rules updated to the doc (see "Rules variant: V4"). AI: froze v11 (v10 + extra-pivot
  turns), then `pivotMove` (V4 plans move or charge after an opening pivot; before, `moveStarted` only allowed that
  where Reform existed, so the V4 AI never pivoted and then moved) and `fixedShots` (V4 threat counts only shots
  from a shooter's current facing). Hard v v11, seeds 50001-50040 (both sides each seed), on the rules before the
  no-arc, pivot-away and contact changes: 58-22, 0 unfinished, mean 11.1 rounds; with pivotMove=0: 41-34, 5
  unfinished. Not yet confirmed on the final rules, positions suite not run, not frozen as v12: the designer paused
  AI work. Re-run `tools/v4-probe.js` hard v v11 on fresh seeds (52000+ were started and abandoned) before freezing.
- 2026-11-25: V4 unit balance study on the live sheet (not yet synced into `unit-cards-source.csv`:
  the sheet now has Heavy Infantry Melee 8, Light Infantry Drill 4, Light Cavalry Drill 3).
  Scripts in `tools/balance/` (`study.js` plays AI v AI V4 games with a fair pool shuffle and
  per-unit event counts, stat overrides as `"Unit.Stat=value;..."`; `analyse.js` merges runs and
  fits win ~ unit-count difference; `duel.js` is exact V4 duel maths incl. Shaken and MT
  turn-to-face; `run.sh` runs workers in parallel). Baseline, 720 normal + 216 hard games (seeds
  30000+, 40000+): weakest Crossbows (win 41/43%), Mounted Archers (47/44%), Light Cavalry
  (46/44%); nothing clearly too strong; Heavy Infantry at Melee 8 is average (50%). Flank
  charges are rare in AI play (~0.2-0.4 per unit per game). Tweak set Light Cavalry Melee 3,
  Crossbows Drill 1 and 2*/16, Mounted Archers 3/16, 450 normal + 220 hard games: normal win%
  range 41-56 -> 46-52; hard Crossbows 53%, Light Cavalry 50%, Mounted Archers still 46%.
  Rules doc v app (unchanged since): the doc's charge-facing test is now a line from the
  charger's front-edge centre to the target's centre at the very start of the Manoeuvre
  (engine still uses `behindFrontLine` after pivots, which allows fewer flank charges); the
  doc drops "only by moving forwards" for charges; Range is now measured along the sight line
  to an edge centre, not to the nearest point; the doc mentions a Height section that it lacks.
  Later the same day: the doc gained "a unit that doesn't move may pivot one additional time"
  (see "Rules variant: V4"). The study above was run before this, so its Drill 0 units (Heavy
  Infantry, Heavy Cavalry, Crossbows) could never turn, and no unit had the extra pivot. In the duel
  maths a flanked Heavy Infantry now wins 73% (0% before), Heavy Cavalry 56%. Not re-run in whole games.

- 2026-11-21 (later): V4 Shaken changed by the designer: the flanker only has to be touched
  by another of your units (not itself Shaken) to stop shaking. `shakenSet` removed. The AI
  reads Shaken through `E.shaken`, so it follows the new rule; not re-measured.

- 2026-11-21 (V4 AI): `tools/v4-probe.js`, hard, V4, 80 games each (10x8 or 5x16 in parallel).
  v9 v v9, seeds 20001-20040: 24-24, 32 unfinished, mean 20.4 rounds; 10 of 157 charges
  on a flank. New AI v v9, same seeds (closeCharge+midCharge+urgency 0.5): 48-22, 10
  unfinished (69% +/-11); 98 flank charges v 30; its units Shaken 114 v 411 activation-ends.
  Fresh seeds 20101-20140 v v9: all on 55-19 (6 unf.); closeCharge=0 40-25 (15);
  midCharge=0 35-22 (23); urgency=0 56-20 (4); stuckDraft=0 56-16 (8). Kept closeCharge
  and midCharge, switched urgency and stuckDraft off, froze v10. ~257 v 208 ms/decision.

- 2026-11-21 (later): play UI. Pivot with a ↻ handle behind the selected unit (corner grips
  removed; the whole card drags to move). Undo moved to the battlefield's bottom-left
  (`#board-undo`, `renderBoardUndo`, `positionBoardUndo`). The player's own moves no longer
  animate; the AI's animate faster with shorter pauses (`pieceMotionDuration`, `runAI`).
  V4 charge rule changed (see "Rules variant: V4"). AI not changed or measured for it:
  its plans are engine-checked, but `pairGeometry`'s rough charge estimate ignores the
  front-only limit.

- 2026-11-21: V4 rules added (above). Stats sheet synced: Light Infantry Speed 7 (asterisk
  gone), Drill 6; Light Cavalry Drill 4. `FALLBACK_DEFAULT_UNITS` copied.

- 2026-11-20 (latest+1): V3 charges now follow Reform: a pivot before travelling keeps
  the charge, a pivot after starting to move loses it (`reformVariant` in `moveLimit` is
  Reform Variant only; the AI's charge threat uses the Reform geometry check for V3). V3
  Rally is allowed while touching an enemy.
- 2026-11-20 (latest): designer changed V3 again. (a) No combat modifiers at all:
  `attackPreview` adds no mods in V3 (outflanking and height gone; AP and Loose
  Formation are target-number rules and stay). (b) A unit can only strike enemies touching
  its front (`touchesFront` / `canStrikeAt`): the enemy must touch the front edge (corners
  included) and part of it must lie ahead of the front line, so a unit flush alongside
  doesn't count. A charge also needs a target at the front (else it stops short). (c) Hills
  slow units entering them in V3, but not a unit that started its Move on that hill
  (`slows(s, t, hills)`; `act.startHills` records the hills at the Move's first move or
  pivot, and before that the current hills are used). Leaving the start hill and re-entering
  it in the same Move doesn't count as entering. Their line-of-sight effects are unchanged. (d) 5+ strain can't attack was already in. AI: `pairGeometry` uses no height
  or flank dice in V3 and counts contact strikes only at the front; terrain choice and
  deployment value hills less and treat them as slowing in V3. Untuned. Sanity run: hard v
  normal, V3, 12 games, seeds 9100+: 7-4, 1 unfinished, mean 17.7 rounds.
- 2026-11-20 (later): designer replaced V3's 'Attacker has 4 or more strain' −1 die
  with: a unit with 5 or more strain can't attack (`SPENT_STRAIN`; no Shoot, Strike or
  charge — the charge is our reading, since it exists for the free Strike). The AI's
  `weary` weight is gone; `pairThreat` counts no attacks from such a unit and the
  geometry cache key marks it (it changes whether it can shoot or charge). Frozen v7
  doesn't have that key, so under V3 it may reuse a stale shot or charge answer.
- 2026-11-20: stats sheet synced (`tools/sync-stats.js`): Fanatics 5/5 (was 6*/6),
  Heavy Cavalry Speed 10, Halberds Melee 2*, Cavalry Melee 3, Light Cavalry Melee 2,
  Archers 3/18 (x3), Crossbows Speed 5 and 2*/14, Infantry x3; `FALLBACK_DEFAULT_UNITS`
  copied. V3 AI test: `weary=1` (pairThreat counts the weary die) v v7 (the AI frozen
  before it), `--rules=v3`, 100 hard games, seeds 9001-9050, new stats: 38-48 with 14
  unfinished (44% +/-10). No gain, so `weary` defaults to 0 and no v8 was frozen. V3
  Rally (no roll) is now scored as one outcome (exact, speed only). With the reduced
  stats V3 hard games are long: mean 17 rounds, 14% unfinished by round 30.
- 2026-11-20: designer changed V3: Pace-asterisk units no longer pass through
  friends (Reform Variant keeps it); line of sight is now a clear line to the centre
  of a target edge facing the shooter, and the cover modifier is gone (`COVER_DICE` removed).
- 2026-11-19 (later): designer reverted outflanking and cover to ±1 (`FLANK_DICE`,
  `COVER_DICE` = 1, all rule sets), renamed Skirmishers to V3, and added to V3:
  Rally (the action; not while touching an enemy; removes 1 strain, no roll) and
  'Attacker has 4 or more strain' −1 die (`WEARY_STRAIN`). The AI's flank-threat
  literal 1 now matches the engine again. Rules source: the Google Doc.
- 2026-11-19: designer changed outflanking to +2/−2 and cover to −2 (`FLANK_DICE`,
  `COVER_DICE` in engine.js; ai.js reads them). Positions suite (hard): 2 regressions,
  'pin then flank' and 'strikes the unmarked enemy now': the AI passes, because
  `pairGeometry`'s flank-threat bonus (now `E.FLANK_DICE`) makes waiting look better.
  Holding that bonus at 1 (engine still 2) fixes both, and it is now applied in ai.js
  (literal `1`, commented). flank1 v hard, 80 games, seeds 2001-2040: 39-33, 8 unfinished
  (54%, within noise, no worse). After the fix the positions suite has the same 2 failures
  as before the rule change (archers hold distance; second attacker after a rout). Normal-v-normal 30 games before/after: classic 10.4 -> 9.8
  rounds, shots 5.7 -> 3.5 per game; skirmishers ~unchanged. Note unit-cards-source.csv
  was stale v the sheet when this was measured. Later the same day: CSV synced
  (`node tools/sync-stats.js`) and FALLBACK_DEFAULT_UNITS in app.js updated to match:
  Heavy Infantry Pace 6, Heavy Cavalry Pace 12, Halberds Mobility 1, Spears Melee 1,
  Light Infantry no Ranged (empty cell) and Quantity 3. Selfplay figures above predate this.
- 2026-11-17: Reform rules variant v classic, normal v normal 200 games each and hard v hard 24 each, same seeds (see "Rules variant: Reform").

- 2026-11-16: hard v v1, 40 games, seeds 1-20: 22-15, 3 unfinished.
- 2026-11-16: hard v v1, 80 games, seeds 101-140: 52-27, 1 unfinished.
- 2026-11-16: after the designer's first playtest, the top terrain tile is now
  shown for the whole draft (it is face up in the rules), not only during the
  placement step. Open-ground tiles are labelled "Open".
- 2026-11-17: hard (broad combos) v v3, 100 games, offset 500: 43-53, 4
  unfinished, 307 v 114 ms/decision. Dropped.
- 2026-11-17: hard (comboChallenger) v v3, 100 games, offset 600: 52-44, 4
  unfinished, 157 v 124 ms/decision. Kept.
- 2026-11-17: play-out experiments (suite only, see "Round play-out").
- 2026-11-17: hard:playout=1,rollouts=0 v v4, 104 games (4 parallel runs of
  26, offsets 800/813/826/839): 62-38, 4 unfinished (62% +/-10).
  1.3-2.0 s v 0.16-0.26 s per decision (4 runs sharing the machine).
- 2026-11-17: same, offsets 900/913/926/939: 60-41, 3 unfinished (59%).
- 2026-11-17: with resolveFirst, as switched on (hard v v4), offsets
  1000/1013/1026/1039: 65-34, 5 unfinished (66% +/-10). Frozen as v5.
- 2026-11-17: hard v v4, 4 games alone on the machine, offset 1100: 3-1,
  1053 v 115 ms per decision.
- 2026-11-17: after the exact speed-ups, hard v v4, the same 4 games
  (offset 1100): 3-1 again, 263 v 50 ms per decision. `tools/bench.js`:
  same choice as v5 60/60, 271 v 721 ms on the same machine load.
- 2026-11-17: hard v hard:draftSmart=0, 100 games, seeds 301-350: 47-47, 6
  unfinished. (The ms/decision figures in that run were inflated by the
  machine being busy or asleep; ignore them.)
- 2026-11-19: hard (deployRoom 0.3) v hard:deployRoom=0, 40 games, seeds
  1-20: 22-14, 4 unfinished (61% ±16, so likely better, not yet proven).
- 2026-11-19: after adding the side edges to `deployRoom`, the same match:
  16-18, 6 unfinished (47% ±17). Taken together: no measurable effect on
  strength either way; the change is kept because it plays more sensibly.

Round-level planning: paused mid-way (2026-11-17)
-------------------------------------------------

Work on `PLAN-ROUND-PLANNING.md` was stopped by the designer partway through.
State at the pause:

- Baseline frozen: `tools/baselines/ai-v3.js` (the AI before any planner work).
- Step 1 done: `tools/positions.js` now has six "combinations" positions and
  runs a player's whole turn (`bids`, `prepare`, `seeds`, `--only=`). The
  suite loads its helper from the v3 baseline, not `ai.js`. Current AI
  (planner off): `8/8 positional, 3/6 combinations`. It fails pin-then-flank,
  order-matters and hold-a-command. Note from the agent that wrote them: the
  plan's wording for position 1 was backwards. Under these rules the flanker
  should arrive first, because its arrival gives the outflank dice to every
  later striker. The positions encode flanker-first. Position 6
  (hold a command) is the least certain of the six.
- Step 2 started: `planTurn` in `ai.js` (beam search over activations,
  branching opening attacks on every dice outcome). It is switched OFF
  (`DEFAULTS.planner: 0`); the game uses `chooseCommand` as before. With it on,
  one AI unit test failed (flank-charge test: it moved a spare unit first) and
  it went 1-3 against v3 in a 4-game smoke test. Not evaluated further; do not
  switch it on without running the positions and at least 100 games.
- Astra's review of the plan is saved as
  `docs-astra-review-round-planning.md`. Its main points, not yet acted on:
  back up expectation at dice nodes and maximum at decisions (partly done);
  value leaves after a cheap play-out of the enemy's turn rather than with
  `replyThreat` on an unchanged board; protect two-attacker combinations
  before pruning; and try a simpler targeted two-activation combination
  generator on top of `chooseCommand` before the full beam. That last
  suggestion has now been done (`comboChallenger`, see above; Astra's second
  review of it is summarised under "What has been measured").

Round play-out: on at hard level (2026-11-17)
---------------------------------------------

`playOut` / `roundValue` in `ai.js`. On for the hard level only
(`LEVELS.hard.playout`, `DEFAULTS.playout: 1`, `rollouts: 0`); normal and
easy play as v4. `hard:playout=0` gives v4.
For the leading options and for passing, the rest of the round is played
out (each side greedily takes its best single activation by `scorePlan`,
or passes) and the end-of-round state is valued with `evaluate` plus
next-round `replyThreat`. The opening keeps its exact expected value; only
the difference the rest of the round makes is estimated. `rollouts: 0` uses
typical dice in one deterministic play-out; `rollouts: N` averages N
play-outs with sampled dice (seeded streams shared across options, opening
dice stratified). With `playout: 1` the lookahead bonus is not added (the
play-out already contains the follow-ups) and `comboChallenger` uses the
same valuation.

Suite results (v4: 8/8 positional, 5/6 combinations):

    first version (typical dice, lookahead counted twice)   7/8, 5/6
    rollouts=0 (typical dice, no double count)              7/8, 2/6
    rollouts=6                                              6/8, 1/6
    rollouts=16                                             6/8, 4/6
    (fixture fix below, leafWin cap, exact opening outcomes:)
    rollouts=0, exact opening outcomes, typical after       8/8, 4/6
      same with leafWin=10 or 3                             8/8, 4/6
    rollouts=16, leafWin=10                                 7/8, 4/6
    rollouts=0, exact opening + carried dice gap           7/8, 5/6

`rollouts: 0` now branches every exact result of the opening and plays
each on with typical dice, while carrying the gap between each later
attack's true average value and its typical result (`playoutAdj`), as
`planTurn` does. Without that gap, a 73% rout later in the line counts as
certain: shooting the fresh unit first then looked better than finishing the
damaged one. `leafWin` (a smaller near-win bonus in play-out leaves) made
no difference on the suite. With the gap carried, the two remaining
failures are both the Master Tactician holding its command for the second
turn (archers wait instead of shooting; after a rout the second shooter
waits). Those may be fair choices; whole games decide. Cost: 50-400 ms
per decision, up to 2.2 s with two shooters (v4: 6-300 ms).

It is the only thing that passes hold-a-command, but it loses the flank
charge, pin-then-flank, order-matters, focus fire and strike-unmarked.
What the traces show:

- Typical dice are too crude: a typical rally removes exactly 2 strain,
  which cancels a typical attack, so positional terms decide.
- Sampled dice are too noisy: values near a win are heavy-tailed (a rout
  that brings the enemy one rout from defeat scores 20+), so 6 play-outs
  let a lucky pass beat a good shot. 16 is better but still loses
  positions and costs much more time.
- The greedy play-out lets the Master Tactician hold its command and rally
  after being hit. Astra agrees this is a legitimate choice, so
  "takes the flank charge" claims more than it should: it should compare
  flank v frontal charge only when the unit charges, or use a position
  with no hold-and-rally alternative. "Strikes the unmarked enemy now"
  needs the same review now that the enemy can spend its turn rallying.

Astra's advice (third review): replace this round's `replyThreat`
correction with the play-out and keep `replyThreat` only at the leaf for
next round (done); don't use fractional expected-strain states (routs and
rally caps make them misleading); sampling will not fix the greedy policy or
a weak leaf evaluation.

Next, in order:

1. Done: "takes the flank charge" now has P2 as Master Tactician passing
   first, so P1 has no second turn to rally in. Still passes for v4.
   "Strikes the unmarked enemy now" left as is: striking first is still
   right there (waiting lets v strike a with the unmarked die first).
2. Done: the leaf noise fixes above. Whole games v v4: three runs of 104
   (see the run log), 187-113 overall, about 62%. Switched on for hard and
   frozen as v5.
   Also added `resolveFirst` (0.1): play-outs with typical dice cannot see
   that dice rolled now are known before later activations are chosen, so
   an option that rolls dice now gets a small bonus. Without it the AI
   advanced a spare unit before taking a 99% rout (the unit test "takes a
   rout when one is on offer" failed by 0.02).
   The unit test "shoots a target in range instead of doing nothing" now
   gives P1 its only turn of the round (P2 is Master Tactician and passes),
   because as Master Tactician the AI now holds the shot for its second turn,
   which is a fair choice.
   Cost: was about 1.05 s per decision at hard; after the exact speed-ups
   below, about 0.26 s (v4 now 0.05 s) measured alone in Node. It runs in
   the Web Worker, so the page stays responsive. Not yet timed in a real
   browser.

Speed-ups (2026-11-17, after consulting Astra). All exact: `tools/bench.js`
shows the same choice as v5 on 60/60 positions, the 4-game timing match
repeats its result exactly, and the line-of-sight key was checked against
the direct engine call 400,839 times with no mismatch. In order of effect:

- `ai.js` `makeCache`/`pairGeometry`: per-position geometry (contacts, high
  ground, which attacks each pair could make) is kept by an exact key of
  terrain and every unit's place, facing, size, side and stats. Positions
  in one search mostly differ only in strain and markers, and each new state
  has new unit objects that the engine's own caches miss.
- `clearShot`: line of sight keyed only by the two units and the units near
  the segment between their centres (within the larger unit's radius plus
  the other's), so a move elsewhere doesn't recompute it.
- `engine.js`: `overlapping` rejects on bounding boxes first; `gapBelow`
  stops the separating-axis test at the first separating axis (also used by
  the pivot scan); `shotError` skips blockers whose enclosing circle clears
  the sight triangle; `pivotLimit` caches its scan by exact geometry.
- Play-out continuations and leaves memoised by exact state within one
  decision (`playMemo`); comboChallenger reuses round values already
  computed; contact tested once per pair; Error stack traces switched off
  while choosing (the engine rejects illegal actions by throwing).

Rejected as not exact: bounding-box pre-checks against the pivot clearance
(SAT gap over edge normals can be smaller than a bounding-box gap).

Still open for the play-out:

- At hard it fails two suite positions, both the Master Tactician holding
  its shot for the second turn (archers; second shooter after a rout).
  Decide whether those fixtures are wrong (as with the flank charge) or
  the AI overvalues holding; a game against a human will show which.
- Cost is now about 0.26 s. If more is needed, Astra's next ideas change
  decisions, so they need matches against v5: adaptive probing (start with
  4 options, widen near ties) and a shortlist of quiet moves per unit in
  the play-out policy (keep every attack and rally). Most time is now the
  play-out scoring every plan of every step (`scorePlan` -> `assess`) and
  `plansFor`.
3. Planner leaves in `planTurn` need the same play-out once it works.
4. The suites are nearly saturated; add positions from real games.

## Battle log toggle (2026-11-22)

The field tools bar has a log button (`#log-toggle`, key L) that hides
`#battle-log-panel`; `battleLogSpace()` then reads 0, so `fitTableToScreen`
gives the freed width to the board (at 1024x768 it grows from 484 to 590 px
tall). The choice is kept in localStorage (`seizeTheDay.battleLogHidden`).

## Bidding study (2026-11-28)

Fixed relative bids played against each other (normal AI, V5.1, 16 units, 60 games per pairing with sides swapped, `tools/match.js` with `normal:bidFixed=-k`; -1 = bid the most allowed, -2 = one under, etc.). Row's win rate, about ±12 points:

| row vs col | max | max-1 | max-2 | max-3 | max-4 |
|---|---|---|---|---|---|
| max   | – | 34 | 32 | 53 | 67 |
| max-1 | 66 | – | 33 | 47 | 64 |
| max-2 | 68 | 67 | – | 36 | 51 |
| max-3 | 47 | 53 | 64 | – | 60 |
| max-4 | 33 | 36 | 49 | 40 | – |

No pure strategy dominates: undercutting by one or two beats bidding the most, max-2 beats max-1, max-3 beats max-2, and max edges max-3 again, a cycle. Undercutting by four loses to everything. The equilibrium of this (noisy) table mixes max, max-1 and mostly max-3. Earlier: always bidding 1 wins 14% against the adaptive bid. So Master Tactician is worth one to three commands, which matches the design intent (low bids pay, but not too low). Raw results: `tmp/ai/rr*.txt`. The adaptive `chooseBid` still values MT with flat multipliers and loses 35% to always-max; a position-aware rebuild is the next AI step.

### Position-aware bidding (`bidSmart`, ai.js `masterWorth`)

`chooseBid` keeps its payoff matrix and mixed strategy, but Master Tactician's worth now comes from the position: a base of `bidMT` (1.6) command markers, plus the first blow when both sides can attack (`bidStrike`), Withdraw for engaged units losing their fight, mine to use and theirs denied (`bidEscape`), and pairs one or two moves from a charge (`bidClose`), capped at `bidCap` (3) commands. Normal AI, 60 games each, ±12: uncapped it won 27% vs always-max (old bidding: 35%); capped it wins **67% vs always-max** and **66% vs the old bidding** (`bidSmart=0`). Results: `tmp/ai/bb*.txt`, `tmp/ai/bc*.txt`. Not yet checked against max-1/max-3 or at hard level.

## AI speed and normal-level tuning (2026-11-28)

**Engine speed-ups (identical play, checked by fingerprinting whole seeded games):** `roomError` skips pieces whose enclosing circles are more than TOUCH apart before the exact test; `satGap`/`gapBelow` use an allocation-free `axisGap`; `rect` builds corners directly; `reach`/`centreGap` use `Math.sqrt` instead of `Math.hypot`. Normal went from ~170 to ~40 ms a decision.

**Normal level (`LEVELS.normal`):**
- `lookWidth: 0` (no one-activation lookahead; hard keeps 5): 132-125 against lookahead 5 over 260 games, half the time. Normal is now ~15-30 ms a decision; a 60-game `tools/match.js` run takes ~6 min.
- `weights: { approach: 0.006 }` (levels may now carry weights, applied before the caller's): 163-135 against 0.012 over 298 games.
- Tried, no gain: temperature 0 (49%) or 0.03 (52%); play-outs on 2-3 options (gain untested, 140-330 ms a decision, too slow); one-at-a-time sweep of threatNow, chanceNow, nextRound, routed, passMargin (none better; threatNow 0.6 clearly worse, 40%); Texel tuning (`tmp/texel/gen.js`, `fit.js`: 600 self-play games, fit sigmoid(K*evaluate) to the winner) gave strain 6.9, routed 0, chanceNow 1.3, winBonus 4.7: 161-138, no better than the approach change alone, and the two don't stack.
- Overrides for experiments: `temperature`, `levelPlayout`, `lookWidth` weights (e.g. `normal:lookWidth=5` is the old normal, with `approach=0.012`).

### Hard's time limit (2026-11-28)

Designer: normal must be fast (bulk AI v AI); hard is only for playing against and may take about 3 s an activation. `thinkMs` (hard 2500; weight override, 0 = no limit and reproducible): `chooseActivation` plays out the leading option, then passing, then the rest best-first, starting no play-out after `thinkMs`, drops options it didn't reach, and skips `comboChallenger` after 70% of it. Before: mean 0.9-1.8 s, worst 12-13 s (play-outs grow with the commands left; 7-8 commands took 5-9 s, combos up to 4 s). After: mean ~1 s, p90 ~2.6 s, worst ~3-3.7 s. V5.2, 40 games each, 3 at a time: capped vs unlimited 18-20 (47% ±16, less than half the time); hard vs normal 24-16 (60% ±15). Pondering during the human's turn was considered and not done: freehand moves and dice mean the position never matches a prepared one; the worker's caches already persist between calls.

### Cheaper play-outs (2026-11-28)

Play-outs were ~75% of hard's time: each step scores every plan of the side to act, and each score checks every unit pair.
- **Exact (identical play, fingerprinted with `tmp/prof/fph.js hard:thinkMs=0 5,6 3`):** pair caches use number keys (`pairKey`, ids interned by `idNum`) instead of a new string per lookup; the per-position pair-threat memo is gone (assess asks each pair once); `attackValue` is memoised per weight set on the numbers it depends on (pool, target number, reroll, exploding sixes, target strain, routs and routs needed). About 25% faster. Tried and dropped: carrying `rect`'s cached corners through `clone` (slower: a WeakMap write per unit copy).
- **`playLite` (hard's default, `weights: { playLite: 1 }`):** inside play-outs `plansFor` considers facings at the two nearest enemies only (and one aim point per chargeable edge, no ±45/90 turns), forward moves of full and half length, and backward full only. Another ~2x faster (3 rounds of seed 5: 32 s → 17 s; seed 6: 95 s → 22 s). Not weaker, capped at 2.5 s, 40 games each: lite vs full 23-17; lite with `probe=12` vs full 21-18. Confirmation on seeds 21-40, lite as the default: 19-21. Together 63-56 (53%): no weaker, and decisions average ~1.2 s instead of ~1.8 s under load. `hard:playLite=0` is the old play-out.

## V5.2 unit balance study (2026-11-28, paused overnight)

Stats synced from the sheet first (`node tools/sync-stats.js`: Lancers Drill 2 -> 1, Fanatics Melee 3* -> 5*).
`FALLBACK_DEFAULT_UNITS` in app.js NOT yet updated to match (tests/roles-stats.test.js will flag it).

Tools (new): `tools/balance/study5.js` (V5.2, 16-card games, 8 a side; `--mode=random` gives each side a random half of
the pool, picked in random order, with the AI placing terrain and deploying; `--mode=draft` lets the AI draft; every
seed is played twice with the armies swapped; `--terrain=normal|open|dense` = 5-7 (the 16 double-sided tiles; ~8.5 before 2026-12-09) / 3 / 14 tiles; `--set="Unit.Stat=v"`
overrides), `tools/balance/run5.js` (parallel chunks, skips finished chunks, so a stopped run resumes),
`tools/balance/analyse5.js runs5 <tag> [--pairs]` (logistic regression of the winner on unit-count difference; "lift" =
win-rate points for one copy instead of an average card, SE from the contrast, checked by a seed bootstrap; plus rout %,
activations per round alive, attacks, strain dealt/taken, charges, flank charges, withdraws, counter residuals).
Raw results in `runs5/` (gitignored). Normal AI: ~9 s a game alone, ~55 s under 18 jobs (14 cores): ~15 games a minute.

Baseline, normal AI, random armies, normal terrain, seeds 1-~985 (2053 games, 5 unfinished, mean 10.4 rounds, p1 50.9%):
lift (+-se): Bombard +16.5 (1.6; armies with it win 66%), Longbowmen +5.0 (1.6), Mounted Archers +3.9 (1.1), Crossbows,
Volley Gun, War Wagon ~+2, Cavalry/Lancers/Light Cavalry/Archers/Fanatics ~0, Infantry/Spears/Heavy Infantry/Light
Infantry -1 to -2, Halberds -3.1, Chariots -3.5, Handgunners -4.5, Heavy Cavalry -4.9 (1.1), Pike Phalanx -5.0 (1.6).
No single unit pair reached |z| >= 3. Drill 0 melee units are activated only ~50-60% of rounds alive (others ~80%).
(Correction: they CAN turn: a March that doesn't move gets one extra pivot, in the engine and planned by the AI, ai.js
`plansFor`; only a unit that also Shoots loses it.) Bombard: 28" range reaches the enemy zone from its own (zones are
24" apart), deals 11.3 strain and ~1 rout a game, takes 2.5. Seed bootstrap SEs agree (1-2 points).

Designer rulings after the baseline (2026-11-28): a Pace asterisk ignores slowing terrain in V5 (it did nothing, from
the V4 ruling of 2026-11-21); now `ignoresSlowing` is on for V5, hills entered included; test in v5-rules.test.js; rules
page note changed. So the baseline under-rates Archers, Light Infantry and Fanatics (the only Pace* units); the rest
stands. The partial open/dense/draft batches (old Pace rule) were moved to `runs5/old-pace/`.
`FALLBACK_DEFAULT_UNITS` now matches the sheet (all 260 tests pass).

Intended counters (designer: archers > infantry, cavalry > archers, infantry > cavalry, AP > high Def), tested on the
baseline with interaction terms I = nA(mine)*nB(theirs) - nA(theirs)*nB(mine) added to the regression (scratch script,
classes: shooters = Archers, Crossbows, Longbowmen, Mounted Archers, Volley Gun, Bombard, War Wagon; foot = Infantry,
Spears, Halberds, Heavy Infantry, Pike Phalanx, Fanatics, Light Infantry; cav = Cavalry, Heavy Cavalry, Lancers, Light
Cavalry, Chariots; AP = Halberds, Lancers, Fanatics, Crossbows, Handgunners, Bombard, War Wagon; high Def = Def 5+):
each cycle link alone +1.35 points per pair (z 1.9-2.0), but they share the signal (fixed army size); the whole cycle as
one term: +0.52 per pair (z 2.0), about 2.6 points for a one-sd matchup. So the cycle exists but is weak. AP > high Def
is the clearest: +2.3 per pair (z 3.7), Halberds > high Def +3.9 (z 3.1). Unit level: Cavalry > Archers +6.4 (z 2.7),
Infantry > Cavalry +5.3 (z 2.3), Archers > Infantry +0.5 (z 0.2: not working), Light Cavalry > shooters +3.1 (z 2.4),
Lancers > shooters -3.1 (z -2.4).


2026-11-29: designer nerfed Bombard to 2*/24 on the sheet; the sync also brought Cavalry Drill 1 -> 2 (fallback list
updated). Partial runs before these were moved to `runs5/old-bombard/`. Designer also asked for Handgunners 5*/8 (not yet on
the sheet): applied as `--set=Handgunners.Ranged=5*/8`. Current baseline tag: base4.

Still to do (finished chunks are skipped, so these resume): the new baseline (~2 h), then the three side batches
(~1.7 h together):
    node tools/balance/run5.js base4 1 1000 --jobs=18 "--set=Handgunners.Ranged=5*/8"   (and the same --set on the side batches)
    node tools/balance/run5.js open 20001 250 --jobs=6 --terrain=open
    node tools/balance/run5.js dense 30001 250 --jobs=6 --terrain=dense
    node tools/balance/run5.js draft 40001 250 --jobs=6 --mode=draft
then a hard-AI check (~40 seeds, `--level=hard`) to see whether Bombard's and the
Drill 0 units' results are AI artefacts, then one tweak run (e.g. `--set="Bombard.Ranged=3*/20;Pike Phalanx.Drill=1;
Heavy Cavalry.Drill=1;Handgunners.Ranged=5*/8"`), then the write-up.

### 2026-11-29: results written up
Full report, with tables, method, caveats and suggested fixes: **docs/balance-study-v5.2-2026-11-29.md**.
base4 (2000 games) plus open/dense/draft side runs (500 each) are complete; hard-AI run `hard` (seeds 50001-50200) was
in progress when it was written. Headline: Longbowmen +7.1, Mounted Archers +5.0 (robust in every setting) too strong;
the four Drill 0 melee units (Chariots -5.0, Pike -4.8, Heavy Cavalry -3.5, Heavy Infantry -2.9) too weak, because they
rarely get to charge. Suggested first fix run: Drill 0 -> 1 for those four, Longbowmen 4/16, Mounted Archers 3/12
(command in §8 of the report). Also fixed: AI crash placing terrain when the coarse grid had no legal spot (dense
terrain); ai.js and engine.js legalActions now fall back to the finer grid (step 1.5) like the engine does.
Hard-AI run `hard` (400 games) finished and is in §4.4 of the report: gaps roughly double under the hard AI (Longbowmen
+16.9, Pike Phalanx -12.7); Chariots/Heavy Cavalry are about even there, so the suggested first fix run is now
Longbowmen 4/16, Pike Phalanx Drill 1 + Melee 4, Heavy Infantry Drill 1, Mounted Archers 3/12 (normal AI seeds 1-1000,
then hard AI seeds 50001-50200). study5.js now records `rejected`/`rejectedWhy` (AI actions the engine refused): 0 so far.

### 2026-11-29 (later): sheet tweaks, same-army test, quick screen
- Designer sheet tweak 1 (Infantry Drill 2 qty 3, Cavalry Drill 1, Archers 3/14, Crossbows 2*/14, Mounted Archers Drill 2
  3/10, Handgunners 5*/8, Bombard Speed 2, Longbowmen removed): runs `sheet5` (2000 normal) and `sheet5hard` (400 hard),
  report section 4.6. Weak with both AIs: Chariots, Pike Phalanx, Heavy Cavalry, Heavy Infantry. Strong with both: War Wagon,
  Volley Gun, Fanatics. AIs disagree on Bombard, Lancers, Halberds, Handgunners.
- New same-army test: `study5.js --mode=mirror --test="Unit.Stat=v;..."`, analysed by `tools/balance/mirror5.js runs5 <tag>`
  (report section 8). Check run `mBombardS0` (Bombard Speed 0 v 2, 300 games): Speed 0 costs -5.2 +-2.8 points.
  `mNull` (no change) is the null check.
- Designer sheet tweak 2 (Archers 4/14, Crossbows 3*/14, Heavy Cavalry 12/0/7, Pike Phalanx and Chariots removed; 30-card
  pool): app.js fallback regenerated, 261 tests pass. Quick screen `sheet6` = 500 normal games, seeds 1-250.
  Previous CSV saved as runs5/csv-sheet5.csv.

- **How-to guide for the balance tools (for other sessions): `tools/balance/README.md`.** Also added there:
  `tools/balance/bootstrap5.js` (seed-cluster bootstrap SEs) and `tools/balance/counters5.js` (class counter tests),
  formerly scratch scripts.
- `sheet6` quick screen done (report section 4.7): guns and wagons +5 to +6 (Volley Gun, War Wagon, Handgunners, Bombard);
  Heavy Cavalry still -3.3 despite Speed 12 / Melee 7 (Drill 0: rarely charges), Heavy Infantry -3.8, Spears -4.0.
- Designer ruling: no Drill 1 for Heavy Cavalry / Heavy Infantry (they would be removed first). Fixes must keep Drill 0.

### 2026-11-29 (evening): loose-formation pass-through, Withdraw faces the enemy only
- New V5.2 rule (designer): units in loose formation (Def*) can pass through and be passed through by friendly units, as
  long as there is room to do so fully. Applies to March, Charge and Withdraw. Engine: `moveLimitV5` `crossings`
  (GUIDED-PLAY.md has the details); tests in tests/v5-rules.test.js; rules page updated. Off switch for studies:
  `createGame({ loosePassage: false })` / `study5.js --no-loose-passage`. The designer hopes Light Infantry will be used
  as a missile screen. study5 now counts `passes`, `passedBy` and `screens` (blocking an enemy shooter's sight line
  to a friend, checked at the start of each round) per unit.
- Withdraw now follows the rulebook: front edge flush against the enemy, then March backwards at half Pace. The
  facing-away option is gone (engine refuses `facing: 'away'`; one Withdraw button).
- Runs `loose1` (rule on) and `noloose1` (rule off), 500 normal games each on seeds 1-250, both with the new Withdraw.

## Range markers (2026-11-29)
- Right-click (a right press that does not pass the drag threshold; a right-drag still draws a ruler) anywhere on
  the battlefield drops a small private range marker (orange crosshair, `#range-markers` in
  `#ui-layer`); right-clicking within ~14 screen px of one removes it. Local only (not sent to the peer, not saved),
  cleared by `resetTableTools()`. Rulers snap to a marker before unit edges (`snapRulerPoint`). Code: `toggleRangeMarker`,
  `nearestRangeMarker`, `clearRangeMarkers` in app.js; styles in field-interface.css; noted in the Controls help.
- Result (report section 4.8): AI passes through about 1.2 times a game (mostly Light Cavalry, Light Infantry, Mounted
  Archers), but screening did not increase (blocked sight lines 5.3 -> 5.1 a game). Light Cavalry -0.8 -> +5.2.
  To see screens in AI games, the AI would need to value them (it plans one activation at a time).

## Unit links (2026-12-08)
- Designer asked, with V5.3 Straight Charge in mind: right-drag from one unit and release on another draws a line
  between them that follows both units until right-clicked. Since the aim-line change (same day) it is the charge
  measure: from the first unit's front-edge centre towards the second's centre, up to its outline (`aimLine`), amber
  when it meets the second unit's front (front-only charge), else green; it was the closest points at first. A right-drag
  that starts inside a unit records `rulerDrag.fromUnit`; while it is over another unit the draft ruler shows the
  closest-points line in green (`#ruler-draft.linking`); released there, it becomes a link (`unitLinks`, drawn in
  `#unit-links` in `#ui-layer`) instead of a ruler. Released anywhere else it is an ordinary ruler, as before. Links
  are redrawn in `refreshPinnedRulers` (so on every move, rotation, render and field animation), show the gap in
  inches, and vanish if either unit leaves the board. A right press within ~10 screen px of a link removes it (checked
  before the ruler/marker handling). Local only, not saved, cleared by `resetTableTools()`, not by Clear rulers. Any
  number of links. Alt held while dragging skips linking. Geometry: `E.geometry.closestPoints` (exported for this).
  Code in app.js (`unitElementAt`, `unitLinkPoints`, `addUnitLink`, `removeUnitLinkAt`, `clearUnitLinks`); styles in
  field-interface.css; noted in the Controls help. Checked in the browser with synthetic pointer events; no unit test.

## Keyboard (2026-11-30)
- Z, Ctrl+Z and Cmd+Z undo; ? opens the Controls help (app.js keydown handler).
- Escape steps back one thing per press: closes a dialog, then leaves Ping/Ruler mode (app.js Escape listener), then
  clears a chosen order or target (guided-play.js keydown, which yields while a tool mode is on), then deselects.
- Considered and dropped by the designer: Q/E to turn, Shift as the coarse step, number keys for orders/bids, M for
  Ruler, Shift+N for previous unit, changing mouse-wheel rotation.

- 2026-12-06 (V5.3 PDF rebuilt): `rulebook/Seize-the-Day-Rulebook-V5.3.pdf` reprinted from index-v5.3.html (10 pages,
  3.1 MB, with today's withdraw and hill pictures; reprinted again after the designer removed the unit cards). New `tools/rulebook/shrink-pdf.py` replaces the old pypdf JPEG step:
  pictures scaled to 300 dpi at printed size (several were printed at 400-500 dpi), JPEG q88 4:4:4, card alpha kept as
  a mask (the old step dropped it). Worst picture PSNR against the raw print: 37.8 dB.
