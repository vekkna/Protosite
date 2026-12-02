# Unit balance tools (V5.2): a guide for other sessions

These scripts let you answer "is unit X too strong or too weak?" and "did this stat change work?" by having the game AI
play itself thousands of times with the real engine. Use them instead of reasoning about balance from the stat line
alone: in this game, movement (Drill, Pace), range and the AI's ability to use a unit matter as much as its dice, and
the simulations have repeatedly contradicted intuition (for example, Drill 0 close-combat units look fine on paper but
rarely get to charge).

The full study that used these tools, with its results, method and caveats, is
`docs/balance-study-v5.2-2026-11-29.md`. Read section 7 (caveats) before drawing conclusions for the designer.

The files ending in `5` are for the V5.2 rules. `study.js`, `analyse.js`, `duel.js` and `run.sh` in this folder are the
older V4 tools: don't use them for V5.

## Which tool, for which question

| Question | Tool | Cost (normal AI, this machine) |
|---|---|---|
| Which units are out of line right now? (after any sheet change) | Quick screen: random-assignment run, 500 games | ~25 min |
| Did this one stat change do what was intended? | Same-army test (`--mode=mirror`), 300 games | ~15 min |
| Pinning down small differences (2-3 points), or a version you mean to settle on | Big run, 2,000 games, plus a hard-AI run | ~1.5 h + ~1 h |
| Do the intended counters work (archers > infantry, cavalry > archers, infantry > cavalry, AP > high Def)? | `counters5.js` on a big run | seconds, on existing data |
| Are the error bars trustworthy? | `bootstrap5.js` | a few minutes, on existing data |

Recommended routine after the designer changes the sheet:
1. Sync the sheet and check the diff (below).
2. Quick screen (500 games) to find the outliers. Only gaps of about 6 points or more are reliable at this size.
3. Same-army test for each unit the designer changed, or for a fix you want to propose.
4. A big run and a hard-AI run only before the designer settles on a version.

## Step 1: sync the stats from the sheet

The Google Sheet (URL in `stats sheet url.txt`) is the authority. The tools read the local snapshot
`unit-cards-source.csv`, so refresh it first and see what changed:

```
cp unit-cards-source.csv runs5/csv-before.csv
node tools/sync-stats.js
diff runs5/csv-before.csv unit-cards-source.csv
```

Then keep the app's built-in fallback copy in step (a test checks it): regenerate `FALLBACK_DEFAULT_UNITS` in `app.js`
from the CSV (one object per row: `Unit, Speed, Drill, Melee, Ranged, Def, Footprint, Quantity`, all as strings), and
run the tests:

```
node --test tests/*.test.js
```

## Step 2: run games

`run5.js` runs `study5.js` in parallel chunks and writes `runs5/<tag>-<first seed of chunk>.json` (`runs5/` is
git-ignored). It skips chunks that are already complete, so a stopped run resumes where it left off. Use a new tag for
every new set of stats; if you reuse a tag, the old files are kept and mixed in.

```
node tools/balance/run5.js <tag> <firstSeed> <seeds> [--jobs=18] [--chunk=5] [--dir=runs5] [study5 flags]
```

Each seed is played twice, with the two sides swapped, so `<seeds>` = half the number of games.

study5 flags:
- `--mode=random` (default): each side gets a random half of a 16-card pool drawn from the full roster. The AI places
  terrain and deploys. This is the unbiased test of unit strength.
- `--mode=draft`: the AI drafts as in a real game (tests what the AI picks, not what is strong).
- `--mode=mirror --test="Unit.Stat=value;..."`: the same-army test (below).
- `--rules=v5|v53`: V5.2 (default) or V5.3 (no camps). Use a separate tag per rules version.
- `--level=normal|hard`: hard games take about 3.5x longer; use `--chunk=2` for them.
- `--terrain=normal|open|dense`: normal is about 8 tiles, open 3, dense 14.
- `--set="Unit.Stat=value;..."`: try stats without editing the sheet (applies to both sides). Stats are `Speed, Drill,
  Melee, Ranged, Def, Footprint, Quantity`. Quote the whole argument when a unit name has a space:
  `"--set=Pike Phalanx.Drill=1;Heavy Infantry.Drill=1"`.
- `--army=16 --rounds=30 --csv=path` rarely need changing.

Examples:
```
node tools/balance/run5.js sheet7 1 250 --jobs=18 --chunk=3                 # quick screen, 500 games
node tools/balance/run5.js sheet7 1 1000 --jobs=18                          # big run, 2000 games
node tools/balance/run5.js sheet7hard 50001 200 --jobs=18 --chunk=2 --level=hard
```

Reusing the same seeds across versions (1-1000 for normal, 50001-50200 for hard) gives the same pools, splits and terrain
decks wherever the roster is unchanged, which makes before/after comparisons tighter.

Practical notes:
- The machine has 14 cores and 20 logical processors. 18 jobs is the tested setting. Don't start two big runs at once:
  they share the CPU and each takes twice as long.
- Run batches in the background and wait for the completion notification. Don't poll. Progress goes to stderr, so
  redirect it to a log: `node tools/balance/run5.js ... > runs5/<tag>.log 2>&1`.
- Runs write a results file into `runs5/` (inside the project) after every game. A browser preview of the site that
  reloads on file changes will then reload over and over: stop the preview while a run is going, or write the run
  outside the project with `--dir=<absolute path>` (pass the same folder to the analysers).
- Throughput with 18 jobs: about 22 normal games a minute, or about 6 hard games a minute.

## Step 3: read the results

### Random-assignment runs: `analyse5.js`

```
node tools/balance/analyse5.js runs5 <tag> [--pairs] [--json=runs5/<tag>-summary.json.out]
```

Tags can be comma-joined to pool runs. The key column is **lift**: the change in win rate, in points, from fielding one
copy of the unit instead of an average card (a logistic regression of the winner on unit-count differences, ridge 1,
centred on the average fielded card). `+-se` is its standard error.

How to read it:
- Units with 2 copies get SE about 1.1 at 2,000 games; single-copy units about 1.6. At 500 games, double those.
- Treat |lift| > 2 SE as a real signal and anything smaller as noise. With about 20 units, expect one unit past 2 SE by
  chance.
- Lift is relative to the average card. Adding or removing a strong unit moves every other unit's lift, so a unit whose
  stats didn't change can still move.
- The other columns (per game the unit was fielded) explain *why*: `act` = share of rounds it activated, `atk`/`shots`
  = attacks made, `dealt`/`taken` = strain dealt and taken, `routs` = routs it caused, `chg`/`flank` = charges and
  flank charges, `wdr` = withdrawals, `rout%` = how often it routed. Lift tracks strain dealt closely (r = 0.91).
- `--pairs` adds unit-v-unit residuals (counter-dependence), but they are noisy. Prefer `counters5.js`.
- The first line reports unfinished games and the seat balance (p1 win rate should be close to 50%).

Check the run is clean: no rejected AI actions (each game record has `rejected` and `rejectedWhy`; a non-zero count
means the AI tried illegal actions and that game is suspect):
```
node -e "const fs=require('fs');let r=0;for(const f of fs.readdirSync('runs5').filter(f=>/^<tag>-\d+\.json$/.test(f)))for(const g of JSON.parse(fs.readFileSync('runs5/'+f)))r+=g.rejected||0;console.log(r)"
```

### Same-army test: `--mode=mirror` and `mirror5.js`

Use it to test one change, for example "does Pike Phalanx Drill 1 fix it?":
```
node tools/balance/run5.js mPikeD1 1 150 --jobs=18 --chunk=3 --mode=mirror "--test=Pike Phalanx.Drill=1"
node tools/balance/mirror5.js runs5 mPikeD1
```

How it works: each seed draws one 8-card army that includes the tested unit(s). Both sides get that same army, but only
one side's copies of the tested unit carry the `--test` stats. The second game of each seed moves the new stats to the
other seat. So the new side's win rate measures the change itself, without the luck of who drew which army. `--set` still
applies to both sides, so you can test a change on top of other proposed changes.

Output:
- **change ... points +- se**: new side's win rate minus 50. Roughly lift(new) − lift(old) for one copy, on the same
  scale as `analyse5.js`. Positive = the change makes the unit stronger.
- **rout margin**: the old side's routs minus the new side's. It is less noisy and usually shows a change sooner than
  the win rate.
- The tested unit's own numbers, new copies against old: these show *how* the change acts (more shots, fewer routs...).

Precision: each game is still one win or loss, so SE ≈ 50/√games points: ±3.5 at 200 games, ±2.8 at 300, ±2.5 at 400.
It reliably detects changes of 5+ points. For smaller ones, add seeds (the run resumes: rerun with a larger `<seeds>`).

Checks done on the tool (2026-11-29): Bombard Speed 0 against the sheet's Speed 2 gave −5.2 ± 2.8, matching the broad
runs. A no-change run gave +7.9 ± 4.3 on 120 games (z 1.8), most likely chance. As a precaution, which id block carries
the new stats is now drawn per seed, so tie-breaks by unit order can't favour the new side. If in doubt about a result,
run a no-change control on the same seeds (`--test` set to the unit's current value).

### Error bars and counters

```
node tools/balance/bootstrap5.js runs5 <tag> 300      # seed-cluster bootstrap SE for each lift
node tools/balance/counters5.js runs5 <tag>           # class counter tests
```

The counter classes (shooters, foot, cav, AP, highDef...) are hard-coded unit lists at the top of `counters5.js`; edit
them when the roster changes. Only AP > high-Def has shown clearly so far. Since 2026-12-02 it also fits the designer's
two triangles (fast > missile > foot > fast, heavies exempt, and the same with heavies; AP > high Def > normal Def > AP)
and unit-level versions of each link.

## Caveats to pass on with any result

- **The AI is the player.** Results describe how this AI uses each unit, not necessarily how a good human would. The
  normal and hard AI have disagreed on some units (Bombard, Lancers, Halberds, Handgunners in the 2026-11-29 runs);
  treat a unit as a real problem when both AIs agree.
- **Hard-AI runs are small** (400 games, SE about ±3): use them to confirm direction, not size.
- **Random assignment, not drafting.** Lift measures a unit's value in a random army, not in an army built around it.
- **Rules version.** The engine runs `rules: 'v5'`, which it labels V5.2 (`E.rulesName('v5')`). If the rules change,
  update `engine.js` and its tests first, or the numbers describe the wrong game.

## Data format (one record per game)

`{seed, swap, mode, terrainMode, level, winner, rounds, terrain: {type: count}, bids, masters, rejected, rejectedWhy,
mirror: {test, newSide} (mirror mode only), units: [{id, name, owner, variant (mirror mode only), routed, routRound,
activations, roundsAlive, attacks, strikes, shots, dealt, taken, routsDealt, charges, flankCharges, withdraws, marches,
pickOrder, endStrain, firstRout}], ms}`
