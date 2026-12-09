Rules-enforced play
===================

The site is a computer game, not a sandbox: every draft pick, bid, move, pivot,
attack and rally goes through the rules engine, and illegal orders are refused
with the reason.

Architecture
------------

- `engine.js` — headless rules engine (`SeizeEngine`). Pure functions over a
  plain JSON state; no DOM. Dice come from a seeded generator kept in the state,
  so the same state and action always give the same result.
  - `createGame(options)`, `apply(state, action)` (returns a new state, throws
    with a readable message if illegal), `legalActions(state)` (sampled list for
    an AI or for fuzzing), `unitOptions(state, unitId)` (move limits, charge
    targets, pivot limits, shoot/strike targets with odds), `attackPreview`.
- `guided-play.js` — the game client. Holds the engine state, redraws the board
  from it after each action, and turns board gestures into engine actions.
- `app.js` — tabletop renderer, lobby, saving and PeerJS networking. It calls
  the client through a handful of hooks (`canDrag`, `constrainDrag`,
  `dropPiece`, `constrainRotation`, `dropRotation`, `tap`).
- `battle-ux.js` — pure movement/charge preview geometry, rotated-card ruler
  snapping and live AI order descriptions. Target route checks sample facings
  every 5 degrees plus target bearings. Highlighted charge targets use the
  engine's exact pivot and move checks. Extra Pivots that spend the action are
  excluded.

- `ai.js` — the AI opponent (`SeizeAI`). For each unit it proposes whole
  activations (charge, shoot, advance, withdraw, face, rally, hold), has the
  engine validate them, and scores the outcomes using the exact dice odds. It
  looks one further activation ahead, bids from a small payoff matrix, and
  drafts and deploys by simple heuristics. It names no units and hard-codes no
  stats. It only sees `SeizeEngine.observe(state, player)`: no dice seed, no
  opponent bid, no terrain below the top tile. `ai-worker.js` runs it off the
  main thread. At hard level it also plays the rest of the round out before
  choosing; geometry answers are cached by exact unit positions to keep that
  fast (see HANDOVER.md, "Speed-ups"). Engine geometry caches must stay exact:
  they may never change a rules answer.
  Hard's play-outs (one per candidate activation) are independent, so
  `ai-worker.js` starts up to 8 nested helper workers and hands them out
  best-first (`SeizeAI.chooseParallel` / `runTask`), up to hard's 4.5 s budget.
  The parallel path must choose exactly what `SeizeAI.choose` would with the
  same play-outs (`tests/ai-parallel.test.js`); if helpers fail it falls back
  to `choose`. Node tools use `tools/perf/pool.js` (worker_threads) for the same.
- `tools/bench.js` — times the hard AI on 60 fixed positions and counts how
  many choices match a frozen version.
- `tools/rules-compare.js` — AI-v-AI games under `--rules=classic|reform` with a
  breakdown of activation kinds and per-unit results; `tools/rules-merge.js` merges runs.
- `tools/selfplay.js` — tournaments (`--rules=reform` for the variant) between AI versions and baseline bots:
  `node tools/selfplay.js 20 hard brawler`, or with weight overrides such as
  `hard:approach=0.03`. Add `--verbose` to print each decision.

- `game-record.js` — game records (`GameRecord`), shared by the browser and Node. A local game (against the AI
  or on a shared screen; not online games) is logged from its first state: the `createGame` options with an
  explicit seed, the starting state, then every engine action applied, in order, with who made it (`by`,
  `actor` human/ai), phase, round and command window, the review flags it was applied with, the engine log
  lines it added, a checksum of the state after it, and for the AI's actions its `choose()` note and top
  options with scores (`top`, from `chooseActivation`). Because the engine is deterministic, start + actions
  rebuild every position exactly; the checksums prove it. guided-play.js records in `act()` (every step) and
  `beginRound()` (both bids), after the undo snapshot is taken; the board save carries `recId`/`recLen`, so an
  Undo or a reload cuts the record back to match (taken-back actions move to `undone`). A game saved before
  recording existed, or whose record no longer matches, is logged from its current state (`create: null`).
  Records live in localStorage (`seize-the-day-record:<id>`, index `seize-the-day-records`, newest 8 kept).
  The **Notes** button (page icon in the toolbar under the orders panel; also on the end-of-battle screen)
  opens a dialog listing every turn — a draft pick, a round's bids, an activation, a pass — with the engine's
  lines and the AI's reasons, and a note box on each, plus one for the whole game. Notes are stored on the
  first action of their turn (`entries[i].notes`, game notes in `notes`). **Download log** saves the record
  as JSON (with the final state's checksum); earlier games can be downloaded from the dialog's footer.
  Game names (2026-12-07): every game gets a short name (`rec.name`, default the date plus a letter, e.g.
  `2026-12-07-a`), changeable in the Notes dialog. When the page is served by `tools/serve.py` (Start Seize the
  Day.bat, or the `.claude/launch.json` dev servers), each save also POSTs the log to `/api/logs/<name>`, and the
  server writes `logs/<name>.json` in the project (names: letters, digits, `-`, `_`; a name another game already
  has is refused with 409; a rename removes the old file). `rec.savedAs` is the name last written. On any other
  server (the published site) the POST fails once and saving to the project is switched off for the page; the
  dialog says so, and Download log still works.
- `tools/replay.js` — `node tools/replay.js <log.json | game name> [--to=N|R:T|rR|end] [--quiet] [--state=out.json]`
  (a game name finds `logs/<name>.json`; `--list` lists the saved games) replays a log through `engine.js`, printing each action with its lines, AI reasons and notes,
  and checking every checksum (exit code 2 on a mismatch). `--to` stops before action N, before round R's
  window T (0 first, 1 middle, 2 final), or before round R's first order; stopping early runs the current
  hard AI there with `AIDEBUG=1` (or `--ask=p1|p2`, `--level=`; `--no-ask` skips it). In code:
  `require('./tools/replay').stateAt(log, index)` gives the state after `index` actions (for `tools/scenes.js`
  and other position tools). Tests: `tests/game-record.test.js` (AI-v-AI game recorded, replayed, compared).

Online games still send whole board snapshots after each action; the engine
state travels inside the snapshot. Bids stay on each player's own machine until
both are in.

Choose **Auto-draft both sides** from the deployment panel to finish drafting
and go straight to initiative bidding.

Movement planning and feedback
------------------------------

Select a unit on the field or in the roster. **N** cycles through fresh units.
The available order buttons highlight what you can do on the battlefield.
Drag the unit to move. To turn, select it and drag the ↻ handle behind it (it
moves in front when the unit's rear is at the board edge). Choose **Reform** before turning to
spend the action on a Reform. Select an outlined enemy twice to preview and
confirm an attack. **Undo** or **Z** reverses moves and pivots before a roll,
phase change or an online turn handoff.

**Undo** sits at the battlefield's bottom-left corner (just under it when there
is room). Movement outlines show how far the unit can advance or withdraw. Dragging
previews the destination, and the unit lands there at once on release; only the
computer's moves are animated. Drag the ↻ handle
to pivot and see the movement corridor update with the facing. The ruler snaps to
rotated card edges and reads to 0.01 inch. Unit profiles are in the sidebar. Hover
over terrain to read its rules.
The left sidebar shows the next action. The battle log on the right shows enemy
orders and previous results.
Shooting tracers, impact rings and strain text show attack resolution on the board.
An inspected enemy unit shows dashed circles about its centre instead of its lane boxes:
charge reach (Pace plus half the card's depth) for every enemy, and shooting reach (range
plus half the card's depth, since range is measured from the front edge) for an enemy that
can turn (Drill above 0, or any unit where Reform exists). They are clipped at the board
edge (`drawReachCircles`; app.js then skips its forward shooting arc, `GuidedPlay.drawsReach`).
A shooter that can't turn keeps its forward arc. Your own units always keep their boxes and
arc. The V4 front lines
stop where they leave the charger's reach.
Select an enemy unit to inspect its firing range, movement corridors and charge
targets during either player's turn. Unit names use smaller labels with
the shared card maker icons centred above them. `TEXT-EDITING.md` maps page text
to its source files.

Rules interpretations worth checking
------------------------------------

- Rules variant `rules: 'reform'` (chosen on the landing page, see HANDOVER.md): no Rally;
  Reform action turns up to 180 degrees with pivot clearance; pivots only in a Move
  (a pivot with no action yet starts one); a charge needs every pivot before moving.
- Rules variant `rules: 'v3'`: Reform, plus a run of consecutive pivots may pass through
  units, impassable terrain and the edge (only the facing after the last pivot must be clear;
  Reform is one turn, so it must end clear). Unlike the Reform Variant, Pace-asterisk
  units can't pass through friends.
  Shooting needs one clear line from the shooter's front-edge centre to the centre of a target edge that faces the shooter (the target blocks too); no cover modifier.
  Rally removes 1 strain (allowed while touching an enemy); a pivot before moving keeps the charge, one after starting to move loses it; a unit with 5+ strain can't attack (no Shoot, Strike or charge).
  No combat modifiers (no outflanking or height dice); a unit can only strike (or charge) enemies touching its front; hills slow units entering them, but not a unit that starts its Move on one.
- Rules variant `rules: 'v4'` (added 2026-11-21; text in `game-rules-v4.html`, from the
  Google Doc in `rules url.txt`). Built on V3, so `v3Rules(s)` is true for it too: same
  pivoting through obstacles, sight line and lack of dice modifiers; MT units may
  begin a Manoeuvre in contact with a pivot. Differences, each behind an engine helper:
  - no Reform (`reformAction`) and no Rally (`rallyAllowed`), so a Mobility 0 unit can never turn;
  - no 5-strain limit on attacking (`spent` is V3-only);
  - hills don't slow (`hillsSlow` is V3-only);
  - 6s roll no bonus dice (`explodingSixes`; `strainDist(pool, tn, explode)`);
  - a Pace asterisk does nothing (`ignoresSlowing`; designer ruling 2026-11-21, and the
    sheet has since dropped Light Infantry's asterisk);
  - Pivots never rule out a charge (designer, 2026-11-21, later): `canCharge` in `moveLimit`
    ignores `pivotedInMove` for V4. But a charger with no part behind the line extending
    the target's front edge can only charge that front (`behindFrontLine`, `chargeFrontOnly`;
    judged where the charging move starts, after any pivots; a corner on the line isn't
    behind it — my reading). A charge that would meet only flanks it may not charge stops
    short, with a reason. Guided play draws each nearby enemy's extended front line
    (dashed) and a gold front edge where only the front can be charged (`drawChargeFaces`).
  - Strike (and charge contact) may be against any touching enemy, front or flank
    (designer ruling 2026-11-21; `canStrikeAt` keeps V3's front-only test for `'v3'` only);
  - Shaken (`shaken`): a unit can't strike while an enemy's front edge (corners included)
    touches its flank and that enemy isn't touching another unit of the Shaken unit's side
    (any contact: front, flank or rear). Designer, 2026-11-21; it replaced "unless that
    enemy is Shaken itself", so there are no chains or loops to settle any more.
    `unitOptions(...).shaken` drives a panel note.
  - "Turn to face" (an MT unit pivoting out of and back into contact) is not modelled:
    designer ruling 2026-11-21. Only a charge brings a unit into contact.
  - The shooting "whole target in front of the shooter" check is kept from earlier
    versions though the V4 text doesn't mention it.
- Rules variant `rules: 'v5'`, shown to players as V5.2 (V5 added 2026-11-26, replaced by V5.1 on 2026-11-27 and by
  V5.2 on 2026-11-28; text in `game-rules-v5.html`, from the V5 Google Doc plus `docs/rules-v5.1-2026-11-27.txt` and
  `docs/rules-v5.2-2026-11-28.txt`; landing button "V5.2";
  the internal name stays 'v5' so saved games still load). V4's shooting, Shaken, dice and terrain (`v4Rules(s)` is true
  for it; V4-only movement rules test `v4Only`), hills slow units entering them again (`hillsSlow`), and new movement
  (`v5Rules`):
  - Engaged = touching any enemy. Engaged units may only Strike, or Withdraw (Master Tactician, touching just one
    enemy). Rulebook (designer, 2026-11-29): one `withdraw` action lines the unit's front edge up flush against the
    enemy's edge it touches, centred on the midpoint of where the two edges meet, then marches straight back, half
    Pace, as far as it can. The facing-away option of 2026-11-27 (`facing: 'away'`, march forwards at full Pace) is
    gone: `withdrawPlan` refuses it. It also refuses if the lined-up unit would touch anything but that enemy, overlap
    that enemy, or not end out of contact. Afterwards it may still pivot as a March allows. `unitOptions(...)` gives
    `withdraw` (enemy ids it can withdraw from) and `withdrawWhy` (the reason when it can't); `withdrawAway` is kept,
    always empty. The panel has one "Withdraw" button.
  - V5.2 loose formation (designer, 2026-11-29): any move (March, Charge, Withdraw) may pass through a friendly unit
    when either of the two has a Defence asterisk, but must end clear of it. `moveLimitV5` leaves such friends out of
    the blockers and returns them as `crossings` (inches where the unit can't stop: from 1 px before it touches to
    1 px after it clears). The move stops before a crossing it can't finish. `apply` refuses a move that ends in one;
    `legalActions` skips those distances; the drag in guided play holds the unit short of the friend until it is
    dragged clear ("Drag farther to clear ..."). A charge's final pose still may not touch any unit but its target.
    Pivots are unchanged. The AI also tries stopping just past each friend. `createGame({ loosePassage: false })`
    (state `noLoosePassage`) switches the rule off for balance studies (`study5.js --no-loose-passage`).
  - V5.2: March, Shoot or both, in either order (`canShootNow`). The activation records `shot` and, when the Shoot
    came after a March, `marchDone` (no more moves or pivots). Shooting first leaves `action: 'shoot'`; a later move
    or pivot turns it into a March that can't charge (`moveLimitV5` `canCharge` needs `!act.shot`). No extra pivot
    once it has shot (`pivotsAllowed`), and a unit that used the extra pivot can't shoot. A Charge or Withdraw can't
    shoot. The panel needs no new buttons: Shoot shows after a March, Move after a Shoot. Enemy shooters' reach
    circles are Pace + Range in V5.
  - March = the existing `move`/`pivot` actions: up to Mobility pivots at any point (after one it carries on relative
    to its new facing); one more pivot if it doesn't move (`pivotsAllowed`; using it ends moving, `extraPivotUsed`).
    No contact with anything, so moves stop `STANDOFF` short of units, impassable terrain and the edge
    (`moveLimitV5`). Pivots may not touch anything, so a unit already touching something can't pivot.
  - Charge = a forward `move` whose first contact is an enemy (its target), after any pivots and moves.
    `chargeEdges` (line from the charger's front-edge centre at `act.startPose` to the target's centre, the same
    `lineThroughFront` test V4 uses) gives `[0]` if it passes through the target's front edge (front corners included),
    else every edge (designer, 2026-11-28, replacing "only the edge it crosses; either at a corner"). The contact point
    must be on an allowed edge (`contactPoint`); at a corner the smaller hinge with room wins. Then the charger hinges about that point until
    flush (`hingedTo`) and slides along the edge towards its centre (`slideToCentre`). Room (`roomError`): no touching
    any unit but the target, impassable terrain or the edge, and no overlapping the target. If after the slide its
    front shares no more than `CORNER_ONLY` (0.5 px) of the target edge (`sharedEdge`), it only touches the corner and
    the charge is refused (rules doc 2026-11-27). Free strike only at the target (`act.chargeTarget`).
  - Deployment: a unit may not be deployed touching another unit (`deployError`; older rule sets only forbid
    overlap).
  - Army size: 16 units (and 16 terrain cards) is the default since the rules doc of 2026-11-27; 12 is the shorter
    option. Stored under the localStorage key `seize-the-day-army-size-v2`.
  - Bid range (launch-page option, any rules): bids run 1 to the units left by default, or are capped at 4 or 6
    whatever the army size (`s.bidCap`, `E.bidMax`; localStorage `seize-the-day-bid-cap`).
  - No Reform (`reformAction` is false).
  - Flank attack: a strike on the target's flank (`touchesFlank(target, striker)`) rerolls each miss once
    (`attackPreview` `reroll`/`rerollNote`, `strainDist(pool, tn, explode, reroll)`, `rerolls` in the attack event).
  - Guided play: `drawChargeFaces` draws the start line to each enemy in reach, gold with a gold front edge where only
    the front may be charged, green where any edge may; the AI flags a flank threat when `chargeEdges` has more than
    one edge, and aims only at allowed edges facing the charger. The panel
    offers the Withdraw button.
- Rules variant `rules: 'v53'`, shown as V5.3 (experimental, designer in chat 2026-11-29; no rules doc yet; the rules
  page link still opens `game-rules-v5.html`). V5.2 with two changes; `v5Rules(s)` is true for it (`isV5`), and
  `v53Rules(s)` marks the differences:
  - Charge: no hinge, no slide, no pivot afterwards. `chargeAt` returns the pose where the charger first touches,
    at its own angle (corner contact allowed; the corner-only refusal is V5.2's). The contact must still be on an edge
    `chargeEdges` allows, and the pose may touch no other unit (`roomError`). Pivots before contact are a March's.
  - Withdraw: no Withdraw order (`withdrawPlan` refuses; `unitOptions` gives `withdraw: []` and `withdrawFree`). An
    engaged unit of the Master Tactician that hasn't done anything else may March as usual (`freeWithdraw` opens
    `moveLimitV5` and `pivotScan` to it): Pace forwards / half back, Mobility pivots, can't switch direction, can't
    touch anything new. Its pivots may turn away from (not into) the enemies it touches (same test as V4's). Its first
    move or pivot sets `act.withdraw`; the activation can't end until it touches no enemy (`withdrawUnfinished`;
    Undo backs out). No minimum per move: a later pivot may be what frees it. Any number of touching enemies
    (designer confirmed 2026-11-29). No Strike, Shoot or Charge once it has started (confirmed).
  - Panel: a note "Strike, or Withdraw: drag or pivot the unit to March out of contact" replaces the Withdraw button.
  - AI (checked 2026-11-30): plays V5.3 through the V5.2 ideas (`v5Rules`); every plan is checked and scored by the
    engine, so angled and corner charges and their Shaken/flank effects are valued correctly, and the ordinary facing
    and move plans already include Withdraws (an engaged MT unit's plans that end touching are dropped). Two V5.3-only
    plan sets exist behind weights, both off because they measured no gain: `v53Escape` (turn away from each touching
    enemy / about face, then forwards or back, full or just clear, then face the nearest) and `v53Aim` (more charge aims
    along each edge, also mid-March). See the HANDOVER run log, 2026-11-30 (V5.3 back on the site).
- V5.3+ terrain and Shaken (designer 2026-12-03, chat only), for every rule set where `v53Rules(s)` holds:
  - Slowing only on entry (2026-12-03): reverted by the designer 2026-12-06. Slowing terrain slows a unit in it whether
    it starts there or enters; `hillsOf` records only hills again (a hill slows only a unit entering it, as in V5.2).
  - Rough terrain Shaken and high-ground Shaken: both withdrawn by the designer 2026-12-05 (`roughShaken`, the
    `below` reroll and the V5.3-only `startHigh` at activation are gone). Shaken in V5.3+ is the flank rule only.
  - Trapping: only the Master Tactician's engaged units can March out of contact (`freeWithdraw`); any other engaged
    unit can only Strike, whatever it touches. (2026-12-05 to 12-06 a unit touching only enemy flanks or rears could
    also get away; the designer reverted that on 2026-12-06.)
  - Reroll: in `attackPreview`, V5.3+ rerolls misses when the target is Shaken (shots and strikes), and no longer for a
    flank strike as such. `rerollNote` says why; the log says "rerolling misses (target Shaken)".
  - AI: `pairGeometry`'s rough threat uses the same reroll condition (`shakenVs` = target Shaken); the plan search goes
    through the engine. Tests: tests/v53-terrain-shaken.test.js.
- Rules variant `rules: 'v53m'`, shown as V5.3 Multi-Edge (experimental, designer 2026-12-08, chat only): V5.3 with flanks
  replaced. Shaken = two or more enemy fronts (touchesFront) touch the unit, unless one edge is touched by all of them (frontContactEdges: a shared
  stretch counts on that edge; a contact only at a corner counts on both edges joining there, designer 2026-12-08;
  `s.cornerRule = 'anyEdges'` / `'frontRear'` give the earlier options 1 and 2), ignoring an enemy that another unit of the same side
  touches with its front (multiEdgeHolders). Charges may meet any edge (chargeEdges with state).
  Designer 2026-12-09: no declared charge target (a charge stops at its first enemy contact and may end touching
  several enemies; its free strike may be against any enemy it touches: chargeTargetOnly), and slowing terrain slows a
  unit entering it, not one that starts its activation in it (hillsOf/slows). Everything else is V5.3.
  Rulebook: rulebook/index-v5.3m.html (wording: Shaken while enemy fronts touch two or more of its edges; a corner-only
  enemy counts as either of that corner's edges, the defender's choice, changeable at any time).
- Rules variant `rules: 'v53h'`, shown as V5.3 Placed Charge (experimental, designer 2026-12-09, chat only; four
  versions that day, see the HANDOVER run log): V5.3 with only the Charge changed. `v53Rules(s)` is true for it,
  `placedCharge(s)` marks it.
  - Designer's text: legal edges as in V5.3 (front only if the line from the charger's front-edge centre to the target's
    centre crosses the front, else any edge). The charge must end its move touching a legal edge, or one of its corners;
    it may touch other parts of the target as well. Then place your unit flush against that edge, with the two points
    that first touched as close together as possible. If there's no room to do that, or only corner-to-corner contact is
    possible, the charge is not allowed.
  - Engine: legal edges from `chargeEdges` at `act.startPose` (before pivots), unchanged. The move into contact is V5.3's
    (moveLimitV5's first hit). `chargeAt` then calls `placeChargeAt`: `contactPoints` lists where the charger's front
    edge meets the target (target corners on it, its front corners on the target); the contact must include a point on a
    legal edge (a stretch or a corner). The charger is turned about the mean of those points, kept in place on its own
    front edge (`hingedTo`), to `flushAngle`: the two points that touched stay together. Only if that place has no room
    (`roomError`: nothing but the target touched, the target not overlapped) or shares no more than `CORNER_ONLY` of the
    edge is it slid along the edge, the least that fixes both (stepped 1 px outwards each way, refined to 0.05 px).
    Otherwise no charge, and the March stops short as usual with the reason.
  - Choice (designer 2026-12-09): when the contact reaches more than one legal edge (two at a corner; flank, front and
    rear when a flush flank contact overhangs both corners), the charger chooses. `placeChargeAt` returns every edge that
    can be placed as `options` (smaller turn first); moveLimitV5's `charge.options` [{edge, pose}] when there are two or
    more; the `move` action's `chargeEdge` picks one (default: the first), refused if it isn't an option or the move
    isn't the whole charge. legalActions lists each. AI: plansFor tries each (planKey includes `chargeEdge`). Board:
    `askChargeEdge` holds the charge in `pendingCharge` after a drag or Up key into it; `drawChargeChoice` outlines each
    place with its edge's name; the panel offers one button per edge and Cancel (Escape cancels too).
  - App's readings: nothing between the contact and the placed pose is checked; placement isn't movement (no Pace, slowing or path check), like V5.2's
    slide.
  - Effect on the open problem (HANDOVER, v53s entry): a Mobility 0 charger facing a flank square-on whose centre line
    crosses the front runs flush into the flank while touching the front's corner, so it is placed on the front.
  - Tests: tests/v53h-rules.test.js. Button "V5.3 Placed" under `game.html?options`.
- Rules variant `rules: 'v53n'`, shown as V5.3 No-Pivot Charge (experimental, designer 2026-12-09, chat only): V5.3
  with the Charge changed and no Withdraw. `v53Rules(s)` is true for it, `noPivotCharge(s)` marks it.
  - Designer's text: players can't pivot at all when charging, even at the start; they can make contact with whatever
    edge they touch, regardless of where they started.
  - Engine: in moveLimitV5 an activation with any pivot (`act.pivots`) can't charge, so its March stops short of the
    enemy and says why; `chargeEdges(from, target, s)` returns all four edges. Contact is V5.3's (ends where it first
    touches, corners included).
  - App's readings: a pivot and back still counts as a pivot; stopping part-way and going on straight is one straight
    run, so it may still charge; a pivot in an earlier activation doesn't matter. Kept from V5.3: range is Pace (4" through
    slowing terrain).
  - Two enemies (designer, 2026-12-09): a charge may end touching more than one enemy. All of them are charged
    (`charge.targets`, with `charge.edges` by id), and the one free strike is against any of them (app's reading).
    A friend, impassable terrain or the edge in the way still refuses it.
  - No Withdraw (designer, 2026-12-09): an engaged unit can only Strike, the Master Tactician's included (`freeWithdraw`
    is false, so no move or pivot either). The AI's Master Tactician bid value drops its escape part (`masterWorth`).
  - Board: no gold front-only edges or lines; an enemy's charge reach is drawn as a straight lane (Pace long), not a circle.
  - AI: rough threat (pairGeometry) counts only what `moveLimit` can charge straight ahead; tempoPair adds an
    activation to turn when an edge in reach isn't faced; pivot-then-charge plans (v5Aim, midCharge) are skipped. Not tuned.
  - Tests: tests/v53n-rules.test.js. Button "V5.3 No-Pivot" under `game.html?options`. Rulebook:
    rulebook/index-v5.3n.html; the home page's Rulebook link points to it while this variant is chosen (setRules).
- Rules variant `rules: 'v53s'`, shown as V5.3 Straight Charge (experimental, designer 2026-12-08, chat only): V5.3
  with only the Charge changed. `v53Rules(s)` is true for it, `straightCharge(s)` marks it.
  - Designer's text: at the start of the charge, measure the distance between any two points of the units; no more than
    the charger's Pace and it is in range, never measured again. If the line crosses slowing terrain, speed is reduced
    as usual. Legal edges as usual. The charger may pivot up to its Mobility times, then moves straight forward into
    contact with a legal edge; once moving it can't pivot. If it can't make contact without hitting an obstacle, it
    can't charge that unit. Purpose: make possible and impossible charges easier to see.
  - Designer, 2026-12-08 (third revision, current): the aim line, to the target's centre, may cross nothing but the
    target: not the charger itself (so a target whose centre is behind the charger's front edge can't be charged: rear
    charges, and also targets level with a flank), not another unit, not impassable terrain. Slowing is judged on the
    line again (its measured part, up to the target), not the lane. The charger may pivot once at most, and not with
    Mobility 0 (designer's "pivot up to once, max Mob", read as min(1, Mobility) pivots). App's readings: touching or
    grazing is not crossing (only overlap counts); a friend a loose-formation move could pass through doesn't block;
    the charger itself is checked where its Manoeuvre began. Of targets within Pace along the aim line (random
    positions), 43% are now blocked by the charger: 30% behind its rear edge, 13% level with its flanks. Engine:
    `chargeReach` (now returns `blocked`, `blocker`), `aimBlocker`, `aimCheck` (for the board's links, any rules);
    `laneOf`/`hull` removed. Links: red when blocked, dashed when slowed. Illustrations:
    docs/straight-charge-example/clear-line/.
  - Designer, 2026-12-08 (later the same day): range and edges are one measurement, the aim line: from the centre of the
    charger's front edge (where its Manoeuvre began) towards the target's centre, measured up to the target's outline
    (`aimLine`, exported in `E.geometry`). No longer than Pace (4" if slowed) = in range; the edge it meets is the edge
    `lineThroughFront` tests, so legality is unchanged. Was: the shortest gap between the units. On random positions
    with the charger roughly facing the target the aim line is a median 0.7" longer than the shortest gap (worst ~1.9");
    a charger facing away loses about its own depth. The run in now tracks the range more closely: median 0.3" shorter
    than the aim line, 90% at most 0.9" longer, worst 2.8" (with the shortest gap it was median 1.1" longer, worst 3.7").
  - Designer, 2026-12-08: the run is not capped at Pace (it may be longer: the range line is the shortest gap, but the
    charger runs along its own facing; over random positions the longest run it could choose was a median 1.1-1.3"
    past the gap, 90% under 2.3", worst 3.7"). Slowing is judged on the lane, not the range line: if the area the
    straight run sweeps (after the pivots) crosses slowing terrain, or the charger starts in it (hills it starts on
    excepted, as usual), the range is 4". A Pace asterisk ignores this. (Superseded by the third revision: slowing is
    on the line again.)
  - App's readings (not yet confirmed by the designer): range is taken from where the Manoeuvre began
    (`act.startPose`, i.e. before pivots); a pivot's own sweep through a wood doesn't slow (only the start and the
    lane). The first thing the run
    touches decides: an enemy in range on a legal edge (V5.3 `chargeAt`: contact at any angle) is charged; anything
    else (friend, other enemy, impassable terrain, the edge) means no charge; a loose-formation friend may still be
    passed through (V5.2) but the charger must end clear of it. A unit that has moved this activation can't charge
    (a March can't become a charge).
  - Engine: `chargeReach(s, u, act, target)` (range, exported) and `straightChargeLimit` (the run), called from
    `moveLimitV5` (`laneOf` gives the lane), which then returns `max` = the charge distance and `chargeBeyond` = the March's own limit. A `move`
    between the two is refused; `legalActions` and the AI scale partial moves by `chargeBeyond`. Client: a forward drag
    past `chargeBeyond` snaps into the charge. Tests: tests/v53s-rules.test.js. Button "V5.3 Straight" under
    `game.html?options`.
- Rules variant `rules: 'v55'`, shown as V5.5 (experimental, designer 2026-12-03, chat only): V5.3 (no knockback)
  with two changes. `v53Rules(s)` is true for it, `v55Rules(s)` marks it.
  - Bid cards: `s.hands = { p1: [1..5], p2: [1..5] }` from `beginBattle`. `E.bidOptions(s, p)` is the hand (other
    rules: 1..bidMax); `bidAction` rejects a card not in hand, and once both bids are in, removes each played card.
    Refill (designer, 2026-12-04, replacing "when one card is left"): at the end of a round in which a player bid 1,
    `nextTurn`'s clean-up refills that player's hand to 1-5 (log "Player N bid 1 this round, so takes the discarded
    bid cards back into hand."). So the 1 is a reset card: play it early to get everything back, or hold it and play
    5, 4, 3, 2 before being forced to play it. A hand is never empty when bidding. During a round in which you bid 1
    the hand shows empty or short until clean-up. The launch page's bid cap is ignored. Hands are public (not hidden
    by `observe`). A bid may exceed units left; the spare commands go unused.
  - Losing: `routsToLose` = starting − 4 (min 1), i.e. a side loses when down to 4 units.
  - App: V5.5 button (`data-only-rules` and landing-simple.css), bid buttons show only cards in hand plus a line
    listing both hands; notes in game-rules-v5.html (Winning, Bid). AI: `chooseBid` builds its matrix over
    `bidOptions`. Since 2026-12-04 (`bidHands`) each cell also gets the worth of the two hands left after those bids
    (`handValues`: value iteration over all 256 hand pairs, each round a matrix game: commands bid plus half of
    `bidHandMT` to the lower bid, later rounds at `bidGamma`), scaled by what a command is worth in the position.
    The old flat `bidCardCost` (still used with `bidHands=0`) made it bid 1 nearly every round.
- Rules variant `rules: 'v54'`, shown as V5.4 (experimental, designer 2026-12-02, chat only; no rulebook yet): V5.3 plus
  knockback. `v53Rules(s)` is true for it, `v54Rules(s)` marks it. Rule as given: "When a unit suffers strain from
  shooting, it moves that many inches directly away from the shooter, without changing its orientation, stopping before
  it hits any obstacle."
  - Engine `knockback` (called from `resolveAttack` after `applyStrain`, shots only): direction centre of shooter to
    centre of target; moved in 0.05" steps; blocked when it would come within `PIVOT_CLEARANCE` of a unit (either side),
    impassable terrain or the edge AND closer than it started, so a unit flush against a friend can still slide along or
    away from it. A routed unit is already gone. Logs "X is driven back N″" (with "blocked after" when short) and emits
    `{ type: 'knockback', unitId, inches, wanted, from, to, x, y }`.
  - App: V5.4 button on the landing page, now only with `game.html?options` (the home page is V5.3 only since 2026-12-05); the rules
    page is game-rules-v5.html (V5.4 note under Shoot); a "Driven back N″" float label (guided-play.js `showEvents`).
  - AI: no special code. Its plan search runs every shot through the engine (typical-dice outcomes via forcedStrain),
    so it sees where targets end up; its rough threat estimate doesn't foresee a push. Tests: tests/v54-rules.test.js.
  - Open readings to confirm with the designer: friendly units and loose formation count as obstacles (no
    pass-through); slowing terrain doesn't slow a push; the push isn't affected by hills.
- Rules variant `rules: 'v53c'`, shown as V5.3 Camps (experimental; rulebook `rulebook/index-v5.3.html` as revised by
  the designer 2026-11-30, plus chat: the camp is a card like a unit's, landscape, 6" back from the deployment line;
  Defence 4*). V5.3 where you win by destroying the enemy camp; `v53Rules(s)` is true for it, `campRules(s)` marks it.
  - Camps are made by `createGame` (before drafting): `makeCamp`, a landscape card (88 x 63 mm, `CAMP_W`/`CAMP_H`)
    centred against the back edge of each zone, facing the enemy, `camp: true`, Defence 4* (`CAMP_DEFENCE`), Pace,
    Mobility, Melee and Shoot 0. `campOf(s, p)` finds one.
  - A camp lives in `s.units`, so every unit rule applies to it unchanged: it blocks moves and pivots, may only be
    touched by a charge that targets it, can be charged (front-edge rule included: its front faces the enemy), shot
    (Loose Formation: 6s needed; not while engaged) and struck (4+; flank strikes reroll), makes a touching enemy
    engaged, blocks sight like a unit, and friendly units may march through it (Loose Formation, `loosePassage`).
  - It is not part of the army: engine `army()` leaves camps out (bids, commands, `starting`, `routsToLose`), it can't
    be activated, and it doesn't count as "another of your units" for Shaken or outflanked.
  - At 7 strain it is destroyed and its side loses at once (`applyStrain`, `winBy: 'camp'`). App's reading: routs don't
    end the battle, except that a side with no units left loses (`routsToLose` = whole army, `winBy: 'rout'`).
  - Client: `syncCamps` draws both camps (under the units, with their strain); a click on a camp reaches
    `positionForDeployment`, which passes it to `targetTap` (the same choose-then-attack flow as clicking a unit).
    Camps take the target / charge-target outlines in `drawOverlay`. Client `army()` leaves camps out too (bid buttons).
  - AI: `army()` leaves camps out and `campOf` / `withCamp` add them back as targets wherever attacks are valued
    (`assess` threats, bid gains, `plansFor` aims, so charges are aimed at the enemy camp's edges). `lossFrom` values a
    camp's strain by `campScore` (weight `campStrain`) plus `campWin` for the destroying blow; `side()` counts camp
    strain; `campValue` adds a race to the camps, a march on the enemy camp and a guard term. See the run log for the
    measurements.
- Turning during a Move into slowing terrain counts as entering it (all rule sets).

- Concealing terrain blocks any sight line passing through it, so a unit
  standing in a forest can neither shoot nor be shot (the rules' "shooting out
  of forest" example is still a TODO).
- "Loose formation" (Defence asterisk) is used for the shooting target number
  of 6; the older "Mobility 3 or more" wording in the stat list is ignored.
- Slowing terrain is ignored by units with a Pace asterisk (not in V4; in V5 again since the designer's ruling of
  2026-11-28, hills entered included: `ignoresSlowing`).
- A unit may slide past a touching friend, but cannot pivot while within half a
  pixel of another unit, impassable terrain or the edge.
- A non-charging move stops 1 px (0.05 inch) short of an enemy.
- The top terrain tile must be placed if any legal position exists; it is
  discarded automatically only when none does or when it is open ground.
- A player with no commands left, or no unit left to command, passes
  automatically. When a player's final move or pivot would end the round, the
  board lets them choose Undo or End round.
- The outlined circular tile is the terrain feature.

Tests
-----

`node --test tests/*.test.js` — includes `tests/engine.test.js` (rules),
`tests/engine-fuzz.test.js` (random full games checked for illegal positions)
and `tests/ai.test.js` (tactical positions with one right answer, plus whole
games against a baseline bot).
