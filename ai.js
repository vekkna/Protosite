/*
 * Seize the Day — AI opponent.
 *
 * Works only through the rules engine: it proposes whole activations ("plans") for each unit, lets the
 * engine validate them, and scores the resulting positions. Nothing here names a unit or hard-codes a
 * stat, so it keeps working when the unit list or the numbers change.
 *
 *   SeizeAI.choose(state, player, options) -> { actions: [...engine actions], note }
 *   SeizeAI.play(state, player, options)   -> new state after carrying those actions out (Node, tests)
 *
 * options: { level: 'easy' | 'normal' | 'hard', random: () => number, weights: {...} }
 */
const SeizeAI = (() => {
    const E = typeof SeizeEngine !== 'undefined' ? SeizeEngine : require('./engine');
    const PX = E.PX, G = E.geometry, ROUT = E.ROUT_STRAIN, other = E.other;

    const DEFAULTS = {
        strain: 2.0,        // value of a unit's worth of strain (curved: later strain is worth more)
        routed: 3.0,        // value of removing a unit, on top of its strain
        victory: 6.0,       // value spread over progress to the rout threshold
        threatNow: 0.9,     // enemy attacks that can still happen this round
        chanceNow: 0.6,     // my attacks that can still happen this round
        nextRound: 0.35,    // either side's attacks next round
        focus: 0,           // 1 = threatTotal assigns attacks one at a time, each valued against the strain already expected on its target (focusTotal: multi-unit coordination); 0 = each attacker's best blow alone, as v18. 2026-12-06, normal v v18: 203-189 over two runs, with focusReply 306-286; ~52%, unproven, so off
        focusDecay: 0.85,   // focus: discount on each later attack (1: 100-97 v v18)
        focusReply: 0,      // 1 = the same for the enemy's engine-checked replies (replyThreat); 0 = each enemy unit's best attack alone, as v18
        nextAttacks: 3,     // how many of each side's best attacks next round count (in assess and replyThreat). 5 (bids average ~4.7): 96-100 v v18 at normal, so 3
        approach: 0.012,    // per inch closer to the nearest enemy, per unit
        standoff: 0.1,      // replaces the plain pull to the nearest enemy (designer, 2026-12-02: the AI should go after what each unit counters, and archers shouldn't walk at foot): see standoffCost. 0 = the plain pull, as before 2026-12-02. Normal v normal, V5.3: 0.03 55%, 0.1 55% over 480 games (z 2.1), 0.3 44%
        pathPull: 0,        // standoff: measure distances round impassable terrain (pathDist) instead of straight; 0 = straight, as v18. 2026-12-06, normal v v18: 93-102 alone, with flankSetup 95-104; with approach 0.024 104-96 then 78-119 on fresh seeds: no gain, so off
        support: 0,         // standoff: cost (scaled by how close the nearest charging enemy is) of a unit with no friend within supportGap inches; 0 = off, as v18. 0.15: 88-105 v v18 at normal
        supportGap: 5,      // support: centre-to-centre inches that count as a supporting friend
        counterMove: 4,     // standoff: inches of distance a unit will go out of its way per point of expected strain edge (edgeOf) to reach a better target. 2 and 8 measured no different (160 games each)
        maneuver: 0.08,     // bidding: value of an activation that makes no attack
        lookahead: 0.8,     // weight of the best follow-up activation
        reply: 1.0,         // weight of the enemy's engine-checked replies (replaces the rough threat guess)
        probe: 8,           // how many of the best options get that check
        playLite: 0,        // play-outs choose from fewer plans (facings at the two nearest enemies, two move lengths): cheaper, rougher
        thinkMs: null,      // hard: stop starting play-outs after this many ms (best-first; the leading option and passing always get one); null = the level's (hard 3000); 0 = no limit (reproducible, as before 2026-11-28)
        lookWidth: null,    // how many of the best options get the lookahead (their best follow-up activation); null = the level's (normal 0, hard 5)
        playout: 1,         // 1 = value leading options and passing by playing the round out (roundValue), at levels that allow it (hard); 0 = as v4
        rollouts: 0,        // play-outs per option; 0 = one play-out with typical dice from each exact result of the opening
        resolveFirst: 0.1,  // play-out: bonus for an option that rolls its dice now rather than later
        winBonus: 50,       // extra value of the rout that wins the battle
        leafWin: 50,        // the same, in play-out leaves (a smaller value makes them less noisy)
        combos: 1,          // 1 = let combined attacks on a shared target challenge the chosen activation (comboChallenger); 0 = as v3
        planner: 0,         // 1 = plan the whole turn (planTurn, experimental, unproven); 0 = one activation at a time (chooseCommand)
        timeBudget: 2000,   // ms the turn planner may spend deepening
        split: 3,           // opening attacks that get every dice outcome searched separately
        draftSmart: 1,      // 0 = original stats-only draft, random terrain, fixed deployment
        draftTerrain: 1.0,  // weight of the top terrain tile when choosing a unit
        draftCounter: 0.5,  // draft: weight of each unit's average duel against the enemy's cards drafted so far (counter-picking). With draftStrength 0.5: 56% against draftStrength 1 alone, 61% against the draft before 2026-12-02 (fresh seeds)
        draftStrength: 0.5, // draft: weight of each unit's average duel (duel, 24" apart) against every other card in this game (all-round strength). 2026-12-02, normal v normal, V5.3, 160 games each: 0.5 alone 61%, 1 alone 71%
        draftMix: 1,        // draft: bonus per role (ranged, fast, strong, tough) the army still lacks, so it drafts a balanced force; 0 = as v13
        deployRoom: 0.3,    // deployment: cost of standing too close to a friend to pivot freely (0 = pack units flush)
        deployDuel: 0,      // deployment: weight of the approach-and-blows duel (duel) with each enemy already deployed opposite; 0 = the one-blow exchange, as v14
        deployReserve: 0,   // deployment (with deployDuel): weight of half the gap to the best undrafted card's duel against the same enemy (leave that slot for a better answer); 0 = off
        deployGeo: 0,       // deployment: weight of the board facts against enemies already deployed (deployGeo: sight lines for shots both ways, impassable ground between would-be fights); 0 = off
        deployRandom: 0,    // experiments only: 1 = deploy at a random legal spot (draft and terrain unchanged)
        deployLane: 1,      // deployment: cost per unit-width of lane ahead that undrafted cards could fill with terrain (deploy in the gaps between them; designer request 2026-11-27); 0 = as v13
        passMargin: 0.02,
        lastTurnMargin: 0,  // the margin an option must beat passing by on my last turn of the round (negative = act even if a little worse); NaN or null = passMargin, as v17 (passBest=0,lastTurnMargin=NaN). 0 (2026-12-06): 51-48 vs passMargin, unused commands 1.23 -> 0.94 a round; -0.3 41-57; always act 51-48
        passBest: 1,       // 1 = pass only if the best option doesn't beat passing by passMargin, and sample (normal, easy) only among options that do; 0 = compare the sampled option with passing, as v17
        bidSmart: 1,        // bidding: value Master Tactician from the position (bidTiming); 0 = flat 1.15 / 0.9 multipliers, as v13
        bidMT: 1.6,         // bidSmart: Master Tactician's base worth, in command markers (round-robin of fixed bids, 2026-11-28: worth one to three)
        bidStrike: 0.6,     // bidSmart: worth of the first blow when both sides can attack this round, per unit of the best such attack
        bidEscape: 0.5,     // bidSmart: worth of Withdraw (mine to use, theirs denied) for engaged units that are losing their fight
        bidClose: 0.08,     // bidSmart: per pair of enemies within two moves of a charge, in command markers (who gets in first next round)
        bidCardCost: 0.3,   // V5.5: strain-equivalents per point a bid card is above the lowest in hand (it's gone until the hand refills)
        bidHands: 1,        // V5.5: value the hands both sides keep after this bid (handValues); 0 = only bidCardCost, as v15
        bidGamma: 0.8,      // bidHands: weight of each later round against this one (game ends, positions change)
        bidHandMT: 2,       // bidHands: Master Tactician's worth in a typical later round, in command markers
        bidLaterMin: 0.5,   // bidHands: a later round's command is worth at least this (strain-equivalents), even while the armies are apart
        bidCap: 3,          // bidSmart: Master Tactician is never worth more than this many command markers (uncapped, it bid 1-3 too often and lost 27% to always-max)
        bidFixed: 0,        // experiments only: 0 = bid from the payoff matrix; -1 = always bid the most allowed, -2 one less, -3 two less; n > 0 = always bid n (or the most allowed)
        v5Aim: 1,           // V5: also aim charges at points along the one edge each enemy may be charged on, and plan Withdraws; 0 = as v12
        v53Escape: 0,       // V5.3: also plan Withdraws turned away from what it touches, forwards or back, as far as it can or just clear
        v53Aim: 0,          // V5.3: more charge aims along each edge (a charge ends at the angle it arrives at), also for mid-March charges
        flankSetup: 0,      // V5.3: rough threat credits a charge that may meet a flank (it Shakes the target, so misses are rerolled); 0 = only a target already Shaken, as v18. 2026-12-06, normal v v18: 99-99, so off
        v5Threat: 1,        // V5: rough threat knows a flank strike rerolls misses and which edge a charge may meet; 0 = as v12
        pivotMove: 1,       // V4: after an opening pivot, go on to move or charge (v11 and earlier only did so where Reform existed); 0 = as v11
        fixedShots: 1,      // V4: a shooter can't pivot and shoot in one activation, so threat counts only shots from its current facing; 0 = as v11
        marchShoot: 1,      // V5.2: plan March then Shoot and Shoot then March, and count a shooter's threat out to Pace + Range; 0 = as v13
        midCharge: 1,       // V4: also plan advance, pivot, charge (a pivot mid-Move keeps the charge there); 0 = as v9
        closeCharge: 1,     // 1 = also plan charges shorter than 0.3 inch (v9 and earlier skipped them, so units left that close never charged)
        stuckDraft: 0,      // V4 draft: appeal lost by a unit that can never turn (Drill 0, no Reform). 0.5 measured no gain (2026-11-21), so off
        urgency: 0,         // V4: how far a side that is level or behind on routs discounts its own losses late in a battle. 0.5 measured no gain once closeCharge/midCharge were in (2026-11-21), so off
        urgencyFrom: 6,     // round from which urgency starts to build
        urgencyRamp: 6,     // rounds over which it reaches full strength
        // V5.3 Camps (2026-11-30): the battle is won by destroying the enemy camp (a Defence 4* card; 7 strain destroys it).
        // Tuned at normal level against the same AI treating camps as ordinary targets (2026-11-30, see HANDOVER run log):
        // valuing camp strain much higher (20 / 60) or marching on the camp (campPull, campRace 0.3) loses units and games.
        campStrain: 12,     // value of a camp's strain, curved like a unit's: 7 strain is campStrain, but that ends the game (campWin)
        campWin: 40,        // extra value of the strain that destroys a camp (in threat estimates; a finished battle scores 1000)
        probeSpread: 0,     // hard: also play out the best option of every unit, not only the overall leaders; 0 = as v18
        nextPlay: 0,        // play-out leaves: weight of the next round played out (once each side as Master Tactician); 0 = as v18
        nextMT: 3,          // nextPlay: commands for the Master Tactician of that round
        nextOther: 5,       // ... and for the other side
        fastDice: 0,        // play-outs: value each attack's dice in three bands plus a rout, not every result (faster, rougher); 0 = exact, as v18
        stopAfter: 0,       // play-out: an option is worth at least itself followed by passing (my greedy follow-ups can't make it worse); 0 = as v18
        playMax: 0,         // hard: play out at most this many options (0 = all, as v19)
        tempo: 0,           // threat map over the next activations (tempoValue: terrain, facing, flanks, Drill 0 turns); 0 = off, as v18
        tempo1: 0.5,        // tempo: weight of a threat one activation away
        tempo2: 0.2,        // ... two activations away
        tempo3: 0.06,       // ... three
        tempoBack: 0.6, 
        readyFrac: 0,       // tempoFar: count activations in fractions and aim Drill 0 turns along the first leg of the path; 0 = whole activations, straight at the target
        tempoFar: 0,        // tempo: cost per activation each of my units needs before it can attack anything (readiness)
        drill0Face: 0,      // plansFor: keep a Drill 0 unit's turn in place (it ends the activation; v18 dropped it); 0 = as v18
        edgeMoves: 0,       // plansFor: also stop just outside the charge or shooting reach of each nearby enemy; 0 = as v18
        terrainAim: 0,      // plansFor: also face towards nearby forests, fields and hills (to march into them); 0 = as v18    // tempo: share of the target's blow back taken off a frontal charge
        campRace: 0.05,     // per inch the enemy's nearest unit is further from my camp than my nearest unit is from theirs
        campPull: 0,        // per inch each of my units is from the enemy camp (a march on it; 0.02-0.05 measured worse)
        campGuard: 0.5      // per inch inside its reach (Pace + 2") that an enemy unit stands from my camp, when none of mine is nearer the camp
    };
    const LEVELS = { easy: { temperature: 0.35, depth: 1, probe: false, beam: 1, turnDepth: 1 }, normal: { temperature: 0.08, depth: 2, probe: true, beam: 3, turnDepth: 2, lookWidth: 0,
            weights: { approach: 0.006 } },   // approach 0.006 (2026-11-28): 163-135 against 0.012 over 298 games; Texel-fitted weights did no better (161-138)   // lookWidth 0 (2026-11-28): 132-125 against 5 over 260 games, at half the time
        hard: { temperature: 0, depth: 2, probe: true, playout: true, beam: 6, turnDepth: 4, lookWidth: 5, thinkMs: 3000,
            weights: { playLite: 1, stopAfter: 1, probeSpread: 1, drill0Face: 1, nextPlay: 0.5, probe: 16 } } };
    // hard (2026-12-07, v19): stopAfter + probeSpread + drill0Face + nextPlay .5 + probe 16 at 20 s single-threaded beat
    // v18 41-19. thinkMs 3000: the designer's maximum (2026-12-07). With the browser's helper workers (ai-worker.js) hard
    // takes about 0.9 s a decision on average and rarely needs the whole 3 s.   // lite play-outs: about twice as fast, no weaker (23-17 and 21-18 vs full, 2026-11-28)   // thinkMs: designer wants hard to take at most about 3 s an activation (2026-11-28); a play-out already started may run past it

    // ---------- small geometry ----------
    const centre = u => ({ x: u.x + u.w / 2, y: u.y + u.h / 2 });
    const norm180 = a => { a %= 360; if (a > 180) a -= 360; if (a <= -180) a += 360; return a; };
    const bearing = (from, to) => Math.atan2(to.x - from.x, -(to.y - from.y)) * 180 / Math.PI;   // engine angle: 0 = up
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    // V5.3 Camps: a camp is a card in s.units but not part of the army; campOf finds it.
    const army = (s, p) => s.units.filter(u => u.owner === p && !u.camp);
    const campOf = (s, p) => s.units.find(u => u.camp && u.owner === p) || null;
    const withCamp = (s, p, units) => { const c = campOf(s, p); return c ? [...units, c] : units; };
    function segmentHitsCircle(a, b, c, r) {
        const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / l2)) : 0;
        return Math.hypot(a.x + t * dx - c.x, a.y + t * dy - c.y) < r;
    }
    /** Is the straight path between two units obstructed by another unit or impassable terrain? */
    function pathBlocked(s, a, b) {
        const ca = centre(a), cb = centre(b);
        for (const o of s.units) if (o.owner && o.id !== a.id && o.id !== b.id && segmentHitsCircle(ca, cb, centre(o), Math.min(o.w, o.h) * 0.45)) return true;
        for (const t of s.terrain) if (E.TERRAIN[t.type].impassable && segmentHitsCircle(ca, cb, centre(t), t.w / 2)) return true;
        return false;
    }

    /**
     * pathPull (2026-12-06): walking distance between two points round impassable terrain, in pixels. The straight-line
     * pull left a unit behind a swamp with nothing to gain from walking round it, so it passed. Each impassable disc is
     * widened by half a card (PATH_CLEAR) and ringed by PATH_K waypoints just outside it; a gap narrower than a card is
     * closed. Waypoint-to-waypoint distances (Floyd) are kept per terrain layout, and from each target point its
     * distance to every waypoint, so a query is one pass over the waypoints the start point can see. Units are not
     * obstacles (they move). A point inside a widened disc ignores that disc. Board edges: waypoints off the board are
     * dropped.
     */
    const PATH_K = 12, PATH_CLEAR = 1.3 * PX;
    const pathGraphs = new Map();
    function pathGraph(s) {
        const walls = s.terrain.filter(t => E.TERRAIN[t.type] && E.TERRAIN[t.type].impassable);
        const key = walls.map(t => `${t.x},${t.y},${t.w}`).join('|') + `|${s.width},${s.height}`;
        let g = pathGraphs.get(key);
        if (g) return g;
        const discs = walls.map(t => ({ c: centre(t), r: t.w / 2 + PATH_CLEAR }));
        const nodes = [];
        for (const d of discs) {
            const R = (d.r + 1) / Math.cos(Math.PI / PATH_K);   // the ring's chords stay outside the widened disc
            for (let i = 0; i < PATH_K; i++) {
                const a = 2 * Math.PI * i / PATH_K, p = { x: d.c.x + R * Math.cos(a), y: d.c.y + R * Math.sin(a) };
                if (p.x < 0 || p.y < 0 || p.x > s.width || p.y > s.height) continue;
                if (discs.some(o => dist(p, o.c) < o.r)) continue;
                nodes.push(p);
            }
        }
        const n = nodes.length, D = Array.from({ length: n }, () => new Float64Array(n).fill(Infinity));
        for (let i = 0; i < n; i++) { D[i][i] = 0; for (let j = i + 1; j < n; j++) if (pathClear(discs, nodes[i], nodes[j])) D[i][j] = D[j][i] = dist(nodes[i], nodes[j]); }
        for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const dik = D[i][k]; if (dik === Infinity) continue; for (let j = 0; j < n; j++) if (dik + D[k][j] < D[i][j]) D[i][j] = dik + D[k][j]; }
        g = { discs, nodes, D, toPoint: new Map() };
        if (pathGraphs.size > 20) pathGraphs.clear();
        pathGraphs.set(key, g);
        return g;
    }
    function pathClear(discs, a, b) {
        for (const d of discs) if (segmentHitsCircle(a, b, d.c, d.r - 0.5) && !(dist(a, d.c) < d.r || dist(b, d.c) < d.r)) return false;
        return true;
    }
    let pathFirst = null;   // the first waypoint of the last pathDist answer (null = straight there)
    function pathDist(s, a, b) {
        const g = pathGraph(s);
        pathFirst = null;
        if (!g.discs.length || pathClear(g.discs, a, b)) return dist(a, b);
        const bk = `${Math.round(b.x)},${Math.round(b.y)}`;
        let hb = g.toPoint.get(bk);
        if (!hb) {
            // hb[i]: shortest distance from waypoint i to b.
            const n = g.nodes.length, last = new Float64Array(n);
            for (let j = 0; j < n; j++) last[j] = pathClear(g.discs, g.nodes[j], b) ? dist(g.nodes[j], b) : Infinity;
            hb = new Float64Array(n).fill(Infinity);
            for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = g.D[i][j] + last[j]; if (v < hb[i]) hb[i] = v; }
            if (g.toPoint.size > 4000) g.toPoint.clear();
            g.toPoint.set(bk, hb);
        }
        let best = Infinity;
        for (let i = 0; i < g.nodes.length; i++) if (hb[i] < Infinity && pathClear(g.discs, a, g.nodes[i])) { const v = dist(a, g.nodes[i]) + hb[i]; if (v < best) { best = v; pathFirst = g.nodes[i]; } }
        return best === Infinity ? dist(a, b) * 2 : best;   // no way round found (boxed in): treat as far
    }

    // ---------- valuation ----------
    const strainScore = (st, W) => W.strain * Math.pow(Math.min(st, ROUT) / ROUT, 1.5);
    const routProgress = (k, need, W) => W.victory * Math.pow(Math.min(k, need) / need, 1.5);
    /** What the side that owns `u` loses if `u` takes `extra` strain now. */
    const campScore = (st, W) => W.campStrain * Math.pow(Math.min(st, ROUT) / ROUT, 1.5);
    function lossFrom(s, u, extra, W) {
        if (u.camp) return campScore(u.strain + extra, W) - campScore(u.strain, W) + (u.strain + extra >= ROUT ? W.campWin : 0);
        if (u.strain + extra < ROUT) return strainScore(u.strain + extra, W) - strainScore(u.strain, W);
        const need = E.routsToLose(s, u.owner), k = s.routed[u.owner];
        return W.strain + W.routed - strainScore(u.strain, W) + routProgress(k + 1, need, W) - routProgress(k, need, W) + (k + 1 >= need ? W.winBonus : 0);
    }
    // attackValue depends only on these numbers (and W), so its answers are kept per weight set.
    const attackMemo = new WeakMap();
    function attackValue(s, target, pool, tn, W, reroll = false) {
        pool = Math.max(1, pool);
        const explode = E.explodingSixes(s), k = s.routed[target.owner], need = E.routsToLose(s, target.owner);
        const key = (((((pool * 8 + tn) * 2 + (explode ? 1 : 0)) * 2 + (reroll ? 1 : 0)) * 64 + target.strain) * 4096 + k * 64 + need) * 2 + (target.camp ? 1 : 0);
        let memo = attackMemo.get(W);
        if (!memo) attackMemo.set(W, memo = new Map());
        const seen = memo.get(key);
        if (seen !== undefined) return seen;
        const d = E.strainDist(pool, tn, explode, reroll);
        let v = 0;
        for (let j = 1; j < d.length; j++) if (d[j] > 1e-4) v += d[j] * lossFrom(s, target, j, W);
        memo.set(key, v);
        return v;
    }
    /**
     * standoff's measure of a match-up: expected strain from u's
     * better attack on o minus o's better attack on u, one blow each, from the dice alone (armour-piercing, Defence,
     * loose formation). Memoised on the four numbers that decide it.
     */
    const edgeMemo = new Map();
    function meanStrain(pool, tn, explode) {
        const key = (pool * 8 + tn) * 2 + (explode ? 1 : 0);
        let m = edgeMemo.get(key);
        if (m === undefined) { m = E.strainDist(Math.max(1, pool), tn, explode).reduce((n, p, j) => n + p * j, 0); edgeMemo.set(key, m); }
        return m;
    }
    function blowOf(s, a, b, explode) {
        return Math.max(a.melee > 0 ? meanStrain(a.melee, targetNumber(a, b, false), explode) : 0,
            a.shoot > 0 && a.range >= 8 ? meanStrain(a.shoot, targetNumber(a, b, true), explode) : 0);
    }
    function edgeOf(s, u, o) { const x = E.explodingSixes(s); return blowOf(s, u, o, x) - blowOf(s, o, u, x); }
    /**
     * standoff (designer, 2026-12-02): where each unit wants to stand. Gaps are centre to centre less 3".
     *  - pull: to the target where (distance still to cover - k x edge) is least. A shooter's distance to cover is to its
     *    Range (half a cost for standing closer than that); anything else's is to contact.
     *  - avoid: for each enemy that can charge (Melee, not a shooter) and wins the duel against this unit, a cost that
     *    grows from nothing at two of its moves away to the whole duel loss (x W.standoff) at contact.
     */
    function standoffCost(s, mine, theirs, pull, W) {
        const k = W.counterMove;
        let cost = 0;
        for (const u of mine) {
            const c = centre(u), shooter = isShooter(u), want = shooter ? u.range : 0;
            let best = Infinity, exposed = 0;
            for (const o of theirs) {
                const d = Math.max(0, (W.pathPull ? pathDist(s, c, centre(o)) : dist(c, centre(o))) / PX - 3);
                best = Math.min(best, Math.max(0, d - want) + (shooter ? 0.5 * Math.max(0, want - d) : 0) - k * edgeOf(s, u, o));
                if (o.melee > 0 && !isShooter(o)) {
                    const lose = duelMemo(s, o, u, 24, W), r = 2 * o.pace;
                    if (lose > 0 && d < r) cost += W.standoff * lose * (r - d) / r;
                    if (d < r) exposed = Math.max(exposed, (r - d) / r);
                }
            }
            // support: a unit alone within two moves of an enemy that can charge it is the one that gets flanked (Shaken).
            if (W.support && exposed > 0 && !mine.some(f => f !== u && dist(c, centre(f)) < W.supportGap * PX)) cost += W.support * exposed;
            cost += pull * best;
        }
        return cost;
    }
    /**
     * tempo (2026-12-07): a threat map over the next few activations, so quiet moves have something to buy. The designer
     * saw hard pass all 5 commands in round 2 (tools/scenes.js round2) because every non-attacking move scored within
     * ~0.03 of every other: nothing in the evaluation knew that a forest stops a long charge and hides a unit from
     * shooters, that a mountain covers a flank, or which way a unit faces. For every unit `a` and enemy `t` this works out
     * how many of a's activations it takes to charge each open edge of t, or to shoot it, from the rules:
     *  - distance round impassable terrain (pathDist), to where a's centre stands when its front meets that edge;
     *  - an edge is closed if that spot is off the board, in impassable terrain or on one of t's friends;
     *  - a March is capped at 4" if a starts in slowing terrain, or if the spot it charges from is in it (forests and
     *    fields protect what stands in them from long charges), unless a ignores slowing; V5.3 Multi-Edge: only
     *    slowing terrain a didn't start in caps it;
     *  - Drill 0 units spend an activation to turn (more than 90 degrees: two);
     *  - in one activation only the edges the start line allows (only the front if it crosses the front); a flank charge
     *    Shakes the target (misses rerolled, no blow back), a frontal one is answered by t's own strike if it survives;
     *  - shooting needs an edge of t whose centre is outside concealing terrain, and (Drill 0) t in front.
     * Each threat is its value (attackValue, less the blow back) times tempoW[activations]; each unit counts its best
     * threat, and the term is mine less theirs.
     */
    const tempoMemo = new Map();
    function tempoValue(s, me, mine, theirs, W) {
        const tw = [0, W.tempo1, W.tempo2, W.tempo3];
        const walls = s.terrain.filter(t => E.TERRAIN[t.type] && E.TERRAIN[t.type].impassable);
        const hides = s.terrain.filter(t => E.TERRAIN[t.type] && E.TERRAIN[t.type].concealing);
        const contacts = new Map();
        const all = [...mine, ...theirs];
        for (const u of all) contacts.set(u.id, false);
        for (const u of mine) for (const v of theirs) if (G.touching(u, v)) { contacts.set(u.id, true); contacts.set(v.id, true); }
        let ready = 0;
        const side = (atk, def, own) => {
            let total = 0;
            for (const a of atk) {
                if (contacts.get(a.id)) continue;
                let best = 0, soon = 12;
                for (const t of def) {
                    const r = tempoPair(s, a, t, def, atk, walls, hides, contacts.get(t.id), W, tw);
                    if (r.v > best) best = r.v;
                    if (r.k < soon) soon = r.k;
                }
                total += best;
                if (own) ready += Math.min(soon, 10);
            }
            return total;
        };
        const v = side(mine, theirs, true) - side(theirs, mine, false);
        // tempoFar (designer, 2026-12-07: a boxed-in Drill 0 unit should pivot or step back now so it can advance later):
        // each of my units costs this much per activation it needs before it can attack anything.
        return v - (W.tempoFar || 0) * ready;
    }
    const slowsEntering = (s, t) => { const T = E.TERRAIN[t.type]; return Boolean(T && (T.slowing || (T.elevated && E.hillsSlow(s)))); };
    const NO_THREAT = { v: 0, k: 12 };
    function tempoPair(s, a, t, friendsOfT, friendsOfA, walls, hides, tEngaged, W, tw) {
        if (a.melee <= 0 && !(a.shoot > 0)) return NO_THREAT;
        const ca0 = centre(a), lane = friendsOfA.filter(o => o.id !== a.id && dist(centre(o), ca0) < G.reach(o) + G.reach(a) + 2 * PX);
        const key = `${s.rules}|${tEngaged ? 1 : 0}|${a.strain}|${t.strain}|${unitKeyOf(a)}|${unitKeyOf(t)}|${s.routed[t.owner]},${s.routed[a.owner]}|` + friendsOfT.filter(o => o.id !== t.id && dist(centre(o), centre(t)) < G.reach(o) + G.reach(t) + 2 * G.reach(a)).map(o => `${o.x},${o.y},${o.angle}`).join(';')
            + '/' + lane.map(o => `${o.x},${o.y},${o.angle}`).join(';')
            + (E.multiEdge(s) && tEngaged ? '/h' + E.multiEdgeHolders(s, t).map(h => h.edges.join('')).join(',') : '');   // V5.3 Multi-Edge: held edges change the value
        let memo = tempoMemo.get(W);
        if (!memo) tempoMemo.set(W, memo = new Map());
        if (memo.size > 60000) memo.clear();
        const hit = memo.get(key);
        if (hit !== undefined) return hit;
        const ca = ca0, ct = centre(t), fast = E.ignoresSlowing(s, a), pace = a.pace * PX, slow = E.SLOW_IN_PX || 4 * PX;
        // V5.3 Multi-Edge (2026-12-09): slowing terrain doesn't slow a unit that starts its activation in it.
        const startsIn = x => G.inFeature(a, x), meSlow = E.multiEdge(s);
        const startCap = !fast && !meSlow && s.terrain.some(x => E.TERRAIN[x.type] && E.TERRAIN[x.type].slowing && startsIn(x)) ? Math.min(pace, slow) : pace;
        const poly = G.rect(t), shakenNow = E.v53Rules(s) && E.shaken(s, t);
        // Activations to cover `travel` when the last one is capped at `endCap`, plus any turning activations first.
        const acts = (travel, endCap, turnActs) => {
            const before = travel - endCap;
            if (before <= 0) return 1 + turnActs;
            const first = Math.min(startCap, pace);
            return 1 + turnActs + (before <= first ? 1 : 1 + Math.ceil((before - first) / Math.max(1, pace)));
        };
        let best = 0, soon = 12;
        // A friend standing in the way of the first leg: a Drill 0 unit must turn (an activation) to go round it.
        const friendInLane = P => lane.some(o => segmentHitsCircle(ca, { x: ca.x + (P.x - ca.x) * Math.min(1, (G.reach(a) + G.reach(o) + PX) / Math.max(1, dist(ca, P))), y: ca.y + (P.y - ca.y) * Math.min(1, (G.reach(a) + G.reach(o) + PX) / Math.max(1, dist(ca, P))) }, centre(o), Math.min(o.w, o.h) * 0.5 + Math.min(a.w, a.h) * 0.4));
        // readyFrac: a Drill 0 unit whose card can't slide a March (up to 4") straight on (impassable ground, a friend, the edge) must turn first.
        let laneShut = false;
        if (W.readyFrac && a.mobility <= 0) {
            const f = G.forwardOf(a);
            for (let d = 1; d <= Math.min(4, a.pace) + 1e-9; d++) {
                const pose = { ...a, x: a.x + f.x * d * PX, y: a.y + f.y * d * PX }, pr = G.rect(pose);
                if (pr.some(q => q.x < 0 || q.y < 0 || q.x > s.width || q.y > s.height) || walls.some(w => G.polyDist(pr, G.disc(w)) <= 0) || lane.some(o => G.polyDist(pr, G.rect(o)) <= 0)) { laneShut = true; break; }
            }
        }
        if (a.melee > 0 && a.pace > 0) {
            const me = E.multiEdge(s), np = E.noPivotCharge(s), held = me ? E.multiEdgeHolders(s, t) : null, frontOnly = !me && !np && E.lineThroughFront(a, t), depth = a.h / 2 + 1, half = Math.min(a.w, a.h) * 0.45;
            for (let i = 0; i < 4; i++) {
                const p = poly[i], q = poly[(i + 1) % 4], m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
                const nl = Math.hypot(m.x - ct.x, m.y - ct.y) || 1, n = { x: (m.x - ct.x) / nl, y: (m.y - ct.y) / nl };
                const P = { x: m.x + n.x * depth, y: m.y + n.y * depth };
                if (P.x < half || P.y < half || P.x > s.width - half || P.y > s.height - half) continue;
                if (walls.some(w => dist(P, centre(w)) < w.w / 2 + half)) continue;
                if (friendsOfT.some(o => o.id !== t.id && dist(P, centre(o)) < Math.min(o.w, o.h) / 2 + half)) continue;
                const straight = dist(ca, P), travel = pathDist(s, ca, P), leg = W.readyFrac && pathFirst ? pathFirst : P;
                const pose = { x: P.x - a.w / 2, y: P.y - a.h / 2, w: a.w, h: a.h, angle: bearing(P, m) };
                const endCap = !fast && s.terrain.some(x => slowsEntering(s, x) && G.inFeature(pose, x) && !(meSlow && startsIn(x))) ? Math.min(pace, slow) : pace;
                const turn = Math.abs(norm180(bearing(ca, leg) - a.angle));
                let turnActs = 0;
                if (a.mobility <= 0) turnActs = turn > 100 ? 2 : turn > 12 || laneShut || (!W.readyFrac && travel > straight * 1.05) || friendInLane(leg) ? 1 : 0;
                else if (turn > 90 * a.mobility + 10) turnActs = 1;
                // V5.3 No-Pivot Charge: the activation that charges can't turn, so a unit in reach but not facing that edge needs
                // one more to turn first (further off, it turns on an earlier March). Only an edge facing it can be met.
                if (np && travel <= endCap) {
                    if ((ca.x - m.x) * n.x + (ca.y - m.y) * n.y <= 0) continue;
                    if (turn > 12) turnActs = Math.max(turnActs, 1);
                }
                const k = acts(travel, Math.min(endCap, turnActs ? pace : Math.min(startCap, endCap)), turnActs);
                // readyFrac: count the activations in fractions, so every step out of a dead end counts.
                const kf = W.readyFrac ? 1 + turnActs + Math.max(0, travel - endCap) / Math.max(1, pace) : k;
                if (kf < soon) soon = kf;
                if (k > 3) continue;
                // Only a charge next activation keeps the flank: given longer, the target turns to face.
                // V5.3 Multi-Edge: a charge onto edge i Shakes the target only if a friend's front already holds it without touching edge i.
                const flank = k === 1 && (me ? held.length > 0 && !held.every(h => h.edges.includes(i)) : i !== 0 && !frontOnly) && !(k === 1 && pathBlocked(s, a, t));
                if (k === 1 && i !== 0 && frontOnly) continue;
                const reroll = flank || shakenNow, gain = attackValue(s, t, a.melee, targetNumber(a, t, false), W, reroll);
                let back = 0;
                if (!flank && t.melee > 0) back = W.tempoBack * (1 - routChance(s, t, a.melee, targetNumber(a, t, false), reroll)) * attackValue(s, a, t.melee, targetNumber(t, a, false), W, false);
                best = Math.max(best, tw[k] * (gain - back));
            }
        }
        if (a.shoot > 0 && a.range > 0 && !tEngaged) {
            const f = G.forwardOf(a), F = { x: ca.x + f.x * a.h / 2, y: ca.y + f.y * a.h / 2 }, range = a.range * PX;
            let d = Infinity, ahead = false;
            for (let i = 0; i < 4; i++) {
                const p = poly[i], q = poly[(i + 1) % 4], m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
                if (hides.some(h => dist(m, centre(h)) < h.w / 2 - 1)) continue;   // that edge's centre is in the trees
                const dd = dist(F, m);
                if (dd < d) { d = dd; ahead = (m.x - F.x) * f.x + (m.y - F.y) * f.y > 0; }
            }
            if (d < Infinity) {
                const inside = hides.some(h => dist(F, centre(h)) < h.w / 2);   // a shooter in the trees must step out
                const blocked = hides.some(h => segmentHitsCircle(F, ct, centre(h), h.w / 2 - 2) && dist(ct, centre(h)) > h.w / 2 && dist(F, centre(h)) > h.w / 2);
                const turnActs = a.mobility <= 0 && !ahead ? 1 : 0;
                let k;
                if (d <= range && !blocked && !inside && !turnActs) k = 1;
                else k = acts(Math.max(0, d - range) + (blocked || inside ? 2 * PX : 0), startCap, turnActs);
                if (k < soon) soon = k;
                if (k <= 3) best = Math.max(best, tw[k] * attackValue(s, t, a.shoot, targetNumber(a, t, true), W, shakenNow));
            }
        }
        const out = { v: best, k: soon };
        memo.set(key, out);
        return out;
    }
    const routMemo = new Map();
    function routChance(s, t, pool, tn, reroll) {
        const need = ROUT - t.strain, explode = E.explodingSixes(s), key = `${pool}|${tn}|${need}|${explode ? 1 : 0}|${reroll ? 1 : 0}`;
        let r = routMemo.get(key);
        if (r === undefined) { r = 0; E.strainDist(Math.max(1, pool), tn, explode, reroll).forEach((p, j) => { if (j >= need) r += p; }); routMemo.set(key, r); }
        return r;
    }
    const targetNumber = (att, def, shooting) => (shooting && def.defenceStar ? 6 : Math.max(2, Math.min(6, (shooting ? att.shootAP : att.meleeAP) ? Math.min(def.defence, 3) : def.defence)));

    /**
     * Rough value of the best attack `att` could make on `def` with one activation, or 0 if it can't reach.
     * `fresh` = assume a new round (no command markers anywhere).
     */
    function pairThreat(s, att, def, W, fresh, cache, how = null) {
        // Not memoised: assess asks for each pair (and freshness) once per position.
        const g = pairGeometry(s, att, def, cache), unmarked = E.unmarkedStrikeDice(s, !fresh && def.activated);
        let best = 0;
        // V3: a unit with E.SPENT_STRAIN or more strain can't attack at all.
        if (!E.spent(s, att)) {
            if (g.melee !== null) {
                const pool = att.melee + unmarked + g.melee, tn = targetNumber(att, def, false);
                best = attackValue(s, def, pool, tn, W, g.flank);
                if (how) { how.pool = pool; how.tn = tn; how.reroll = g.flank; }
            }
            if (g.shoot !== null) {
                const pool = att.shoot + g.shoot, tn = targetNumber(att, def, true), reroll = planW.v5Threat && E.v53Rules(s) && shakenIn(s, def, cache), v = attackValue(s, def, pool, tn, W, reroll);
                if (v > best) { best = v; if (how) { how.pool = pool; how.tn = tn; how.reroll = reroll; } }
            }
        }
        return best;
    }
    /** E.shaken, kept per position: it depends only on which owned units touch which, all of which is in the geo key. */
    function shakenIn(s, u, cache) {
        let v = cache.shaken.get(u.id);
        if (v === undefined) cache.shaken.set(u.id, v = E.shaken(s, u));
        return v;
    }
    /** Which attacks `att` could make on `def`, as extra dice (null = none). Depends only on geometry, so kept by geoKey. */
    function pairGeometry(s, att, def, cache) {
        const lk = pairKey(att, def), hit = cache.pairs.get(lk);
        if (hit) return hit;
        const ca = centre(att), cd = centre(def), d = dist(ca, cd), contact = cache.contacts.get(att.id);
        // V3 has no combat modifiers, so height and flanks add nothing there.
        const v3 = E.v3Rules(s), high = v3 ? 0 : cache.high.get(att.id) - cache.high.get(def.id), g = { melee: null, shoot: null, flank: false };
        const v5t = planW.v5Threat && E.v5Rules(s);
        // V5.3+: misses are rerolled against a Shaken target (any attack) instead of on a flank.
        const v53 = E.v53Rules(s), shakenVs = v53 && shakenIn(s, def, cache);
        if (contact.length) {
            // Already fighting: it can strike what it touches (in V3, only what touches its front; in V4, not while Shaken).
            if (contact.includes(def.id) && E.canStrikeAt(s, att, def) && !shakenIn(s, att, cache)) g.melee = high;
            // V5: striking a flank rerolls misses once.
            if (g.melee !== null && v5t && (v53 ? shakenVs : E.touchesFlank(def, att))) g.flank = true;
        } else {
            const gap = d - att.h / 2 - Math.min(def.w, def.h) / 2;
            const turn = Math.abs(norm180(bearing(ca, cd) - att.angle));
            const lane = Math.atan2(att.w / 2 + Math.max(def.w, def.h) / 2, Math.max(1, d)) * 180 / Math.PI;
            let canCharge = false;
            if (att.melee > 0) {
                if (s.rules === 'reform-variant' || E.noPivotCharge(s)) {   // no pivot and charge: only what is straight ahead
                    if (!cache.charges.has(att.id)) {
                        const limit = E.moveLimit(s, att, { moved: 0 }, false);
                        cache.charges.set(att.id, limit.charge?.targets || []);
                        if (limit.charge && E.noPivotCharge(s)) cache.chargeEdge.set(att.id, limit.charge.edges || { [limit.charge.targets[0]]: limit.charge.edge });
                    }
                    canCharge = cache.charges.get(att.id).includes(def.id);
                } else {
                    canCharge = gap <= att.pace * PX && turn <= 90 * att.mobility + lane && !pathBlocked(s, att, def);
                }
            }
            if (canCharge) {
                const f = G.forwardOf(def), front = { x: cd.x + f.x * def.h / 2, y: cd.y + f.y * def.h / 2 };
                g.melee = (!v3 && (ca.x - front.x) * f.x + (ca.y - front.y) * f.y < -def.h * 0.25 ? 1 : 0) + high;
                // V5: a start line that misses the front leaves the flank open to the charge.
                // V5.3: a charge onto a flank Shakes the target (the charger's front on its flank, touching nothing else), so
                // the free strike rerolls misses (flankSetup; v18 credited only a target already Shaken).
                if (v5t && (E.multiEdge(s) ? shakenVs || E.multiEdgeHolders(s, def).length > 0 : v53 ? shakenVs || (planW.flankSetup && (E.noPivotCharge(s) ? cache.chargeEdge.get(att.id)?.[def.id] > 0 : E.chargeEdges(att, def).length > 1)) : E.chargeEdges(att, def).length > 1)) g.flank = true;   // V5.3 Multi-Edge: a second front on another edge Shakes it   // flank-threat weight held at 1 although the rule is now +2: at 2 the AI over-fears flanks and passes up good charges (tested 2026-11-19)
            }
            const reform = E.reformAction(s), fixed = planW.fixedShots && E.v4Rules(s);   // V4: pivots are a Manoeuvre, so no turning to shoot
            const shotGap = d - att.h / 2 - Math.max(def.w, def.h) / 2;
            if (planW.marchShoot && E.v5Rules(s) && att.shoot > 0 && !cache.contacts.get(def.id).length) {
                // V5.2: March, then Shoot. In range now: line of sight from here, turned to face it if its pivots allow
                // (a pivot is part of a March). Only in reach by marching first: assume it finds a line (rough).
                const turnable = turn <= 90 * att.mobility + 25;
                if (shotGap <= att.range * PX) {
                    const facing = turnable && att.mobility > 0 ? { ...att, angle: bearing(ca, cd) } : att;
                    const probe = facing === att ? s : { ...s, units: s.units.map(u => (u.id === att.id ? facing : u)) };
                    const cover = clearShot(s, probe, att, facing, def, cache);
                    if (cover !== false) g.shoot = high - cover;
                } else if (shotGap <= (att.range + att.pace) * PX && (turnable || turn <= 30)) g.shoot = high;
            } else if (att.shoot > 0 && shotGap <= att.range * PX && !cache.contacts.get(def.id).length && (reform || fixed || turn <= 90 * att.mobility + 25)) {
                const facing = att.mobility > 0 && !reform && !fixed ? { ...att, angle: bearing(ca, cd) } : att;
                const probe = facing === att ? s : { ...s, units: s.units.map(u => (u.id === att.id ? facing : u)) };
                const cover = clearShot(s, probe, att, facing, def, cache);
                if (cover !== false) g.shoot = high - cover;
            }
        }
        cache.pairs.set(lk, g);
        return g;
    }
    /**
     * Line of sight from `att` (turned to `facing`) to `def`. It depends on the two units, terrain, and only those
     * units near the line between them: the sight lines and both units' contacts lie within the larger unit's radius
     * of the segment joining their centres. So the answer is kept by those units' exact geometry, and a move elsewhere
     * on the field doesn't make it be worked out again.
     */
    function clearShot(s, probe, att, facing, def, cache) {
        const ca = centre(att), cd = centre(def), rad = Math.max(G.reach(att), G.reach(def)) + 1;
        let key = `${facing.angle}|${cache.unitKey.get(att.id)}|${cache.unitKey.get(def.id)}`;
        for (const o of s.units) if (o.owner && o.id !== att.id && o.id !== def.id && pointSegDist(centre(o), ca, cd) < G.reach(o) + rad) key += '|' + cache.unitKey.get(o.id);
        let clear = cache.shots.get(key);
        // false when there's no shot; otherwise the dice lost to the sight line (always 0 now: V3 dropped cover).
        if (clear === undefined) { const check = E.shotCheck(probe, facing, def); clear = check.reason ? false : 0; cache.shots.set(key, clear); }
        return clear;
    }
    function pointSegDist(p, a, b) {
        const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
        return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
    }
    /** Best total of `k` attacks from `attackers` on `defenders`, each attacker used once. */
    function threatTotal(s, attackers, defenders, k, W, fresh, cache) {
        if (k <= 0 || !attackers.length || !defenders.length) return 0;
        if (W.focus && k > 1 && attackers.length > 1) return focusTotal(s, attackers, defenders, k, W, fresh, cache);
        const best = attackers.map(a => { let m = 0; for (const d of defenders) m = Math.max(m, pairThreat(s, a, d, W, fresh, cache)); return m; }).sort((x, y) => y - x);
        let total = 0;
        // Later attacks are discounted: they pile onto the same victims and the position will have changed.
        for (let i = 0; i < Math.min(k, best.length); i++) total += best[i] * Math.pow(0.85, i);
        return total;
    }
    /**
     * focus (2026-12-06, multi-unit coordination): threatTotal with the attacks assigned one at a time, best first, each
     * valued against the strain the attacks already assigned to its target are expected to cause (their exact
     * distribution, carried per target). So two units that can both reach one enemy are worth their combined chance
     * of routing it, not two separate first blows, and a target already expected to rout draws nothing more. Each
     * attacker is used once; later attacks keep the 0.85 discount (the position will have changed), or focusDecay.
     */
    function focusTotal(s, attackers, defenders, k, W, fresh, cache) {
        const explode = E.explodingSixes(s), acc = new Map(), used = new Set(), decay = W.focusDecay ?? 0.85;
        const base = new Map();   // attacker -> [{ v, how }] per defender, against its strain now
        for (const a of attackers) base.set(a, defenders.map(d => { const how = {}; return { v: pairThreat(s, a, d, W, fresh, cache, how), how }; }));
        // Value of `a` on defender index j, given the strain distribution already expected on it.
        const shadows = new Map();
        const shadow = (d, x) => { const key = d.id + '+' + x; let u = shadows.get(key); if (!u) shadows.set(key, u = { ...d, strain: d.strain + x }); return u; };
        const valueOn = (a, j) => {
            const d = defenders[j], dist = acc.get(d);
            if (!dist) return base.get(a)[j].v;
            let v = 0;
            for (let x = 0; x < dist.length; x++) if (dist[x] > 1e-4 && d.strain + x < ROUT) v += dist[x] * (x ? pairThreat(s, a, shadow(d, x), W, fresh, cache) : base.get(a)[j].v);
            return v;
        };
        let total = 0;
        for (let i = 0; i < Math.min(k, attackers.length); i++) {
            let best = 0, ba = null, bj = -1;
            for (const a of attackers) {
                if (used.has(a)) continue;
                for (let j = 0; j < defenders.length; j++) { const v = valueOn(a, j); if (v > best) { best = v; ba = a; bj = j; } }
            }
            if (!ba) break;
            used.add(ba);
            total += best * Math.pow(decay, i);
            // Fold this attack's strain into its target's distribution (capped at a rout).
            const d = defenders[bj], how = base.get(ba)[bj].how, sd = E.strainDist(Math.max(1, how.pool), how.tn, explode, how.reroll);
            const prev = acc.get(d) || [1], cap = Math.max(1, ROUT - d.strain), next = Array(cap + 1).fill(0);
            prev.forEach((p, x) => { if (p) sd.forEach((q, y) => { next[Math.min(cap, x + y)] += p * q; }); });
            acc.set(d, next);
        }
        return total;
    }
    /**
     * Geometry is costly (line of sight, contact, high ground) and most positions met in one search differ from each
     * other only in strain and command markers, while every new state has new unit objects the engine's own caches
     * miss. So those answers are kept by an exact key of everything they depend on: terrain and every unit's place,
     * facing, size, side and movement and shooting stats (line of sight more finely, see clearShot). Exact, so it
     * changes no decision; cleared when it grows large.
     */
    const geoCache = new Map(), shotCache = new Map();
    // Unit ids as small numbers, so pair caches use number keys (building and hashing a string per lookup was a
    // third of the play-outs' time). Ids are interned for the life of the page; there are only a few dozen.
    const idNums = new Map();
    const idNum = id => { let n = idNums.get(id); if (n === undefined) { n = idNums.size; idNums.set(id, n); } return n; };
    const pairKey = (a, b) => idNum(a.id) * 65536 + idNum(b.id);
    const unitKeyOf = u => `${u.id}${u.owner}${u.x},${u.y},${u.angle},${u.w},${u.h},${u.melee},${u.shoot},${u.range},${u.pace},${Boolean(u.paceStar)},${u.mobility},${u.strain >= E.SPENT_STRAIN ? 'spent' : ''}`;   // V3: 5+ strain can't shoot or charge
    // A position's geometry as numbers (2026-12-07, speed: the text key cost about 8% of the play-outs). Every unit
    // field the old text key held, plus the terrain and rules; a lookup hashes it and then compares it in full, so two
    // positions share answers only when they are exactly the same, as before.
    const sigF = new Float64Array(1), sigU = new Uint32Array(sigF.buffer), interned = new Map();
    const intern = v => { let n = interned.get(v); if (n === undefined) { n = interned.size; interned.set(v, n); } return n; };
    const sigNum = v => (typeof v === 'number' ? (v === v ? v : -7.7e300) : v === undefined ? -9.9e300 : v === null ? -8.8e300 : v === true ? -6.6e300 : v === false ? -5.5e300 : -4.4e300 - intern(v));
    let sig = new Float64Array(512), sigLen = 0;
    const sigPush = v => { if (sigLen === sig.length) { const b = new Float64Array(sig.length * 2); b.set(sig); sig = b; } sig[sigLen++] = sigNum(v); };
    function makeCache(s) {
        if (geoCache.size > 20000) geoCache.clear();
        if (shotCache.size > 50) shotCache.clear();
        sigLen = 0;
        sigPush(intern(s.rules || 'classic')); sigPush(planW.flankSetup ? 1 : 0); sigPush(s.terrain.length);
        for (const x of s.terrain) { sigPush(intern(x.type)); sigPush(x.x); sigPush(x.y); sigPush(x.w); }
        for (const u of s.units) if (u.owner) {
            sigPush(intern(u.id)); sigPush(intern(u.owner)); sigPush(u.x); sigPush(u.y); sigPush(u.angle); sigPush(u.w); sigPush(u.h); sigPush(u.melee);
            sigPush(u.shoot); sigPush(u.range); sigPush(u.pace); sigPush(Boolean(u.paceStar)); sigPush(u.mobility); sigPush(u.strain >= E.SPENT_STRAIN);
        }
        let h = 2166136261;
        for (let i = 0; i < sigLen; i++) { sigF[0] = sig[i]; h = Math.imul(h ^ sigU[0], 16777619); h = Math.imul(h ^ sigU[1], 16777619); }
        let bucket = geoCache.get(h), g = null;
        if (bucket) for (const e of bucket) {
            const k = e.sig;
            if (k.length !== sigLen) continue;
            let i = 0;
            while (i < sigLen && k[i] === sig[i]) i++;
            if (i === sigLen) { g = e.g; break; }
        }
        if (!g) {
            let terrain = (s.rules || 'classic') + (planW.flankSetup ? 'f' : '') + ';';   // pairGeometry depends on flankSetup: two AIs in one process mustn't share answers
            for (const x of s.terrain) terrain += `${x.type}${x.x},${x.y},${x.w};`;
            const unitKey = new Map();
            for (const u of s.units) if (u.owner) unitKey.set(u.id, unitKeyOf(u));
            if (!shotCache.has(terrain)) shotCache.set(terrain, new Map());
            const shots = shotCache.get(terrain);
            if (shots.size > 200000) shots.clear();
            g = { contacts: new Map(), high: new Map(), pairs: new Map(), charges: new Map(), chargeEdge: new Map(), shaken: new Map(), unitKey, shots };
            // Contact is symmetric: test each pair of opposing units once (the lists are only searched, so order doesn't matter).
            const live = s.units.filter(u => u.owner);
            for (const u of live) { g.contacts.set(u.id, []); g.high.set(u.id, E.inTrait(s, u, 'elevated') ? 1 : 0); }
            for (const u of live) for (const v of live) if (u.owner === 'p1' && v.owner === 'p2' && G.touching(u, v)) { g.contacts.get(u.id).push(v.id); g.contacts.get(v.id).push(u.id); }
            if (!bucket) geoCache.set(h, bucket = []);
            bucket.push({ sig: sig.slice(0, sigLen), g });
        }
        return { contacts: g.contacts, high: g.high, pairs: g.pairs, charges: g.charges, chargeEdge: g.chargeEdge, shaken: g.shaken, unitKey: g.unitKey, shots: g.shots };
    }

    /** Value of a position to `me`. Higher is better. Call with no activation in progress. */
    function evaluate(s, me, W) { return assess(s, me, W).total; }
    function assess(s, me, W) {
        if (s.phase === 'finished') return { total: s.winner === me ? 1000 : -1000, theirs: 0 };
        const en = other(me), mine = army(s, me), theirs = army(s, en), cache = makeCache(s);
        const side = p => army(s, p).reduce((n, u) => n + strainScore(u.strain, W), 0) + s.routed[p] * (W.strain + W.routed) + routProgress(s.routed[p], E.routsToLose(s, p), W)
            + (campOf(s, p) ? campScore(campOf(s, p).strain, W) : 0);
        // V5.3 Camps: each side's camp is one more thing the other can attack.
        const mineT = withCamp(s, me, mine), theirsT = withCamp(s, en, theirs);
        const keep = 1 - (urgency[me] || 0);
        let v = side(en) - keep * side(me), theirNow = 0, myNow = 0;
        const parts = { strain: v };
        // Attacks that can still be made this round.
        if (s.phase === 'command') {
            const acting = E.activePlayer(s), left = { p1: 0, p2: 0 };
            for (const p of ['p1', 'p2']) {
                const stillToAct = p === acting || (p === s.master ? s.turnStep < 2 : s.turnStep < 1);
                left[p] = stillToAct ? s.commands[p] : 0;
            }
            theirNow = W.threatNow * threatTotal(s, theirs.filter(u => !u.activated), mineT, left[en], W, false, cache);
            myNow = W.chanceNow * threatTotal(s, mine.filter(u => !u.activated), theirsT, left[me], W, false, cache);
        }
        // An attack that could happen this round or next is counted once, and always for less than
        // actually making it, so the AI prefers a blow struck to a blow threatened.
        const guess = p => Math.min(W.nextAttacks, army(s, p).length);
        parts.mine = Math.max(myNow, W.nextRound * threatTotal(s, mine, theirsT, guess(me), W, true, cache));
        v += parts.mine;
        const theirThreat = Math.max(theirNow, W.nextRound * threatTotal(s, theirs, mineT, guess(en), W, true, cache));
        v -= keep * theirThreat;
        parts.theirs = -keep * theirThreat;
        const before = v;
        // Mild pull towards the enemy so that armies close instead of waiting for each other.
        if (theirs.length) {
            const pull = W.approach * (1 + Math.max(0, s.round - 1) / 5);
            if (W.standoff) v -= standoffCost(s, mine, theirs, pull, W);
            else for (const u of mine) { let near = Infinity; const c = centre(u); for (const o of theirs) near = Math.min(near, dist(c, centre(o))); v -= pull * near / PX; }
        }
        if (W.tempo && theirs.length) { parts.tempo = W.tempo * tempoValue(s, me, mine, theirs, W); v += parts.tempo; }
        parts.position = v - before;
        if (campOf(s, me) && campOf(s, en)) v += campValue(s, me, mine, theirs, W);
        return { total: v, theirs: keep * theirThreat, parts };
    }

    /**
     * V5.3 Camps: the long game around the camps, beyond the attacks counted as threats. A race (whose nearest unit is
     * closer to the other's camp), a mild march of every unit on the enemy camp, and a cost for each enemy within
     * striking reach of my camp (its Pace + 2") that none of my units stands nearer the camp than.
     */
    const campGap = (u, c) => G.polyDist(G.rect(u), G.rect(c)) / PX;
    function campValue(s, me, mine, theirs, W) {
        const myCamp = campOf(s, me), theirCamp = campOf(s, other(me));
        const nearest = (units, c) => units.reduce((n, u) => Math.min(n, campGap(u, c)), 40);
        let v = W.campRace * (nearest(theirs, myCamp) - nearest(mine, theirCamp));
        for (const u of mine) v -= W.campPull * Math.min(40, campGap(u, theirCamp));
        const guard = nearest(mine, myCamp);
        for (const o of theirs) { const d = campGap(o, myCamp), r = o.pace + 2; if (d < r && d < guard) v -= W.campGuard * (r - d); }
        return v;
    }

    // ---------- plans ----------
    let planW = DEFAULTS;   // the weights of the decision in progress, for plan generation (set in chooseFor)
    let lite = false;       // plansFor: the play-outs' smaller set of plans (W.playLite)
    /**
     * V4 has no round limit and no bonus dice, so two cautious armies can face each other forever, each waiting for
     * the other to charge first. A side that is level or behind on routs gains nothing by waiting, so late in a battle
     * it values its own losses (strain, routs and the enemy's threats) for less. Fixed for the whole decision from the
     * position it is taken in, so routing an enemy during the search doesn't change how the AI values its own losses.
     */
    let urgency = { p1: 0, p2: 0 };
    function urgencyOf(s, p, W) {
        if (!W.urgency || !E.v4Rules(s) || s.phase !== 'command') return 0;
        const lag = s.routed[p] - s.routed[other(p)], late = Math.max(0, Math.min(1, (s.round - W.urgencyFrom) / W.urgencyRamp));
        return W.urgency * late * (lag > 0 ? 1 : lag === 0 ? 0.5 : 0);
    }
    function pivotChunks(delta) {
        const out = []; let rest = delta;
        while (Math.abs(rest) > 0.5) { const step = Math.max(-90, Math.min(90, rest)); out.push(step); rest -= step; }
        return out;
    }
    function tryApply(s, a) { try { return E.apply(s, a); } catch (e) { return null; } }
    function finish(s) { return s.phase === 'command' && s.activation ? tryApply(s, { type: 'endActivation' }) || s : s; }

    /** Every worthwhile whole activation for one unit. Each plan: { actions, state, pending }. */
    function plansFor(s, u, me, attacksOnly = false) {
        const plans = [], start = tryApply(s, { type: 'activate', unitId: u.id });
        if (!start) return plans;
        const first = [{ type: 'activate', unitId: u.id }];
        // A plan can't stop partway through a run of pivots that overlaps something (V3), nor (V5.3) in a Withdraw that
        // still touches an enemy: the activation can't end there (found in V5.3 Camps self-play, 2026-11-30).
        const add = (name, actions, state, pending = null) => { if (state.activation?.overlap || E.withdrawUnfinished(state)) return; if (pending || !attacksOnly) plans.push({ name, unitId: u.id, actions, state, pending }); };
        const enemies = army(s, other(me)), cu = centre(u), aims = withCamp(s, other(me), enemies);   // V5.3 Camps: the enemy camp is a target too
        const ms = planW.marchShoot && E.v5Rules(s) && u.shoot > 0;   // V5.2: March and Shoot in one activation
        add('hold', first, start);

        const here = E.unitOptions(start, u.id);
        if (here.canRally && !attacksOnly) add('rally', first, start, { type: 'rally' });
        const flankOf = t => t.preview.mods.some(m => m.label === 'Target outflanked');
        const shootFrom = (name, acts, st) => { if (!st.activation) return; for (const t of E.unitOptions(st, u.id).shoot) if (t.ok) add(name, acts, st, { type: 'shoot', targetId: t.id, dist: t.preview.dist, flank: flankOf(t) }); };
        for (const t of here.strike) add('strike', first, start, { type: 'strike', targetId: t.id, dist: t.preview.dist, flank: flankOf(t) });

        // Facings worth considering: as it stands, at each enemy (centre and both sides), and directly away.
        const turns = [0];
        // V4: a unit that doesn't move gets one extra pivot (so Mobility 0 can turn in place). Turns that need it
        // leave no move; the engine rejects those follow-ups, so only the facing plan survives.
        const pivots = u.mobility + (E.v4Only(start) || E.v5Rules(start) ? 1 : 0);   // V4, V5.1: one more pivot for not moving
        const pivotOK = pivots > 0 && here.pivot.remaining > 0;
        const reformOK = Boolean(here.reform && here.reform.remaining > 0), maxTurn = reformOK ? 180 : 90 * pivots;
        const consider = angle => { const d = norm180(angle - u.angle); if (Math.abs(d) > 2 && Math.abs(d) <= maxTurn && !turns.some(t => Math.abs(t - d) < 6)) turns.push(d); };
        if (pivotOK || reformOK) {
            const byRange = aims.slice().sort((a, b) => dist(cu, centre(a)) - dist(cu, centre(b)));
            for (const e of byRange.slice(0, lite ? 2 : 5)) {
                if (lite) { consider(bearing(cu, centre(e))); continue; }
                const ce = centre(e), right = { x: Math.cos(e.angle * Math.PI / 180), y: Math.sin(e.angle * Math.PI / 180) }, f = G.forwardOf(e);
                consider(bearing(cu, ce));
                for (const sign of [-1, 1]) consider(bearing(cu, { x: ce.x + right.x * sign * e.w * 0.45, y: ce.y + right.y * sign * e.w * 0.45 }));
                consider(bearing(cu, { x: ce.x - f.x * e.h * 0.45, y: ce.y - f.y * e.h * 0.45 }));
            }
            // V5: aim along each edge of each enemy that may be charged (chargeEdges, from here): only the front if the
            // start line crosses it, else any edge, of which only those facing this unit are worth aiming at.
            if (planW.v5Aim && E.v5Rules(start) && !E.noPivotCharge(start) && u.melee > 0 && u.mobility > 0) for (const e of byRange.slice(0, lite ? 2 : 4)) {
                if (dist(cu, centre(e)) > u.pace * PX + G.reach(u) + G.reach(e)) continue;
                const t = G.rect(e), ce = centre(e);
                const facing = i => ((t[i].x + t[(i + 1) % 4].x) / 2 - ce.x) * (cu.x - ce.x) + ((t[i].y + t[(i + 1) % 4].y) / 2 - ce.y) * (cu.y - ce.y) > 0;
                for (const i of E.chargeEdges(u, e, start).filter(facing)) for (const k of lite ? [0.5] : planW.v53Aim && E.v53Rules(start) ? [0.06, 0.2, 0.35, 0.5, 0.65, 0.8, 0.94] : [0.2, 0.5, 0.8]) consider(bearing(cu, { x: t[i].x + (t[(i + 1) % 4].x - t[i].x) * k, y: t[i].y + (t[(i + 1) % 4].y - t[i].y) * k }));
            }
            if (byRange.length) consider(bearing(centre(byRange[0]), cu));
            if (!lite) for (const d of [-90, -45, 45, 90]) consider(u.angle + d);
            // V5.3 Camps: head for the enemy camp however far it is, or back towards our own.
            for (const p of [other(me), me]) { const c = campOf(start, p); if (c) consider(bearing(cu, centre(c))); }
            // readyFrac: along the first leg of the way round impassable ground to the nearest enemies (a Drill 0 unit must
            // face it before it can march).
            if (planW.readyFrac && !lite && !attacksOnly) for (const e of byRange.slice(0, 3)) { pathDist(s, cu, centre(e)); if (pathFirst) consider(bearing(cu, pathFirst)); }
            // A Drill 0 unit can only turn in place: offer every 15 degrees, so it can find the open lane.
            if (planW.readyFrac && !lite && !attacksOnly && u.mobility <= 0) for (let d = -90; d <= 90; d += 15) consider(u.angle + d);
            // terrainAim (2026-12-07): towards forests, fields and hills within a March, to stand in them.
            if (planW.terrainAim && !lite && !attacksOnly) for (const t of s.terrain) {
                const T = E.TERRAIN[t.type];
                if (!T || T.impassable || !(T.slowing || T.concealing || T.elevated)) continue;
                const ct = centre(t), d = dist(cu, ct);
                if (d > 1 && d < u.pace * PX + t.w / 2 + G.reach(u)) consider(bearing(cu, ct));
            }
        }
        const nearestBearing = st => {
            const me2 = st.units.find(x => x.id === u.id); if (!me2 || !enemies.length) return null;
            const c = centre(me2); let best = null, bd = Infinity;
            for (const e of st.units) if (e.owner && e.owner !== me) { const d = dist(c, centre(e)); if (d < bd) { bd = d; best = e; } }
            return best ? norm180(bearing(c, centre(best)) - me2.angle) : null;
        };

        for (const turn of turns) {
            if (reformOK && Math.abs(turn) > 90 * u.mobility) {
                // Too far for this unit's pivots: Reform, which is its whole action.
                const step = { type: 'pivot', degrees: turn, reform: true }, next = tryApply(start, step);
                if (next) add('reform', [...first, step], next);
                continue;
            }
            let st = start, acts = first.slice(), ok = true;
            for (const step of pivotChunks(turn)) { const next = tryApply(st, { type: 'pivot', degrees: step }); if (!next) { ok = false; break; } st = next; acts.push({ type: 'pivot', degrees: step }); }
            if (!ok && reformOK && E.v5Rules(start)) {
                // V5: where a pivot would touch something, a Reform (only the end is checked) may still turn the unit.
                const step = { type: 'pivot', degrees: turn, reform: true }, next = tryApply(start, step);
                if (next) add('reform', [...first, step], next);
            }
            // drill0Face (2026-12-07): a Drill 0 unit's turn in place (its one extra pivot for not moving) ends the
            // activation, and that plan was dropped here, so the AI never turned a Drill 0 unit except to attack.
            if (ok && !st.activation && turn !== 0 && planW.drill0Face && !attacksOnly) { add('face', acts, st); continue; }
            if (!ok || !st.activation) continue;
            const o = E.unitOptions(st, u.id);
            if (!o.canAct) continue;
            if (turn !== 0) add('face', acts, st);
            for (const t of o.shoot) if (t.ok) {
                const pending = { type: 'shoot', targetId: t.id, dist: t.preview.dist, flank: flankOf(t) };
                add('shoot', acts, st, pending);
                // V5.2: Shoot first, then March (no charge, no extra pivot): fall back, turn away and march off, or close in.
                if (ms && turn === 0 && !attacksOnly) for (const after of marchesAfterShot(st, u, t.id, enemies)) add('shoot+march', acts, st, { ...pending, after });
            }
            // In Reform games a pivot starts a Move that can still be continued.
            const moveStarted = (o.reform || (planW.pivotMove && E.v4Rules(st))) && o.activation.action === 'move' && o.activation.moved === 0;
            if (!o.actionFree && !moveStarted) continue;
            const moves = [];
            if (o.forward.max > 0.3 || (planW.closeCharge && o.forward.charge)) for (const f of attacksOnly ? (o.forward.charge ? [1] : ms ? [1, 0.5] : []) : o.forward.charge ? (lite ? [1, 0.5] : [1, 0.6, 0.3]) : lite ? [1, 0.5] : [1, 0.75, 0.5, 0.25]) moves.push({ inches: f === 1 ? o.forward.max : (o.forward.chargeBeyond ?? o.forward.max) * f, backwards: false, charge: f === 1 && Boolean(o.forward.charge) });   // V5.3 Straight Charge: a March stops at chargeBeyond
            // V5.3 Placed Charge: a corner charge may be placed against either legal edge; try each.
            if (o.forward.charge?.options && moves.some(m => m.charge)) for (const c of o.forward.charge.options.slice(1)) moves.push({ inches: o.forward.max, backwards: false, charge: true, chargeEdge: c.edge });
            if (!attacksOnly && turn === 0 && o.backward.max > 0.3) for (const f of lite ? [1] : [1, 0.5]) moves.push({ inches: f === 1 ? o.backward.max : o.backward.max * f, backwards: true });
            // edgeMoves (2026-12-07): stop just outside each nearby enemy's reach next activation (its Pace to charge, Pace
            // plus Range to shoot), the place a careful player advances to.
            if (planW.edgeMoves && !lite && !attacksOnly && o.forward.max > 0.6) {
                const me2 = st.units.find(x => x.id === u.id), f = G.forwardOf(me2), c2 = centre(me2);
                const near = enemies.filter(e => !e.camp).sort((a, b) => dist(c2, centre(a)) - dist(c2, centre(b))).slice(0, 4);
                for (const e of near) {
                    const reachIn = Math.max(e.melee > 0 ? e.pace : 0, e.shoot > 0 && e.range > 0 ? e.range + e.pace : 0) + 0.25;
                    const gapAt = x => G.polyDist(G.rect({ ...me2, x: me2.x + f.x * x * PX, y: me2.y + f.y * x * PX }), G.rect(e)) / PX;
                    if (gapAt(0) < reachIn) continue;
                    let x = 0;
                    const marchMax = o.forward.chargeBeyond ?? o.forward.max;
                    while (x + 0.25 <= marchMax && gapAt(x + 0.25) >= reachIn) x += 0.25;
                    if (x > 0.3 && x < marchMax - 0.3 && !moves.some(m => !m.backwards && Math.abs(m.inches - x) < 0.3)) moves.push({ inches: x, backwards: false });
                }
            }
            // V5.2 loose formation: a March may pass through a friendly but not stop on it, so also try stopping just past each one.
            if (!attacksOnly) for (const [lim, backwards] of [[o.forward, false], [o.backward, true]]) for (const c of lim.crossings || [])
                if (c.to + 0.3 < lim.max && (!backwards || turn === 0)) moves.push({ inches: c.to + 0.01, backwards });
            for (const m of moves) {
                const action = { type: 'move', inches: m.inches, backwards: m.backwards, ...(m.chargeEdge !== undefined ? { chargeEdge: m.chargeEdge } : {}) }, moved = tryApply(st, action);
                if (!moved) continue;
                const acts2 = [...acts, action];
                if (m.charge && moved.activation && moved.activation.freeStrike) {
                    for (const t of E.unitOptions(moved, u.id).strike) add('charge', acts2, moved, { type: 'strike', targetId: t.id, dist: t.preview.dist, flank: flankOf(t) });
                    continue;
                }
                add(m.backwards ? 'withdraw' : 'advance', acts2, moved);
                if (ms) shootFrom(m.backwards ? 'back+shoot' : 'advance+shoot', acts2, moved);   // V5.2: March, then Shoot
                // V4: a pivot partway through a Move keeps the charge, so advance, turn onto a flank or rear, then charge.
                if (planW.midCharge && !E.noPivotCharge(moved) && !m.backwards && moved.activation && (E.v4Only(moved) || E.v5Rules(moved))) midMoveCharges(moved, acts2, add, flankOf, enemies);
                // Optionally finish by turning to face the nearest enemy.
                if (moved.activation) {
                    const d = nearestBearing(moved);
                    if (d !== null && Math.abs(d) > 12) {
                        const step = Math.max(-90, Math.min(90, d)), turned = tryApply(moved, { type: 'pivot', degrees: step });
                        if (turned && (!turned.activation || turned.activation.action === 'move')) {
                            add('advance+face', [...acts2, { type: 'pivot', degrees: step }], turned);
                            if (ms) shootFrom('advance+face+shoot', [...acts2, { type: 'pivot', degrees: step }], turned);
                        }
                    }
                }
            }
        }
        if (planW.v53Escape && here.withdrawFree && !attacksOnly && E.enemiesTouching(start, u).length) escapes53(start, u, first, add, enemies);
        // V5.1 Withdraw: the Master Tactician's unit touching one enemy lines up against it, facing it or facing away, and
        // marches off as far as it can (one action); it may then pivot, as a March allows, e.g. to face the nearest enemy.
        const withdrawals = [...(here.withdraw || []).map(id => ({ id, facing: 'towards' })), ...(here.withdrawAway || []).map(id => ({ id, facing: 'away' }))];
        if (planW.v5Aim && withdrawals.length && !attacksOnly) for (const { id, facing } of withdrawals) {
            const step = { type: 'withdraw', targetId: id, facing }, back = tryApply(start, step), acts = [...first, step];
            if (!back) continue;
            add('withdraw', acts, back);
            if (back.activation) {
                const d = nearestBearing(back);
                if (d !== null && Math.abs(d) > 12) {
                    const turn = { type: 'pivot', degrees: Math.max(-90, Math.min(90, d)) }, turned = tryApply(back, turn);
                    if (turned) add('withdraw+face', [...acts, turn], turned);
                }
            }
        }
        return plans;
    }

    /**
     * V5.2: Marches a shooter could make after shooting first (from `st`, before the shot): straight back, turned away from
     * the nearest enemy and off at full Pace, or forwards. Worked out on the state after a shot that misses (dice move
     * nothing). Each is a list of actions.
     */
    function marchesAfterShot(st, u, targetId, enemies) {
        const post = tryApply(st, { type: 'shoot', targetId, forcedStrain: 0 });
        if (!post || !post.activation) return [];
        const fwd = moveLim(post, u.id), bwd = moveLim(post, u.id, true), out = [];
        if (bwd.max > 0.3) out.push([{ type: 'move', inches: bwd.max, backwards: true }]);
        if (fwd.max > 0.3) out.push([{ type: 'move', inches: fwd.max, backwards: false }], [{ type: 'move', inches: fwd.max / 2, backwards: false }]);
        const cu = centre(u), near = enemies.slice().sort((a, b) => dist(cu, centre(a)) - dist(cu, centre(b)))[0];
        if (near && u.mobility > 0) {
            const away = norm180(bearing(centre(near), cu) - u.angle), turn = Math.max(-90 * u.mobility, Math.min(90 * u.mobility, away));
            if (Math.abs(turn) > 20) {
                let cur = post; const seq = [];
                for (const step of pivotChunks(turn)) { const next = tryApply(cur, { type: 'pivot', degrees: step }); if (!next) { cur = null; break; } cur = next; seq.push({ type: 'pivot', degrees: step }); }
                if (cur?.activation) { const lim = moveLim(cur, u.id); if (lim.max > 0.3) seq.push({ type: 'move', inches: lim.max, backwards: false }); }
                if (cur && seq.length) out.push(seq);
            }
        }
        return out.filter(seq => { let cur = post; for (const a of seq) { cur = tryApply(cur, a); if (!cur) return false; } return true; });
    }
    /**
     * E.unitOptions(st, id).forward (or .backward) without the rest of the options (2026-12-07, speed). For the unit
     * activating, on its owner's turn, unitOptions returns exactly moveLimit(st, u, st.activation, back); otherwise ask it.
     */
    function moveLim(st, id, back = false) {
        const act = st.activation;
        if (act && act.unitId === id && st.phase === 'command') {
            const u = st.units.find(x => x.id === id);
            if (u && u.owner && u.owner === E.activePlayer(st)) return E.moveLimit(st, u, act, back);
        }
        const o = E.unitOptions(st, id);
        return back ? o.backward : o.forward;
    }
    /** The state after a pending attack with `strain` (forced), then any March planned to follow it (V5.2), activation closed. */
    function resolvePending(state, pd, strain) {
        let cur = E.apply(state, { type: pd.type, targetId: pd.targetId, forcedStrain: strain });
        for (const a of pd.after || []) { if (cur.phase !== 'command' || !cur.activation) break; const next = tryApply(cur, a); if (!next) break; cur = next; }
        return finish(cur);
    }
    /** The actions that carry out a pending attack and whatever follows it. */
    const pendingActions = pd => [pd.type === 'rally' ? { type: 'rally' } : { type: pd.type, targetId: pd.targetId }, ...(pd.after || [])];

    /**
     * V4: from a unit that has advanced (and may go on), pivot towards a nearby enemy's centre, flanks or rear and
     * charge. Only charges that need the turn are added; one straight ahead is found by the ordinary moves.
     */
    function midMoveCharges(st, acts, add, flankOf, enemies) {
        const id = st.activation.unitId, u = st.units.find(x => x.id === id);
        // unitOptions(st, id).pivot and .forward, worked out alone (as moveLim).
        const pivot = st.phase === 'command' && u && u.owner && u.owner === E.activePlayer(st) ? E.pivotLimit(st, u, st.activation) : E.unitOptions(st, id).pivot;
        if (!pivot || pivot.remaining <= 0) return;
        const forward = moveLim(st, id);
        if (forward.max <= 0.3) return;
        const cu = centre(u), reach = forward.max * PX + G.reach(u), tried = [];
        for (const e of enemies) {
            const ce = centre(e);
            if (dist(cu, ce) > reach + G.reach(e)) continue;
            const right = { x: Math.cos(e.angle * Math.PI / 180), y: Math.sin(e.angle * Math.PI / 180) }, f = G.forwardOf(e);
            const aims = [ce, { x: ce.x - f.x * e.h * 0.5, y: ce.y - f.y * e.h * 0.5 }];
            for (const sign of [-1, 1]) aims.push({ x: ce.x + right.x * sign * e.w * 0.5, y: ce.y + right.y * sign * e.w * 0.5 });
            // V5.3: the charge ends at whatever angle it arrives, so also aim along each edge it may meet (ends and middle).
            if (planW.v53Aim && E.v53Rules(st)) {
                const t = G.rect(e), from = st.activation.startPose ? { ...u, ...st.activation.startPose } : u;
                for (const i of E.chargeEdges(from, e, st)) for (const k of [0.15, 0.85]) aims.push({ x: t[i].x + (t[(i + 1) % 4].x - t[i].x) * k, y: t[i].y + (t[(i + 1) % 4].y - t[i].y) * k });
            }
            for (const aim of aims) {
                const d = norm180(bearing(cu, aim) - u.angle);
                if (Math.abs(d) < 4 || Math.abs(d) > 90 || tried.some(t => Math.abs(t - d) < 5)) continue;
                tried.push(d);
                const step = { type: 'pivot', degrees: Math.round(d * 100) / 100 }, turned = tryApply(st, step);
                if (!turned || !turned.activation || turned.activation.overlap) continue;
                const lim = moveLim(turned, id);
                if (!lim.charge) continue;
                for (const c of lim.charge.options || [null]) {
                    const go = { type: 'move', inches: lim.max, backwards: false, ...(c ? { chargeEdge: c.edge } : {}) }, charged = tryApply(turned, go);
                    if (!charged || !charged.activation || !charged.activation.freeStrike) continue;
                    for (const t of E.unitOptions(charged, id).strike) add('charge', [...acts, step, go], charged, { type: 'strike', targetId: t.id, dist: t.preview.dist, flank: flankOf(t) });
                }
            }
        }
    }

    /**
     * V5.3 Withdraw: an engaged unit of the Master Tactician just Marches out of contact, any way it likes. Besides the
     * ordinary facings and moves, try: turned away from each enemy it touches (and from all of them at once), or about
     * face where its pivots allow; then forwards or backwards, either as far as it can or just clear (so it stays close
     * enough to come back); then, with any pivot left, face the nearest enemy.
     */
    function escapes53(start, u, first, add, enemies) {
        const touch = E.enemiesTouching(start, u), cu = centre(u), turns = [0];
        const pivots = Math.max(0, u.mobility + 1);   // V5.1: one more pivot for not moving (only if it doesn't move: the engine says)
        const consider = d => { d = norm180(d); if (Math.abs(d) <= 90 * pivots + 1e-6 && !turns.some(t => Math.abs(t - d) < 6)) turns.push(d); };
        let ax = 0, ay = 0;
        for (const t of touch) { const ct = centre(t); consider(bearing(ct, cu) - u.angle); ax += cu.x - ct.x; ay += cu.y - ct.y; }
        if (touch.length > 1) consider(bearing({ x: 0, y: 0 }, { x: ax, y: ay }) - u.angle);
        if (pivots >= 2) consider(180);
        const clearAt = (st, back, max) => {
            // Shortest straight move (in 0.25" steps) after which the unit touches no enemy.
            const me = st.units.find(x => x.id === u.id), f = G.forwardOf(me), sign = back ? -1 : 1, foes = st.units.filter(o => o.owner && o.owner !== me.owner);
            for (let d = 0.25; d < max - 0.2; d += 0.25) {
                const at = { ...me, x: me.x + f.x * sign * d * PX, y: me.y + f.y * sign * d * PX };
                if (!foes.some(o => G.touching(at, o))) return Math.min(max, d + 0.25);
            }
            return null;
        };
        for (const turn of turns) {
            let st = start, acts = first.slice(), ok = true;
            for (const step of pivotChunks(turn)) { const next = tryApply(st, { type: 'pivot', degrees: step }); if (!next) { ok = false; break; } st = next; acts.push({ type: 'pivot', degrees: step }); }
            if (!ok || !st.activation) continue;
            for (const [lim, back] of [[moveLim(st, u.id), false], [moveLim(st, u.id, true), true]]) {
                if (!lim || lim.max <= 0.2) continue;
                const near = clearAt(st, back, lim.max), lens = [lim.max];
                if (near !== null) lens.push(near);
                for (const inches of lens) {
                    const action = { type: 'move', inches, backwards: back }, moved = tryApply(st, action);
                    if (!moved || E.withdrawUnfinished(moved)) continue;
                    const acts2 = [...acts, action];
                    add('escape', acts2, moved);
                    if (!moved.activation || !enemies.length) continue;
                    const me2 = moved.units.find(x => x.id === u.id), c = centre(me2);
                    let best = null, bd = Infinity;
                    for (const e of moved.units) if (e.owner && e.owner !== u.owner) { const d = dist(c, centre(e)); if (d < bd) { bd = d; best = e; } }
                    const d = best ? norm180(bearing(c, centre(best)) - me2.angle) : 0;
                    if (Math.abs(d) > 12) {
                        const step = { type: 'pivot', degrees: Math.max(-90, Math.min(90, d)) }, turned = tryApply(moved, step);
                        if (turned && !E.withdrawUnfinished(turned)) add('escape+face', [...acts2, step], turned);
                    }
                }
            }
        }
    }

    /** Expected value of a plan, averaging over its dice. Also returns the most typical resulting state. */
    function scorePlan(plan, me, W) {
        const p = plan.pending;
        if (!p) { const end = finish(plan.state); return { value: evaluate(end, me, W), typical: end }; }
        if (p.type === 'rally') {
            if (E.v3Rules(plan.state)) { const end = finish(E.apply(plan.state, { type: 'rally' })); return { value: evaluate(end, me, W), typical: end }; }   // V3: always 1 strain, no roll
            let value = 0, typical = null;
            for (const die of [1, 3, 5]) {   // d6 halved, rounded up: 1, 2 or 3 strain, equally likely
                const end = finish(E.apply(plan.state, { type: 'rally', forcedDie: die }));
                value += evaluate(end, me, W) / 3; if (die === 3) typical = end;
            }
            return { value, typical };
        }
        const target = plan.state.units.find(u => u.id === p.targetId), need = ROUT - target.strain;
        let value = 0, typical = null, mean = 0, routP = 0;
        p.dist.forEach((q, j) => { mean += q * j; if (j >= need) routP += q; });
        const typicalStrain = Math.min(need - (routP > 0.5 ? 0 : 1), Math.round(mean));
        if (fastDice) {
            // fastDice (play-outs only, 2026-12-07): the results short of a rout in at most three bands of equal
            // probability, each valued once at its average strain; a rout as one. About half the evaluations.
            const bands = [];
            let cur = null, acc = 0;
            const total = 1 - routP, size = total / 3;
            for (let j = 0; j < Math.min(need, p.dist.length); j++) {
                const q = p.dist[j];
                if (q <= 0) continue;
                if (!cur) bands.push(cur = { p: 0, js: 0 });
                cur.p += q; cur.js += q * j; acc += q;
                if (acc >= size * bands.length - 1e-9) cur = null;
            }
            for (const b of bands) {
                const j = Math.min(need - 1, Math.round(b.js / b.p)), end = resolvePending(plan.state, p, j);
                value += b.p * evaluate(end, me, W); if (j === typicalStrain) typical = end;
            }
            if (routP > 0) { const end = resolvePending(plan.state, p, need); value += routP * evaluate(end, me, W); if (typicalStrain >= need) typical = end; }
            if (!typical) typical = typicalStrain >= need ? resolvePending(plan.state, p, need) : resolvePending(plan.state, p, typicalStrain);
            return { value, typical };
        }
        for (let j = 0; j < Math.min(need, p.dist.length); j++) {
            const q = p.dist[j]; if (q < 1e-4 && j !== typicalStrain) continue;
            const end = resolvePending(plan.state, p, j);
            value += q * evaluate(end, me, W); if (j === typicalStrain) typical = end;
        }
        if (routP > 0) {
            const end = resolvePending(plan.state, p, need);
            value += routP * evaluate(end, me, W); if (typicalStrain >= need) typical = end;
        }
        return { value, typical: typical || finish(plan.state) };
    }

    /**
     * What the enemy could really do to `me` from this position: for each enemy unit, the engine works out
     * its attacks (including pivot-and-charge and flank contact) and the best ones are added up. Uses the
     * attacks still possible this round if the enemy has a turn to come, otherwise next round's.
     */
    function replyThreat(s, me, W) {
        if (s.phase === 'finished') return 0;
        const en = other(me), q = E.clone(s);
        q.hypothetical = true; q.activation = null;
        let k = 0, weight = 1;
        if (s.phase === 'command') {
            const acting = E.activePlayer(s), toCome = en === acting || (en === s.master ? s.turnStep < 2 : s.turnStep < 1);
            if (toCome) k = Math.min(s.commands[en], army(s, en).filter(u => !u.activated).length);
        }
        if (k > 0) q.turnStep = en === q.master ? (q.turnStep === 0 ? 0 : 2) : 1;
        else {
            // Next round: everyone is fresh and unmarked; assume a typical bid.
            for (const u of q.units) u.activated = false;
            k = Math.min(W.nextAttacks, army(q, en).length); weight = W.nextRound / W.threatNow;
            q.phase = 'command'; q.master = q.master || en; q.turnStep = en === q.master ? 0 : 1; q.commands = { ...q.commands, [en]: k };
        }
        const best = [], byUnit = [];
        for (const u of army(q, en)) {
            if (u.activated) continue;
            let top = 0;
            const per = new Map();   // focusReply: this unit's best attack on each target
            for (const plan of plansFor(q, u, en, true)) {
                const target = plan.state.units.find(x => x.id === plan.pending.targetId); if (!target) continue;
                let v = 0; plan.pending.dist.forEach((p, j) => { if (j > 0 && p > 1e-4) v += p * lossFrom(plan.state, target, j, W); });
                if (v > top) top = v;
                if (W.focusReply && (!per.has(target.id) || per.get(target.id).v < v)) per.set(target.id, { v, dist: plan.pending.dist, target, st: plan.state });
            }
            best.push(top);
            if (per.size) byUnit.push(per);
        }
        let total = 0;
        if (W.focusReply && k > 1 && byUnit.length > 1) {
            // As focusTotal: assign the attacks one at a time, each valued against the strain already expected on its target.
            const acc = new Map(), used = new Set();
            const gain = (a, x) => {   // value of attack a on top of x strain already there
                const t = a.target, need = ROUT - t.strain;
                if (x >= need) return 0;
                if (!x) return a.v;
                let v = 0; a.dist.forEach((p, j) => { if (j > 0 && p > 1e-4) v += p * (lossFrom(a.st, t, Math.min(need, x + j), W) - lossFrom(a.st, t, x, W)); });
                return v;
            };
            for (let i = 0; i < Math.min(k, byUnit.length); i++) {
                let top = 0, pick = null, pu = -1;
                byUnit.forEach((per, ui) => {
                    if (used.has(ui)) return;
                    for (const [id, a] of per) {
                        const d = acc.get(id); let v = 0;
                        if (!d) v = a.v; else d.forEach((p, x) => { if (p > 1e-4) v += p * gain(a, x); });
                        if (v > top) { top = v; pick = a; pu = ui; }
                    }
                });
                if (!pick) break;
                used.add(pu); total += top * Math.pow(0.85, i);
                const id = pick.target.id, prev = acc.get(id) || [1], cap = Math.max(1, ROUT - pick.target.strain), next = Array(cap + 1).fill(0);
                prev.forEach((p, x) => { if (p) pick.dist.forEach((r, y) => { next[Math.min(cap, x + y)] += p * r; }); });
                acc.set(id, next);
            }
        } else {
            best.sort((a, b) => b - a);
            for (let i = 0; i < Math.min(k, best.length); i++) total += best[i] * Math.pow(0.85, i);
        }
        return (1 - (urgency[me] || 0)) * weight * W.threatNow * total;
    }

    function allPlans(s, me, attacksOnly = false) {
        const out = [];
        if (s.phase !== 'command' || E.activePlayer(s) !== me || s.activation || s.commands[me] < 1) return out;
        for (const u of army(s, me)) if (!u.activated) out.push(...plansFor(s, u, me, attacksOnly));
        return out;
    }
    /**
     * Combined attacks. chooseCommand values a follow-up only on the typical dice result, so an attack that only pays
     * because of what a second unit can then do to the same target (a flank charge that gives a later strike the
     * outflank die, a second shot at a unit the first may have broken) can lose to a plainer one. This challenges the
     * chosen activation with such attacks. The challenger and the current choice are valued the same way: the average,
     * over every dice result of the first attack, of the best attack still to come this turn (or stopping), plus the
     * same correction from the enemy's engine-checked replies after the first activation. It replaces the current
     * choice only if it is better by passMargin. Returns { pick, note } or null.
     */
    function comboChallenger(s, me, W, scored, pick) {
        if (s.commands[me] < 2) return null;
        const attackersOf = new Map();
        for (const c of scored) { const t = c.plan.pending && c.plan.pending.targetId; if (t) { if (!attackersOf.has(t)) attackersOf.set(t, new Set()); attackersOf.get(t).add(c.plan.unitId); } }
        // The best attack by each unit on each target that another unit can also attack, frontal and flank contact apart.
        const challengers = [], seen = new Set();
        for (const c of scored) {
            const pd = c.plan.pending, t = pd && pd.targetId;
            if (!t || attackersOf.get(t).size < 2 || c === pick) continue;
            const key = `${c.plan.unitId}>${t}${pd.flank ? 'f' : ''}`;
            if (!seen.has(key)) { seen.add(key); challengers.push(c); }
        }
        if (!challengers.length) return null;
        const sameTurn = st => st.phase === 'command' && st.round === s.round && st.turnStep === s.turnStep && E.activePlayer(st) === me && st.commands[me] >= 1;
        const memo = new Map();
        const afterwards = st => {
            const key = exactKey(st);
            if (memo.has(key)) return memo.get(key);
            let best = evaluate(st, me, W);
            if (sameTurn(st)) for (const u of army(st, me)) if (!u.activated) for (const plan of plansFor(st, u, me, true)) best = Math.max(best, scorePlan(plan, me, W).value);
            memo.set(key, best);
            return best;
        };
        const value = c => {
            if (W.playout) return c === pick ? pick.value : c.round !== undefined ? c.round : roundValue(c, me, W);
            const t = c.typical || finish(c.plan.state);
            return outcomesOf(c.plan, 1e-4).reduce((v, o) => v + o.p * afterwards(o.state), 0) + assess(t, me, W).theirs - W.reply * replyThreat(t, me, W);
        };
        const baseValue = value(pick);
        let best = null;
        for (const c of challengers) { const v = value(c); if (!best || v > best.v) best = { c, v }; }
        if (!best || best.v <= baseValue + W.passMargin) return null;
        return { pick: { ...best.c, value: best.v }, note: `${best.c.plan.name} ${best.c.plan.unitId}>${best.c.plan.pending.targetId} ${best.v.toFixed(2)} over ${baseValue.toFixed(2)}` };
    }
    function exactKey(s) {
        let k = `${s.phase}|${s.round}|${s.turnStep}|${s.master}|${s.commands.p1},${s.commands.p2}|${s.routed.p1},${s.routed.p2}|${s.winner || ''}`;
        for (const u of s.units) if (u.owner) k += `|${u.id}:${u.x},${u.y},${u.angle},${u.strain},${u.activated ? 1 : 0}`;
        return k;
    }
    const seeded = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    /** One result of a plan's dice, chosen by `u` in [0, 1) from the exact distribution. */
    function sampleOutcome(plan, u) {
        const outs = outcomesOf(plan, 1e-4);
        for (const o of outs) { u -= o.p; if (u < 0) return o.state; }
        return outs[outs.length - 1].state;
    }
    /**
     * The rest of the round from `s`, cheaply: whoever is to act takes their best single activation (scorePlan, no
     * lookahead), or passes if nothing beats passing; its dice are drawn from `random`. Stops at the end of the round.
     */
    let playMemo = null;
    let fastDice = false;   // scorePlan: banded dice (W.fastDice), set only while a play-out chooses its activations   // within one decision: state -> { end, adj } of its typical-dice play-out (see chooseCommand)
    function playOut(s, W, random, me = null, attacksOnly = false) {
        let st = s, adj = 0;
        const memo = playMemo && !random && me ? playMemo : null, path = [];
        for (let i = 0; i < 16 && st.phase === 'command' && st.round === s.round; i++) {
            if (st.activation) { st = finish(st); continue; }
            if (memo) {
                // Lines from different options often meet (the same activations in another order, the same result):
                // the rest of the play-out from here is then already known.
                const key = exactKey(st) + me + (attacksOnly ? 'A' : ''), hit = memo.get(key);
                if (hit) { adj += hit.adj; st = hit.end; break; }
                path.push({ key, adj });
            }
            const actor = E.activePlayer(st), passed = tryApply(st, { type: 'pass' });
            let best = null, bestValue = passed ? evaluate(passed, actor, W) : -Infinity;
            lite = Boolean(W.playLite);
            let plans;
            try { plans = allPlans(st, actor, attacksOnly); } finally { lite = false; }
            fastDice = Boolean(W.fastDice);
            try { for (const plan of plans) { const sp = scorePlan(plan, actor, W); if (sp.value > bestValue) { bestValue = sp.value; best = { plan, typical: sp.typical }; } } } finally { fastDice = false; }
            const next = !best ? passed : random ? sampleOutcome(best.plan, random()) : best.typical;
            if (!next || next === st) break;
            // With typical dice the line follows one result, but the attack is worth (to `me`) its average over all of them.
            if (me && !random && best && best.plan.pending) adj += scorePlan(best.plan, me, W).value - evaluate(next, me, W);
            st = next;
        }
        if (memo) for (const p of path) memo.set(p.key, { end: st, adj: adj - p.adj });
        if (me) st = Object.assign(Object.create(Object.getPrototypeOf(st)), st, { playoutAdj: adj });
        return st;
    }
    /**
     * Value to `me` of an option once the round is played out: the average over W.rollouts play-outs, each with its
     * own dice stream, shared by every option compared in one decision so that they meet the same luck. The opening
     * attack's own dice are sampled evenly over their distribution, and its exact expected value is kept: only the
     * difference the rest of the round makes is estimated. Where the round ends, next round's enemy replies are
     * checked with the engine. `option` is a scored plan ({ plan, single }) or a state to play on from (a pass).
     */
    function roundValue(option, me, W) {
        const L = W.leafWin === W.winBonus ? W : { ...W, winBonus: W.leafWin };
        const leaf1 = st => {
            const key = playMemo && exactKey(st) + me + '#leaf', hit = key && playMemo.get(key);
            if (hit !== undefined && hit !== false) return hit;
            const a = assess(st, me, L), v = a.total + a.theirs - W.reply * replyThreat(st, me, L);
            if (key) playMemo.set(key, v);
            return v;
        };
        // nextPlay (2026-12-07): at the end of the round, also play the next one out, once with each side as Master
        // Tactician (nextMT commands, the other nextOther), and blend its value in. Where units stand when the next round
        // starts is then judged by the attacks that really follow, not only by the threat estimates.
        const leaf = st => {
            const now = leaf1(st);
            if (!W.nextPlay || st.phase === 'finished' || !army(st, me).length || !army(st, other(me)).length) return now;
            const key = playMemo && exactKey(st) + me + '#next', hit = key && playMemo.get(key);
            if (hit !== undefined && hit !== false) return hit;
            let sum = 0;
            for (const mt of [me, other(me)]) {
                const q = E.clone(st);
                q.hypothetical = true; q.activation = null; q.phase = 'command'; q.turnStep = 0; q.master = mt;
                q.round = st.phase === 'command' ? st.round + 1 : st.round;   // the engine has already counted the new round once the last one ended
                q.bids = { p1: null, p2: null };
                for (const u of q.units) u.activated = false;
                q.commands = { [mt]: Math.min(W.nextMT, army(q, mt).length), [other(mt)]: Math.min(W.nextOther, army(q, other(mt)).length) };
                const end = playOut(q, L, null, me, true);   // attacks only: who gets the first blows
                sum += leaf1(end) + end.playoutAdj;
            }
            const v = (1 - W.nextPlay) * now + W.nextPlay * sum / 2;
            if (key) playMemo.set(key, v);
            return v;
        };
        if (!W.rollouts) {
            // Every exact result of the opening (routs as one), each played on with typical dice.
            // Dice rolled now are known before the later activations are chosen; play-outs with typical dice cannot
            // see that, so an option that rolls dice gets a small bonus (this also settles near-ties in its favour).
            const opens = option.plan ? outcomesOf(option.plan, 1e-4) : [{ p: 1, state: option }], early = option.plan && option.plan.pending ? W.resolveFirst : 0;
            // stopAfter (2026-12-07): the play-out's greedy follow-ups by my own later activations can blunder (march into
            // a crossbow's range), which passing never pays for, so every move looked worse than passing. I can always
            // stop after this activation instead, so each result of the option is worth at least that.
            const after = o => {
                const end = playOut(o.state, L, null, me), go = leaf(end) + end.playoutAdj;
                if (!W.stopAfter || !option.plan) return go;
                const st = o.state;
                if (st.phase !== 'command' || st.round !== option.plan.state.round || E.activePlayer(st) !== me || st.commands[me] < 1) return go;
                const passed = tryApply(st, { type: 'pass' });
                if (!passed) return go;
                const end2 = playOut(passed, L, null, me);
                return Math.max(go, leaf(end2) + end2.playoutAdj);
            };
            return early + opens.reduce((v, o) => v + o.p * after(o), 0);
        }
        const n = W.rollouts;
        let sum = 0;
        for (let i = 0; i < n; i++) {
            const random = seeded(7919 * (i + 1));
            const open = option.plan ? sampleOutcome(option.plan, (i + random()) / n) : option;
            sum += leaf(playOut(open, W, random)) - (option.plan ? evaluate(open, me, L) : 0);
        }
        return (option.plan ? (L === W ? option.single : scorePlan(option.plan, me, L).value) : 0) + sum / n;
    }
    function chooseCommand(s, me, W, level, random) {
        try { return chooseActivation(s, me, W, level, random); } finally { playMemo = null; }
    }
    function chooseActivation(s, me, W, level, random) {
        const ctx = activationLead(s, me, W, level);
        if (ctx.result) return ctx.result;
        if (ctx.usePlayout) {
            // Best-first under the time limit: the leading option, then passing, then the rest until time runs out.
            // Options left unplayed are dropped, so every option compared has been valued the same way.
            // As the workers do (2026-12-07): no play-out is started that the ones so far say won't finish in time.
            playMemo = new Map();
            const think = W.thinkMs ?? level.thinkMs ?? 0;
            let spent = 0, n = 0;
            for (let i = 0; i < ctx.lead.length; i++) {
                if (i > 0 && think > 0 && clock() + spent / n > ctx.t0 + think) break;
                const t1 = clock();
                ctx.values[i] = roundValue(ctx.lead[i], me, W);
                if (i === 0 && ctx.passed) ctx.passRound = roundValue(ctx.passed, me, W);
                spent += clock() - t1; n += i === 0 && ctx.passed ? 2 : 1;
            }
        }
        return activationPick(ctx, random);
    }
    /**
     * The first part of chooseActivation: every plan scored, the lookahead added, and (hard) the options to play out.
     * Returns { result } when the choice is already made, else a context for the play-outs (ctx.lead; their values go
     * in ctx.values, passing's in ctx.passRound) and activationPick. The play-outs are independent, so the browser runs
     * them on several workers (parallelTasks / runTask); here they run one after another.
     */
    function activationLead(s, me, W, level) {
        const ctx = leadScore(s, me, W, level);
        return ctx.result ? ctx : leadRest(ctx, ctx.looks.map(c => lookGain(c, me, W)));
    }
    /** Every plan scored; ctx.looks are the options that get the lookahead (lookGain each, then leadRest). */
    function leadScore(s, me, W, level) {
        if (s.activation) return { result: { actions: [{ type: 'endActivation' }], note: 'finish activation' } };
        const t0 = clock(), think = W.thinkMs ?? level.thinkMs ?? 0, late = frac => think > 0 && clock() - t0 > think * frac;
        const passed = tryApply(s, { type: 'pass' }), passValue = passed ? evaluate(passed, me, W) : -Infinity;
        const scored = allPlans(s, me).map(plan => { const sp = scorePlan(plan, me, W); return { plan, ...sp, single: sp.value }; }).sort((a, b) => b.value - a.value);
        if (!scored.length) return { result: { actions: [{ type: 'pass' }], note: 'nothing to do' } };
        const looks = level.depth > 1 ? scored.slice(0, W.lookWidth ?? level.lookWidth ?? 5) : [];
        return { s, me, W, level, t0, late, passed, passValue, scored, looks };
    }
    /**
     * The lookahead for one option: how much better my best follow-up activation from its typical result is than
     * stopping there, or null when I get no follow-up. Independent per option, so chooseParallel runs them on workers.
     */
    function lookGain(c, me, W) {
        const t = c.typical;
        if (!t || t.phase !== 'command' || E.activePlayer(t) !== me || t.commands[me] < 1) return null;
        const base = evaluate(t, me, W);
        let best = base;
        for (const plan of allPlans(t, me)) best = Math.max(best, scorePlan(plan, me, W).value);
        return best - base;
    }
    /** The rest of activationLead, given lookGain for each of ctx.looks. */
    function leadRest(ctx, gains) {
        const { me, W, level, scored } = ctx;
        ctx.looks.forEach((c, i) => { if (gains[i] !== null) c.value += W.lookahead * gains[i]; });
        scored.sort((a, b) => b.value - a.value);
        const usePlayout = Boolean(level.probe && level.playout && W.playout);
        let lead = [];
        if (usePlayout) {
            // For the leading options (chosen with the lookahead) and for passing, play the rest of the round out.
            // The play-out includes the follow-ups, so the lookahead bonus is dropped rather than counted twice.
            lead = scored.slice(0, W.probe);
            // probeSpread (2026-12-07): the leaders are often one unit's move at several lengths, so the other units' best
            // moves never got a play-out. Also play out each unit's best option (best-first, under the same time limit).
            if (W.probeSpread) {
                const seen = new Set(lead.map(c => c.plan.unitId));
                for (const c of scored) if (!seen.has(c.plan.unitId)) { seen.add(c.plan.unitId); lead.push(c); }
                lead.sort((a, b) => b.value - a.value);
            }
            // playMax (2026-12-07): play out at most this many options (0 = all), a fixed amount of thinking for measuring
            // strength against thinking time without the machine's load in the result.
            if (W.playMax > 0) lead = lead.slice(0, W.playMax);
        }
        return Object.assign(ctx, { usePlayout, lead, values: [], passRound: undefined });
    }
    function activationPick(ctx, random) {
        const { s, me, W, level, late, passed, passValue, scored, usePlayout } = ctx;
        let passScore = passValue, options = scored;
        if (usePlayout) {
            const done = [];
            ctx.lead.forEach((c, i) => { if (ctx.values[i] !== undefined) { c.value = c.round = ctx.values[i]; done.push(c); } });
            if (ctx.passRound !== undefined) passScore = ctx.passRound;
            options = done.sort((a, b) => b.value - a.value);
            if (!options.length) options = scored;
        } else if (level.probe) {
            // For the leading options, swap the rough threat estimate for what the enemy can really do in reply.
            const refine = (state, value) => value + assess(state, me, W).theirs - W.reply * replyThreat(state, me, W);
            options = scored.slice(0, W.probe);
            for (const c of options) if (c.typical) c.value = refine(c.typical, c.value);
            options.sort((a, b) => b.value - a.value);
            if (passed) passScore = refine(passed, passValue);
        }
        let pick = options[0];
        const desc = c => `${c.plan.name} ${c.plan.unitId} ${c.plan.actions.slice(1).map(a => a.type[0] + (a.degrees ? Math.round(a.degrees) : a.inches ? a.inches.toFixed(1) : '')).join(' ')}${c.plan.pending ? ' ' + c.plan.pending.type + '>' + c.plan.pending.targetId : ''}`;
        // The leading options with their scores, returned with the choice (game logs record them; tools/replay.js shows them).
        const top = { pass: +passScore.toFixed(3), options: options.slice(0, 8).map(c => ({ value: +c.value.toFixed(3), single: +c.single.toFixed(3), plan: desc(c) })) };
        if (typeof process !== 'undefined' && process.env && process.env.AIDEBUG) {
            console.log(`  pass ${passScore.toFixed(3)}`);
            for (const c of options.slice(0, 12)) console.log(`  ${c.value.toFixed(3)}  single ${c.single.toFixed(3)}  ${desc(c)}`);
        }
        // passBest (2026-12-06): decide pass-or-act on the best option, then sample only among options that beat
        // passing. Before, the randomly sampled option was compared with passing, so normal passed in about half the
        // rounds in which its best option beat passing by more than the margin.
        // On my last turn of the round (not the Master Tactician, or its second turn) commands I don't use are lost.
        const lastTurn = me !== s.master || s.turnStep === 2;
        const passBar = passScore + (lastTurn && Number.isFinite(W.lastTurnMargin) ? W.lastTurnMargin : W.passMargin);
        if (W.passBest && pick.value <= passBar) return { actions: [{ type: 'pass' }], note: `pass (${passScore.toFixed(2)} vs ${pick.value.toFixed(2)})`, top };
        if (level.temperature > 0) {
            const pool = options.slice(0, 8).filter(c => !W.passBest || c.value > passBar), weights = pool.map(c => Math.exp((c.value - pool[0].value) / level.temperature));
            let r = random() * weights.reduce((a, b) => a + b, 0);
            for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) { pick = pool[i]; break; } }
        }
        if (pick.value <= (W.passBest ? passBar : passScore + W.passMargin)) return { actions: [{ type: 'pass' }], note: `pass (${passScore.toFixed(2)} vs ${pick.value.toFixed(2)})`, top };
        let combo = '';
        if (level.depth > 1 && level.probe && W.combos && !late(0.7)) {
            if (usePlayout && !playMemo) playMemo = new Map();
            const c = comboChallenger(s, me, usePlayout ? W : { ...W, playout: 0 }, scored, pick);
            if (c) { pick = c.pick; combo = ` combo ${c.note}`; }
        }
        const actions = pick.plan.actions.slice();
        if (pick.plan.pending) actions.push(...pendingActions(pick.plan.pending));
        actions.push({ type: 'endActivation' });
        return { actions, note: `${pick.plan.name} (${pick.value.toFixed(2)}, pass ${passScore.toFixed(2)})${combo}`, top };
    }

    // ---------- planning a whole turn ----------
    const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    function stateKey(s) {
        let k = `${s.phase}|${s.turnStep}|${s.commands.p1},${s.commands.p2}`;
        k += `|${s.round}|${s.master}|${s.routed.p1},${s.routed.p2}`;
        for (const u of s.units) if (u.owner) k += `|${u.id}:${u.x.toFixed(1)},${u.y.toFixed(1)},${u.angle.toFixed(1)},${u.strain},${u.activated ? 1 : 0}`;
        return k;
    }
    /** Every distinct result of a plan's dice: [{ p, state }], states with the activation closed. Routs are one outcome. */
    function outcomesOf(plan, minP = 0.004) {
        const pd = plan.pending;
        if (!pd) return [{ p: 1, state: finish(plan.state) }];
        if (pd.type === 'rally' && E.v3Rules(plan.state)) return [{ p: 1, state: finish(E.apply(plan.state, { type: 'rally' })) }];
        if (pd.type === 'rally') return [1, 3, 5].map(die => ({ p: 1 / 3, state: finish(E.apply(plan.state, { type: 'rally', forcedDie: die })) }));
        const target = plan.state.units.find(u => u.id === pd.targetId), need = ROUT - target.strain, out = [];
        let routP = 0, dropped = 0;
        pd.dist.forEach((q, j) => {
            if (j >= need) routP += q;
            else if (q < minP) dropped += q;
            else out.push({ p: q, state: resolvePending(plan.state, pd, j) });
        });
        if (routP >= minP) out.push({ p: routP, state: resolvePending(plan.state, pd, need) });
        else dropped += routP;
        if (dropped > 0 && out.length) { const scale = 1 / (1 - dropped); out.forEach(o => { o.p *= scale; }); }   // negligible outcomes are folded in, not ignored
        return out;
    }
    const planKey = plan => plan.actions.map(a => `${a.type}${a.unitId || ''}${Math.round((a.inches || a.degrees || 0) * 10)}${a.backwards ? 'b' : ''}${a.chargeEdge !== undefined ? 'e' + a.chargeEdge : ''}`).join(',')
        + (plan.pending ? plan.pending.type + (plan.pending.targetId || '') + (plan.pending.after || []).map(a => `${a.type}${Math.round((a.inches || a.degrees || 0) * 10)}${a.backwards ? 'b' : ''}`).join('') : '');

    /**
     * Plans the rest of this turn as a sequence of whole activations and returns the first one.
     *
     * - Decisions take the best option; dice take the average. The most promising opening attacks are branched
     *   on every real outcome (each strain value, with all routs as one), a follow-up is searched separately
     *   under each, and the opening is worth the probability-weighted sum. No outcome is ever pruned.
     * - Deeper attacks follow their typical result while carrying the gap between their true expected value
     *   and that result's value, so their own worth is still an expectation.
     * - "Stop here" is a result at every depth. A sequence cut off by the depth limit is valued as it stands,
     *   with the turn still open, not as a voluntary pass.
     * - So that combinations survive pruning, each step keeps the best attack on every target and any second
     *   attack on a target already hit, as well as the overall leaders.
     * - Leading results are finally re-scored with the enemy's engine-checked replies.
     * The rest of the sequence is re-planned next time, once the real dice are known.
     */
    function planTurn(s, me, W, level, random) {
        if (s.activation) return { actions: [{ type: 'endActivation' }], note: 'finish activation' };
        const started = clock(), beam = W.beam || level.beam, maxDepth = Math.min(W.turnDepth || level.turnDepth, s.commands[me]);
        const overBudget = () => clock() - started > W.timeBudget;
        const myTurn = st => st.phase === 'command' && st.round === s.round && st.turnStep === s.turnStep && E.activePlayer(st) === me && st.commands[me] > 0;
        const results = [];
        const record = (node, state) => results.push({ root: node.root, branch: node.branch, p: node.p, first: node.first, names: node.names, state, quick: evaluate(state, me, W) + node.adj });
        const stopHere = node => record(node, myTurn(node.state) ? tryApply(node.state, { type: 'pass' }) || node.state : node.state);
        const cutOff = node => record(node, node.state);

        const expand = node => {
            const options = [];
            for (const plan of allPlans(node.state, me)) {
                const sp = scorePlan(plan, me, W);
                options.push({ plan, sp, quick: sp.value + node.adj, target: plan.pending && plan.pending.type !== 'rally' ? plan.pending.targetId : null });
            }
            options.sort((a, b) => b.quick - a.quick);
            const keep = new Set(options.slice(0, W.branch || 8)), seen = new Set();
            for (const o of options) {
                if (!o.target) continue;
                const pair = o.plan.unitId + '>' + o.target;
                if (!seen.has(o.target)) { seen.add(o.target); keep.add(o); }                                   // best attack on each target
                else if (node.hit.includes(o.target) && !seen.has(pair)) { seen.add(pair); keep.add(o); }       // each further attacker on a target already hit
            }
            return [...keep].sort((a, b) => b.quick - a.quick);
        };
        const childOf = (node, o, state, extra) => ({ state, adj: node.adj, first: node.first || o.plan, root: node.root || planKey(o.plan), branch: node.branch, p: node.p,
            names: [...node.names, `${o.plan.name} ${o.plan.unitId}${o.target ? '>' + o.target : ''}`], hit: o.target ? [...node.hit, o.target] : node.hit, target: o.target, ...extra });

        const root = { state: s, adj: 0, first: null, root: null, branch: 'line', p: 1, names: [], hit: [] };
        stopHere(root);
        let frontier = [];
        if (maxDepth >= 1) {
            const options = expand(root), split = new Set();
            // Opening attacks worth exact treatment: the leaders among distinct attacker/target pairs.
            if (maxDepth >= 2) for (const o of options) { if (o.target && split.size < (W.split || 3)) split.add(o); }
            for (const o of options) {
                if (split.has(o)) {
                    outcomesOf(o.plan).forEach((out, j) => frontier.push(childOf(root, o, out.state, { branch: 'o' + j, p: out.p, quick: evaluate(out.state, me, W), group: planKey(o.plan) + '#' + j })));
                } else {
                    const adj = o.plan.pending ? o.sp.value - evaluate(o.sp.typical, me, W) : 0;
                    frontier.push(childOf(root, o, o.sp.typical, { adj, quick: o.quick, group: 'line' }));
                }
            }
        }
        for (let depth = 2; frontier.length; depth++) {
            // Choose which positions to continue from: a beam for ordinary lines, a narrow one inside each dice outcome.
            const groups = new Map();
            for (const n of frontier) { if (!groups.has(n.group)) groups.set(n.group, []); groups.get(n.group).push(n); }
            const chosen = [];
            for (const [group, list] of groups) {
                list.sort((a, b) => b.quick - a.quick);
                const width = group === 'line' ? beam : 2, picked = list.slice(0, width), targets = new Set();
                if (group === 'line') for (const n of list.slice(width)) if (n.target && !targets.has(n.target) && targets.size < 4) { targets.add(n.target); picked.push(n); }
                // Anything not continued still counts as a place the turn could stop.
                for (const n of list) { if (picked.includes(n) && myTurn(n.state) && depth <= maxDepth && !overBudget()) chosen.push(n); else if (myTurn(n.state) && depth > maxDepth) cutOff(n); else stopHere(n); }
            }
            const next = new Map();
            for (const node of chosen) {
                stopHere(node);
                for (const o of expand(node)) {
                    const adj = o.plan.pending ? o.sp.value - evaluate(o.sp.typical, me, W) : 0;
                    const child = childOf(node, o, o.sp.typical, { adj: node.adj + adj, quick: o.quick, group: node.group });
                    const key = node.group + '|' + (o.target ? node.names.join(';') + '>' : '') + stateKey(child.state);   // only quiet moves are merged: attack order matters
                    const had = next.get(key);
                    if (!had || child.quick > had.quick) next.set(key, child);
                }
            }
            frontier = [...next.values()];
        }

        // Value of each opening: best continuation under each dice outcome, weighted by its probability.
        const refine = r => { if (r.value === undefined) r.value = level.probe ? r.quick + assess(r.state, me, W).theirs - W.reply * replyThreat(r.state, me, W) : r.quick; return r.value; };
        const openings = new Map();
        for (const r of results) {
            const k = r.root || 'pass';
            if (!openings.has(k)) openings.set(k, { key: k, first: r.first, branches: new Map() });
            const b = openings.get(k).branches;
            if (!b.has(r.branch)) b.set(r.branch, { p: r.p, list: [] });
            b.get(r.branch).list.push(r);
        }
        const score = (o, full) => {
            let total = 0, names = null;
            for (const br of o.branches.values()) {
                br.list.sort((a, b) => b.quick - a.quick);
                // Fully score the best few continuations of this outcome and keep the best of them.
                let best = br.list[0];
                if (full) { for (const r of br.list.slice(0, 2)) refine(r); best = br.list.slice(0, 2).reduce((m, r) => (r.value > m.value ? r : m)); }
                total += br.p * (full ? best.value : best.quick);
                if (!names || br.p > names.p) names = { p: br.p, text: best.names.join(' → ') };
            }
            return { total, text: names ? names.text : '' };
        };
        const list = [...openings.values()];
        for (const o of list) o.quick = score(o, false).total;
        list.sort((a, b) => b.quick - a.quick);
        const finalists = list.slice(0, W.probe), passOpening = list.find(o => !o.first);
        if (passOpening && !finalists.includes(passOpening)) finalists.push(passOpening);
        for (const o of finalists) { const sc = score(o, true); o.value = sc.total; o.text = sc.text; }
        finalists.sort((a, b) => b.value - a.value);
        let pick = finalists[0];
        if (level.temperature > 0 && finalists.length > 1) {
            const weights = finalists.map(o => Math.exp((o.value - finalists[0].value) / level.temperature));
            let x = random() * weights.reduce((a, b) => a + b, 0);
            for (let i = 0; i < finalists.length; i++) { x -= weights[i]; if (x <= 0) { pick = finalists[i]; break; } }
        }
        const passValue = passOpening ? passOpening.value : -Infinity, ms = Math.round(clock() - started);
        if (!pick.first || pick.value <= passValue + W.passMargin) return { actions: [{ type: 'pass' }], note: `pass (${passValue.toFixed(2)}, ${ms} ms)` };
        const actions = pick.first.actions.slice(), pending = pick.first.pending;
        if (pending) actions.push(...pendingActions(pending));
        actions.push({ type: 'endActivation' });
        return { actions, note: `${pick.text} (${pick.value.toFixed(2)}, pass ${passValue.toFixed(2)}, ${ms} ms)` };
    }

    // ---------- bidding ----------
    /** Mixed strategy for the row player of a zero-sum matrix, by fictitious play. */
    function solveMatrix(payoff) {
        const n = payoff.length, m = payoff[0].length, rowCount = Array(n).fill(0), colCount = Array(m).fill(0);
        const rowSum = Array(n).fill(0), colSum = Array(m).fill(0);
        let r = 0, c = 0;
        for (let it = 0; it < 4000; it++) {
            rowCount[r] += 1; colCount[c] += 1;
            for (let i = 0; i < n; i++) rowSum[i] += payoff[i][c];
            for (let j = 0; j < m; j++) colSum[j] += payoff[r][j];
            r = rowSum.indexOf(Math.max(...rowSum)); c = colSum.indexOf(Math.min(...colSum));
        }
        return rowCount.map(x => x / 4000);
    }
    /** Value of a zero-sum matrix game for the row player, by fictitious play (mean of its upper and lower bounds). */
    function matrixValue(payoff, iters = 600) {
        const n = payoff.length, m = payoff[0].length, rowSum = Array(n).fill(0), colSum = Array(m).fill(0);
        let r = 0, c = 0;
        for (let it = 1; it <= iters; it++) {
            for (let i = 0; i < n; i++) rowSum[i] += payoff[i][c];
            for (let j = 0; j < m; j++) colSum[j] += payoff[r][j];
            r = rowSum.indexOf(Math.max(...rowSum)); c = colSum.indexOf(Math.min(...colSum));
            if (it === iters) return (rowSum[r] + colSum[c]) / 2 / iters;
        }
        return 0;
    }
    // V5.5 bid cards. A player always holds the 1 when bidding (playing it refills the hand at clean-up), so a hand is
    // the 1 plus some of 2-5.
    const handKey = hand => [...hand].sort((x, y) => x - y).join('');
    const afterBid = (hand, v) => (v === 1 ? (E.BID_CARDS || [1, 2, 3, 4, 5]).slice() : hand.filter(x => x !== v));
    const handTables = new Map();
    /**
     * bidHands: what the hands are worth over the rounds still to come, for every pair (mine|theirs), in command
     * markers for the first player: a round's worth is the commands bid (each a little less than the one before, as in
     * `take`) plus half of bidHandMT to whoever bids lower (nothing on a tie), and later rounds count bidGamma as much.
     * Solved once per weight set by value iteration over the 256 pairs, each round a matrix game.
     */
    function handValues(W) {
        const id = `${W.bidGamma}|${W.bidHandMT}`;
        if (handTables.has(id)) return handTables.get(id);
        const cards = (E.BID_CARDS || [1, 2, 3, 4, 5]).slice(), hands = [];
        for (let mask = 0; mask < 1 << (cards.length - 1); mask++) hands.push([cards[0], ...cards.slice(1).filter((_, i) => mask & (1 << i))]);
        const f = k => { let t = 0; for (let i = 0; i < k; i++) t += Math.pow(0.85, i); return t; };
        let V = new Map();
        for (const x of hands) for (const y of hands) V.set(handKey(x) + '|' + handKey(y), 0);
        for (let pass = 0; pass < 40; pass++) {
            const next = new Map();
            for (const x of hands) for (const y of hands) {
                const payoff = x.map(a => y.map(b => f(a) - f(b) + (a === b ? 0 : (a < b ? 1 : -1) * W.bidHandMT / 2)
                    + W.bidGamma * V.get(handKey(afterBid(x, a)) + '|' + handKey(afterBid(y, b)))));
                next.set(handKey(x) + '|' + handKey(y), matrixValue(payoff));
            }
            V = next;
        }
        // Only differences between hands matter to a bid; keep the table as it is (V(x|x) is about 0 by symmetry).
        handTables.set(id, V);
        return V;
    }
    function chooseBid(s, me, W, level, random) {
        const en = other(me), mine = army(s, me), theirs = army(s, en), cache = makeCache(s);
        const range = n => Array.from({ length: n }, (_, i) => i + 1);
        const myOpts = E.bidOptions ? E.bidOptions(s, me) : range(mine.length), theirOpts = E.bidOptions ? E.bidOptions(s, en) : range(theirs.length);
        if (W.bidFixed) {   // V5.5: the nearest card in hand to the fixed bid
            const want = W.bidFixed < 0 ? Math.max(1, Math.max(...myOpts) + 1 + W.bidFixed) : W.bidFixed;
            const value = myOpts.reduce((b, v) => (Math.abs(v - want) < Math.abs(b - want) ? v : b), myOpts[0]);
            return { actions: [{ type: 'bid', player: me, value }], note: `bid ${value} (fixed)` };
        }
        const gains = (from, to) => from.map(a => Math.max(0, ...to.map(d => pairThreat(s, a, d, W, true, cache)))).sort((x, y) => y - x);
        const mineG = gains(mine, withCamp(s, en, theirs)), theirG = gains(theirs, withCamp(s, me, mine));   // V5.3 Camps: a camp is a target too
        const take = (list, k) => { let t = 0; for (let i = 0; i < k; i++) t += (list[i] || 0) * Math.pow(0.85, i) + W.maneuver; return t; };
        const holder = s.master || other(s.firstPick);
        const mtWorth = W.bidSmart ? masterWorth(s, me, mine, theirs, mineG, theirG, take, W, cache) : 0;
        const payoff = [];
        // V5.5: a card played now is gone until the hand refills, so a high card costs a little of its later worth.
        const useHands = s.hands && W.bidHands;
        const cardCost = (opts, v) => (s.hands && !useHands && opts.length > 2 ? W.bidCardCost * (v - Math.min(...opts)) : 0);
        // bidHands: the hands left after this bid, valued over the later rounds (handValues, in command markers),
        // scaled by what a command is worth in this position.
        let later = () => 0;
        if (useHands) {
            const table = handValues(W), n = Math.max(1, Math.min(mine.length, theirs.length));
            const per = list => Math.max(W.maneuver, take(list, Math.min(n, 3)) / Math.min(n, 3));
            const cmd = W.bidHands * Math.max(W.bidLaterMin, (per(mineG) + per(theirG)) / 2);
            later = (a, b) => cmd * W.bidGamma * table.get(handKey(afterBid(s.hands[me], a)) + '|' + handKey(afterBid(s.hands[en], b)));
        }
        for (const a of myOpts) {
            const row = [];
            for (const b of theirOpts) {
                const mt = a === b ? holder : (a < b ? me : en);
                // The Master Tactician can strike first and keeps the last move to escape or exploit.
                const cost = cardCost(myOpts, a) - cardCost(theirOpts, b) - later(a, b);
                if (W.bidSmart) { row.push(take(mineG, a) - take(theirG, b) + (mt === me ? mtWorth : -mtWorth) / 2 - cost); continue; }
                const mineV = take(mineG, a) * (mt === me ? 1.15 : 0.9), theirV = take(theirG, b) * (mt === en ? 1.15 : 0.9);
                row.push(mineV - theirV - cost);
            }
            payoff.push(row);
        }
        let mix = solveMatrix(payoff);
        if (level.temperature > 0.2) mix = mix.map(p => p + 0.5 / mix.length);   // easy: less disciplined
        const cut = mix.map(p => (p < 0.05 ? 0 : p)), total = cut.reduce((x, y) => x + y, 0) || 1;
        let r = random() * total, value = myOpts[0];
        for (let i = 0; i < cut.length; i++) { r -= cut[i]; if (r <= 0) { value = myOpts[i]; break; } }
        return { actions: [{ type: 'bid', player: me, value }], note: `bid ${value} from mix ${mix.map(p => p.toFixed(2)).join(' ')}${W.bidSmart ? ` (MT worth ${mtWorth.toFixed(2)})` : ''}` };
    }
    /**
     * What holding Master Tactician this round is worth to me over the enemy holding it, on the same scale as the
     * payoff (strain-equivalents). Designer's intent: timing control should justify a lower bid, but only somewhat lower.
     *  - base: about bidMT command markers, valued at what a command near the top of either bid is worth;
     *  - strike: if both sides can attack this round, the MT gets the first blow (and can spoil the reply);
     *    if only one side can, the MT either strikes before the target slips away, or moves its target out first;
     *  - escape: an engaged unit losing its fight can Withdraw only under the MT, and the MT denies the enemy's;
     *  - close: pairs of enemies within two moves of a charge, since next round's first charge goes to the MT.
     */
    function masterWorth(s, me, mine, theirs, mineG, theirG, take, W, cache) {
        const n = Math.max(1, Math.min(mine.length, theirs.length));
        const top = list => Math.max(W.maneuver, (take(list, n) - take(list, Math.max(0, n - 2))) / Math.min(2, n));
        const cmd = (top(mineG) + top(theirG)) / 2;
        let worth = W.bidMT * cmd;
        const a = mineG[0] || 0, b = theirG[0] || 0;
        worth += W.bidStrike * (a > 0 && b > 0 ? Math.max(a, b) : 0.5 * Math.max(a, b));
        const losing = (side, foes) => {
            let t = 0;
            for (const u of side) {
                const touch = cache.contacts.get(u.id) || [];
                if (!touch.length) continue;
                const hurt = Math.max(0, ...foes.filter(f => touch.includes(f.id)).map(f => pairThreat(s, f, u, W, true, cache)));
                const hit = Math.max(0, ...foes.filter(f => touch.includes(f.id)).map(f => pairThreat(s, u, f, W, true, cache)));
                t += Math.max(0, hurt - hit);
            }
            return t;
        };
        if (!E.noPivotCharge(s)) worth += W.bidEscape * (losing(mine, theirs) + losing(theirs, mine));   // V5.3 No-Pivot Charge: no Withdraw
        let close = 0;
        for (const u of mine) for (const v of theirs) {
            const gap = dist(centre(u), centre(v)) / PX - 4;
            if ((u.melee > 0 && gap <= 2 * u.pace && gap > u.pace) || (v.melee > 0 && gap <= 2 * v.pace && gap > v.pace)) close += 1;
        }
        worth += W.bidClose * cmd * Math.min(close, 12);
        return Math.min(worth, W.bidCap * cmd);
    }

    // ---------- draft ----------
    function unitAppeal(u, s, W) {
        // V4 has no Reform, so a unit with no pivots faces the same way all battle.
        const stuck = W && s && !E.reformAction(s) && E.v4Rules(s) && !(u.mobility > 0) ? W.stuckDraft : 0;
        return -stuck + u.melee * (u.meleeAP ? 1.35 : 1) / 3 + (u.shoot || 0) * (u.shootAP ? 1.3 : 1) * Math.min(24, u.range || 0) / 24 + u.pace / 8 + u.mobility * 0.25
            + (7 - u.defence <= 2 ? 0.6 : 0) + (u.defenceStar ? 0.3 : 0) + (u.paceStar ? 0.2 : 0);
    }
    const ZONE = 6 * PX, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const isShooter = u => u.shoot > 0 && u.range >= 8, isFast = u => u.pace >= 10;
    /** Expected strain from a's better attack on b, straight from the dice maths. */
    function exchange(a, b) {
        const mean = (pool, tn) => E.strainDist(Math.max(1, pool), tn).reduce((n, p, k) => n + p * k, 0);
        return Math.max(a.melee > 0 ? mean(a.melee, targetNumber(a, b, false)) : 0, isShooter(a) ? mean(a.shoot, targetNumber(a, b, true)) : 0);
    }
    /**
     * Deployment (designer, 2026-12-01: Heavy Infantry was set straight across from a Bombard): a rough duel between
     * u and e starting `gap` inches apart, for u's side. Units that aren't shooters walk at each other at Pace; anything
     * with a Shoot stat fires each round its target is in range, before the walkers move (half a shot in the round the
     * charge goes in, as either side may act first). Then one round of blows: the charger first, then the other if it
     * still stands. Returns what e's side loses minus what u's side loses, in the AI's strain and rout values.
     */
    function duel(s, u, e, gap, W) {
        const explode = E.explodingSixes(s);
        const hit = (d, pool, tn, share = 1) => {
            const sd = E.strainDist(Math.max(1, pool), tn, explode), out = d.map(p => p * (1 - share));
            d.forEach((p, k) => { if (k >= ROUT) { out[ROUT] += p * share; return; } sd.forEach((q, j) => { out[Math.min(ROUT, k + j)] += p * q * share; }); });
            return out;
        };
        const fresh = () => { const d = Array(ROUT + 1).fill(0); d[0] = 1; return d; };
        let du = fresh(), de = fresh();
        const shoot = (share) => {
            const nu = u.shoot > 0 && gap <= (u.range || 0) ? hit(de, u.shoot, targetNumber(u, e, true), share) : de;
            const ne = e.shoot > 0 && gap <= (e.range || 0) ? hit(du, e.shoot, targetNumber(e, u, true), share) : du;
            de = nu; du = ne;
        };
        const walk = x => (isShooter(x) || !(x.melee > 0) ? 0 : x.pace), closing = walk(u) + walk(e);
        let contact = false;
        for (let round = 0; round < 5 && !contact; round++) {
            if (closing && gap <= Math.max(walk(u), walk(e))) { shoot(0.5); contact = true; break; }
            shoot(1);
            gap = Math.max(0, gap - closing);
        }
        if (contact) {
            // The faster walker charges; each strikes only if it hasn't routed.
            // Three rounds of blows, the charger first each round (a weak but safe attacker grinds its target down).
            const [a, b] = walk(u) >= walk(e) ? [u, e] : [e, u];
            let da = a === u ? du : de, db = a === u ? de : du;
            for (let r = 0; r < 3; r++) {
                db = hit(db, a.melee, targetNumber(a, b, false), 1 - da[ROUT]);
                da = hit(da, b.melee, targetNumber(b, a, false), 1 - db[ROUT]);
            }
            if (a === u) { du = da; de = db; } else { de = da; du = db; }
        }
        const loss = d => d.reduce((n, p, k) => n + p * (k >= ROUT ? W.strain + W.routed : strainScore(k, W)), 0);
        return loss(de) - loss(du);
    }
    /**
     * How much a terrain tile centred at `c` favours `me`. Positive = good for me.
     * Hills are worth having on my side; impassable and slowing ground belongs in the enemy's way, not mine;
     * cover matters to whoever is being out-shot; a blocked wing suits the side with fewer fast units.
     */
    function terrainWorth(s, me, type, c) {
        let T = E.TERRAIN[type]; if (!T) return 0;
        // V3: a hill gives no dice, only its view over units, and it slows units entering it.
        const v3 = E.v3Rules(s); if (E.hillsSlow(s) && T.elevated) T = { ...T, slowing: true };
        const en = other(me), depth = s.height - 2 * ZONE;
        const yRel = clamp((me === 'p1' ? s.height - ZONE - c.y : c.y - ZONE) / depth, 0, 1), near = 1 - 2 * yRel;   // +1 by my zone, -1 by theirs
        const xRel = Math.abs(c.x - s.width / 2) / (s.width / 2);
        const sum = (p, f) => army(s, p).reduce((n, u) => n + f(u), 0);
        const shootEdge = clamp((sum(en, u => (isShooter(u) ? u.shoot : 0)) - sum(me, u => (isShooter(u) ? u.shoot : 0))) / 6, -1, 1);
        const fastEdge = clamp((sum(en, u => (isFast(u) ? 1 : 0)) - sum(me, u => (isFast(u) ? 1 : 0))) / 2, -1, 1);
        let v = 0;
        if (T.elevated) v += (v3 ? 0.2 : 0.6) * near + (sum(me, u => (isShooter(u) ? 1 : 0)) ? 0.15 * Math.max(0, near) : 0);
        if (T.impassable) v += -0.3 * near * (1 - 0.5 * xRel) + 0.25 * fastEdge * xRel;
        if (T.concealing) v += 0.35 * shootEdge * (1 - 0.5 * Math.abs(near));
        if (T.slowing) v += -0.2 * near;
        return v;
    }
    function bestTerrainSpot(s, me) {
        const type = s.terrainDeck[0], enemies = army(s, other(me));
        let best = null;
        // The engine also tries a finer grid when the coarse one has no legal spot (crowded terrain): so must the AI.
        const spots = E.terrainSpots(s);
        for (const spot of spots.length ? spots : E.terrainSpots(s, Infinity, 1.5)) {
            let v = terrainWorth(s, me, type, spot);
            // Obstacles are worth a little more squarely in front of units the enemy has already deployed.
            if (E.TERRAIN[type].impassable || E.TERRAIN[type].slowing || (E.hillsSlow(s) && E.TERRAIN[type].elevated)) for (const e of enemies) if (Math.abs(centre(e).x - spot.x) < e.w) v += 0.08;
            if (!best || v > best.v) best = { spot, v };
        }
        return best;
    }
    /** Distance from a point to the nearest part of a unit's rectangle (0 inside it). */
    function rectDist(p, u) {
        const o = centre(u), a = (u.angle || 0) * Math.PI / 180, dx = p.x - o.x, dy = p.y - o.y;
        const lx = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - u.w / 2, ly = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - u.h / 2;
        return Math.hypot(Math.max(0, lx), Math.max(0, ly));
    }
    /**
     * deployGeo (designer, 2026-12-01: use terrain to block enemies, hide from their missiles, keep own lanes open):
     * facts about the board between a spot and each enemy already deployed, from straight lines between centres
     * (three of them, spread across the unit's width, so a small tile only partly blocks):
     *  - my shots: a shooter gains the strain it can expect per shot at each enemy it can see within Range + 2 moves of each;
     *  - their shots: any unit loses what each enemy shooter that can see it within its Range + 2 moves of each expects per shot;
     *  - charges: impassable ground on the straight path between two units that would close (either isn't a shooter,
     *    within 3 moves of each) takes their fight off the table: worth minus my net melee edge in it, halved.
     * Sight is blocked by concealing tiles, and by hills neither end stands on. Other units are ignored (they move).
     */
    function deployGeo(s, u, c, enemies) {
        const explode = E.explodingSixes(s), mean = (pool, tn) => E.strainDist(Math.max(1, pool), tn, explode).reduce((n, p, k) => n + p * k, 0);
        const lines = (a, b, half) => {
            const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, ox = -dy / l * half, oy = dx / l * half;
            return [0, -1, 1].map(k => [{ x: a.x + k * ox, y: a.y + k * oy }, { x: b.x + k * ox, y: b.y + k * oy }]);
        };
        const inDisc = (p, t) => dist(p, centre(t)) <= t.w / 2;
        // Share of the three lines blocked by tiles matching `blocks`.
        const blocked = (a, b, half, blocks) => lines(a, b, half).filter(([p, q]) => s.terrain.some(t => blocks(t, a, b) && segmentHitsCircle(p, q, centre(t), t.w / 2))).length / 3;
        const sight = (t, a, b) => E.TERRAIN[t.type].concealing || (E.TERRAIN[t.type].elevated && !inDisc(a, t) && !inDisc(b, t));
        const wall = t => E.TERRAIN[t.type].impassable;
        const half = Math.min(u.w, u.h) / 3;
        let v = 0;
        for (const e of enemies) {
            const ce = centre(e), d = dist(c, ce) / PX;
            let seen = null;
            const visible = () => (seen === null ? (seen = 1 - blocked(c, ce, half, sight)) : seen);
            if (isShooter(u) && d <= u.range + 2 * (u.pace + e.pace)) v += visible() * mean(u.shoot, targetNumber(u, e, true));
            if (isShooter(e) && d <= e.range + 2 * (e.pace + u.pace)) v -= visible() * mean(e.shoot, targetNumber(e, u, true));
            if ((!isShooter(u) || !isShooter(e)) && d <= 3 * (u.pace + e.pace)) {
                const net = (u.melee > 0 ? mean(u.melee, targetNumber(u, e, false)) : 0) - (e.melee > 0 ? mean(e.melee, targetNumber(e, u, false)) : 0);
                v -= 0.5 * net * blocked(c, ce, half, wall);
            }
        }
        return v;
    }
    // A duel depends only on the two units' stats, the whole-inch gap, the rules and the weights.
    const duelCache = new WeakMap();
    // The stats a duel depends on, packed into one integer (each field kept within its bound; anything larger is clamped,
    // which only merges stat lines no unit has).
    const clampInt = (v, n) => Math.max(0, Math.min(n - 1, Math.round(v || 0)));
    const statKey = x => ((((((clampInt(x.pace, 32) * 32 + clampInt(x.melee, 32)) * 2 + (x.meleeAP ? 1 : 0)) * 32 + clampInt(x.shoot, 32)) * 2 + (x.shootAP ? 1 : 0)) * 64 + clampInt(x.range, 64)) * 8 + clampInt(x.defence, 8)) * 2 + (x.defenceStar ? 1 : 0);
    function duelMemo(s, u, e, gap, W) {
        let m = duelCache.get(W);
        if (!m) duelCache.set(W, m = new Map());
        // A number, not a string: this is called for every unit pair in every evaluation (it was 13% of a hard decision).
        const ku = statKey(u);
        let mu = m.get(ku);
        if (!mu) m.set(ku, mu = new Map());
        const key = (statKey(e) * 64 + clampInt(gap, 64)) * 2 + (E.explodingSixes(s) ? 1 : 0);
        let v = mu.get(key);
        if (v === undefined) { v = duel(s, u, e, gap, W); mu.set(key, v); }
        return v;
    }
    function deployScore(s, me, u, a, random, W) {
        const en = other(me), probe = { ...u, x: a.x, y: a.y, angle: a.angle }, c = centre(probe);
        const xRel = Math.abs(c.x - s.width / 2) / (s.width / 2), shooter = isShooter(u);
        let v = isFast(u) ? 0.5 * xRel : 0.25 * (1 - xRel);
        // The lane ahead: what stands between this spot and the enemy.
        for (const t of s.terrain) {
            const ct = centre(t), T = E.hillsSlow(s) && E.TERRAIN[t.type].elevated ? { ...E.TERRAIN[t.type], slowing: true } : E.TERRAIN[t.type];
            if (Math.abs(ct.x - c.x) > t.w / 2 + u.w / 2) continue;
            const ahead = clamp(Math.abs(ct.y - c.y) / PX / 24, 0, 1), close = 1 - ahead;
            if (T.elevated) v += (ahead < 0.45 ? (E.v3Rules(s) ? 0.1 : 0.4) : 0) * close + (shooter && ahead < 0.45 ? 0.3 : 0);
            if (T.impassable && !shooter) v -= 0.5 * close;
            if (T.slowing && !E.ignoresSlowing(s, u) && !shooter) v -= 0.25 * close;
            if (T.concealing && shooter) v -= 0.5 * close;
        }
        // Match-ups against enemy units already on the table, weighted by how nearly opposite they are.
        // deployReserve (designer, 2026-12-01): the slot opposite an enemy may suit a card still in the pool better (Light
        // Cavalry against a Bombard, say). Half the time that card will be mine, so a unit that would do worse there than
        // the best such card pays half the difference: it should go where it is the best answer instead.
        const pool = W.deployDuel && W.deployReserve ? s.units.filter(o => !o.owner && !o.camp && o.id !== u.id) : [];
        for (const e of army(s, en)) {
            const opposite = Math.max(0, 1 - Math.abs(centre(e).x - c.x) / (12 * PX));
            if (opposite <= 0) continue;
            if (W.deployDuel) {
                const gap = Math.round(Math.max(0, dist(c, centre(e)) - (u.h + e.h) / 2) / PX), mine = duelMemo(s, u, e, gap, W);
                let spare = 0;
                for (const o of pool) spare = Math.max(spare, duelMemo(s, o, e, gap, W) - mine);
                v += W.deployDuel * opposite * (mine - W.deployReserve * 0.5 * spare);
            } else v += 0.25 * opposite * (exchange(u, e) - exchange(e, u));
        }
        if (W.deployGeo) v += W.deployGeo * deployGeo(s, u, c, army(s, en));
        // Stay in touch with the rest of the army.
        const friends = army(s, me);
        if (friends.length) v -= 0.03 * Math.max(0, Math.min(...friends.map(f => dist(c, centre(f)))) / PX - 8);
        // ...but leave room to turn: a unit wedged against a friend or the side edge can't pivot until it moves away.
        if (W.deployRoom) for (const f of [null, ...friends]) {
            const short = f ? Math.max(G.reach(probe) - rectDist(c, f), G.reach(f) - rectDist(centre(f), probe)) + 0.5
                : G.reach(probe) + 0.5 - Math.min(c.x, s.width - c.x);   // the side edges
            if (short > 0) v -= W.deployRoom * (0.3 + Math.min(short / PX, 1.5));
        }
        // Cards still in the pool will each get a terrain tile placed against them: a mover straight behind one may be blocked.
        if (W.deployLane && !shooter) for (const o of s.units) {
            if (o.owner || o.id === s.draft.picked) continue;
            const co = centre(o), reachX = s.tileSize / 2 + o.w / 2, shared = Math.max(0, Math.min(c.x + u.w / 2, co.x + reachX) - Math.max(c.x - u.w / 2, co.x - reachX));
            v -= W.deployLane * 0.5 * shared / u.w;
        }
        return v + random() * 0.05;
    }
    function chooseDraft(s, me, random, W) {
        const d = s.draft;
        if (!W.draftSmart) return chooseDraftSimple(s, me, random);
        if (d.step === 'pick') {
            const scored = s.units.filter(u => !u.owner).map(u => {
                // Drafting a unit also decides roughly where the top terrain tile goes: on that unit.
                const picked = tryApply(s, { type: 'pick', player: me, unitId: u.id });
                const placed = picked && picked.draft.step === 'terrain' ? bestTerrainSpot(picked, me) : null;
                const terrain = placed ? placed.v : 0;
                return { u, terrain, v: unitAppeal(u, s, W) + W.draftTerrain * terrain + (W.draftMix ? W.draftMix * mixNeed(s, me, u) : 0) + (W.draftCounter ? W.draftCounter * counterNeed(s, me, u, W) : 0) + (W.draftStrength ? W.draftStrength * allRound(s, u, W) : 0) + random() * 0.3 };
            }).sort((a, b) => b.v - a.v);
            return { actions: [{ type: 'pick', player: me, unitId: scored[0].u.id }], note: `pick ${scored[0].u.name} (terrain ${scored[0].terrain.toFixed(2)})` };
        }
        if (d.step === 'terrain') {
            const best = bestTerrainSpot(s, me);
            return { actions: [{ type: 'placeTerrain', player: me, x: best.spot.x, y: best.spot.y }], note: `place ${s.terrainDeck[0]} (${best.v.toFixed(2)})` };
        }
        const u = s.units.find(x => x.id === d.picked), options = E.legalActions(s).filter(a => a.type === 'deploy');
        // Experiments only: deploy anywhere legal (drafting and terrain stay smart), to measure what deployment is worth.
        if (W.deployRandom) return { actions: [options[Math.floor(random() * options.length)]], note: `deploy ${u.name} (random)` };
        let best = null;
        for (const a of options) { const v = deployScore(s, me, u, a, random, W); if (!best || v > best.v) best = { a, v }; }
        return { actions: [best.a], note: `deploy ${u.name} (${best.v.toFixed(2)})` };
    }
    /**
     * Draft balance (designer's direction, 2026-11-27): an army wants some of each role. Roles come from the stats,
     * relative to every unit in this game, so they follow the sheet: ranged (shoots at 8" or more), fast (Pace in the
     * top third), strong (Melee in the top third, or armour-piercing melee), tough (Defence in the top third). A unit
     * scores 1 for each of its roles the army has fewer of than its share (a quarter of its final size, rounded up),
     * and a little less than nothing for a role it already has twice its share of.
     */
    function unitRoles(s, u) {
        const all = s.units, top = (f, v) => { const vals = all.map(f).sort((a, b) => b - a); return v >= vals[Math.floor(vals.length / 3)]; };
        const roles = [];
        if (isShooter(u)) roles.push('ranged');
        if (top(x => x.pace, u.pace)) roles.push('fast');
        if (top(x => x.melee, u.melee) || (u.meleeAP && u.melee >= 2)) roles.push('strong');
        if (top(x => x.defence, u.defence)) roles.push('tough');
        return roles;
    }
    /**
     * draftCounter (designer, 2026-12-02: draft to counter what the enemy has): u's average duel (24" apart, both ways:
     * duel is u's side's gain) against the enemy's cards drafted so far. 0 before the enemy has any.
     */
    function counterNeed(s, me, u, W) {
        const foes = army(s, other(me));
        if (!foes.length) return 0;
        let t = 0;
        for (const e of foes) t += duelMemo(s, u, e, 24, W);
        return t / foes.length;
    }
    function allRound(s, u, W) {
        const all = s.units.filter(e => !e.camp && e.id !== u.id);
        let t = 0;
        for (const e of all) t += duelMemo(s, u, e, 24, W);
        return all.length ? t / all.length : 0;
    }
    function mixNeed(s, me, u) {
        const share = Math.ceil(s.units.length / 2 / 4), have = { ranged: 0, fast: 0, strong: 0, tough: 0 };
        for (const v of s.units) if (v.owner === me) for (const r of unitRoles(s, v)) have[r] += 1;
        let need = 0;
        for (const r of unitRoles(s, u)) need += have[r] < share ? 1 : have[r] >= 2 * share ? -0.3 : 0;
        return need;
    }
    /** The first draft logic: stats only, random terrain, fast units on the wings. Kept for comparison (draftSmart: 0). */
    function chooseDraftSimple(s, me, random) {
        const d = s.draft;
        if (d.step === 'pick') {
            const pool = s.units.filter(u => !u.owner).map(u => ({ u, v: unitAppeal(u) + random() * 0.4 })).sort((a, b) => b.v - a.v);
            return { actions: [{ type: 'pick', player: me, unitId: pool[0].u.id }], note: `pick ${pool[0].u.name}` };
        }
        if (d.step === 'terrain') {
            let spots = E.terrainSpots(s);
            if (!spots.length) spots = E.terrainSpots(s, Infinity, 1.5);
            const spot = spots[Math.floor(random() * Math.min(spots.length, 12))];
            return { actions: [{ type: 'placeTerrain', player: me, x: spot.x, y: spot.y }], note: 'place terrain' };
        }
        const u = s.units.find(x => x.id === d.picked), options = E.legalActions(s).filter(a => a.type === 'deploy');
        // Fast units on the wings, shooters and slow infantry towards the centre.
        const wing = u.pace >= 10 ? (army(s, me).filter(x => x.pace >= 10).length % 2 ? 0.14 : 0.86) : 0.5 + (random() - 0.5) * 0.45;
        const want = s.width * wing - u.w / 2;
        const best = options.reduce((m, a) => (Math.abs(a.x - want) < Math.abs(m.x - want) ? a : m), options[0]);
        return { actions: [best], note: 'deploy' };
    }

    // ---------- entry points ----------
    function choose(state, player, options = {}) {
        // The engine rejects illegal actions by throwing, and the search tries many: skip building their stack traces.
        const limit = Error.stackTraceLimit;
        Error.stackTraceLimit = 0;
        try { return chooseFor(state, player, options); } finally { Error.stackTraceLimit = limit; }
    }
    /** The observed state, weights and level for a decision, with the module's per-decision settings made. */
    function setup(state, player, options) {
        const s = state.hypothetical ? state : E.observe(state, player);
        const base = LEVELS[options.level] || LEVELS.normal;
        // A level may carry its own weights (normal: approach), applied before any the caller passes.
        const W = { ...DEFAULTS, ...(base.weights || {}), ...(options.weights || {}) }, random = options.random || Math.random;
        // Experiments: a `temperature` weight overrides the level's randomness (e.g. "normal:temperature=0").
        const level = { ...base, ...(W.temperature !== undefined ? { temperature: W.temperature } : {}), ...(W.levelPlayout !== undefined ? { playout: Boolean(W.levelPlayout) } : {}) };
        planW = W;
        urgency = { p1: urgencyOf(s, 'p1', W), p2: urgencyOf(s, 'p2', W) };
        return { s, W, level, random };
    }
    function chooseFor(state, player, options) {
        const { s, W, level, random } = setup(state, player, options);
        if (s.phase === 'draft') return s.draft.picker === player ? chooseDraft(s, player, random, W) : { actions: [], note: 'not my pick' };
        if (s.phase === 'bidding') return s.bids[player] === null ? chooseBid(s, player, W, level, random) : { actions: [], note: 'already bid' };
        if (s.phase === 'command') return E.activePlayer(s) === player ? (W.planner ? planTurn : chooseCommand)(s, player, W, level, random) : { actions: [], note: 'not my turn' };
        return { actions: [], note: 'game over' };
    }
    // ---------- parallel play-outs (browser: ai-worker.js) ----------
    /**
     * choose(), with the hard level's play-outs handed to `runTasks(tasks, deadline)`, which resolves to their values
     * (an array; undefined where a task wasn't run). Each task is plain data (a plan's actions and pending attack, or
     * passing), so it can go to another worker, which values it with runTask. The values are the ones choose() would
     * work out, so the choice is the same; with several workers more options fit in the time.
     * tasks[0] is the leading option and tasks[1] passing (when there is one): always run them. Others best-first.
     */
    async function chooseParallel(state, player, options, runTasks) {
        const limit = Error.stackTraceLimit;
        Error.stackTraceLimit = 0;
        try {
            let { s, W, level, random } = setup(state, player, options);
            if (s.phase !== 'command' || E.activePlayer(s) !== player || W.planner) return chooseFor(state, player, options);
            let ctx = leadScore(s, player, W, level);
            if (ctx.result) return ctx.result;
            // The lookahead options are independent too: value them on the workers (any a worker failed, here).
            let gains = [];
            if (ctx.looks.length) {
                const looks = ctx.looks.map(c => ({ kind: 'look', name: c.plan.name, unitId: c.plan.unitId, actions: c.plan.actions, pending: c.plan.pending }));
                Error.stackTraceLimit = limit;
                gains = await runTasks(looks, Infinity);
                Error.stackTraceLimit = 0;
                ({ s, W, level, random } = setup(state, player, options));
                ctx.W = W; ctx.level = level;
                gains = ctx.looks.map((c, i) => (gains[i] === undefined ? lookGain(c, player, W) : gains[i]));
            }
            ctx = leadRest(ctx, gains);
            if (ctx.usePlayout) {
                const think = W.thinkMs ?? level.thinkMs ?? 0, tasks = ctx.lead.map(c => ({ kind: 'plan', name: c.plan.name, unitId: c.plan.unitId, actions: c.plan.actions, pending: c.plan.pending }));
                if (ctx.passed) tasks.splice(1, 0, { kind: 'pass' });
                Error.stackTraceLimit = limit;
                const values = await runTasks(tasks, think > 0 ? ctx.t0 + think : Infinity);
                Error.stackTraceLimit = 0;
                ({ s, W, level, random } = setup(state, player, options));   // other decisions may have run meanwhile
                let j = 0;
                tasks.forEach((task, i) => { if (task.kind === 'pass') ctx.passRound = values[i]; else ctx.values[j++] = values[i]; });
                if (ctx.values[0] === undefined || (ctx.passed && ctx.passRound === undefined)) return chooseFor(state, player, options);   // a worker failed: think alone
            }
            try { return activationPick(ctx, random); } finally { playMemo = null; }
        } finally { Error.stackTraceLimit = limit; }
    }
    let taskMemo = null, taskKey = null;
    /** One play-out task of chooseParallel, on any worker. `key` names the decision (play-outs of one decision share a memo). */
    function runTask(state, player, options, task, key) {
        const limit = Error.stackTraceLimit;
        Error.stackTraceLimit = 0;
        try {
            const { s, W } = setup(state, player, options);
            if (key !== taskKey) { taskKey = key; taskMemo = new Map(); }
            playMemo = taskMemo;
            if (task.kind === 'pass') return roundValue(tryApply(s, { type: 'pass' }), player, W);
            let st = s;
            for (const a of task.actions) st = E.apply(st, a);
            if (task.kind === 'look') return lookGain({ typical: scorePlan({ name: task.name, unitId: task.unitId, actions: task.actions, state: st, pending: task.pending }, player, W).typical }, player, W);
            return roundValue({ plan: { name: task.name, unitId: task.unitId, actions: task.actions, state: st, pending: task.pending } }, player, W);
        } finally { playMemo = null; Error.stackTraceLimit = limit; }
    }

    /** Carry out a chosen list of actions on the real state. Stops quietly if the plan no longer applies. */
    function carryOut(state, actions) {
        let s = state;
        for (const a of actions) {
            if (s.phase === 'finished') break;
            if (a.type === 'endActivation' && !s.activation) continue;
            try { s = E.apply(s, a); } catch (e) { break; }
        }
        return s;
    }
    const play = (state, player, options) => carryOut(state, choose(state, player, options).actions);

    return { chooseParallel, runTask, _assess: (s, me, w) => assess(s, me, { ...DEFAULTS, ...(w || {}) }), _pathDist: pathDist, _handValues: w => handValues({ ...DEFAULTS, ...(w || {}) }), choose, play, carryOut, terrainWorth, replyThreat: (s, me, w) => replyThreat(s, me, { ...DEFAULTS, ...(w || {}) }), evaluate: (s, me, w) => evaluate(s, me, { ...DEFAULTS, ...(w || {}) }), plansFor, _playOut: (s, w, seed = 1) => playOut(s, { ...DEFAULTS, ...(w || {}) }, seed === null ? null : seeded(seed)), _outcomes: (plan) => outcomesOf(plan, 1e-4), _roundValue: (o, me, w) => roundValue(o, me, { ...DEFAULTS, ...(w || {}) }), DEFAULTS, LEVELS, _duel: (s, u, e, gap, w) => duel(s, u, e, gap, { ...DEFAULTS, ...(w || {}) }), _deployGeo: deployGeo };
})();
if (typeof module !== 'undefined') module.exports = SeizeAI;
