# Seize the Day — V5.2 unit balance study (2026-11-29)

Written for another analyst (human or model) to check, challenge and extend. Everything here comes from AI-versus-AI
simulation with the headless engine (`engine.js`, rules `'v5'`, which the engine labels V5.2) and the game AI (`ai.js`).
The data, scripts and exact commands are listed at the end so every number can be reproduced.

**In one paragraph.** With the current sheet stats, the clearest outliers are **Longbowmen (much too strong:
+7 with the normal AI, +17 with the hard AI)**, **Mounted Archers (too strong in every setting tested, about +5)**,
**Pike Phalanx (much too weak: −5 normal, −13 hard)** and **Heavy Infantry (weak with both AIs, about −3)**. Pike and
Heavy Infantry are close-combat units with Drill 0. They spend whole activations turning instead of fighting.
Chariots and Heavy Cavalry, the Drill 0 cavalry, look weak under the normal AI but not under the hard AI. The hard AI
widens the gaps between units rather than closing them, so the normal-AI numbers understate the problems. Shooters
generally beat close-combat foot, and most of the designer's intended counters (archers > infantry, cavalry > archers,
infantry > cavalry) are weak or absent. AP > high-Defence is the only one that clearly shows. The Bombard nerf and
Handgunners buff made during the study both worked.

---

## 1. The game, briefly (what matters for balance)

- Board 48″ × 36″; deployment zones 6″ deep; **24″ gap** between them. 8 units a side in all runs here (16-card games).
- Stats: **Pace** (inches forward; `*` = ignores slowing terrain, hills included, designer ruling 2026-11-28), **Drill** =
  Mobility (pivots of up to 90° during a March; a unit that chooses not to move gets +1 pivot), **Melee** dice,
  **Ranged** = Shoot dice / Range in inches, **Def** = the score each attack die needs to deal strain.
- Attack roll: each die ≥ target's Def deals 1 strain. **7 strain routs** the unit. `*` on Melee/Shoot = armour-piercing
  (hits on 3s or the Def, whichever is lower). `*` on Def = loose formation (shooting always needs 6s; overrides AP). Flank
  strikes reroll misses.
- Each activation: if unengaged, Charge, or March and/or Shoot (V5.2: in either order, one finished before the other; a unit
  that takes the extra not-moving pivot can't shoot). If engaged, Strike, or Withdraw (Master Tactician only).
- **A Charge moves forward with only the unit's normal Mobility pivots.** A Drill 0 unit therefore can only charge
  something roughly straight ahead. Its one pivot comes only from not moving, which costs a whole activation.
- Bidding: each round both players bid 1..units; you get that many command markers; the lower bid is Master Tactician
  (moves first and last). So you never activate every unit every round.
- **Defeat:** you lose when you're down to 3 units or half your starting units, whichever is lower. With 8 units that is
  the 5th rout. This is the current rule in the app's rules page (`game-rules-v5.html`) and the engine (`routsToLose`,
  commit `06813ae`). The older text copy `docs/rules-doc-2026-11-27.txt` still says "half, rounded up" (the 4th rout);
  that copy is out of date.
- **Engaged units can't shoot.** A unit touching any enemy can only Strike (or Withdraw, if Master Tactician), and
  nobody can shoot at a unit that is touching one of the shooter's own units. Both are enforced in `shotCheck`, with
  a test in `tests/v5-rules.test.js`.
- Terrain: forest (concealing, slowing), hills (elevated; slowing on entry in V5), field (slowing), swamp (impassable),
  mountain (concealing, impassable). Slowing = max 4″ of movement in the activation.

### Stats used (sheet as synced 2026-11-29, plus one override)

| Unit | Speed | Drill | Melee | Ranged | Def | Footprint | Qty in 32-card pool |
|---|---|---|---|---|---|---|---|
| Infantry | 6 | 1 | 3 | - | 5 | L | 2 |
| Spears | 5 | 1 | 2 | - | 6 | L | 2 |
| Cavalry | 12 | 2 | 3 | - | 4 | P | 2 |
| Archers | 4* | 1 | 1 | 3/16 | 3 | L | 2 |
| Crossbows | 4 | 0 | 1 | 3*/14 | 4 | L | 2 |
| Light Infantry | 7* | 4 | 1 | 2/6 | 4* | L | 2 |
| Halberds | 5 | 1 | 3* | - | 4 | L | 2 |
| Heavy Infantry | 6 | 0 | 10 | - | 5 | L | 2 |
| Heavy Cavalry | 10 | 0 | 5 | - | 5 | P | 2 |
| Lancers | 11 | 1 | 2* | - | 4 | P | 2 |
| Light Cavalry | 14 | 3 | 2 | - | 3* | P | 2 |
| Mounted Archers | 8 | 3 | 1 | 3/14 | 2* | P | 2 |
| Pike Phalanx | 4 | 0 | 3 | - | 6 | L | 1 |
| Longbowmen | 4 | 0 | 1 | 4/20 | 2 | L | 1 |
| Handgunners | 4 | 1 | 1 | **5\*/8** (override; sheet still says 5\*/6) | 3 | L | 1 |
| Fanatics | 7* | 2 | 5* | - | 2 | L | 1 |
| Chariots | 14 | 0 | 7 | - | 3 | P | 1 |
| Bombard | 0 | 0 | 1 | 2*/24 | 2 | P | 1 |
| Volley Gun | 3 | 0 | 1 | 5/16 | 2 | P | 1 |
| War Wagon | 5 | 0 | 1 | 3*/10 | 6 | P | 1 |

L = landscape card (88 × 63 mm), P = portrait (63 × 88 mm). Each game draws 16 of the 32 cards.

---

## 2. Method

### Game setup ("random assignment", the main test)
- Each seed: shuffle the 32-card pool, take 16, split them at random into two armies of 8. The AI still places terrain
  (one tile per pick, from a shuffled deck) and deploys each unit, exactly as in the real draft. Only the choice of unit is random.
- **Every seed is played twice with the armies swapped between the two players** (same pool, terrain deck and split).
  This cancels seat and terrain-deck luck.
- Why not let the AI draft? A drafting AI picks what it already rates highly, so draft-mode results mix unit strength with
  the AI's own preferences, and its pick order would be circular as evidence. Draft mode was run as a side check (§4.3).
- Why 8 v 8, not the 4 v 4 that was suggested? The rout threshold and the bidding economy depend on army size. 16-card games
  are the intended standard game.
- Terrain decks: **normal** = 2 each of forest, hills, field, swamp, mountain + 10 blanks, shuffled (about 8 tiles placed
  in a 16-pick game); **open** = 3 tiles; **dense** = 14 tiles.
- AI level **normal** unless stated (the hard-AI check is §4.4). Cap 30 rounds (only 3 of 2000 baseline games hit it).

### The main statistic: lift
- Logistic regression of "player 1 won" on, for each unit type, (copies in p1's army − copies in p2's army), with
  ridge λ = 1 and an intercept for seat.
- Armies are a fixed size, so only *differences between units* are identified. Coefficients are therefore centred on
  the average fielded card (weighted by how often each is fielded), and SEs are computed for that contrast from the
  covariance matrix.
- **lift = coef / 4 × 100**: the change in the army's win rate, in percentage points, from fielding one copy of the unit
  instead of an average card (near 50%, the logistic slope is 1/4). **+7 means a 50% army becomes about 57%.**
- Checked with a seed-clustered bootstrap: 40 resamples at first, then rerun with 500 (Monte Carlo error on the SE about
  3%). The 500-resample SEs are 0.9–2.1 and within 0.2 of the 40-resample ones (table in §4.1). Mostly they match the
  analytic SEs. Two clear gaps are real, not resampling noise: Handgunners 2.1 bootstrap v 1.6 analytic (the most
  opponent-dependent unit, §4.5) and Volley Gun 1.1 v 1.6. When they differ, use the larger.
- Lifts are **relative**: they sum to about zero over the pool. Nerfing the top units will raise everyone else's numbers a bit.
- Quantity-1 units appear in about half as many games, so their SE is larger (±1.6 v ±1.1 in the baseline).

### Other measures per unit (per game the unit was fielded)
win% (raw, diluted by the other 7 units), rout%, routed-first %, **act** = activations per round alive, attacks,
shots, strain dealt / taken, routs credited (last attacker), charges, flank charges, withdraws, rounds alive.

### Counter tests
1. Pairwise: residual of each side's result against the main-effect prediction, grouped by (my unit U, their unit V);
   any |z| ≥ 3 is listed. Plus each unit's spread of residuals across opponents.
2. Class-level interaction terms added to the regression:
   I(A > B) = nA(p1)·nB(p2) − nA(p2)·nB(p1). Coefficient × 25 = win-rate points per extra (A on my side × B on
   theirs) pair. Classes:
   - shooters = Archers, Crossbows, Longbowmen, Mounted Archers, Volley Gun, Bombard, War Wagon
   - foot = Infantry, Spears, Halberds, Heavy Infantry, Pike Phalanx, Fanatics, Light Infantry
   - cav = Cavalry, Heavy Cavalry, Lancers, Light Cavalry, Chariots
   - AP = Halberds, Lancers, Fanatics, Crossbows, Handgunners, Bombard, War Wagon
   - highDef = Def 5+ : Infantry, Spears, Heavy Infantry, Heavy Cavalry, Pike Phalanx, War Wagon
   - CYCLE = the three intended links together (shooters > foot, cav > shooters, foot > cav) as one term.

---

## 3. History of the study (what changed between runs)

| Run | Games | Rules / stats | Headline |
|---|---|---|---|
| First baseline (`runs5/base-*`) | 2053 | Pace `*` did nothing in V5; Bombard 3*/28; Cavalry Drill 1; Handgunners 5*/6 | **Bombard +16.5 ±1.6** (66% raw win rate; its 28″ range covers the 24″ gap). Longbowmen +5.0, Mounted Archers +3.9. Weakest: Pike −5.0, Heavy Cavalry −4.9, Handgunners −4.5, Chariots −3.5, Halberds −3.1 |
| Designer rulings 2026-11-28 | — | Pace `*` ignores slowing terrain (hills included) again in V5 (engine fixed, test added). The not-moving extra pivot was already implemented | — |
| Sheet changes 2026-11-29 | — | Bombard → 2*/24; Cavalry Drill 1 → 2; Lancers Drill 1; Fanatics Melee 5*; Handgunners → 5*/8 (override, not yet on the sheet) | — |
| **Current baseline (`runs5/base4-*`)** | **2000** | as in the stats table above | §4.1 |
| Side batches (`open`, `dense`, `draft`) | 500 each | same stats | §4.2–4.3 |
| Hard-AI check (`hard`) | 400 | same stats, `--level=hard` | §4.4 |

The Bombard nerf worked: **+16.5 → −2.0**. The Handgunners buff worked: **−4.5 → +1.2**.

---

## 4. Results

### 4.1 Current baseline: lift by setting

Lift in win-rate points ± SE. "Normal" is the main result. The other columns are smaller side runs with wider error bars.
Sorted by the normal column.

| Unit | Speed | Drill | Melee | Ranged | Def | Qty | **Normal (2000)** | Open (500) | Dense (500) | AI draft (500) | bootstrap SE (normal, 500 resamples) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Longbowmen | 4 | 0 | 1 | 4/20 | 2 | 1 | **+7.1 ±1.6** | +2.0 ±3.1 | +7.0 ±3.3 | +6.0 ±4.2 | 1.4 |
| Mounted Archers | 8 | 3 | 1 | 3/14 | 2* | 2 | **+5.0 ±1.1** | +8.0 ±2.3 | +6.6 ±2.5 | +8.2 ±3.7 | 0.9 |
| Crossbows | 4 | 0 | 1 | 3*/14 | 4 | 2 | **+3.5 ±1.1** | −1.5 ±2.2 | +4.9 ±2.1 | −0.6 ±2.8 | 1.1 |
| Volley Gun | 3 | 0 | 1 | 5/16 | 2 | 1 | +3.0 ±1.6 | −2.8 ±3.3 | −0.4 ±3.3 | −1.3 ±4.1 | 1.1 |
| War Wagon | 5 | 0 | 1 | 3*/10 | 6 | 1 | +2.8 ±1.6 | +1.4 ±3.3 | +1.7 ±3.3 | +4.3 ±3.5 | 1.4 |
| Archers | 4* | 1 | 1 | 3/16 | 3 | 2 | +1.9 ±1.1 | −3.9 ±2.3 | +0.3 ±2.5 | −5.0 ±3.0 | 1.0 |
| Light Cavalry | 14 | 3 | 2 | - | 3* | 2 | +1.3 ±1.2 | +2.4 ±2.1 | −1.3 ±2.2 | +1.9 ±3.0 | 1.3 |
| Handgunners | 4 | 1 | 1 | 5*/8 | 3 | 1 | +1.2 ±1.6 | −1.6 ±3.3 | −1.1 ±3.5 | −5.0 ±3.9 | 2.1 |
| Cavalry | 12 | 2 | 3 | - | 4 | 2 | +1.2 ±1.1 | +3.1 ±2.2 | +0.9 ±2.3 | +4.0 ±3.0 | 0.9 |
| Fanatics | 7* | 2 | 5* | - | 2 | 1 | +0.4 ±1.6 | −5.5 ±3.3 | +4.6 ±3.4 | −2.1 ±3.4 | 1.7 |
| Lancers | 11 | 1 | 2* | - | 4 | 2 | −0.2 ±1.1 | +3.9 ±2.2 | −0.2 ±2.2 | +2.3 ±2.9 | 1.1 |
| Spears | 5 | 1 | 2 | - | 6 | 2 | −0.9 ±1.1 | −0.1 ±2.2 | −1.8 ±2.2 | −0.2 ±3.3 | 1.2 |
| Halberds | 5 | 1 | 3* | - | 4 | 2 | −1.1 ±1.1 | +0.7 ±2.4 | +1.1 ±2.3 | +1.1 ±3.1 | 1.4 |
| Light Infantry | 7* | 4 | 1 | 2/6 | 4* | 2 | −1.9 ±1.1 | −2.6 ±2.3 | −1.8 ±2.2 | −6.5 ±3.0 | 1.0 |
| Bombard | 0 | 0 | 1 | 2*/24 | 2 | 1 | −2.0 ±1.6 | −3.1 ±3.1 | −2.7 ±3.3 | −4.3 ±3.5 | 1.3 |
| Heavy Infantry | 6 | 0 | 10 | - | 5 | 2 | **−2.9 ±1.1** | −3.9 ±2.2 | −3.4 ±2.3 | −1.2 ±4.7 | 1.0 |
| Infantry | 6 | 1 | 3 | - | 5 | 2 | **−3.1 ±1.1** | +1.7 ±2.3 | +2.9 ±2.4 | −1.7 ±3.0 | 1.1 |
| Heavy Cavalry | 10 | 0 | 5 | - | 5 | 2 | **−3.5 ±1.1** | −0.0 ±2.5 | −5.9 ±2.6 | −0.2 ±4.1 | 1.4 |
| Pike Phalanx | 4 | 0 | 3 | - | 6 | 1 | **−4.8 ±1.6** | −3.8 ±3.2 | −3.7 ±3.2 | −2.9 ±3.8 | 1.5 |
| Chariots | 14 | 0 | 7 | - | 3 | 1 | **−5.0 ±1.6** | −2.7 ±3.4 | −9.7 ±3.3 | +2.3 ±4.1 | 1.2 |

Baseline sanity: 2000 games, 1997 decided, mean 10.5 rounds, **player 1 won 50.3%** (seat is fair), mean 8.0 terrain
tiles. Open: 9.5 rounds, p1 52.0%. Dense: 12.2 rounds, 8 of 500 unfinished, p1 52.6%. Draft: 11.0 rounds, p1 50.1%.

### 4.2 What each unit does (normal baseline, per game fielded)

| Unit | win% | rout% | routed 1st% | act/round | attacks | shots | strain dealt | strain taken | routs credited | charges | flank charges | withdraws | rounds alive |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Longbowmen | 56.4 | 50.9 | 9.7 | 0.92 | 4.9 | 4.5 | 8.3 | 4.8 | 0.67 | 0.1 | 0.03 | 0.05 | 7.0 |
| Mounted Archers | 55.0 | 52.4 | 7.6 | 0.91 | 5.0 | 3.5 | 6.4 | 5.1 | 0.65 | 0.4 | 0.22 | 0.23 | 7.2 |
| Crossbows | 53.0 | 43.7 | 3.6 | 0.80 | 4.2 | 3.6 | 6.8 | 4.1 | 0.55 | 0.1 | 0.03 | 0.08 | 7.9 |
| Volley Gun | 52.1 | 49.0 | 8.9 | 0.82 | 3.8 | 3.5 | 7.3 | 4.5 | 0.60 | 0.0 | 0.01 | 0.04 | 7.3 |
| War Wagon | 52.7 | 20.5 | 0.4 | 0.70 | 3.7 | 3.1 | 5.8 | 2.5 | 0.53 | 0.1 | 0.05 | 0.16 | 9.1 |
| Archers | 51.6 | 57.7 | 8.5 | 0.93 | 4.9 | 4.0 | 5.9 | 5.2 | 0.55 | 0.2 | 0.09 | 0.07 | 7.0 |
| Light Cavalry | 51.1 | 58.4 | 10.1 | 0.82 | 3.3 | 0.0 | 4.1 | 5.4 | 0.49 | 1.2 | 0.41 | 0.18 | 6.9 |
| Handgunners | 51.7 | 57.6 | 7.9 | 0.82 | 2.5 | 1.8 | 5.4 | 5.3 | 0.53 | 0.2 | 0.07 | 0.14 | 6.9 |
| Cavalry | 51.4 | 65.8 | 13.2 | 0.85 | 2.8 | 0.0 | 5.1 | 5.9 | 0.60 | 1.2 | 0.41 | 0.10 | 6.4 |
| Fanatics | 51.2 | 71.1 | 17.2 | 0.85 | 1.5 | 0.0 | 5.9 | 6.4 | 0.66 | 0.9 | 0.26 | 0.03 | 5.6 |
| Lancers | 49.5 | 60.9 | 9.4 | 0.83 | 2.8 | 0.0 | 4.3 | 5.6 | 0.54 | 1.1 | 0.34 | 0.09 | 6.8 |
| Spears | 49.4 | 30.8 | 1.0 | 0.74 | 2.9 | 0.0 | 3.4 | 3.4 | 0.42 | 1.0 | 0.26 | 0.09 | 9.1 |
| Halberds | 48.8 | 50.7 | 3.5 | 0.76 | 1.8 | 0.0 | 4.3 | 4.9 | 0.55 | 0.8 | 0.24 | 0.05 | 7.6 |
| Light Infantry | 48.3 | 48.9 | 2.7 | 0.81 | 4.2 | 1.8 | 3.2 | 4.7 | 0.33 | 0.6 | 0.23 | 0.20 | 8.1 |
| Bombard | 48.1 | 30.2 | 3.2 | 0.62 | 4.6 | 4.4 | 5.5 | 2.8 | 0.51 | 0.0 | 0.00 | 0.00 | 8.6 |
| Heavy Infantry | 47.5 | 32.3 | 1.2 | **0.52** | **0.5** | 0.0 | 2.5 | 3.4 | 0.29 | **0.3** | 0.04 | 0.07 | 8.7 |
| Infantry | 47.1 | 47.2 | 3.9 | 0.76 | 2.4 | 0.0 | 4.0 | 4.7 | 0.50 | 0.9 | 0.27 | 0.09 | 7.9 |
| Heavy Cavalry | 46.5 | 38.6 | 3.3 | **0.55** | 1.0 | 0.0 | 2.5 | 3.8 | 0.28 | **0.3** | 0.05 | 0.08 | 8.2 |
| Pike Phalanx | 44.6 | 23.5 | 0.3 | **0.51** | 1.0 | 0.0 | **1.5** | 2.6 | 0.16 | **0.3** | 0.07 | 0.05 | 9.4 |
| Chariots | 45.6 | 57.6 | 16.2 | **0.64** | 0.7 | 0.0 | 2.2 | 5.2 | 0.22 | **0.3** | 0.02 | 0.06 | 6.9 |

"attacks" counts every attack roll (shots, strikes and the free strike after a charge), so for a melee unit, attacks −
charges ≈ strikes made in later rounds of a fight.

### 4.3 Terrain and drafting

- **Mounted Archers are the most robust outlier:** +5.0 normal, +8.0 open, +6.6 dense, +8.2 drafted. No setting tames them.
- **Longbowmen** are strong except on open boards (+2.0 there, inside the noise). With little terrain to block sight, there
  is also little to stop the enemy reaching them.
- **Open boards favour mounted units** (Lancers +3.9, Cavalry +3.1, Light Cavalry +2.4) and hurt Archers (−3.9) and
  Fanatics (−5.5).
- **Dense boards help shooters, Fanatics (+4.6) and Infantry (+2.9).** They bury Chariots (−9.7) and Heavy Cavalry
  (−5.9): Pace 14 / 10 with Drill 0 is worthless when every route is slowed or blocked.
- **AI draft** (the AI picks units as in a real game): broadly the same picture. Mounted Archers, Longbowmen and War Wagon
  lead. Light Infantry (−6.5), Archers (−5.0) and Handgunners (−5.0) do worse than under random assignment. Treat these
  draft lifts with caution: units the AI picks early are picked by the stronger-drafting side, and the draft changes
  which matchups occur.
- Pike Phalanx, Heavy Infantry and Bombard are negative in all four settings.

### 4.4 Hard-AI check

400 games (seeds 50001–50200, each played both ways), random assignment, normal terrain, `--level=hard`; 394
decided, mean 10.5 rounds, p1 won 49.2%, 167 s a game with 18 jobs. No AI action was rejected by the engine in the
204 games that recorded it. Per-unit SE is ±2.5–4.1, so only differences of about 6+ points from the normal baseline
are meaningful (z = difference / √(SE_normal² + SE_hard²)).

| Unit | Normal lift | **Hard lift** | difference z | act/round normal → hard |
|---|---|---|---|---|
| Longbowmen | +7.1 | **+16.9 ±4.1** | +2.3 | 0.92 → 0.93 |
| Fanatics | +0.4 | **+11.1 ±4.0** | +2.5 | 0.85 → 0.78 |
| Handgunners | +1.2 | +6.6 ±3.8 | +1.3 | 0.82 → 0.78 |
| Cavalry | +1.2 | +5.1 ±2.8 | +1.3 | 0.85 → 0.80 |
| Mounted Archers | +5.0 | +4.1 ±2.6 | −0.3 | 0.91 → 0.92 |
| Volley Gun | +3.0 | +2.3 ±3.5 | −0.2 | 0.82 → 0.83 |
| Infantry | −3.1 | +1.4 ±2.5 | +1.7 | 0.76 → 0.75 |
| Spears | −0.9 | +1.3 ±2.9 | +0.7 | 0.74 → 0.72 |
| Chariots | −5.0 | +0.8 ±3.8 | +1.4 | 0.64 → 0.63 |
| Light Cavalry | +1.3 | +0.7 ±2.7 | −0.2 | 0.82 → 0.80 |
| Archers | +1.9 | +0.2 ±2.7 | −0.6 | 0.93 → 0.89 |
| Heavy Cavalry | −3.5 | +0.2 ±2.7 | +1.3 | 0.55 → 0.60 |
| War Wagon | +2.8 | −2.3 ±3.8 | −1.2 | 0.70 → 0.73 |
| Crossbows | +3.5 | −3.1 ±2.8 | −2.2 | 0.80 → 0.80 |
| Heavy Infantry | −2.9 | −3.2 ±3.0 | −0.1 | 0.52 → 0.57 |
| Light Infantry | −1.9 | −3.7 ±2.8 | −0.6 | 0.81 → 0.81 |
| Bombard | −2.0 | −5.1 ±3.6 | −0.8 | 0.62 → 0.55 |
| Lancers | −0.2 | −6.3 ±2.9 | −1.9 | 0.83 → 0.79 |
| Halberds | −1.1 | −6.3 ±2.7 | −1.8 | 0.76 → 0.77 |
| Pike Phalanx | −4.8 | **−12.7 ±3.9** | −1.9 | 0.51 → 0.59 |

What the hard AI shows:
- **A better AI widens the gaps; it does not close them.** The spread of lifts is 6.4 points under the hard AI against
  3.2 under normal. Taking out sampling noise, the true spread is about 5.5 v 2.9. Hard lifts track normal lifts with
  slope 1.17 and r = 0.58 (most of the scatter is the hard run's noise). Stronger play exploits unit differences more,
  so the normal-AI numbers probably *understate* the imbalance.
- **Longbowmen are confirmed as the top outlier, and bigger:** +16.9 ±4.1, raw win rate 67%, about the size of the
  Bombard before its nerf.
- **Mounted Archers are confirmed** (+4.1 ±2.6). Same size as under the normal AI, but no longer clearly the second-worst
  problem.
- **Pike Phalanx is confirmed as the weakest unit, and much weaker:** −12.7 ±3.9, raw win rate 36%. **Heavy Infantry stays
  weak** (−3.2), as do Bombard (−5.1) and Light Infantry (−3.7).
- **Chariots and Heavy Cavalry are no longer weak** (+0.8 and +0.2). Yet their activation rates are as low as before (0.63,
  0.60): the hard AI uses their fewer activations better. So for the two Drill 0 *cavalry*, part of the normal-AI
  weakness was the AI's, not the rules'. For the two Drill 0 *foot* (Pike, Heavy Infantry), it was not.
- **New under the hard AI, each z ≈ 2, so treat as leads to recheck:** Fanatics strong (+11.1; also +4.6 in dense terrain),
  Halberds and Lancers weak (−6.3 each), Crossbows down to −3.1. With 20 comparisons, one or two |z| > 2 differences
  are expected by chance alone.
- Drill 0 units still activate far less than everyone else (0.55–0.63 v 0.72–0.93), whichever AI plays them.

### 4.5 Counters

**Pairwise:** no (my unit v their unit) pair reaches |z| ≥ 3, in this baseline or the first one. Matchup spread
(sd of a unit's residual across opponents, points): Handgunners 2.6, Pike Phalanx 2.0, all others 0.8–1.6. So no unit is
hard-countered by another.

**Intended counters (class interaction terms, current baseline, 1997 decided games):**

| Counter | All four fitted together: pts per pair (se, z) | Each fitted alone: pts per pair (se, z) |
|---|---|---|
| shooters > foot | −2.51 (1.32, −1.9) | +0.33 (0.70, 0.5) |
| cav > shooters | +2.62 (1.43, 1.8) | +1.37 (0.71, 1.9) |
| foot > cav | +0.86 (1.41, 0.6) | +1.11 (0.70, 1.6) |
| AP > highDef | +1.73 (0.64, 2.7) | +1.84 (0.63, **2.9**) |
| CYCLE (three links as one term) | — | +0.35 (0.25, 1.4) |

The three cycle terms are strongly collinear when fitted together, so use the "alone" column for each link. Narrower
pairs, each fitted alone (pts per pair, z): Archers > Spears +3.3 (1.4), Archers > Heavy Infantry +2.0 (0.8),
Longbowmen > foot −2.0 (−1.2), Light Cavalry > shooters +1.2 (0.9), Lancers > shooters +0.2 (0.2), Spears > cav −0.4
(−0.3), Pike Phalanx > cav +1.0 (0.6), Halberds > highDef +1.8 (1.5), Crossbows > highDef +1.9 (1.6),
Lancers > highDef −0.1 (−0.1).

First baseline (old stats) for comparison: each link alone was about +1.35 per pair (z ≈ 2); CYCLE +0.52 (z 2.0);
AP > highDef +2.3 (z 3.7); Halberds > highDef +3.9 (z 3.1); Cavalry > Archers +6.4 (z 2.7); Infantry > Cavalry +5.3
(z 2.3); Archers > Infantry +0.5 (z 0.2).

**Reading:** the counters exist only weakly. A typical matchup (1 sd of a cycle term) is worth about 2–3 points of win rate.
**Archers > infantry does not appear at all, in either baseline.** AP > high-Def is the only counter that is
reliably positive. Why, by the dice:

| Matchup | Expected strain per attack | What it means |
|---|---|---|
| Archers shoot Infantry (3 dice v Def 5) | 1.0 | Infantry cross the 24″ gap at Pace 6 in about 3–4 activations; Archers (range 16) get about 2–3 shots, about 2–3 strain of the 7 needed. The infantry arrive nearly fresh |
| Archers shoot Spears (3 v Def 6) | 0.5 | even worse |
| Cavalry strike Archers (3 v Def 3) | 2.0 (front), 2.7 (flank) | Once in contact the Archers are nearly helpless: they can't shoot, they strike back with 1 die (0.5 strain v Def 4), and their friends can't shoot the cavalry either. But a rout still takes the charge plus 2–3 more strikes, at most one per round (fewer when the bid is low), and other enemy units have time to counter-charge the engaged cavalry. *Hypotheses, not measured:* see below |
| Archers shoot Cavalry on the approach (3 v Def 4) | 1.5 per shooter in range | Pace 12 crosses the gap in about 2 activations, so the cavalry arrive with roughly 1.5–3 strain from each shooter that could see them |
| Infantry strike Cavalry (3 v Def 4) | 1.5 | v Cavalry striking Infantry (3 v Def 5) 1.0: only a 1.5 : 1 edge |
| Halberds strike Heavy Infantry (3* v Def 5 → 3s) | 2.0 | v 1.0 without AP: AP doubles damage against Def 5–6, which is why this counter shows |

Damage per attack is small next to the 7 strain needed to rout. So fights last several rounds, and whatever deals
damage every round from a distance (shooters) builds up an advantage that the counter-units don't overturn.

**Why cavalry don't clearly beat archers is not yet measured.** The study records charges per unit, not who charged
whom or what followed. The next step is to log each charge's (charger, target) types, then whether the target routed
and whether the charger routed within the next 2 rounds. That would show whether cavalry lose the race on the
approach, during the 2–3 round grind, or to counter-charges.

### 4.6 Designer's sheet tweaks, later on 2026-11-29 (tags `sheet5`, `sheet5hard`)

After reading the first results, the designer changed the sheet. The run used the sheet exactly, with no `--set`:

| Unit | Before | After |
|---|---|---|
| Infantry | Drill 1, quantity 2 | Drill 2, quantity 3 |
| Cavalry | Drill 2 | Drill 1 |
| Archers | 3/16 | 3/14 |
| Crossbows | 3*/14 | 2*/14 |
| Mounted Archers | Drill 3, 3/14 | Drill 2, 3/10 |
| Handgunners | 5*/6 (5*/8 by override) | 5*/8 on the sheet |
| Bombard | Speed 0 | Speed 2 |
| Longbowmen | 4/20 | removed |

The pool is still 32 cards. The 2,000 normal-AI games used seeds 1–1000 and the 400 hard-AI games used seeds
50001–50200. There were no rejected AI actions. The pool differs from base4, so these runs can't be compared with it seed
by seed. Lift is measured against the average card, so removing the strongest card (Longbowmen, +7.1) raises every other
unit's lift a little.

| Unit | Normal before (base4) | **Normal now** ±1.1 / ±1.6 | Hard before | **Hard now** ±2–4 |
|---|---|---|---|---|
| War Wagon | +2.8 | **+7.5** | −2.3 | +6.6 |
| Bombard | −2.0 | **+6.4** | −5.1 | +1.6 |
| Volley Gun | +3.0 | +4.7 | +2.3 | +6.7 |
| Fanatics | +0.4 | +3.7 | +11.1 | +5.1 |
| Handgunners | +1.2 | +3.6 | +6.6 | −2.1 |
| Mounted Archers | +5.0 | +2.7 | +4.1 | +1.8 |
| Infantry | −3.1 | +2.3 | +1.4 | −1.6 |
| Lancers | −0.2 | +0.9 | −6.3 | **+10.9** |
| Cavalry | +1.2 | +0.9 | +5.1 | −0.2 |
| Light Cavalry | +1.3 | −0.2 | +0.7 | +3.5 |
| Halberds | −1.1 | −0.7 | −6.3 | +6.7 |
| Spears | −0.9 | −0.8 | +1.3 | −4.7 |
| Light Infantry | −1.9 | −1.5 | −3.7 | −6.7 |
| Crossbows | +3.5 | −1.7 | −3.1 | +1.1 |
| Archers | +1.9 | −2.2 | +0.2 | +1.7 |
| Heavy Cavalry | −3.5 | −3.0 | +0.2 | −6.2 |
| Heavy Infantry | −2.9 | −3.2 | −3.2 | −2.6 |
| Pike Phalanx | −4.8 | **−5.1** | −12.7 | **−8.2** |
| Chariots | −5.0 | **−9.8** | +0.8 | **−12.3** |

Findings:
- **The Bombard's Speed 2 overshot under the normal AI** (−2.0 → +6.4). Under the hard AI it is about even (+1.6 ±3.6).
- **The artillery and wagons are now the strongest group.** War Wagon is top or near it with both AIs, and Volley Gun is
  +5 to +7.
- **The shooter nerfs and the Infantry buff worked under the normal AI.** Mounted Archers +5.0 → +2.7, Crossbows
  +3.5 → −1.7, Archers +1.9 → −2.2, Infantry −3.1 → +2.3. Archers and Crossbows may now be slightly weak.
- **Chariots are now the weakest unit with both AIs** (−9.8 and −12.3), although their stats didn't change. Pike Phalanx
  stays weak with both (−5.1 and −8.2), and Heavy Cavalry and Heavy Infantry are weak with both. All four Drill 0
  close-combat units are now below average under both AIs.
- **Lancers and Halberds swung from −6.3 to +10.9 and +6.7 under the hard AI** with unchanged stats. The swing is larger
  than the error bars allow. A seed bootstrap (300 resamples) gives the same SEs (±2.8), and Lancers win 60% and 59% in
  the two halves of the new run, so the new numbers are stable for this pool. The cause is either the pool change (fewer
  and weaker shooters, which suits AP charges) or a fluke in the earlier hard run. Under the normal AI both units are
  about even, before and after.
- Normal and hard AI disagree on Bombard, Handgunners, Lancers and Halberds. Treat those as open questions. The
  consistently weak units (Chariots, Pike, Heavy Cavalry, Heavy Infantry) and the consistently strong ones (War Wagon,
  Volley Gun, Fanatics) are the safe conclusions.

### 4.7 Quick screen of the designer's second tweak (tag `sheet6`, 500 normal games, seeds 1-250)

Changes: Archers 3/14 → 4/14, Crossbows 2*/14 → 3*/14, Heavy Cavalry Speed 10 → 12 and Melee 5 → 7, Pike Phalanx and
Chariots removed (30-card pool). There were no rejected AI actions. At 500 games the SEs are about ±2.2 (two copies) and
±3.2 (one copy), so only gaps of about 6 points are individually reliable. Removing the two weakest units lowers every
other unit's lift a little.

| Unit | sheet5 (2,000 games) | sheet6 (500 games) |
|---|---|---|
| Volley Gun | +4.7 | +6.3 ±3.1 |
| War Wagon | +7.5 | +6.2 ±3.2 |
| Handgunners | +3.6 | +6.0 ±3.2 |
| Bombard | +6.4 | +5.4 ±3.3 |
| Archers | −2.2 | +3.3 ±2.1 |
| Crossbows | −1.7 | +1.7 ±2.2 |
| Light Infantry | −1.5 | +0.4 ±2.3 |
| Mounted Archers | +2.7 | +0.1 ±2.2 |
| Fanatics | +3.7 | 0.0 ±2.9 |
| Halberds | −0.7 | −0.7 ±2.2 |
| Light Cavalry | −0.2 | −0.7 ±2.2 |
| Cavalry | +0.9 | −1.0 ±2.2 |
| Infantry | +2.3 | −1.5 ±1.8 |
| Lancers | +0.9 | −1.6 ±2.2 |
| Heavy Cavalry | −3.0 | −3.3 ±2.1 |
| Heavy Infantry | −3.2 | −3.8 ±2.1 |
| Spears | −0.8 | −4.0 ±2.2 |

Findings:
- **The four single-copy guns and wagons are all at +5 to +6 again.** Each is only about 2 SE on its own, but all four
  were strong in sheet5 too, so as a group they are the clearest problem now.
- **The Heavy Cavalry buff didn't help** (−3.0 → −3.3). It still activates in only 55% of rounds, charges 0.3 times a
  game and deals 2.5 strain. Its stat line isn't the limit: at Drill 0 it rarely gets a charge lined up. Heavy Infantry
  (also Drill 0) is unchanged at −3.8.
- **The Archers and Crossbows buffs moved them up about 4–5 points**, to slightly above average. That is within the
  noise of a 500-game run.
- **Spears dropped to −4.0** without a stat change. Removing Chariots (a mounted target for spears) may be part of the
  reason. Check with a bigger run before acting on it.

### 4.8 Loose-formation pass-through (tags `loose1`, `noloose1`, 500 normal games each, seeds 1-250)

Rule (designer, 2026-11-29): units in loose formation can pass through, and be passed through by, friendly units on any
move, if they end clear. Both runs use the sheet of §4.7 and the new Withdraw (face the enemy, march back at half Pace,
no turning away). They differ only in the pass-through rule (`--no-loose-passage` for the control). There were no
rejected AI actions.

- **The AI uses the rule** about 1.2 times a game, almost always with a loose-formation unit moving: Light Cavalry
  0.32 passes per game fielded, Light Infantry 0.27, Mounted Archers 0.23.
- **It doesn't make the AI screen.** Sight lines blocked by a friendly unit (counted at the start of each round): 5.3
  a game without the rule and 5.1 with it. Light Infantry blocks 0.70 a game either way, already second only to Mounted
  Archers, but that is incidental blocking, not a deliberate screen. The AI judges one activation at a time, so it
  doesn't plan "put the skirmishers in front, then advance through them".
- **Strength:** Light Cavalry −0.8 → +5.2 (±2.2 each; z about 1.9 for the difference, so probably real). It uses the
  rule to get through and out of its own lines. Light Infantry −1.5 → −3.1 and Mounted Archers +1.6 → −0.5 are within
  noise. Fanatics −0.8 → −6.1 is a large move for a unit the rule doesn't touch directly; check it with a bigger run.
  Withdraw counts didn't change.

---

## 5. Diagnosis

1. **Drill 0 close-combat units are systematically weak.** The bottom four by lift are exactly the four Drill 0 melee
   units: Chariots −5.0, Pike Phalanx −4.8, Heavy Cavalry −3.5, Heavy Infantry −2.9. They are activated only 51–64% of
   the rounds they're alive (every Drill 1+ unit 74–93%), make 0.3 charges a game (Drill 1–3 melee units 0.8–1.2,
   Light Infantry 0.6), and deal 1.5–2.5 strain a game. Heavy Infantry rolls 10 melee dice but makes 0.5 attacks a game. A Charge uses only the
   unit's own Mobility, so a Drill 0 unit can charge only what is straight ahead, and it turns only by spending an activation not
   moving. Opponents simply stay out of its forward arc. Drill 0 shooters are fine (Longbowmen, Crossbows, Volley Gun,
   War Wagon are all positive), because shooting has no facing problem beyond the front-edge sight line.
   **Hard-AI update (§4.4):** the low activation rates persist with the hard AI (0.55–0.63). But only the two Drill 0
   foot stay weak (Pike −12.7, Heavy Infantry −3.2). The two Drill 0 cavalry come out about even (Chariots +0.8,
   Heavy Cavalry +0.2), because their Pace 10–14 lets a good player make each activation count. So Drill 0 is
   crippling when combined with low Pace; with high Pace it is a skill tax the normal AI fails to pay.
2. **Long-range shooting is the strongest thing in the game.** Six of the seven shooters are positive (Bombard, now
   nerfed, is the exception), and most close-combat foot are negative. Longbowmen deal the most strain of any unit (8.3 a game)
   from a 20″ range that nearly spans the 24″ gap.
3. **Mounted Archers combine three good things:** shooting (3/14), mobility (Pace 8, Drill 3) and loose formation (Def 2*: enemy
   shooters need 6s). Melee units can't catch them, and shooters can barely hurt them. Their weak point (Def 2 in melee)
   rarely gets tested: they take 5.1 strain a game, about the same as Archers.
4. **The intended rock-paper-scissors is too flat** (see §4.5). This is a rules-level issue more than a single stat.
5. **Lift tracks damage dealt, and durability is worth little.** Across the 20 units (normal baseline), lift correlates
   with strain dealt per game at r = +0.91. It also correlates with routs credited (+0.82), activations per round (+0.76)
   and attacks (+0.75). Durability barely registers: strain taken +0.27, rout% +0.25, and rounds alive −0.36 (the
   long-lived units are the losing ones). Durable anvils (Pike Phalanx: 23.5% rout, 9.4 rounds alive; Spears 30.8%, 9.1)
   often survive while the rest of their army is routed around them. Defeat comes at 5 routs of 8, counted across the
   whole army, so a unit that neither deals strain nor stops the enemy reaching its friends adds little. Durable units
   need either real return damage or a way to protect others, by blocking lanes or pinning attackers.
   Caveat: strain dealt is partly a result of winning (a winning army stays alive and keeps dealing damage), so the
   correlation overstates the causal link.

---

## 6. Suggested fixes

Ordered by priority. **Lifts are relative**, so change a few things, rerun the baseline, then look again rather than
fixing everything at once. Each suggestion lists one primary change and an alternative. Effect sizes are educated
guesses, not tested. For scale, the Bombard went from +16.5 to −2.0 by losing 1 die and 4″ of range together.

### Priority 1: Longbowmen 4/20 → 4/16
The biggest outlier with both AIs (+7.1 normal, +16.9 hard). Their 20″ range against a 24″ gap means they shoot almost
from deployment; 16″ (the same as Archers and the Volley Gun) forces them to advance or wait, and they keep the most
dice of the standard bows.
- Alternative: 3/20 (keeps the long range, with Archers' dice).
- Given the hard-AI size (+17), one step may not be enough. If 4/16 still leaves them above +4, use 3/16.

> **Designer ruling, later on 2026-11-29:** Drill 1 is ruled out for Heavy Cavalry and Heavy Infantry. The designer would
> remove them rather than give them Drill 1. Pike Phalanx and Chariots have since been removed (§4.7). Priorities 2 and 3
> below are therefore superseded. Any fix for the remaining Drill 0 melee units has to keep Drill 0.

### Priority 2: Pike Phalanx → Drill 1 (and probably Melee 4)
The weakest unit with both AIs (−4.8 normal, −12.7 hard). It deals 1.5–1.9 strain a game and rarely charges. Pace 4 and
Drill 0 together mean it almost never reaches a fight on its own terms.
- Drill 0 → 1 fixes the turning. Melee 3 → 4 gives it a real threat when it arrives (2 strain a strike v Def 4) and
  serves "infantry beats cavalry". Given −12.7 under the hard AI, test both together.
- Alternative: Pace 4 → 5 with Drill 1.

### Priority 3: Heavy Infantry → Drill 1
Weak with both AIs (−2.9, −3.2), and the starkest case of a unit that never gets to use its stats: 10 melee dice, 0.5–0.6
attacks a game, 0.3 charges.
- Alternative, if Drill 0 is part of its identity: Pace 6 → 7.

### Priority 4: Mounted Archers 3/14 → 3/12
About +4 to +8 in every setting and with both AIs: the most consistent outlier, though smaller than Longbowmen. Trimming range makes
them come closer to the enemy's melee.
- Alternatives: Drill 3 → 2 (harder to kite), or remove loose formation (Def 2* → 2, so shooters can hit them on 2s).
  Removing loose formation is a big swing, probably too much. Drill 2 is the gentler second lever.

### Not now: Chariots and Heavy Cavalry
Weak under the normal AI (−5.0, −3.5) but about even under the hard AI (+0.8, +0.2). Their weakness is mostly the
normal AI handling Drill 0 badly. Leave their stats. If the AI's handling is improved, recheck. If human playtesters
find them clumsy, Drill 1 is the lever, but expect them to become strong (Pace 14 with 7 dice, Pace 10 with 5).

### Rules alternative to Priorities 2–3, if Drill 0 is meant as a design identity ("lumbering")
Give Drill 0 units one free pivot during a Charge, or let them pivot once *and* move. That helps the slow melee units
most, and does nothing for the shooters. It would also help Chariots and Heavy Cavalry, so check them again.

### Watch after the next rerun (leads, not yet conclusions)
- **Fanatics:** +0.4 normal but +11.1 ±4.0 hard and +4.6 dense. If the next hard run agrees, trim Melee 5* → 4*.
- **Halberds, Lancers:** about even under the normal AI, −6.3 each under the hard AI (z ≈ −1.8). Both are AP melee
  units. Recheck before acting.
- **Crossbows:** +3.5 normal, −3.1 hard, mixed by terrain. No change.
- **Infantry:** −3.1 normal, +1.4 hard. No change for now. Melee 3 → 4 remains the lever if it stays weak, and it would
  serve "infantry beats cavalry".
- **Volley Gun, War Wagon:** within noise. War Wagon is the hardest unit to rout (20.5%).
- **Bombard:** negative in every setting (−2.0 normal, −5.1 hard). After its large nerf, wait one more run. If it stays
  below −3, 2*/26 is a gentle step back.
- **Handgunners (+1.2 normal, +6.6 hard at 5*/8):** fine for now. **Put 5*/8 on the sheet**, or the next sync reverts
  them to 5*/6, and `app.js`'s fallback stats must match (a test checks it).
- **Light Infantry:** −1.9 normal, −3.7 hard, −6.5 drafted. Mildly weak. Candidate: Ranged 2/6 → 2/8.
- **Archers, Cavalry, Light Cavalry, Spears:** balanced. Several units swing with terrain density (Fanatics −5.5 open v
  +4.6 dense), which is flavour, not imbalance.

### Suggested next test
Fix run with Priorities 1–4 together. Play it with the normal AI on seeds 1–1000 (2000 games, about 1.5 h), so it can be
compared seed by seed with base4. Then 200 seeds with the hard AI on 50001–50200 (400 games, about 1.1 h), to compare
with the `hard` run. Command in §8.

### Rules-level suggestions for the counter cycle (designer's call)
These matter more for the intended identity than any single stat:
- **Archers > infantry** needs more damage before contact, or slower contact. Options: more shooting dice on bows (Archers
  3 → 4 dice, then rebalance), or a shooting bonus against units that marched this round. Any of these makes shooting
  stronger overall, so pair it with the Longbowmen and Mounted Archers trims.
- **Cavalry > archers** could come from a charge bonus against shooters (e.g. reroll misses on the charge strike, like a
  flank attack), so the rout comes in 2 strikes rather than 3–4. Measure first where the cavalry lose (see §4.5).
- **Infantry > cavalry:** Infantry Melee 4 (above). Spears or Pike could get a "cavalry charging their front
  re-rolls hits" type rule, if that's wanted.
- **AP > high-Def already works.** Leave it.

---

## 7. Caveats (read before drawing conclusions)

- **AI quality.** Everything depends on the AI playing each unit about as well as a person would. The hard-AI check
  (§4.4) showed this matters: the Drill 0 cavalry went from clearly weak to even, and the gaps between units doubled.
  Human players are likely better still, so the hard-AI figures are probably the better guide to real games. Human
  playtests of Drill 0 units and of Longbowmen would test it best.
- **The hard-AI run is small** (400 games, SE ±2.5–4). Its single-unit surprises (Fanatics, Halberds, Lancers) need a
  second run before acting on them.
- **Random assignment ≠ real drafts.** It measures unit strength against an average army. In real drafts players pick
  around what they see, which tends to shrink small differences and punish counterable units more.
- **The defeat rule** (lose at the 5th rout of 8) matches the app's rules page and the engine. A different threshold would
  shift the value of fragile hitters (Fanatics, Chariots) against durable units (War Wagon, Pike).
- **Handgunners were tested at 5*/8 by a command-line override.** The sheet still says 5*/6. Put 5*/8 on the sheet
  (and sync, which also updates `app.js`'s fallback) before the next fix run, so the runs match the game as intended.
- **Rejected AI actions.** The harness drops any AI action the engine rejects. From 2026-11-29 it counts these per game
  (`rejected`, `rejectedWhy` in each record); 4 test games had none. Earlier runs did not record them.
- **Only 8 v 8 games** were run. 12-card games (6 a side) may differ, especially for quantity-1 units.
- **Side runs are small** (500 games, SE about ±2–3.5). Use them for direction, not exact size.
- **Lifts are relative to the current pool.** Changing any unit moves the others.

---

## 8. Reproducing and extending

### Data
- `runs5/base4-*.json`: current baseline (2000 games). `runs5/open-*`, `runs5/dense-*`, `runs5/draft-*`: side runs.
  `runs5/hard-*`: hard AI. `runs5/base-*`: first baseline (old stats). `runs5/old-pace/`, `runs5/old-bombard/`: superseded
  partial runs. `runs5/*-summary.json.out`: per-unit tables as JSON. `runs5/` is git-ignored.
- Each game record: `{seed, swap, mode, terrainMode, level, winner, rounds, terrain: {type: count}, bids: [...],
  masters: [...], rejected, rejectedWhy, units: [{id, name, owner, routed, routRound, activations, roundsAlive, attacks, strikes, shots,
  dealt, taken, routsDealt, charges, flankCharges, withdraws, marches, pickOrder, endStrain, firstRout}], ms}`.

### Tools
- `tools/balance/study5.js`: plays the games. Flags: `--first --seeds --out --level=normal|hard --mode=random|draft
  --terrain=normal|open|dense --army=16 --rounds=30 --set="Unit.Stat=value;..." --csv=path`.
- `tools/balance/run5.js`: runs study5 in parallel chunks of 5 seeds. It skips chunks that are already complete, so a
  stopped run resumes where it left off.
- `tools/balance/analyse5.js`: lift table and pairwise counters.
  `node tools/balance/analyse5.js runs5 base4 [--pairs] [--json=out.json]` (tags can be comma-joined).
- **Same-army test of one change** (`--mode=mirror`, analysed by `tools/balance/mirror5.js`). Each seed draws one 8-card
  army that contains every tested unit. Both sides get that army, and only one side's copies of the tested units carry
  the `--test` stats (`--set` still changes both sides). The second game of each seed puts the new stats in the other
  seat. The new side's win rate minus 50 is the effect of the change, on roughly the same scale as lift
  (lift(new) − lift(old) for one copy). Army-composition noise is gone, but each game is still one win or loss, so the
  SE is about 50/√games points (±3.5 at 200 games, ±2.5 at 400). Use it for changes expected to move a unit by 5 or
  more points, or run more seeds. It also prints the rout margin (the old side's routs minus the new side's), which
  responds sooner, and the tested unit's own numbers, new copies against old.
  ```
  node tools/balance/run5.js mPike 1 150 --jobs=18 --chunk=3 --mode=mirror "--test=Pike Phalanx.Drill=1"
  node tools/balance/mirror5.js runs5 mPike
  ```
- `tools/balance/counters5.js` (class counter tests, §4.5) and `tools/balance/bootstrap5.js` (bootstrap SEs).
- **Step-by-step guide to all of these: `tools/balance/README.md`.**

### Commands used
```
node tools/balance/run5.js base4 1 1000 --jobs=18 "--set=Handgunners.Ranged=5*/8"
node tools/balance/run5.js open 20001 250 --jobs=6 --terrain=open "--set=Handgunners.Ranged=5*/8"
node tools/balance/run5.js dense 30001 250 --jobs=6 --terrain=dense "--set=Handgunners.Ranged=5*/8"
node tools/balance/run5.js draft 40001 250 --jobs=6 --mode=draft "--set=Handgunners.Ranged=5*/8"
node tools/balance/run5.js hard 50001 200 --jobs=18 --chunk=2 --level=hard "--set=Handgunners.Ranged=5*/8"
```
About 15 normal games a minute with 18 jobs on this machine (14 cores); hard-AI games are about 5–6× slower.

### Testing a fix without editing the sheet
Use `--set` with a fresh tag, e.g.:
```
node tools/balance/run5.js fix1 1 1000 --jobs=18 "--set=Handgunners.Ranged=5*/8;Longbowmen.Ranged=4/16;Pike Phalanx.Drill=1;Pike Phalanx.Melee=4;Heavy Infantry.Drill=1;Mounted Archers.Ranged=3/12"
node tools/balance/analyse5.js runs5 fix1 --pairs
node tools/balance/run5.js fix1hard 50001 200 --jobs=18 --chunk=2 --level=hard "--set=(same as above)"
```
Reusing seeds 1–1000 means the fix run uses the same card pools, splits and terrain decks as base4. The two runs can be
compared seed by seed (common random numbers), which makes the comparison much tighter than either run alone.

### Engine and AI changes made during the study (uncommitted at time of writing)
- `engine.js`: `ignoresSlowing`: Pace `*` ignores slowing terrain in V5 (designer ruling 2026-11-28), with a test in
  `tests/v5-rules.test.js`. Rules page and GUIDED-PLAY.md updated to match.
- `ai.js` / `engine.js`: when terrain is crowded and the coarse placement grid has no legal spot, the AI and the
  engine's legal-action list now fall back to the finer grid the engine already used. Before, the AI crashed in that
  case. Found by the dense-terrain run (seed 30155).
- `tests/v5-rules.test.js`: new test that an engaged unit can't shoot, at any target.
- `tools/balance/study5.js`: counts AI actions the engine rejects.
- `app.js` fallback stats and `unit-cards-source.csv` synced to the sheet. All 261 tests pass.
