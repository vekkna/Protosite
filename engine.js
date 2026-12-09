/*
 * Seize the Day — headless rules engine.
 *
 * Pure functions over a plain JSON game state: no DOM, no globals, no hidden
 * randomness (dice come from a seeded generator stored in the state). The same
 * module runs in the browser, in Node tests, and inside an AI search.
 *
 *   state  = SeizeEngine.createGame({...})
 *   state2 = SeizeEngine.apply(state, action)   // throws Error if illegal
 *   SeizeEngine.legalActions(state)             // sampled list, for AI / fuzzing
 *   SeizeEngine.unitOptions(state, unitId)      // everything a UI needs to draw
 *
 * Distances are board pixels (20 per inch) internally; actions and unit stats
 * use inches and degrees. A unit faces "up" (−y) at angle 0.
 */
const SeizeEngine = (() => {
    const PX = 20;                 // pixels per inch
    const TOUCH = 0.02;            // px: pieces this close are touching
    const STANDOFF = 1;            // px: gap kept when a non-charging move stops short of an enemy
    const PIVOT_CLEARANCE = 0.5;   // px: clearance needed while turning
    const CORNER_ONLY = 0.5;       // px: a charger's front sharing less of the target edge than this only touches its corner
    const DEPLOY_IN = 6, SLOW_IN = 4, ROUT_STRAIN = 7;
    // V5.3 Camps: a camp is a card like a unit's (landscape, 88 x 63 mm) with Defence 4* (Loose Formation).
    const CAMP_W = 88 / 25.4 * PX, CAMP_H = 63 / 25.4 * PX, CAMP_DEFENCE = 4;
    const FLANK_DICE = 1;   // outflanking: +1 to strike/shoot an outflanked target, -1 when the attacker is outflanked
    const SPENT_STRAIN = 5;        // V3: a unit with this much strain can't attack (no Shoot, Strike or charge)
    const TERRAIN = {
        hills:    { elevated: true },
        forest:   { concealing: true, slowing: true },
        mountain: { concealing: true, impassable: true },
        swamp:    { impassable: true },
        field:    { slowing: true }
    };
    // The 16 double-sided terrain tiles (2026-12-09, all rules versions). 'x' = open ground. 5 tiles have a feature on
    // both sides, 2 on one side and 9 on neither, so a game always turns up 5 to 7 features (25/50/25%).
    // Faces: hills and forest 3 each; field, swamp and mountain 2 each.
    const TERRAIN_TILES = [
        ['hills', 'forest'], ['hills', 'mountain'], ['forest', 'swamp'], ['field', 'mountain'], ['field', 'swamp'],
        ['hills', 'x'], ['forest', 'x'],
        ...Array(9).fill(['x', 'x'])
    ];
    /**
     * Shuffle the tiles, each with a random side up; the face-up types as a deck of n (default all). With fewer than
     * 16 units, that many fewer open/open tiles are used, so every tile with a feature is still drawn.
     */
    function shuffledTerrainDeck(random = Math.random, n = TERRAIN_TILES.length) {
        let spare = TERRAIN_TILES.length - n;
        const deck = TERRAIN_TILES.filter(t => !(spare > 0 && t[0] === 'x' && t[1] === 'x' && spare--)).map(t => t[random() < 0.5 ? 0 : 1]);
        for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        return deck.slice(0, n);
    }
    const other = p => (p === 'p1' ? 'p2' : 'p1');
    const label = p => (p === 'p1' ? 'Player 1' : 'Player 2');
    /** Copy of a state that `apply` may mutate. Terrain pieces are never changed in place, so they are shared. */
    const clone = s => ({ ...s, events: [], units: s.units.map(u => ({ ...u })), terrain: s.terrain.slice(), terrainDeck: s.terrainDeck.slice(),
        draft: s.draft && { ...s.draft }, bids: { ...s.bids }, ...(s.hands ? { hands: { p1: s.hands.p1.slice(), p2: s.hands.p2.slice() } } : {}), commands: { ...s.commands }, activation: s.activation && { ...s.activation },
        starting: { ...s.starting }, routed: { ...s.routed }, log: s.log.slice() });
    const fail = msg => { throw new Error(msg); };
    const round2 = n => Math.round(n * 100) / 100;

    // ---------- geometry ----------
    const dot = (a, b) => a.x * b.x + a.y * b.y;
    const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
    const forwardOf = u => { const a = u.angle * Math.PI / 180; return { x: Math.sin(a), y: -Math.cos(a) }; };
    const centre = u => ({ x: u.x + u.w / 2, y: u.y + u.h / 2 });

    /** Unit corners: front-left, front-right, rear-right, rear-left. */
    const rectCache = new WeakMap(), discCache = new WeakMap();
    function rect(u, angle = u.angle) {
        const hit = rectCache.get(u);
        if (hit && hit.x === u.x && hit.y === u.y && hit.a === angle && hit.w === u.w) return hit.poly;
        const a = angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), hw = u.w / 2, hh = u.h / 2;
        const ox = u.x + hw, oy = u.y + hh, wc = hw * c, ws = hw * s, hc = hh * c, hs = hh * s;   // o = centre(u), unrolled: hot path
        const poly = [{ x: ox - wc + hs, y: oy - ws - hc }, { x: ox + wc + hs, y: oy + ws - hc }, { x: ox + wc - hs, y: oy + ws + hc }, { x: ox - wc - hs, y: oy - ws + hc }];
        poly.ax = [{ x: c, y: s }, { x: -s, y: c }];   // a rectangle has two distinct edge normals
        rectCache.set(u, { x: u.x, y: u.y, a: angle, w: u.w, poly });
        return poly;
    }
    function disc(t) {
        const hit = discCache.get(t);
        if (hit && hit.x === t.x && hit.y === t.y) return hit.poly;
        const o = centre(t), r = t.w / 2, n = 48;
        const poly = Array.from({ length: n }, (_, i) => ({ x: o.x + Math.cos(i * 2 * Math.PI / n) * r, y: o.y + Math.sin(i * 2 * Math.PI / n) * r }));
        poly.ax = Array.from({ length: n / 2 }, (_, i) => { const m = (i + 0.5) * 2 * Math.PI / n; return { x: Math.cos(m), y: Math.sin(m) }; });
        discCache.set(t, { x: t.x, y: t.y, poly });
        return poly;
    }
    /** Radius of the circle around a piece's centre that contains it. */
    // Math.sqrt rather than Math.hypot: several times faster, and these are only compared against margins (hot path).
    const reach = p => (p.type ? p.w / 2 : Math.sqrt(p.w * p.w + p.h * p.h) / 2);
    const centreGap = (a, b) => { const dx = a.x + a.w / 2 - b.x - b.w / 2, dy = a.y + a.h / 2 - b.y - b.h / 2; return Math.sqrt(dx * dx + dy * dy) - reach(a) - reach(b); };
    const shape = p => (p.type ? disc(p) : rect(p));

    function axes(poly) {
        if (poly.ax) return poly.ax;
        const out = [];
        for (let i = 0; i < poly.length; i++) {
            const d = sub(poly[(i + 1) % poly.length], poly[i]), len = Math.hypot(d.x, d.y);
            if (len > 1e-9) out.push({ x: -d.y / len, y: d.x / len });
        }
        poly.ax = out;
        return out;
    }
    function span(poly, axis) {
        let min = Infinity, max = -Infinity;
        for (const p of poly) { const v = dot(p, axis); if (v < min) min = v; if (v > max) max = v; }
        return [min, max];
    }
    /** Gap between the two shapes along one axis (negative = they overlap on it). Inlined span, no allocation: hot path. */
    function axisGap(a, b, axis) {
        const ax = axis.x, ay = axis.y;
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (let i = 0; i < a.length; i++) { const v = a[i].x * ax + a[i].y * ay; if (v < a0) a0 = v; if (v > a1) a1 = v; }
        for (let i = 0; i < b.length; i++) { const v = b[i].x * ax + b[i].y * ay; if (v < b0) b0 = v; if (v > b1) b1 = v; }
        return Math.max(b0 - a1, a0 - b1);
    }
    /** Largest separating gap over all edge normals. Negative = penetration depth. */
    function satGap(a, b) {
        let best = -Infinity;
        const A = axes(a), B = axes(b);
        for (let i = 0; i < A.length; i++) { const g = axisGap(a, b, A[i]); if (g > best) best = g; }
        for (let i = 0; i < B.length; i++) { const g = axisGap(a, b, B[i]); if (g > best) best = g; }
        return best;
    }
    /** satGap(a, b) < limit, stopping at the first axis that rules it out (fewest axes first). Same answer as satGap. */
    function gapBelow(a, b, limit) {
        const A = axes(a), B = axes(b);
        for (const list of A.length <= B.length ? [A, B] : [B, A]) for (const axis of list) if (axisGap(a, b, axis) >= limit) return false;
        return true;
    }
    /** Distance from a point to a triangle (0 inside). */
    function pointTriangleGap(p, [a, b, c]) {
        const side = (q, r) => (r.x - q.x) * (p.y - q.y) - (r.y - q.y) * (p.x - q.x), d1 = side(a, b), d2 = side(b, c), d3 = side(c, a);
        if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) return 0;
        return Math.min(pointSeg(p, a, b), pointSeg(p, b, c), pointSeg(p, c, a));
    }
    function pointSeg(p, a, b) {
        // The same arithmetic as with sub/dot, without allocating (hot path).
        const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
        return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    }
    function polyDist(a, b) {
        if (satGap(a, b) <= 0) return 0;
        return edgeDist(a, b);
    }
    /** Shortest vertex-to-edge distance between two disjoint convex polygons (their distance). */
    function edgeDist(a, b) {
        let best = Infinity;
        for (const [p, q] of [[a, b], [b, a]]) for (const v of p) for (let i = 0; i < q.length; i++)
            best = Math.min(best, pointSeg(v, q[i], q[(i + 1) % q.length]));
        return best;
    }
    /** Axis-aligned bounds of a polygon, kept on the (cached) polygon. */
    function bounds(poly) {
        if (poly.bb) return poly.bb;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of poly) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
        return (poly.bb = { x0, y0, x1, y1 });
    }
    // Convex shapes with disjoint bounds are disjoint, so SAT would find a separating axis: skip it (same answer, much cheaper).
    const overlapping = (a, b) => {
        const p = bounds(a), q = bounds(b);
        if (p.x0 >= q.x1 || q.x0 >= p.x1 || p.y0 >= q.y1 || q.y0 >= p.y1) return false;
        return gapBelow(a, b, -TOUCH);
    };
    // The distance between disjoint convex shapes is at least their gap along any axis, so a separating gap well over
    // TOUCH settles it without the vertex-to-edge distances (2026-12-07, speed; the same answers as polyDist <= TOUCH).
    const touchingPolys = (a, b) => { const g = satGap(a, b); return g <= 0 || (g <= TOUCH + 1e-6 && edgeDist(a, b) <= TOUCH); };

    /**
     * Swept SAT. `a` moves by vector v (px). Returns the entry and exit distances
     * if the sweep reaches `b`. A zero margin uses contact as the boundary.
     */
    function sweepInterval(a, b, v, margin = 0) {
        const len = Math.hypot(v.x, v.y);
        if (len < 1e-9) return null;
        let enter = -Infinity, exit = Infinity;
        for (const list of [axes(a), axes(b)]) for (const axis of list) {
            const [a0, a1] = span(a, axis), [b0, b1] = span(b, axis);
            const gapAB = b0 - a1, gapBA = a0 - b1, s = dot(v, axis) / len;   // px of closure per px travelled
            if (Math.abs(s) < 1e-9) { if (gapAB >= margin - TOUCH / 2 || gapBA >= margin - TOUCH / 2) return null; continue; }   // sliding alongside is not a collision
            const t1 = (gapAB - margin) / s, t2 = (margin - gapBA) / s;
            enter = Math.max(enter, Math.min(t1, t2)); exit = Math.min(exit, Math.max(t1, t2));
        }
        if (enter >= exit || exit <= 1e-7 || enter > len) return null;
        return { enter: Math.max(0, enter), exit };
    }
    const sweep = (a, b, v, margin) => sweepInterval(a, b, v, margin)?.enter ?? null;

    // ---------- state helpers ----------
    const live = s => s.units.filter(u => u.owner);
    const unitById = (s, id) => s.units.find(u => u.id === id);
    const army = (s, p) => s.units.filter(u => u.owner === p && !u.camp);   // V5.3 Camps: a camp is a card on the table but not a unit of the army
    const trait = (t, name) => Boolean(TERRAIN[t.type] && TERRAIN[t.type][name]);
    // V3: a hill slows a unit entering it, but not one that started its Move on it.
    // The hills a unit stood on when its Move began (its current hills if the Move hasn't begun).
    // (From 2026-12-03 to 12-06, V5.3+ also let a unit that started in slowing terrain move freely; the designer reverted
    // that: slowing terrain slows a unit in it whether it starts there or enters, and only hills spare a unit starting on one.)
    // V5.3 Multi-Edge (designer, 2026-12-09): every slowing feature works like a hill: it slows a unit entering it, not
    // one that started its activation in it (so units can charge out of forests and fields). hillsOf then also lists
    // the slowing features the unit stands in.
    const hillsOf = (s, u) => s.terrain.filter(t => (trait(t, 'elevated') || (multiEdge(s) && trait(t, 'slowing'))) && inFeature(u, t)).map(t => t.id);
    const startHills = (s, u, act) => (act && act.startHills) || hillsOf(s, u);
    const slows = (s, t, hills) => (trait(t, 'slowing') && !(multiEdge(s) && hills.includes(t.id)))
        || (hillsSlow(s) && trait(t, 'elevated') && !hills.includes(t.id));
    const inSlowing = (s, u, hills) => s.terrain.some(t => slows(s, t, hills) && inFeature(u, t));
    const inFeature = (u, t) => centreGap(u, t) < 0 && overlapping(rect(u), disc(t));
    const inTrait = (s, u, name) => s.terrain.some(t => trait(t, name) && inFeature(u, t));
    const touching = (a, b) => centreGap(a, b) <= TOUCH && touchingPolys(rect(a), rect(b));
    const enemiesTouching = (s, u) => live(s).filter(v => v.owner !== u.owner && touching(u, v));

    function activePlayer(s) {
        if (s.phase === 'draft') return s.draft.picker;
        if (s.phase !== 'command') return null;
        return s.turnStep === 1 ? other(s.master) : s.master;
    }

    function rollDie(s) {   // mulberry32, state kept in s.rng
        s.rng = (s.rng + 0x6D2B79F5) >>> 0;
        let t = s.rng;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return 1 + Math.floor(((t ^ (t >>> 14)) >>> 0) / 4294967296 * 6);
    }
    function log(s, text) { s.log.unshift(text); if (s.log.length > 60) s.log.length = 60; }
    function emit(s, event) { s.seq += 1; s.events.push({ seq: s.seq, ...event }); }

    // ---------- setup ----------
    /** Convert a stats row ({Speed:'7*', Drill:'4', Melee:'3', Ranged:'1 * /4', Def:'4*'}) to engine numbers. */
    function parseStats(stats = {}) {
        const pick = (...keys) => { for (const k of keys) if (stats[k] !== undefined && `${stats[k]}`.trim() !== '') return `${stats[k]}`.trim(); return ''; };
        const num = (text, fallback = 0) => { const n = parseFloat(text); return Number.isFinite(n) ? n : fallback; };
        const pace = pick('Pace', 'Speed', 'Move'), melee = pick('Melee'), def = pick('Defence', 'Defense', 'Def');
        const ranged = pick('Shoot', 'Ranged'), [shoot, range] = ranged.split('/');
        return {
            pace: num(pace), paceStar: pace.includes('*'), mobility: num(pick('Mobility', 'Drill')),
            melee: num(melee), meleeAP: melee.includes('*'),
            shoot: num(shoot), shootAP: (shoot || '').includes('*'), range: num(pick('Range'), num(range)),
            defence: num(def, 6), defenceStar: def.includes('*')
        };
    }
    function makeUnit(spec) {
        return { id: spec.id, name: spec.name || spec.id, owner: spec.owner || null, ...(spec.camp ? { camp: true } : {}),
            x: spec.x, y: spec.y, w: spec.w, h: spec.h, angle: spec.angle || 0, strain: spec.strain || 0, activated: false,
            ...(spec.stats ? parseStats(spec.stats) : {}),
            ...Object.fromEntries(['pace', 'paceStar', 'mobility', 'melee', 'meleeAP', 'shoot', 'shootAP', 'range', 'defence', 'defenceStar']
                .filter(k => spec[k] !== undefined).map(k => [k, spec[k]])) };
    }
    // 'skirmishers' was V3's name for its first day.
    const normalizeRules = rules => rules === 'skirmishers' ? 'v3' : ['reform', 'reform-variant', 'v3', 'v4', 'v5', 'v53', 'v53c', 'v53s', 'v53m', 'v53h', 'v53n', 'v54', 'v55'].includes(rules) ? rules : 'classic';
    const isV5 = r => r === 'v5' || r === 'v53' || r === 'v53c' || r === 'v53s' || r === 'v53m' || r === 'v53h' || r === 'v53n' || r === 'v54' || r === 'v55';
    /** Name players see for each rule set. */
    const RULES_NAMES = { classic: 'Classic', reform: 'Reform', 'reform-variant': 'Reform Variant', v3: 'V3', v4: 'V4', v5: 'V5.2', v53: 'V5.3', v53c: 'V5.3 Camps', v53s: 'V5.3 Straight Charge', v53m: 'V5.3 Multi-Edge', v53h: 'V5.3 Placed Charge', v53n: 'V5.3 No-Pivot Charge', v54: 'V5.4', v55: 'V5.5' };
    const rulesName = rules => RULES_NAMES[normalizeRules(rules)];

    /**
     * options: { units:[spec], terrain:[{id,type,x,y,w,h}], terrainDeck:[type|'x'], firstPick:'p1'|'p2',
     *            seed, width, height, tileSize, rules }.
     * If every unit already has an owner the draft is skipped (prepared battle).
     */
    function createGame(options = {}) {
        const s = {
            version: 2, rng: (options.seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0, seq: 0, events: [],
            width: options.width || 960, height: options.height || 720, tileSize: options.tileSize || 80,
            units: (options.units || []).map(makeUnit),
            terrain: (options.terrain || []).map((t, i) => ({ id: t.id || `t${i + 1}`, type: t.type, x: t.x, y: t.y, w: t.w, h: t.h || t.w })),
            terrainDeck: [...(options.terrainDeck || [])],
            rules: normalizeRules(options.rules),
            // V5.3 Camps experiments (tools/selfplay.js --camp-def=N): another Defence for the camps.
            ...(options.campDefence ? { campDefence: options.campDefence } : {}),
            // V5.2 loose-formation passage is on unless a study switches it off (tools/balance/study5.js --no-loose-passage).
            ...(options.loosePassage === false ? { noLoosePassage: true } : {}),
            // Optional bid cap (launch-page choice, 4 or 6): bids run 1 to the smaller of this and the units left. None = units left.
            ...(options.bidCap > 0 ? { bidCap: options.bidCap } : {}),
            phase: 'draft', firstPick: options.firstPick || 'p1',
            draft: { picker: options.firstPick || 'p1', step: 'pick', picked: null },
            round: 0, bids: { p1: null, p2: null }, master: null, turnStep: 0, commands: { p1: 0, p2: 0 },
            activation: null, starting: { p1: 0, p2: 0 }, routed: { p1: 0, p2: 0 }, winner: null, log: []
        };
        if (campRules(s) && !s.units.some(u => u.camp)) s.units.push(makeCamp(s, 'p1'), makeCamp(s, 'p2'));
        if (s.units.length && s.units.every(u => u.owner)) beginBattle(s);
        return s;
    }
    // ---------- V5.3 Camps ----------
    /**
     * V5.3 Camps (rulebook, designer 2026-11-30): before drafting, each player's camp card goes centred against the back
     * edge of their deployment zone, landscape, facing the enemy. A camp is kept in s.units with camp: true, so it is
     * touched, blocks, is charged, shot and struck like a unit card (Defence 4*: Loose Formation, so shots need 6s and
     * friendly units may march through it). It never acts, and it isn't part of the army (army() leaves it out: bids,
     * commands, starting size). At 7 strain it is destroyed and its owner loses at once (applyStrain).
     */
    const makeCamp = (s, p) => makeUnit({ id: `camp-${p}`, name: 'Camp', owner: p, camp: true, x: (s.width - CAMP_W) / 2,
        y: p === 'p1' ? s.height - CAMP_H : 0, w: CAMP_W, h: CAMP_H, angle: p === 'p1' ? 0 : 180,
        pace: 0, mobility: 0, melee: 0, shoot: 0, range: 0, defence: s.campDefence || CAMP_DEFENCE, defenceStar: true });
    const campOf = (s, p) => s.units.find(u => u.camp && u.owner === p) || null;
    function beginBattle(s) {
        s.starting = { p1: army(s, 'p1').length, p2: army(s, 'p2').length };
        s.phase = 'bidding'; s.round = 1; s.draft = null; s.bids = { p1: null, p2: null };
        if (v55Rules(s)) s.hands = { p1: BID_CARDS.slice(), p2: BID_CARDS.slice() };
        log(s, 'Deployment complete. Both players secretly bid for commands.');
    }

    // ---------- draft ----------
    const zoneOf = (s, p) => (p === 'p1' ? [s.height - DEPLOY_IN * PX, s.height] : [0, DEPLOY_IN * PX]);
    function terrainPlacementError(s, tile, pickedUnit, movingId) {
        const o = centre(tile), r = tile.w / 2;
        if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) return 'Place the tile on the battlefield.';
        if (o.x - r <= TOUCH || o.x + r >= s.width - TOUCH) return 'Terrain can’t touch the battlefield edge.';
        if (o.y - r <= DEPLOY_IN * PX + TOUCH || o.y + r >= s.height - DEPLOY_IN * PX - TOUCH) return 'Terrain can’t touch a deployment zone.';
        if (s.terrain.some(t => (!movingId || t.id !== movingId) && Math.hypot(centre(t).x - o.x, centre(t).y - o.y) <= r + t.w / 2 + TOUCH)) return 'Terrain can’t touch another terrain tile.';
        if (!overlapping(rect(pickedUnit), disc(tile))) return 'Terrain must overlap the unit you chose.';
        return '';
    }
    function tileAt(s, cx, cy) { return { type: s.terrainDeck[0], x: cx - s.tileSize / 2, y: cy - s.tileSize / 2, w: s.tileSize, h: s.tileSize }; }
    /** Sampled centre points where the top tile can legally go (empty = must discard). */
    function terrainSpots(s, limit = Infinity, step = 8) {
        if (s.phase !== 'draft' || s.draft.step !== 'terrain') return [];
        const u = unitById(s, s.draft.picked), o = centre(u), reach = s.tileSize / 2 + Math.hypot(u.w, u.h) / 2, spots = [];
        for (let dy = -reach; dy <= reach; dy += step) for (let dx = -reach; dx <= reach; dx += step) {
            if (!terrainPlacementError(s, tileAt(s, o.x + dx, o.y + dy), u)) { spots.push({ x: o.x + dx, y: o.y + dy }); if (spots.length >= limit) return spots; }
        }
        return spots.sort((a, b) => Math.hypot(a.x - o.x, a.y - o.y) - Math.hypot(b.x - o.x, b.y - o.y));
    }
    function deployError(s, u, pos) {
        if (![pos.x, pos.y, pos.angle].every(Number.isFinite)) return 'Place the whole unit inside your deployment zone.';
        const moved = { ...u, ...pos }, poly = rect(moved), [y0, y1] = zoneOf(s, s.draft.picker);
        if (poly.some(p => p.x < -TOUCH || p.x > s.width + TOUCH || p.y < y0 - TOUCH || p.y > y1 + TOUCH)) return 'Place the whole unit inside your deployment zone.';
        // V5.1 (rules doc 2026-11-27): a unit may not be deployed touching another unit. Older rules only forbid overlap.
        if (v5Rules(s) && live(s).some(v => v.id !== u.id && polyDist(poly, rect(v)) <= TOUCH)) return 'Units can’t touch when deployed.';
        if (live(s).some(v => v.id !== u.id && overlapping(poly, rect(v)))) return 'Units can’t overlap.';
        return '';
    }
    function draftAction(s, a) {
        const d = s.draft, p = d.picker;
        if (a.player && a.player !== p) fail(`It is ${label(p)}’s pick.`);
        if (a.type === 'autoDraft') return autoDraft(s);
        if (a.type === 'pick') {
            if (d.step !== 'pick') fail('Finish the current pick first.');
            const u = unitById(s, a.unitId);
            if (!u || u.owner) fail('Select an available unit on the battlefield.');
            d.picked = u.id; d.position = null; log(s, `${label(p)} chose ${u.name}.`);
            if (!s.terrainDeck.length || !TERRAIN[s.terrainDeck[0]]) {
                s.terrainDeck.shift(); d.step = 'deploy'; log(s, 'No terrain to place this turn.');
            } else {
                d.step = 'terrain';
                if (!terrainSpots(s, 1).length && !terrainSpots(s, 1, 1.5).length) {
                    const t = s.terrainDeck.shift();
                    d.step = 'deploy';
                    log(s, `No legal place for the ${t}; it is discarded.`);
                }
            }
        } else if (a.type === 'placeTerrain') {
            if (d.step !== 'terrain') fail('There is no terrain tile to place now.');
            const tile = tileAt(s, a.x, a.y), why = terrainPlacementError(s, tile, unitById(s, d.picked));
            if (why) fail(why);
            d.terrainId = `t${s.seq + 1}_${s.terrain.length + 1}`;
            s.terrainDeck.shift(); s.terrain.push({ id: d.terrainId, ...tile }); d.step = 'deploy';
            log(s, `${label(p)} placed ${tile.type} terrain.`); emit(s, { type: 'terrain' });
        } else if (a.type === 'repositionTerrain') {
            const i = s.terrain.findIndex(t => t.id === d.terrainId);
            if (d.step !== 'deploy' || i === -1) fail('There is no terrain tile to reposition.');
            if (d.position) fail('Terrain is fixed once the unit is in its deployment zone.');
            const tile = { ...s.terrain[i], x: a.x, y: a.y };
            const why = terrainPlacementError(s, tile, unitById(s, d.picked), d.terrainId);
            if (why) fail(why);
            s.terrain[i] = tile;
        } else if (a.type === 'positionDeployment' || a.type === 'deploy') {
            if (d.step !== 'deploy') fail('Choose a unit and deal with its terrain tile first.');
            const u = unitById(s, d.picked), pos = { x: a.x, y: a.y, angle: a.angle ?? (p === 'p1' ? 0 : 180) }, why = deployError(s, u, pos);
            if (why) fail(why);
            if (a.type === 'positionDeployment') { d.position = pos; return; }
            Object.assign(u, pos, { owner: p });
            s.draft = { picker: other(p), step: 'pick', picked: null };
            if (s.units.every(v => v.owner)) beginBattle(s);
        } else fail('That isn’t possible during the draft.');
    }

    /** Distance from a point to the nearest part of a unit's rectangle (0 inside it). */
    function pointRectDist(p, u) {
        const o = centre(u), a = (u.angle || 0) * Math.PI / 180, dx = p.x - o.x, dy = p.y - o.y;
        const lx = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - u.w / 2, ly = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - u.h / 2;
        return Math.hypot(Math.max(0, lx), Math.max(0, ly));
    }
    /** Inches by which a unit at this pose is too close to a side edge or another unit (or that unit to it) to pivot freely (0 = room to turn). */
    function deploymentCramp(s, u) {
        const c = centre(u);
        let worst = Math.max(0, reach(u) + PIVOT_CLEARANCE - Math.min(c.x, s.width - c.x));   // the side edges
        for (const v of live(s)) {
            if (v.id === u.id) continue;
            worst = Math.max(worst, reach(u) - pointRectDist(c, v) + PIVOT_CLEARANCE, reach(v) - pointRectDist(centre(v), u) + PIVOT_CLEARANCE);
        }
        return worst / PX;
    }
    /**
     * How much of this unit's lane forward could be blocked by terrain: inches of its width shared with impassable
     * (full weight) or slowing (0.6, unless it ignores slowing) terrain ahead of it, and with the cards still in the
     * draft pool (0.5 each). Each drafted card gets the next terrain tile placed against it, so a unit deployed straight
     * behind an undrafted card may find a tile in its way later; one deployed in the gaps between the cards won't.
     */
    function deploymentLaneRisk(s, u) {
        const c = centre(u), poly = rect(u), a0 = Math.min(...poly.map(p => p.x)), a1 = Math.max(...poly.map(p => p.x));
        const shared = (b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
        const ahead = y => (u.owner === 'p1' ? y < c.y : y > c.y);
        let risk = 0;
        for (const t of s.terrain) {
            const ct = centre(t), w = (trait(t, 'impassable') ? 1 : 0) || (trait(t, 'slowing') && !ignoresSlowing(s, u) ? 0.6 : 0);
            if (w && ahead(ct.y)) risk += w * shared(ct.x - t.w / 2, ct.x + t.w / 2);
        }
        if (s.phase === 'draft') for (const v of s.units) {
            if (v.owner || v.id === s.draft.picked) continue;
            const cv = centre(v), reachX = s.tileSize / 2 + v.w / 2;
            if (ahead(cv.y)) risk += 0.5 * shared(cv.x - reachX, cv.x + reachX);
        }
        return risk / PX;
    }
    function automaticDeployment(s, u) {
        const { picker, position } = s.draft;
        if (position && !deployError(s, u, position)) return position;
        const spots = legalActions(s);
        if (spots.length) {
            // Leave this unit and its neighbours room to pivot first; then keep its lane forward clear of terrain and of
            // undrafted cards (where tiles will land: deploy in the gaps between them); then nearest its card.
            const cost = spot => {
                const pose = { ...u, owner: picker, x: spot.x, y: spot.y, angle: spot.angle };
                return 1000 * deploymentCramp(s, pose) + 400 * deploymentLaneRisk(s, pose) + Math.abs(spot.x - u.x);
            };
            return spots.reduce((best, spot) => cost(spot) < cost(best) ? spot : best);
        }
        // A partially deployed army can fill the usual front rank.
        const [top, bottom] = zoneOf(s, picker);
        const angle = picker === 'p1' ? 0 : 180;
        for (let y = top; y + u.h <= bottom; y += 4) {
            for (let x = 0; x + u.w <= s.width; x += 4) {
                const pose = { x, y, angle };
                if (!deployError(s, u, pose)) return pose;
            }
        }
        fail(`No space to auto-deploy ${u.name} in its deployment zone.`);
    }

    function autoDraft(s) {
        while (s.phase === 'draft') {
            const { step, picked } = s.draft;
            if (step === 'pick') {
                const next = s.units.find(u => !u.owner);
                if (!next) fail('There are no units to auto-draft.');
                draftAction(s, { type: 'pick', unitId: next.id });
            } else if (step === 'terrain') {
                const spot = terrainSpots(s)[0] || terrainSpots(s, 1, 1.5)[0];
                if (!spot) fail('There is no legal spot for the current terrain tile.');
                draftAction(s, { type: 'placeTerrain', ...spot });
            } else {
                draftAction(s, { ...automaticDeployment(s, unitById(s, picked)), type: 'deploy' });
            }
        }
        log(s, 'Auto-draft completed for both sides.');
    }

    // ---------- bidding and round flow ----------
    const bidMax = (s, p) => s.hands ? Math.max(...s.hands[p]) : Math.min(army(s, p).length, s.bidCap || Infinity);
    /** The bids `p` may make now: V5.5, the cards in hand; otherwise 1 to bidMax. */
    const bidOptions = (s, p) => s.hands ? s.hands[p].slice() : Array.from({ length: bidMax(s, p) }, (_, i) => i + 1);
    function bidAction(s, a) {
        if (a.type !== 'bid') fail('Both players must bid first.');
        if (!['p1', 'p2'].includes(a.player)) fail('Unknown player.');
        if (s.hands) { if (!s.hands[a.player].includes(a.value)) fail(`Bid one of the cards in hand: ${s.hands[a.player].join(', ')}.`); }
        else { const max = bidMax(s, a.player); if (!Number.isInteger(a.value) || a.value < 1 || a.value > max) fail(`Bid a whole number from 1 to ${max}.`); }
        if (s.bids[a.player] !== null) fail('That bid is already set.');
        s.bids[a.player] = a.value;
        if (s.bids.p1 === null || s.bids.p2 === null) return;
        const { p1, p2 } = s.bids;
        // V5.5: each bid card is discarded (picked up again at the end of a round in which its owner bid 1: nextTurn).
        if (s.hands) for (const p of ['p1', 'p2']) s.hands[p] = s.hands[p].filter(v => v !== s.bids[p]);
        s.master = p1 === p2 ? (s.master || other(s.firstPick)) : (p1 < p2 ? 'p1' : 'p2');
        s.commands = { p1, p2 }; s.phase = 'command'; s.turnStep = 0; s.activation = null;
        log(s, `Round ${s.round}: bids ${p1} / ${p2}. ${label(s.master)} is Master Tactician.`);
        emit(s, { type: 'round', round: s.round, bids: { p1, p2 }, master: s.master });
        skipEmptyTurns(s);
    }
    function nextTurn(s) {
        delete s.awaitingRoundEnd;
        delete s.awaitingTurnEnd;
        if (s.turnStep < 2) { s.turnStep += 1; return; }
        s.units.forEach(u => { u.activated = false; });
        // V5.5 (designer, 2026-12-04): at the end of a round in which you bid your 1, pick up all your discarded bid cards.
        if (s.hands) for (const p of ['p1', 'p2']) if (s.bids[p] === 1) {
            s.hands[p] = BID_CARDS.slice();
            log(s, `${label(p)} bid 1 this round, so takes the discarded bid cards back into hand.`);
        }
        s.round += 1; s.phase = 'bidding'; s.bids = { p1: null, p2: null }; s.commands = { p1: 0, p2: 0 }; s.turnStep = 0;
        log(s, 'Clean up: command markers removed. Bid for the next round.');
        emit(s, { type: 'cleanup' });
    }
    /** A player with no commands (or no unit left to command) must pass. */
    const canCommand = (s, p) => s.commands[p] > 0 && army(s, p).some(u => !u.activated);
    function skipEmptyTurns(s) {
        while (s.phase === 'command' && !s.activation) {
            if (canCommand(s, activePlayer(s))) break;
            nextTurn(s);
        }
    }

    // ---------- activation queries ----------
    const newActivation = (unitId) => ({ unitId, action: null, pivots: 0, moved: 0, dir: null, pivotedInMove: false,
        slowed: false, charged: false, freeStrike: false, startHigh: null, overlap: false, shot: false, marchDone: false });
    const pivotAllowance = (u, act) => u.mobility + (act.action === 'extraPivot' ? 1 : 0);
    /**
     * Pivots allowed in a Reform-style Manoeuvre. V4 (rules doc, 2026-11-25): a unit that doesn't move forwards or
     * backwards may pivot one additional time, so a Mobility 0 unit can pivot once if it stays put. Using that extra
     * pivot rules out moving (see `extraPivotUsed` in moveLimit).
     */
    // V5.1: 'if you choose not to move, add 1 to your Mobility'. V5.2: not for a unit that Shoots in the same activation.
    const pivotsAllowed = (s, u, act) => u.mobility + ((v4Only(s) || v5Rules(s)) && !(act.moved > 0) && !act.shot ? 1 : 0);
    const extraPivotUsed = (s, u, act) => (v4Only(s) || v5Rules(s)) && act.pivots > u.mobility;
    /**
     * V5.2 (designer, 2026-11-28): an unengaged unit may March, Shoot or both, in either order, finishing one completely
     * before starting the other, and without the extra pivot for not moving. So it may Shoot before it has done anything,
     * or after a March (any moves and pivots, not a Charge or a Withdraw) that didn't use the extra pivot; Shooting ends
     * a March that came first (act.marchDone). A unit that Shoots first may then March but not Charge.
     */
    const canShootNow = (s, u, act) => !act.shot && (!act.action
        || (v5Rules(s) && act.action === 'move' && !act.charged && !act.withdraw && !extraPivotUsed(s, u, act)));
    // Reform and everything after it: pivots belong to a Move.
    const reformRules = s => s.rules === 'reform' || s.rules === 'reform-variant' || s.rules === 'v3' || s.rules === 'v4' || isV5(s.rules);
    // V3 (built on Reform): pivots may sweep through units, impassable terrain and the edge, but
    // may not stop overlapping. Unlike the Reform Variant, no unit may move through friendly units.
    // V4 keeps all of that, V3's sight line and its lack of dice modifiers, so v3Rules is true for both.
    const v3Rules = s => s.rules === 'v3' || s.rules === 'v4' || isV5(s.rules);
    // V4 (built on V3): no Reform or Rally, no 5-strain limit, hills don't slow, no bonus dice for 6s,
    // a Pace asterisk does nothing, any touching enemy can be struck, and Shaken units can't strike.
    // V5 (rules doc 2026-11-26) keeps V4's shooting, Shaken, dice and terrain, so v4Rules is true
    // for it too; its movement is new (see moveLimitV5, chargeAt, withdrawPlan). V4-only movement rules test v4Only.
    const v4Rules = s => s.rules === 'v4' || isV5(s.rules);
    const v4Only = s => s.rules === 'v4';
    // V5.3 (experimental, designer 2026-11-29; internal name 'v53') is V5.2 except for two things, so v5Rules is true for it:
    // a Charge just ends its move on contact (no hinge, no slide, no pivot after), and a Withdraw is an ordinary March
    // out of contact, any way the unit likes (only the Master Tactician's units). See chargeAt and freeWithdraw.
    const v5Rules = s => isV5(s.rules);
    const v53Rules = s => s.rules === 'v53' || s.rules === 'v53c' || s.rules === 'v53s' || s.rules === 'v53m' || s.rules === 'v53h' || s.rules === 'v53n' || s.rules === 'v54' || s.rules === 'v55';
    // V5.3 Multi-Edge (experimental, designer 2026-12-08; internal name 'v53m'): V5.3 with flanks replaced. A unit is Shaken
    // when the fronts of two or more enemies touch it on different edges, ignoring any enemy that another unit of its side
    // touches with its front (multiEdgeShaken). A Charge is an ordinary forward March that ends on contact, on any edge
    // (chargeEdges); the line from front to centre no longer restricts it. v53Rules is true for it.
    const multiEdge = s => s?.rules === 'v53m';
    // V5.3 Straight Charge (experimental, designer 2026-12-08; internal name 'v53s'): V5.3 with only the Charge changed, so
    // v53Rules is true for it. At the start of the charge, draw one line from the centre of the charger's front edge to the
    // target's centre (aimLine). It may cross nothing but the target (not even the charger: no charging what is behind
    // your front), its length up to the target is the range (Pace; 4" if it crosses slowing terrain), and the edge it
    // meets picks the legal edges (chargeEdges). Never measured again. The charger may pivot once (if its Mobility is 1+),
    // then moves straight forwards into contact with a legal edge, however far that is. If it would hit anything else
    // first, it can't charge that unit. A unit that has already moved can't charge. See chargeReach, straightChargeLimit.
    const straightCharge = s => s.rules === 'v53s';
    // V5.3 Placed Charge (experimental, designer 2026-12-09; internal name 'v53h'): V5.3 with only the Charge changed, so
    // v53Rules is true for it. Legal edges as in V5.3 (chargeEdges: front only if the line from the charger's front-edge
    // centre to the target's centre crosses the front, else any edge). The charger moves forwards until it touches the
    // target, as in V5.3; the contact must include a legal edge or one of its corners. Then it is placed flush against
    // that edge, with the two points that first touched as close together as possible (nothing checked on the way there).
    // If there's no room, or only corner-to-corner contact is possible, it can't charge. See placeChargeAt.
    const placedCharge = s => s?.rules === 'v53h';
    // V5.3 No-Pivot Charge (experimental, designer 2026-12-09; internal name 'v53n'): V5.3 with the Charge changed and
    // no Withdraw (freeWithdraw: an engaged unit can only Strike). v53Rules is true for it. A charge goes straight forwards from where the unit stands: a unit that has pivoted this
    // activation, even before moving, can't charge (moveLimitV5). It may meet any edge, wherever it started (chargeEdges).
    // It can't angle away from a second enemy, so (designer, 2026-12-09) the charge may end touching more than one: all are
    // charged (charge.targets), and the free strike is against any one of them.
    const noPivotCharge = s => s?.rules === 'v53n';
    // V5.4 (experimental, designer 2026-12-02; internal name 'v54'): V5.3 plus knockback. A unit that takes strain from
    // shooting moves that many inches directly away from the shooter, keeping its facing, stopping before it hits anything
    // (see knockback). v53Rules is true for it.
    const v54Rules = s => s.rules === 'v54';
    // V5.5 (experimental, designer 2026-12-03; internal name 'v55'): V5.3 (no knockback) with two changes, so v53Rules is
    // true for it. Bids come from a hand of bid cards 1-5: bid one, then discard it; at the end of a round in which you
    // bid your 1, the discards return to your hand (designer, 2026-12-04; was: when one card is left) (see bidOptions,
    // bidAction, nextTurn). And a side loses when it is down to 4 units (routsToLose).
    const v55Rules = s => s.rules === 'v55';
    const BID_CARDS = [1, 2, 3, 4, 5];
    // V5.3 Camps (rulebook, designer 2026-11-30; internal name 'v53c'): V5.3 where you win by destroying the enemy camp
    // (see makeCamp). Routing no longer ends the battle, except that a side with no units left loses (app's reading).
    const campRules = s => s.rules === 'v53c';
    // V3 only: a pivot may sweep through units, impassable terrain and the edge. V4 (rules doc, 2026-11-25): a unit may
    // not make contact with another unit or blocking terrain (read as impassable terrain, and the edge) while pivoting.
    const pivotThrough = s => s.rules === 'v3';
    const reformAction = s => reformRules(s) && !v4Rules(s);   // V5.1 dropped Reform (2026-11-27)
    const rallyAllowed = s => !reformRules(s) || s.rules === 'v3';
    const hillsSlow = s => s.rules === 'v3' || isV5(s.rules);
    const explodingSixes = s => !v4Rules(s);
    // A Pace asterisk ignores slowing terrain (hills entered included in V5). V4 only: it does nothing (designer, 2026-11-21);
    // V5: it ignores slowing again (designer, 2026-11-28).
    const ignoresSlowing = (s, u) => Boolean(u.paceStar) && (!v4Rules(s) || v5Rules(s));
    const unmarkedStrikeDice = (s, marked) => !marked && !v3Rules(s) ? 1 : 0;
    const spent = (s, u) => s.rules === 'v3' && u.strain >= SPENT_STRAIN;
    const SPENT_TEXT = `A unit with ${SPENT_STRAIN} or more strain can’t attack.`;
    const friendlyPassage = s => s.rules === 'reform-variant';
    // V5.2 (designer, 2026-11-29): any move (March, Charge or Withdraw) may pass through a friendly unit when either of
    // the two is in loose formation (Def*), as long as it has room to finish clear of it (see moveLimitV5).
    const loosePassage = s => v5Rules(s) && !s.noLoosePassage;
    const crossingAt = (crossings, inches) => crossings?.find(c => inches > c.from + 1e-7 && inches < c.to - 1e-7);

    /**
     * Pace left for a move along the unit's facing, with slowing terrain applied: a Move that is in slowing terrain
     * at any point is capped at 4 inches, and one that has gone further can't enter it. slowAt is px to the first
     * slowing feature (Infinity if none, 0 if already in one).
     */
    function slowBudget(s, u, act, backwards) {
        const f = forwardOf(u), sign = backwards ? -1 : 1, me = rect(u);
        let budget = (backwards ? u.pace / 2 : u.pace) - act.moved, stop = 'pace', blocker = null, slowAt = Infinity;
        if (!ignoresSlowing(s, u)) {
            const hills = startHills(s, u, act);
            const occupied = act.slowed ? null : s.terrain.find(t => slows(s, t, hills) && inFeature(u, t));
            if (act.slowed || occupied) { slowAt = 0; blocker = occupied; }
            else for (const t of s.terrain) {
                if (!slows(s, t, hills) || centreGap(u, t) > budget * PX + 2) continue;
                const d = sweep(me, disc(t), { x: f.x * sign * budget * PX, y: f.y * sign * budget * PX }, -TOUCH);
                if (d !== null && d < slowAt) { slowAt = d; blocker = t; }
            }
            if (slowAt < Infinity) {
                if (act.moved + slowAt / PX >= SLOW_IN) { if (slowAt / PX < budget) { budget = Math.max(0, slowAt / PX - 0.01); stop = 'slow'; } }
                else if (SLOW_IN - act.moved < budget) { budget = SLOW_IN - act.moved; stop = 'slow'; }
            }
        }
        return { budget, stop, blocker, slowAt };
    }

    /** How far (inches) a unit can travel along its facing right now. */
    function moveLimit(s, u, act, backwards) {
        if (v5Rules(s)) return moveLimitV5(s, u, act, backwards);
        const dir = backwards ? 'back' : 'fwd', none = why => ({ max: 0, reason: why, charge: null, stop: 'rule' });
        if (act.action && act.action !== 'move') return none('This unit has already used its action.');
        if (act.charged) return none('A charge stops on contact.');
        if (act.overlap) return none('Keep pivoting until the unit is clear of other units, impassable terrain and the edge.');
        if (act.dir && act.dir !== dir) return none('A Move can’t switch between forwards and backwards.');
        if (extraPivotUsed(s, u, act)) return none('This unit used its extra pivot, so it can’t move this activation.');
        const stuck = enemiesTouching(s, u);
        if (v4Rules(s)) {
            // V4 (rules doc, 2026-11-25): a unit touching an enemy's front can't Manoeuvre, unless it belongs to the
            // Master Tactician and is moving backwards. Touching only flanks or rears doesn't hold a unit.
            if ((frontHeld(s, u) || act.heldBack) && (u.owner !== s.master || !backwards))
                return none(u.owner === s.master ? 'Touching an enemy’s front: this unit can only move backwards.' : 'Touching an enemy’s front: only the Master Tactician’s units can move, and only backwards.');
        } else if (stuck.length && u.owner !== s.master) return none('Only the Master Tactician’s units can move out of contact.');
        const f = forwardOf(u), sign = backwards ? -1 : 1, me = rect(u);
        let { budget, stop, blocker, slowAt } = slowBudget(s, u, act, backwards);
        if (budget <= 1e-6) return { max: 0, reason: stop === 'slow' ? 'Slowing terrain limits this Move to 4 inches.' : 'No movement left.', charge: null, stop, blocker, slowAt };
        const v = { x: f.x * sign * budget * PX, y: f.y * sign * budget * PX };
        let px = budget * PX, charge = null, frontOnly = null;
        if (stop !== 'slow') blocker = null;
        const block = (d, why, obstacle) => {
            if (d !== null && d < px) { px = Math.max(0, d); stop = why; charge = null; blocker = obstacle; }
        };
        // battlefield edge
        for (const p of me) {
            if (v.x > 1e-9) block((s.width - p.x) / v.x * budget * PX, 'edge', 'edge');
            if (v.x < -1e-9) block((0 - p.x) / v.x * budget * PX, 'edge', 'edge');
            if (v.y > 1e-9) block((s.height - p.y) / v.y * budget * PX, 'edge', 'edge');
            if (v.y < -1e-9) block((0 - p.y) / v.y * budget * PX, 'edge', 'edge');
        }
        const far = o => centreGap(u, o) > budget * PX + 2;   // can't be reached this Move
        for (const t of s.terrain) if (trait(t, 'impassable') && !far(t)) block(sweep(me, disc(t), v), 'terrain', t);
        // Reform Variant: any pivot this activation, even before moving, rules out a charge.
        // V3 (like Reform): pivots before moving keep the charge; a pivot after starting to move loses it.
        // V4: pivots never rule out a charge.
        const reformVariant = s.rules === 'reform-variant';
        const canCharge = !backwards && (v4Rules(s) || (reformVariant ? !act.pivots : !act.pivotedInMove)) && !spent(s, u);
        const crossings = friendlyPassage(s) && u.paceStar ? [] : null;
        for (const o of live(s)) {
            if (o.id === u.id || far(o)) continue;
            const poly = rect(o);
            if (crossings && o.owner === u.owner) {
                const interval = sweepInterval(me, poly, v);
                if (interval) crossings.push({ from: interval.enter / PX, to: interval.exit / PX, unit: o });
                continue;
            }
            if (o.owner === u.owner || stuck.includes(o)) { block(sweep(me, poly, v), 'unit', o); continue; }
            // Use the exact contact point. A small gap along a separating axis can
            // still leave the corners too far apart for a charge at an angle.
            const d = sweep(me, poly, v);
            if (d === null) continue;
            if (canCharge) { if (d <= px) { px = d; stop = 'charge'; charge = { distance: d / PX, targets: [] }; blocker = o; } }
            else block(d - STANDOFF, 'enemy', o);
        }
        if (charge) {
            const at = { ...u, x: u.x + f.x * px, y: u.y + f.y * px };
            const touched = live(s).filter(o => o.owner !== u.owner && !stuck.includes(o) && canStrikeAt(s, at, o));
            // V4: which faces may be charged is decided where the Manoeuvre began, before any pivots or moves.
            const from = act.startPose ? { ...u, ...act.startPose } : u;
            charge.targets = touched.filter(o => !chargeFrontOnly(s, from, o) || touchesFront(o, at)).map(o => o.id);
            if (!charge.targets.length) {
                if (touched.length) frontOnly = touched[0];
                charge = null; stop = 'enemy'; px = Math.max(0, px - STANDOFF);
            }
            else charge.distance = px / PX;
        }
        // Combine overlapping intervals so a destination between two friendlies
        // is offered only if the moving card fits there.
        const passages = crossings?.sort((a, b) => a.from - b.from).reduce((list, crossing) => {
            const previous = list[list.length - 1];
            if (previous && crossing.from < previous.to - 1e-7) previous.to = Math.max(previous.to, crossing.to);
            else list.push(crossing);
            return list;
        }, []);
        const blocked = crossingAt(passages, px / PX);
        if (blocked) block(blocked.from * PX, 'unit', blocked.unit);
        let reason = '';
        if (stop === 'enemy' && !canCharge) {
            if (backwards) reason = 'Only a forward Move can charge.';
            else reason = reformVariant ? 'A unit that pivots can’t charge this activation.' : 'A unit can’t charge after pivoting during a Move.';
        } else if (frontOnly && stop === 'enemy') {
            reason = `The line from this unit’s front to ${frontOnly.name}’s centre crosses its front edge, so it can only charge its front.`;
        } else if (blocked) {
            reason = `Not enough room to clear ${blocked.unit.name}.`;
        } else if (stop === 'unit' && stuck.includes(blocker)) {
            reason = `Already touching ${blocker.name}.`;
        }
        const max = Math.max(0, px / PX);
        return { max, reason, charge, stop, blocker, slowAt: slowAt / PX,
            ...(passages?.length ? { crossings: passages.filter(c => c.from < max && c.to <= max + 1e-7) } : {}) };
    }

    /**
     * V5.3: an engaged unit of the Master Tactician may Withdraw by simply Marching (moves and pivots as usual, touching
     * nothing new) until it is out of contact; the first move or pivot it makes while engaged starts the Withdraw
     * (act.withdraw), and the activation can't end until it touches no enemy (withdrawUnfinished; Undo to back out).
     * True while that is open to it: it hasn't done anything else yet, or it is already withdrawing.
     * (From 2026-12-05 to 12-06 a unit touching enemies only on their flanks or rears could also do this; the designer
     * reverted that: only the Master Tactician's units can.)
     * V5.3 No-Pivot Charge (designer, 2026-12-09) has no Withdraw: an engaged unit can only Strike, whoever is MT.
     */
    const freeWithdraw = (s, u, act) => v53Rules(s) && !noPivotCharge(s) && u.owner === s.master
        && (Boolean(act.withdraw) || (!act.action && !(act.moved > 0) && !act.pivots && !act.shot));
    const engagedText = (s, u) => (noPivotCharge(s) ? 'Engaged: this unit can only Strike.' : v53Rules(s) ? 'Engaged: this unit can only Strike (only the Master Tactician’s units can March away).'
        : u.owner === s.master ? 'Engaged: this unit can Strike, or Withdraw if it touches just one enemy.' : 'Engaged: this unit can only Strike.');
    /**
     * V5.1 (rules 2026-11-27; internal name still 'v5'). A Move is a March, a Charge or a Withdraw:
     * - March: straight forwards up to Pace or backwards up to half Pace, with up to Mobility pivots at any point (after
     *   a pivot it carries on relative to its new facing); a unit that doesn't move gets one more pivot. No part of it
     *   may touch another unit, impassable terrain or the edge, so it stops STANDOFF short of them.
     * - Charge: a forward March whose first contact is an enemy (its target). If the line from the charger's front-edge
     *   centre to the target's centre (where the Manoeuvre began) crosses the target's front, only that may be met, else
     *   any edge (chargeEdges); the charger
     *   then hinges flush and slides towards the edge's centre (chargeAt). If it can't, the move stops short.
     * - Withdraw: an engaged unit of the Master Tactician touching just one enemy lines up flush and centred against that
     *   enemy's edge, facing it or facing away, then marches away as far as it can (backwards at half Pace, or forwards at
     *   full Pace), out of contact (withdrawPlan; one 'withdraw' action does both).
     * Engaged units can't move otherwise.
     * - V5.2 loose formation (designer, 2026-11-29): a March, Charge or Withdraw may pass through a friendly unit if either
     *   of them is in loose formation (Def*), but must end clear of it (not touching). Such units are returned as
     *   `crossings`: stretches of the move, in inches, where the unit can't stop. A Charge's final pose must still touch
     *   no unit but its target (roomError), so a friend right next to the target still rules the charge out.
     */
    function moveLimitV5(s, u, act, backwards) {
        const dir = backwards ? 'back' : 'fwd', none = why => ({ max: 0, reason: why, charge: null, stop: 'rule' });
        if (act.marchDone) return none('This unit has shot, which ended its March.');
        if (act.action && act.action !== 'move' && act.action !== 'shoot') return none('This unit has already used its action.');
        if (act.charged) return none('A charge stops on contact.');
        if (act.dir && act.dir !== dir) return none('A March can’t switch between forwards and backwards.');
        if (extraPivotUsed(s, u, act)) return none('This unit used the extra pivot for not moving, so it can’t move this activation.');
        const stuck = enemiesTouching(s, u), withdrawing = Boolean(act.withdraw) || stuck.length > 0;
        if (stuck.length && !act.withdraw && !freeWithdraw(s, u, act)) return none(engagedText(s, u));
        const f = forwardOf(u), sign = backwards ? -1 : 1, me = rect(u);
        let { budget, stop, blocker, slowAt } = slowBudget(s, u, act, backwards);
        if (budget <= 1e-6) return { max: 0, reason: stop === 'slow' ? 'Slowing terrain limits this Move to 4 inches.' : 'No movement left.', charge: null, stop, blocker, slowAt: slowAt / PX };
        if (stop !== 'slow') blocker = null;
        const full = budget * PX, v = { x: f.x * sign * full, y: f.y * sign * full }, hits = [];
        for (const p of me) {
            if (v.x > 1e-9) hits.push({ d: (s.width - p.x) / v.x * full, why: 'edge', o: 'edge' });
            if (v.x < -1e-9) hits.push({ d: (0 - p.x) / v.x * full, why: 'edge', o: 'edge' });
            if (v.y > 1e-9) hits.push({ d: (s.height - p.y) / v.y * full, why: 'edge', o: 'edge' });
            if (v.y < -1e-9) hits.push({ d: (0 - p.y) / v.y * full, why: 'edge', o: 'edge' });
        }
        const far = o => centreGap(u, o) > full + 2;
        for (const t of s.terrain) if (trait(t, 'impassable') && !far(t)) { const d = sweep(me, disc(t), v); if (d !== null) hits.push({ d, why: 'terrain', o: t }); }
        const crossings = [], passable = o => loosePassage(s) && o.owner === u.owner && (u.defenceStar || o.defenceStar);
        for (const o of live(s)) {
            if (o.id === u.id || far(o)) continue;
            if (passable(o)) {
                // Where the move would touch or overlap it: it may not stop there (a March keeps STANDOFF from other units).
                const span = sweepInterval(me, rect(o), v);
                if (span) crossings.push({ from: Math.max(0, span.enter - STANDOFF) / PX, to: (span.exit + STANDOFF) / PX, unit: o });
                continue;
            }
            const d = sweep(me, rect(o), v);
            if (d !== null) hits.push({ d, why: o.owner === u.owner || stuck.includes(o) ? 'unit' : 'enemy', o, touching: stuck.includes(o) });
        }
        hits.sort((a, b) => a.d - b.d);
        // V5.2: Charge is its own action; a unit that shot may only March. V5.3 Straight Charge: worked out apart, below.
        const canCharge = !backwards && !withdrawing && !act.shot && !straightCharge(s);
        const first = hits.find(h => h.d <= full + 1e-7);
        let px = full, charge = null, reason = '';
        if (first) {
            if (first.why === 'enemy' && canCharge && noPivotCharge(s) && act.pivots) reason = 'A unit that has pivoted this activation can’t charge.';
            else if (first.why === 'enemy' && canCharge) {
                const c = chargeAt(s, u, act, first.o, first.d);
                if (c.ok) {
                    px = first.d; stop = 'charge'; blocker = first.o; charge = { distance: px / PX, targets: [first.o.id], pose: c.pose, edge: c.edge };
                    if (c.others?.length) {   // V5.3 No-Pivot Charge: it ends touching these too, so it charges them all
                        charge.targets.push(...c.others.map(o => o.id));
                        charge.edges = { [first.o.id]: c.edge, ...Object.fromEntries(c.others.map(o => [o.id, o.edge])) };
                    }
                    if (c.options?.length > 1) charge.options = c.options.map(x => ({ edge: x.edge, pose: x.pose }));   // V5.3 Placed Charge: the charger picks (move's chargeEdge)
                }
                else reason = c.reason;
            }
            if (!charge) {
                px = first.touching ? Math.max(0, first.d) : Math.max(0, first.d - STANDOFF); stop = first.why; blocker = first.o;
                if (!reason && first.why === 'enemy') reason = backwards ? 'Only a forward move can charge; a March can’t touch an enemy.'
                    : withdrawing ? 'A Withdraw can’t touch an enemy.' : act.shot ? 'A unit that has shot can’t charge; its March can’t touch an enemy.' : '';
                if (!reason && first.touching) reason = `Already touching ${first.o.name}.`;
            }
        }
        // Merge overlapping crossings; if the move would have to stop inside one, it stops before it instead.
        const passages = crossings.sort((a, b) => a.from - b.from).reduce((list, c) => {
            const prev = list[list.length - 1];
            if (prev && c.from < prev.to - 1e-7) prev.to = Math.max(prev.to, c.to); else list.push({ ...c });
            return list;
        }, []);
        const inside = crossingAt(passages, px / PX);
        if (inside) { px = inside.from * PX; stop = 'unit'; blocker = inside.unit; charge = null; reason = `Not enough room to pass through ${inside.unit.name} and finish clear of it.`; }
        const max = Math.max(0, px / PX), out = { max, reason, charge, stop, blocker, slowAt: slowAt / PX };
        const along = passages.filter(c => c.from < max);
        if (along.length) out.crossings = along;
        // A Withdraw must end out of contact: min is the shortest move that does that. V5.3: it may still pivot afterwards,
        // so only the end of the activation is checked (withdrawUnfinished).
        if (act.withdraw && !v53Rules(s)) {
            out.min = clearOfEnemies(s, u, f, sign, max);
            if (out.min === null) { out.max = 0; out.reason = 'There isn’t room to march backwards out of contact.'; }
        }
        // V5.3 Straight Charge: the charge goes straight in however far it is, so it may reach past the March's limit. A move
        // up to chargeBeyond is a March; a longer one must be the whole charge (max).
        if (straightCharge(s) && !backwards && !withdrawing && !act.shot) {
            const sc = straightChargeLimit(s, u, act);
            if (sc.charge) {
                out.chargeBeyond = out.max; out.max = sc.charge.distance; out.charge = sc.charge; out.stop = 'charge'; out.blocker = sc.target; out.reason = '';
            } else if (sc.reason && !out.reason && (out.stop === 'enemy' || sc.target)) out.reason = sc.reason;   // only when an enemy is ahead
        }
        return out;
    }
    /** The closest pair of points of two disjoint convex polygons, [on a, on b]. */
    function closestPoints(a, b) {
        let best = Infinity, pair = null;
        const near = (p, q0, q1) => {
            const dx = q1.x - q0.x, dy = q1.y - q0.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - q0.x) * dx + (p.y - q0.y) * dy) / l2)) : 0;
            return { x: q0.x + t * dx, y: q0.y + t * dy };
        };
        for (const [p, q, flip] of [[a, b, false], [b, a, true]]) for (const v of p) for (let i = 0; i < q.length; i++) {
            const w = near(v, q[i], q[(i + 1) % q.length]), d = Math.hypot(v.x - w.x, v.y - w.y);
            if (d < best) { best = d; pair = flip ? [w, v] : [v, w]; }
        }
        return pair;
    }
    /**
     * The aim line (V5.3 Straight Charge, designer 2026-12-08): from the centre of `from`'s front edge towards the
     * target's centre, up to where it meets the target's outline. The edge it meets is the one lineThroughFront tests, so
     * `front` (it meets the front, corners included) means only the front may be charged. Returns { start, end, front }
     * (px).
     */
    function aimLine(from, target) {
        const [f0, f1] = rect(from), start = { x: (f0.x + f1.x) / 2, y: (f0.y + f1.y) / 2 }, c = centre(target), t = rect(target);
        const d = sub(c, start);
        let best = 0;   // start inside the target: no length
        const side = i => (t[(i + 1) % 4].x - t[i].x) * (start.y - t[i].y) - (t[(i + 1) % 4].y - t[i].y) * (start.x - t[i].x);
        const inside = [0, 1, 2, 3].every(i => side(i) >= 0) || [0, 1, 2, 3].every(i => side(i) <= 0);
        if (!inside) {
            best = 1;
            for (let i = 0; i < 4; i++) {
                const p = t[i], e = sub(t[(i + 1) % 4], p), den = d.x * e.y - d.y * e.x;
                if (Math.abs(den) < 1e-12) continue;
                const k = ((p.x - start.x) * e.y - (p.y - start.y) * e.x) / den, m = ((p.x - start.x) * d.y - (p.y - start.y) * d.x) / den;
                if (k >= 0 && k <= 1 && m >= -1e-9 && m <= 1 + 1e-9) best = Math.min(best, k);
            }
        }
        return { start, end: { x: start.x + d.x * best, y: start.y + d.y * best }, front: lineThroughFront(from, target) };
    }
    /**
     * V5.3 Straight Charge range (designer 2026-12-08: one measurement for range, edges, blocking and slowing): the aim
     * line from the charger's front-edge centre, where its Manoeuvre began (act.startPose, before pivots), towards the
     * target's centre (aimLine).
     * - Range: its length up to the target's outline, no more than Pace.
     * - Slowing: if that measured part crosses slowing terrain (hills the charger starts on excepted; a Pace asterisk
     *   ignores it), the limit is 4".
     * - Blocking: the whole line, to the target's centre, may cross nothing but the target: not the charger itself (so a
     *   target whose centre is behind its front edge can't be charged), another unit or impassable terrain. A friend that
     *   a loose-formation move could pass through (V5.2) doesn't block (app's reading). Touching or grazing is not crossing.
     * - Edges: the same line picks the legal edges (chargeEdges).
     * Returns { gap, limit, slowed, blocked, blocker, ok, line, front } (gap and limit in inches, line in px). Blocking is
     * only checked when the target is otherwise in range.
     */
    function chargeReach(s, u, act, target) {
        const from = act?.startPose ? { ...u, ...act.startPose } : u, aim = aimLine(from, target);
        const line = [aim.start, aim.end], gap = Math.hypot(aim.end.x - aim.start.x, aim.end.y - aim.start.y) / PX;
        const out = { gap, limit: u.pace, slowed: false, blocked: false, blocker: null, ok: false, line, front: aim.front };
        if (gap > u.pace + 1e-6) return out;
        if (!ignoresSlowing(s, u) && gap > SLOW_IN + 1e-6) {
            const hills = act?.startHills || hillsOf(s, from);
            if (s.terrain.some(t => slows(s, t, hills) && overlapping(line, disc(t)))) { out.slowed = true; out.limit = Math.min(u.pace, SLOW_IN); return out; }
        }
        const blocker = aimBlocker(s, u, from, target, [aim.start, centre(target)]);
        if (blocker) { out.blocked = true; out.blocker = blocker; return out; }
        out.ok = true;
        return out;
    }
    /**
     * The aim line from `from` to `target` on the board as it stands (for the board's unit links, any rules): { start,
     * end, front, blocker ('self', a unit, a terrain feature or null), slowing (it crosses slowing terrain; hills `from`
     * stands on don't count) }. `from` and `target` may be moved copies of units in `s`.
     */
    function aimCheck(s, from, target) {
        const aim = aimLine(from, target), seg = [aim.start, aim.end], hills = hillsOf(s, from);
        return { ...aim, blocker: aimBlocker(s, from, from, target, [aim.start, centre(target)]),
            slowing: s.terrain.some(t => slows(s, t, hills) && overlapping(seg, disc(t))) };
    }
    /** What the aim line `seg` (front-edge centre to the target's centre) crosses besides the target: 'self', a unit, a terrain feature, or null. */
    function aimBlocker(s, u, from, target, seg) {
        if (overlapping(seg, rect(from))) return 'self';
        const box = bounds(seg);
        const near = p => { const c = centre(p), r = reach(p); return c.x + r > box.x0 && c.x - r < box.x1 && c.y + r > box.y0 && c.y - r < box.y1; };
        for (const o of live(s)) {
            if (o.id === u.id || o.id === target.id || !near(o)) continue;
            if (loosePassage(s) && o.owner === u.owner && (u.defenceStar || o.defenceStar)) continue;
            if (overlapping(seg, rect(o))) return o;
        }
        for (const t of s.terrain) if (trait(t, 'impassable') && near(t) && overlapping(seg, disc(t))) return t;
        return null;
    }
    /**
     * V5.3 Straight Charge: from where it stands (after any pivots), can `u` move straight forwards into contact with an
     * enemy that was in range (chargeReach) on an edge it may charge (chargeAt, V5.3: contact at any angle)? The first
     * thing it would touch decides: another unit (a friend it may pass through apart), impassable terrain or the edge
     * means no charge. Returns { charge, target, reason }.
     */
    function straightChargeLimit(s, u, act) {
        const none = (reason = '') => ({ charge: null, reason });
        if (act.moved > 1e-9) return none('A unit that has moved can’t charge: a charge pivots first, then goes straight in.');
        // Designer 2026-12-08: a charger may pivot once at most, and not at all with Mobility 0.
        if (act.pivots > Math.min(1, u.mobility)) return none(u.mobility > 0 ? 'A charger may pivot only once before it charges.' : 'A unit with Mobility 0 can’t pivot and charge.');
        const enemies = live(s).filter(o => o.owner !== u.owner);
        // Enemies within Pace along the aim line (blocking and slowing are checked for the one the run meets, so its reason can be told).
        const from = act.startPose ? { ...u, ...act.startPose } : u;
        const reachable = enemies.filter(o => { const a = aimLine(from, o); return Math.hypot(a.end.x - a.start.x, a.end.y - a.start.y) <= u.pace * PX + 1e-6; });
        if (!reachable.length) return none();
        const cu = centre(u), full = Math.max(...reachable.map(o => Math.hypot(centre(o).x - cu.x, centre(o).y - cu.y) + reach(u) + reach(o)));
        const f = forwardOf(u), v = { x: f.x * full, y: f.y * full }, me = rect(u), hits = [];
        for (const p of me) {
            if (v.x > 1e-9) hits.push({ d: (s.width - p.x) / v.x * full, o: 'edge' });
            if (v.x < -1e-9) hits.push({ d: (0 - p.x) / v.x * full, o: 'edge' });
            if (v.y > 1e-9) hits.push({ d: (s.height - p.y) / v.y * full, o: 'edge' });
            if (v.y < -1e-9) hits.push({ d: (0 - p.y) / v.y * full, o: 'edge' });
        }
        const far = o => centreGap(u, o) > full + 2;
        for (const t of s.terrain) if (trait(t, 'impassable') && !far(t)) { const d = sweep(me, disc(t), v); if (d !== null) hits.push({ d, o: t }); }
        for (const o of live(s)) {
            if (o.id === u.id || far(o)) continue;
            if (loosePassage(s) && o.owner === u.owner && (u.defenceStar || o.defenceStar)) continue;   // V5.2: may pass through, must end clear
            const d = sweep(me, rect(o), v);
            if (d !== null) hits.push({ d, o });
        }
        const first = hits.filter(h => h.d <= full + 1e-7).sort((a, b) => a.d - b.d)[0];
        if (!first || first.o === 'edge' || first.o.type || first.o.owner === u.owner) return none();
        const target = first.o, r = chargeReach(s, u, act, target);
        if (r.blocked) return { charge: null, target, reason: r.blocker === 'self' ? `Can’t charge ${target.name}: it isn’t in front of this unit (the line from its front to ${target.name}’s centre passes through the unit itself).`
            : `Can’t charge ${target.name}: the line from this unit’s front to its centre crosses ${r.blocker.name || `the ${r.blocker.type}`}.` };
        if (!r.ok) return { charge: null, target, reason: `${target.name} is out of charge range: ${r.gap.toFixed(1)}″ away, and this unit can charge ${r.limit}″${r.slowed ? ' (the line crosses slowing terrain)' : ''}.` };
        const c = chargeAt(s, u, act, target, first.d);
        if (!c.ok) return { charge: null, target, reason: c.reason };
        return { charge: { distance: first.d / PX, targets: [target.id], pose: c.pose, edge: c.edge }, target, reason: '' };
    }
    /** Inches the unit must move along sign·f (at most `max`) to touch no enemy, or null if it can't. */
    function clearOfEnemies(s, u, f, sign, max) {
        const free = d => !live(s).some(o => o.owner !== u.owner && touching({ ...u, x: u.x + f.x * sign * d * PX, y: u.y + f.y * sign * d * PX }, o));
        if (free(0)) return 0;
        let hi = null;
        for (let d = 0.025; d <= max + 1e-9; d += 0.025) if (free(d)) { hi = d; break; }
        if (hi === null) return max > 0 && free(max) ? max : null;
        let lo = hi - 0.025;
        while (hi - lo > 0.002) { const mid = (lo + hi) / 2; if (free(mid)) hi = mid; else lo = mid; }
        return Math.min(max, hi);
    }

    const EDGE_NAMES = ['front', 'right flank', 'rear', 'left flank'];   // rect edge i runs from corner i to corner i + 1
    /**
     * V5 (designer, 2026-11-28, replacing "only the edge the line crosses; either edge at a corner"): the target edges a
     * charge may meet. If the line from the charger's front-edge centre to the target's centre passes through the
     * target's front edge (its front corners included), only the front; otherwise any edge it can reach.
     */
    function chargeEdges(from, target, s = null) {
        if (multiEdge(s) || noPivotCharge(s)) return [0, 1, 2, 3];   // V5.3 Multi-Edge, No-Pivot Charge: any edge
        return lineThroughFront(from, target) ? [0] : [0, 1, 2, 3];
    }
    /** The points where the front edge of `at` meets `target` (they touch): target corners on it, and its front corners on the target. */
    function contactPoints(at, target) {
        const p = rect(at), t = rect(target), tol = 0.05, pts = [];
        for (const q of t) if (pointSeg(q, p[0], p[1]) <= tol) pts.push(q);
        for (const c of [p[0], p[1]]) if ([0, 1, 2, 3].some(i => pointSeg(c, t[i], t[(i + 1) % 4]) <= tol)) pts.push(c);
        return pts;
    }
    const meanPoint = pts => ({ x: pts.reduce((n, q) => n + q.x, 0) / pts.length, y: pts.reduce((n, q) => n + q.y, 0) / pts.length });
    /** Where the front edge of `at` meets `target` (they touch): a corner of one on the other, or the middle of a shared stretch. */
    function contactPoint(at, target) {
        const pts = contactPoints(at, target);
        return pts.length ? meanPoint(pts) : null;
    }
    /** The angle (deg) a unit faces when its front is flush against edge i of `target` (against the edge's outward normal). */
    function flushAngle(target, i) {
        const t = rect(target), a = t[i], b = t[(i + 1) % 4], n = sub({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, centre(target));
        return Math.atan2(-n.x, n.y) * 180 / Math.PI;
    }
    /**
     * V5.3 Placed Charge (designer 2026-12-09): `at` is the charger where it first touches `target`; `edges` are the legal
     * edges (chargeEdges). The contact must reach a legal edge, a stretch of it or one of its corners; if it reaches two
     * (at a corner), the one needing the smaller turn that can be placed is taken. The charger is then placed flush against
     * it with the two points that first touched as close together as possible: turned about the contact (kept in place on
     * its own front edge, hingedTo; nothing checked on the way there), then slid along the edge only if it must, the least
     * that gives room (roomError: nothing but the target touched, the target not overlapped) and more than corner-to-corner
     * contact (more than CORNER_ONLY of the edge). Searched every 1 px outwards, then refined to 0.05 px. Not movement: no
     * Pace, slowing or path check. Returns chargeAt's { ok, pose, edge, turn, edges, reason }.
     */
    function placeChargeAt(s, u, at, target, edges) {
        const t = rect(target), pts = contactPoints(at, target), names = edges.map(i => EDGE_NAMES[i]).join(' or ');
        if (!pts.length) return { ok: false, edges, reason: `Can’t tell where this unit would meet ${target.name}.` };
        const tries = [];
        for (const i of edges) {
            const on = pts.filter(q => pointSeg(q, t[i], t[(i + 1) % 4]) <= 0.05);
            if (on.length) tries.push({ edge: i, P: meanPoint(on), turn: ((flushAngle(target, i) - at.angle) % 360 + 540) % 360 - 180 });
        }
        if (!tries.length) return { ok: false, edges, reason: edges.length === 1
            ? `The line from this unit’s front to ${target.name}’s centre crosses its front edge, so it can only charge its front, and this charge would meet another part first without touching the front or its corners.`
            : `Can’t tell where this unit would meet ${target.name}.` };
        tries.sort((p, q) => Math.abs(p.turn) - Math.abs(q.turn));
        let why = '';
        const options = [];
        for (const { edge, P, turn } of tries) {
            const a = t[edge], b = t[(edge + 1) % 4], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, dir = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
            const pose0 = hingedTo(at, P, at.angle + turn), [f0, f1] = rect({ ...u, ...pose0 });
            const s0 = dot(sub(f0, a), dir), s1 = dot(sub(f1, a), dir), lo = Math.min(s0, s1), hi = Math.max(s0, s1);
            const cover = d => Math.max(0, Math.min(L, hi + d) - Math.max(0, lo + d));
            const at_ = d => ({ ...pose0, x: pose0.x + dir.x * d, y: pose0.y + dir.y * d });
            // Slides giving more than corner-to-corner contact: the open interval (dMin, dMax). Start from the one nearest 0.
            const eps = 1e-3, dMin = CORNER_ONLY - hi + eps, dMax = L - CORNER_ONLY - lo - eps;
            if (dMin > dMax) { why = 'only corner-to-corner contact is possible'; continue; }
            const d0 = Math.max(dMin, Math.min(dMax, 0)), free = d => d >= dMin - 1e-9 && d <= dMax + 1e-9 && !roomError(s, u, at_(d), target.id);
            let pick = free(d0) ? d0 : null;
            if (pick === null) {
                // Step outwards from d0 both ways (|d| grows away from d0 in each direction); refine each first hit back towards d0.
                let best = null;
                for (const sign of [-1, 1]) {
                    let prev = d0;
                    for (let d = d0 + sign; sign < 0 ? d >= dMin - 1 : d <= dMax + 1; d += sign) {
                        const dd = sign < 0 ? Math.max(d, dMin) : Math.min(d, dMax);
                        if (free(dd)) {
                            let ok = dd, bad = prev;
                            while (Math.abs(ok - bad) > 0.05) { const mid = (ok + bad) / 2; if (free(mid)) ok = mid; else bad = mid; }
                            if (best === null || Math.abs(ok) < Math.abs(best)) best = ok;
                            break;
                        }
                        prev = dd;
                        if (dd === dMin || dd === dMax) break;
                    }
                }
                pick = best;
            }
            if (pick === null) { why = cover(d0) > CORNER_ONLY ? 'there’s no room for it there' : 'only corner-to-corner contact is possible'; continue; }
            options.push({ edge, pose: at_(pick), turn });
        }
        // Designer 2026-12-09: touching two legal edges at a corner, the charger chooses. The first (smaller turn) is the default.
        if (options.length) return { ok: true, pose: options[0].pose, edge: options[0].edge, turn: options[0].turn, edges, options };
        return { ok: false, edges, reason: `No room to place this unit flush against ${target.name}’s ${names}: ${why}.` };
    }
    /** The pose of `at` turned about P (which keeps its place on the front edge) to `angle`. */
    function hingedTo(at, P, angle) {
        const a0 = at.angle * Math.PI / 180, a = angle * Math.PI / 180, p = rect(at);
        const along = Math.max(0, Math.min(at.w, (P.x - p[0].x) * Math.cos(a0) + (P.y - p[0].y) * Math.sin(a0)));
        const dir = { x: Math.cos(a), y: Math.sin(a) }, fwd = { x: Math.sin(a), y: -Math.cos(a) };
        const cx = P.x + dir.x * (at.w / 2 - along) - fwd.x * at.h / 2, cy = P.y + dir.y * (at.w / 2 - along) - fwd.y * at.h / 2;
        return { x: cx - at.w / 2, y: cy - at.h / 2, angle };
    }
    /**
     * Why a unit at this pose has no room ('' if it has). V5.1: it may touch no unit, impassable terrain or the edge,
     * except the target of its charge (`targetId`), which it may touch but not overlap.
     */
    function roomError(s, u, pose, targetId, enemiesOk = false) {
        const at = { ...u, ...pose }, poly = rect(at);
        if (poly.some(q => q.x <= TOUCH || q.y <= TOUCH || q.x >= s.width - TOUCH || q.y >= s.height - TOUCH)) return 'it would touch the battlefield’s edge';
        // Broad phase: pieces whose enclosing circles are more than TOUCH apart can't touch (same answers, much faster).
        for (const t of s.terrain) if (trait(t, 'impassable') && centreGap(at, t) <= TOUCH && satGap(poly, disc(t)) <= TOUCH) return `it would touch the ${t.type}`;
        for (const o of live(s)) {
            if (o.id === u.id || centreGap(at, o) > TOUCH) continue;
            const mayTouch = o.id === targetId || (enemiesOk && o.owner !== u.owner);
            if (mayTouch ? overlapping(poly, rect(o)) : polyDist(poly, rect(o)) <= TOUCH) return `it would ${mayTouch ? 'overlap' : 'touch'} ${o.name}`;
        }
        return '';
    }
    /**
     * V5: can `u`, moving forwards `d` px, charge `target`? It must first meet the target on an edge allowed by
     * chargeEdges (drawn from where the Manoeuvre began), then hinge about the contact point until its front is flush
     * with that edge, with room to do so (not touching a friend, impassable terrain or the edge; enemies may be touched).
     */
    function chargeAt(s, u, act, target, d) {
        const f = forwardOf(u), at = { ...u, x: u.x + f.x * d, y: u.y + f.y * d };
        const from = act.startPose ? { ...u, ...act.startPose } : u, edges = chargeEdges(from, target, s), t = rect(target);
        if (placedCharge(s)) return placeChargeAt(s, u, at, target, edges);
        const P = contactPoint(at, target);
        const onEdge = P ? edges.filter(i => pointSeg(P, t[i], t[(i + 1) % 4]) <= 0.05) : [];
        if (!onEdge.length) return { ok: false, edges, reason: P ? `The line from this unit’s front to ${target.name}’s centre crosses its front edge, so it can only charge its front, and this charge would meet another part first.`
            : `Can’t tell where this unit would meet ${target.name}.` };
        const allowed = onEdge.map(i => EDGE_NAMES[i]).join(' or ');
        if (v53Rules(s)) {
            // V5.3: no hinge and no slide: the charger stops where it first touches, at whatever angle, corner contact included.
            // V5.3 Multi-Edge (designer, 2026-12-09): no declared target, so the charge may end touching other enemies too.
            const pose = { x: at.x, y: at.y, angle: at.angle }, why53 = roomError(s, u, pose, target.id, multiEdge(s) || noPivotCharge(s));
            if (why53) return { ok: false, edges, reason: `Can’t charge ${target.name}: ${why53}.` };
            const others = !noPivotCharge(s) ? [] : enemiesTouching(s, { ...u, ...pose }).filter(o => o.id !== target.id).map(o => {
                const Q = contactPoint(at, o), r = rect(o);
                return { id: o.id, edge: Q ? [0, 1, 2, 3].find(i => pointSeg(Q, r[i], r[(i + 1) % 4]) <= 0.05) : undefined };
            });
            return { ok: true, pose, edge: onEdge[0], turn: 0, edges, others };
        }
        let why = '';
        const tc = centre(target), poses = onEdge.map(i => {
            const a = t[i], b = t[(i + 1) % 4], n = sub({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, tc);
            // Face against the edge's outward normal n: forwardOf(angle) = -n.
            const want = Math.atan2(-n.x, n.y) * 180 / Math.PI;
            return { edge: i, turn: ((want - at.angle) % 360 + 540) % 360 - 180 };
        }).sort((p, q) => Math.abs(p.turn) - Math.abs(q.turn));
        for (const { edge, turn } of poses) {
            const pose = hingedTo(at, P, at.angle + turn);
            why = roomError(s, u, pose, target.id);
            for (let k = 1; k < 12 && !why && Math.abs(turn) > 1e-6; k++) why = roomError(s, u, hingedTo(at, P, at.angle + turn * k / 12), target.id);
            if (!why) {
                // Rules doc 2026-11-27: if, after sliding as far as it can, it only touches the target's corner, no charge.
                const slid = slideToCentre(s, u, target, edge, pose);
                if (sharedEdge(s, u, slid, t[edge], t[(edge + 1) % 4]) > CORNER_ONLY) return { ok: true, pose: slid, edge, turn, edges };
                why = 'only its corner could be touched';
            }
        }
        return { ok: false, edges, reason: `No room to line up flush against ${target.name}’s ${allowed}: ${why}.` };
    }
    /**
     * V5 (designer, 2026-11-26): once flush, a charger whose front edge doesn't reach the centre of the target edge
     * slides along that edge towards the centre until it touches it, or as far as it has room (roomError). Not movement,
     * so slowing terrain doesn't limit it.
     */
    /** Length (px) of the stretch where the front edge of `u` at `pose` lies along the target edge a-b. */
    function sharedEdge(s, u, pose, a, b) {
        const [f0, f1] = rect({ ...u, ...pose }), d = sub(b, a), l = Math.hypot(d.x, d.y) || 1, dir = { x: d.x / l, y: d.y / l };
        const t0 = dot(sub(f0, a), dir), t1 = dot(sub(f1, a), dir);
        return Math.max(0, Math.min(l, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)));
    }
    function slideToCentre(s, u, target, edge, pose) {
        const t = rect(target), a = t[edge], b = t[(edge + 1) % 4], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const [f0, f1] = rect({ ...u, ...pose }), w = Math.hypot(f1.x - f0.x, f1.y - f0.y) || 1, dir = { x: (f1.x - f0.x) / w, y: (f1.y - f0.y) / w };
        const along = dot(sub(m, f0), dir), need = along < 0 ? along : along > w ? along - w : 0;
        if (Math.abs(need) < 1e-6) return pose;
        const at = d => ({ ...pose, x: pose.x + dir.x * d, y: pose.y + dir.y * d });
        if (!roomError(s, u, at(need), target.id)) {
            // Clear at the end: check the way there too (small steps, so nothing thin is slid through).
            let ok = true;
            for (let k = 1; k < 40 && ok; k++) ok = !roomError(s, u, at(need * k / 40), target.id);
            if (ok) return at(need);
        }
        // Blocked: go as far as there is room, to within 0.05 px.
        let lo = 0, hi = Math.abs(need), sign = Math.sign(need);
        for (let d = 0.5; d < hi; d += 0.5) if (roomError(s, u, at(sign * d), target.id)) { hi = d; break; } else lo = d;
        while (hi - lo > 0.05) { const mid = (lo + hi) / 2; if (roomError(s, u, at(sign * mid), target.id)) hi = mid; else lo = mid; }
        return at(sign * lo);
    }
    /**
     * V5.2 Withdraw (rulebook, designer 2026-11-29): only the Master Tactician's unit, touching just one enemy. Align its
     * front edge flush against the enemy edge it touches, centred on the midpoint of where the two meet. If that position
     * touches anything but that enemy (or overlaps it), it can't Withdraw. Then March backwards (half Pace) as far as it
     * can. App's reading: straight back, and it must end out of contact, else it can't Withdraw. The designer's earlier
     * option of facing away and marching forwards at full Pace (2026-11-27) is withdrawn: facing 'away' is refused.
     * Like any move, the march back may pass through a friend in loose formation (moveLimitV5).
     * Returns { angle, x, y, distance, enemyId, facing, reason } (reason '' if it may; x, y, angle are the lined-up pose).
     */
    function withdrawPlan(s, u, act, enemyId, facing = 'towards') {
        const no = reason => ({ angle: null, reason });
        if (!v5Rules(s)) return no('There is no Withdraw in these rules.');
        if (noPivotCharge(s)) return no('There is no Withdraw in these rules.');
        if (v53Rules(s)) return no('In V5.3 a Withdraw is a March: move or pivot the unit out of contact.');
        if (facing === 'away') return no('A Withdraw faces the enemy and marches backwards: it can’t turn away.');
        if (act.action || act.moved || act.pivots) return no('A Withdraw is the unit’s whole action.');
        const contact = enemiesTouching(s, u);
        if (!contact.length) return no('Only an engaged unit can Withdraw.');
        if (u.owner !== s.master) return no('Only the Master Tactician’s units can Withdraw.');
        if (contact.length > 1) return no('A unit touching more than one enemy can’t Withdraw.');
        const e = contact[0];
        if (enemyId && enemyId !== e.id) return no('Withdraw from the enemy this unit is touching.');
        // The enemy's edge it touches; at a corner, the edge facing it most squarely.
        const er = rect(e), me = rect(u), ec = centre(e), away = sub(centre(u), ec);
        let n = null, best = -Infinity, side = null;
        for (let i = 0; i < 4; i++) {
            const a = er[i], b = er[(i + 1) % 4];
            if (!touchingPolys([a, b], me)) continue;
            const out = sub({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ec), l = Math.hypot(out.x, out.y) || 1, d = dot(out, away) / l;
            if (d > best) { best = d; n = { x: out.x / l, y: out.y / l }; side = [a, b]; }
        }
        if (!n) return no(`Can’t tell which edge of ${e.name} it touches.`);
        const turnAway = facing === 'away', want = Math.atan2(-n.x, n.y) * 180 / Math.PI + (turnAway ? 180 : 0);
        const angle = u.angle + (((want - u.angle) % 360 + 540) % 360 - 180);
        // Where the two meet, along the enemy edge: this unit's corners on it, and its ends that touch this unit.
        const [ea, eb] = side, ed = sub(eb, ea), el2 = dot(ed, ed) || 1, onMe = q => me.some((c, i) => pointSeg(q, c, me[(i + 1) % 4]) <= TOUCH);
        const params = [...me.filter(c => pointSeg(c, ea, eb) <= TOUCH).map(c => Math.max(0, Math.min(1, dot(sub(c, ea), ed) / el2))),
            ...(onMe(ea) ? [0] : []), ...(onMe(eb) ? [1] : [])];
        const mid = params.length ? (Math.min(...params) + Math.max(...params)) / 2 : 0.5, M = { x: ea.x + ed.x * mid, y: ea.y + ed.y * mid };
        // Front (or rear) edge centre on M, so the unit's centre is half its depth out along n either way.
        const turned = { ...u, angle, x: M.x + n.x * u.h / 2 - u.w / 2, y: M.y + n.y * u.h / 2 - u.h / 2 }, poly = rect(turned);
        if (poly.some(q => q.x <= TOUCH || q.y <= TOUCH || q.x >= s.width - TOUCH || q.y >= s.height - TOUCH)) return no('No room to line up against the enemy: it would touch the battlefield’s edge.');
        for (const t of s.terrain) if (trait(t, 'impassable') && satGap(poly, disc(t)) <= TOUCH) return no(`No room to line up against the enemy: it would touch the ${t.type}.`);
        for (const o of live(s)) {
            if (o.id === u.id) continue;
            if (o.id === e.id ? overlapping(poly, rect(o)) : polyDist(poly, rect(o)) <= TOUCH) return no(`No room to line up against the enemy: it would ${o.id === e.id ? 'overlap' : 'touch'} ${o.name}.`);
        }
        const lim = moveLimitV5(s, turned, { ...act, action: 'move', withdraw: true }, !turnAway), f = forwardOf(turned), sign = turnAway ? 1 : -1;
        const end = { ...turned, x: turned.x + sign * f.x * lim.max * PX, y: turned.y + sign * f.y * lim.max * PX };
        if (!(lim.max > 0) || enemiesTouching(s, end).length) return no(`There isn’t room to march ${turnAway ? 'away' : 'backwards'} out of contact.`);
        return { angle, x: turned.x, y: turned.y, distance: lim.max, enemyId: e.id, facing: turnAway ? 'away' : 'towards', reason: '' };
    }

    const pivotCache = new Map();
    /** Largest legal pivot (degrees) anticlockwise and clockwise. */
    function pivotLimit(s, u, act, reform = false) {
        const lim = pivotScan(s, u, act, reform);
        if (reform || !lim.remaining || ignoresSlowing(s, u) || act.moved <= SLOW_IN + 1e-6) return lim;
        const hills = startHills(s, u, act);
        if (!s.terrain.some(t => slows(s, t, hills) && centreGap(u, t) < 1)) return lim;
        // Already moved more than 4": the turn must stop before the card would overlap slowing terrain.
        const clear = (sign, max, originalBlocker) => {
            for (let k = 0; k < max; k++) {
                const pose = { ...u, angle: u.angle + sign * (k + 1) };
                const blocker = s.terrain.find(t => slows(s, t, hills) && inFeature(pose, t));
                if (blocker) return [k, blocker];
            }
            return [max, originalBlocker];
        };
        const [left, leftBlocker] = clear(-1, lim.left, lim.leftBlocker);
        const [right, rightBlocker] = clear(1, lim.right, lim.rightBlocker);
        return { ...lim, left, right, leftBlocker, rightBlocker,
            reason: left || right ? lim.reason : 'Slowing terrain limits this Move to 4 inches; there isn’t room to turn without entering it.' };
    }
    function pivotScan(s, u, act, reform) {
        const none = why => ({ left: 0, right: 0, remaining: 0, usesAction: false, reason: why });
        if (act.charged) return none('A unit that charged can’t pivot for the rest of its activation.');
        // V5: a Reform is picked up and put down, so only where it ends matters: every obstacle is 'soft' for it.
        const through = pivotThrough(s) || (reform && v5Rules(s));
        const canStartInContact = s.rules === 'v3' && !reform && u.owner === s.master;
        const contact = enemiesTouching(s, u);
        if (v5Rules(s)) {
            // V5.1: an engaged unit (touching any enemy) can only Strike, or Withdraw.
            // V5.3: or March out of contact (freeWithdraw), which may turn away from what it touches.
            if (contact.length && !freeWithdraw(s, u, act)) return none(engagedText(s, u));
        } else if (v4Rules(s)) {
            // Held by an enemy's front: no Manoeuvre, except the Master Tactician's moving backwards, which may pivot as
            // usual where it has room (designer, 2026-11-25). Contact with flanks or rears doesn't stop a pivot (turning
            // into them does).
            if (frontHeld(s, u) && u.owner !== s.master) return none('Touching an enemy’s front: this unit can’t Manoeuvre.');
        } else if (!act.overlap && !canStartInContact && contact.length) return none('A unit touching an enemy can’t pivot.');
        let remaining, usesAction, maxDeg = 90;
        if (reform) {
            // Reform: the activation's action, one turn of any size.
            if (!reformAction(s)) return none('Reform is not in these rules.');
            if (act.action) return none('This unit has already used its action.');
            remaining = 1; usesAction = true; maxDeg = 180;
        } else if (reformRules(s)) {
            // Pivots belong to a Move: available before the action is chosen (they start a Move) or during one.
            // V5.2: also in a March after a Shoot; a Shoot after a March ends it.
            if (act.marchDone) return none('This unit has shot, which ended its March.');
            if (act.action && act.action !== 'move' && !(v5Rules(s) && act.action === 'shoot')) return none('Pivots are only allowed as part of a Move.');
            usesAction = false; remaining = Math.max(0, pivotsAllowed(s, u, act) - act.pivots);
        } else {
            const used = act.pivots, free = u.mobility - used;
            usesAction = free <= 0 && !act.action;
            remaining = Math.max(0, pivotAllowance(u, act) - used) + (usesAction ? 1 : 0);
        }
        if (remaining <= 0) return none('No pivots left.');
        // Sampling every degree with half a pixel of clearance is conservative: no point of a unit moves
        // more than 0.4 px between a sample and the midpoint to the next, so nothing can be passed through.
        const obstacles = [...live(s).filter(o => o.id !== u.id && centreGap(u, o) < PIVOT_CLEARANCE),
            ...s.terrain.filter(t => trait(t, 'impassable') && centreGap(u, t) < PIVOT_CLEARANCE)];
        const polygons = obstacles.map(shape);
        // Soft obstacles may be turned through but not stopped on: all of them in V3, none otherwise.
        const soft = obstacles.map(() => through);
        const anySoft = soft.some(Boolean);
        // V4: something already touching may be turned away from; only pushing into it is making contact. The usual
        // clearance would block both ways, so those are tested for overlap instead.
        // V5.3 Withdraw: the same for the enemies it is touching.
        const turnAway = i => v4Only(s) || (v53Rules(s) && contact.includes(obstacles[i]));
        const start = rect(u), limitOf = polygons.map((o, i) => turnAway(i) && gapBelow(start, o, PIVOT_CLEARANCE) ? -TOUCH : PIVOT_CLEARANCE);
        const c0 = centre(u), r0 = reach(u) + PIVOT_CLEARANCE;
        const nearEdge = c0.x < r0 || c0.y < r0 || c0.x > s.width - r0 || c0.y > s.height - r0;
        if (!obstacles.length && !nearEdge) return { left: maxDeg, right: maxDeg, remaining, usesAction, reason: '' };
        // The scan depends only on this geometry, which the AI meets many times over: keep its answer.
        let key = `${through ? 'T' : ''}${v4Only(s) ? '4' : ''}${maxDeg},${s.width},${s.height},${u.x},${u.y},${u.w},${u.h},${u.angle}`;
        polygons.forEach((o, i) => { key += `|${soft[i] ? 's' : ''}${limitOf[i] < 0 ? 't' : ''}${o.length}:${o[0].x},${o[0].y},${o[1].x},${o[1].y},${o[2].x},${o[2].y}`; });
        let limits = pivotCache.get(key);
        if (!limits) {
            const probe = { x: u.x, y: u.y, w: u.w, h: u.h, angle: u.angle };
            const scan = sign => {
                // Soft obstacles (all of them in V3) are passed through, recording the facings where the unit would
                // overlap; anything else stops the turn.
                let last = 0, open = null;
                const spans = [];
                for (let k = 0; k < maxDeg; k++) {
                    const poly = rect(probe, u.angle + sign * (k + 1));
                    let hit = null;
                    if (nearEdge && poly.some(p => p.x < PIVOT_CLEARANCE || p.y < PIVOT_CLEARANCE || p.x > s.width - PIVOT_CLEARANCE || p.y > s.height - PIVOT_CLEARANCE)) hit = 'edge';
                    if (hit === null) {
                        const index = polygons.findIndex((o, i) => !soft[i] && gapBelow(poly, o, limitOf[i]));
                        if (index !== -1) hit = index;
                    }
                    if (hit !== null && !through) {
                        if (open) spans.push(open);
                        return [last, hit, spans];
                    }
                    if (hit === null && anySoft) { const index = polygons.findIndex((o, i) => soft[i] && gapBelow(poly, o, PIVOT_CLEARANCE)); if (index !== -1) hit = index; }
                    if (hit === null) { if (open) { spans.push(open); open = null; } last = k + 1; continue; }
                    if (open) open.to = k + 1; else open = { from: k + 1, to: k + 1, hit };
                }
                if (open) spans.push(open);
                return [last, spans.length ? spans[0].hit : null, spans];
            };
            limits = [scan(-1), scan(1)];
            if (pivotCache.size > 50000) pivotCache.clear();
            pivotCache.set(key, limits);
        }
        const [[clearLeft, li, ls], [clearRight, ri, rs]] = limits;
        // V3: with another pivot to follow, this one may end overlapping (pivotEndError checks it can finish clear).
        const chain = through && remaining >= 2, left = chain ? maxDeg : clearLeft, right = chain ? maxDeg : clearRight;
        const blocker = index => index === 'edge' ? 'edge' : (obstacles[index] || null);
        // Only spans short of the farthest clear facing matter: they are facings the turn passes through.
        const spans = (list, max) => (list || []).filter(b => b.from < max).map(b => ({ from: b.from, to: b.to, blocker: blocker(b.hit) }));
        return { left, right, leftBlocker: blocker(li), rightBlocker: blocker(ri), remaining, usesAction,
            ...(through || anySoft ? { chain, blocked: { left: spans(ls, left), right: spans(rs, right) } } : {}),
            reason: left || right ? '' : 'There isn’t room to turn here.' };
    }

    /** What the unit would overlap (with pivot clearance) at this facing: a unit, a terrain feature, 'edge' or null. */
    function overlapAt(s, u, angle) {
        const poly = rect(u, angle);
        if (poly.some(p => p.x < PIVOT_CLEARANCE || p.y < PIVOT_CLEARANCE || p.x > s.width - PIVOT_CLEARANCE || p.y > s.height - PIVOT_CLEARANCE)) return 'edge';
        for (const o of live(s)) if (o.id !== u.id && centreGap(u, o) < PIVOT_CLEARANCE && gapBelow(poly, rect(o), PIVOT_CLEARANCE)) return o;
        for (const t of s.terrain) if (trait(t, 'impassable') && centreGap(u, t) < PIVOT_CLEARANCE && gapBelow(poly, disc(t), PIVOT_CLEARANCE)) return t;
        return null;
    }
    const obstacleLabel = b => b === 'edge' ? 'the battlefield’s edge' : b?.name || b?.type || 'an obstacle';
    /**
     * V3: a run of pivots may pass through anything, but the facing after the last one must be clear.
     * A pivot may end overlapping only if a later pivot can still reach a clear facing.
     */
    function pivotEndError(s, u, lim, deg) {
        if (!pivotThrough(s)) return '';
        const angle = u.angle + deg, blocker = overlapAt(s, u, angle);
        if (!blocker) return '';
        const more = lim.remaining - 1, reach = 90 * more;
        if (more < 1) return `A unit can pivot through ${obstacleLabel(blocker)} but can’t finish its pivots overlapping it.`;
        // Turning back to where the run started is usually clear, so try that first.
        if (Math.abs(deg) <= reach + 1e-6 && !overlapAt(s, u, u.angle)) return '';
        for (let k = 1; k <= reach; k++) if (!overlapAt(s, u, angle - k) || !overlapAt(s, u, angle + k)) return '';
        return `There’s no room to finish pivoting clear of ${obstacleLabel(blocker)}.`;
    }
    /** The overlap span (if any) that would stop a turn of `deg` from ending there. Samples are whole degrees. */
    function pivotOverlap(lim, deg) {
        if (lim?.chain) return null;
        const a = Math.abs(deg);
        return (lim?.blocked?.[deg < 0 ? 'left' : 'right'] || []).find(b => a > b.from - 1 + 1e-6 && a < b.to + 1 - 1e-6) || null;
    }
    function pivotAllowed(lim, deg) {
        return Math.abs(deg) <= (deg < 0 ? lim.left : lim.right) + 1e-6 && !pivotOverlap(lim, deg);
    }
    /** The legal turn nearest `deg` on the same side (0 if none). */
    function nearestPivot(lim, deg) {
        const sign = deg < 0 ? -1 : 1, max = sign < 0 ? lim.left : lim.right;
        let a = Math.min(Math.abs(deg), max);
        const span = pivotOverlap(lim, sign * a);
        if (span) {
            const before = span.from - 1, after = span.to + 1;
            a = after <= max && after - a < a - before ? after : before;
        }
        return sign * a;
    }

    const shotError = (s, u, v) => shotCheck(s, u, v).reason;
    function shotCheck(s, u, v) {
        if (!(u.shoot > 0)) return { reason: 'This unit can’t shoot.' };
        if (spent(s, u)) return { reason: SPENT_TEXT };
        if (enemiesTouching(s, u).length) return { reason: 'A unit touching an enemy can’t shoot.' };
        if (enemiesTouching(s, v).length) return { reason: 'Target is in contact with one of your units.' };
        const arc = firingArc(u), target = rect(v), { origin } = arc;
        const outsideArc = shotArcError(s, u, v);
        if (outsideArc) return { reason: outsideArc };
        const high = inTrait(s, u, 'elevated');
        const blockers = [
            // V4: no firing arc, but a sight line may not pass through the shooter itself (so none goes backwards).
            ...(v4Rules(s) ? [{ poly: rect(u), what: 'the shooter itself', piece: u, c: centre(u), r: reach(u) }] : []),
            ...(high ? [] : live(s).filter(o => o.id !== u.id && o.id !== v.id).map(o => ({ poly: rect(o), what: o.name, piece: o, c: centre(o), r: reach(o) }))),
            ...s.terrain.filter(t => trait(t, 'concealing') || (trait(t, 'elevated') && !inFeature(u, t) && !inFeature(v, t)))
                .map(t => ({ poly: disc(t), what: t.type, piece: t, c: centre(t), r: reach(t) }))
        ];
        // The fan of triangles from the firing point to each target edge covers every sight line.
        // A blocker lies inside its circle, so one whose circle clears a triangle cannot overlap it (same answer, cheaper).
        const fan = [0, 1, 2, 3].map(i => [origin, target[i], target[(i + 1) % 4]]);
        const inFan = b => fan.some(tri => pointTriangleGap(b.c, tri) <= b.r + 1e-6 && overlapping(tri, b.poly));
        if (!v3Rules(s)) {
            const b = blockers.find(inFan);
            return b ? { reason: `Line of sight blocked by ${b.what}.`, blocker: b.piece } : { reason: '' };
        }
        // V3: one clear straight line to the centre of any target edge the shooter can see is enough.
        // The target blocks too, so only edges facing the shooter count: an edge faces it when the
        // firing point lies outside that edge's line (an edge seen exactly side-on doesn't count).
        const hiding = blockers.filter(inFan);
        const tc = centre(v), facing = [0, 1, 2, 3].map(i => ({ x: (target[i].x + target[(i + 1) % 4].x) / 2, y: (target[i].y + target[(i + 1) % 4].y) / 2 }))
            .filter(q => dot(sub(origin, q), sub(q, tc)) > 1e-6);
        // V4: Range is measured along that same line, so the edge centre must also be within range.
        const mids = v4Rules(s) ? facing.filter(q => Math.hypot(q.x - origin.x, q.y - origin.y) <= arc.radius + TOUCH) : facing;
        if (!mids.length && facing.length) return { reason: 'Out of range: no edge centre it can see is within range.' };
        if (mids.some(q => !hiding.some(b => overlapping([origin, q], b.poly)))) return { reason: '' };
        if (!hiding.length) return { reason: 'Line of sight blocked by the target itself.' };
        return { reason: `Line of sight blocked by ${hiding[0].what}.`, blocker: hiding[0].piece };
    }

    function firingArc(u) {
        const [a, b] = rect(u);
        return {
            origin: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            forward: forwardOf(u), radius: u.range * PX
        };
    }

    /**
     * The cheap part of a shot check. V4 (designer, 2026-11-25) drops the rule that the whole target must be in front
     * of the shooter: only the sight line counts, so here just the range to the nearest point (the exact range check,
     * to an edge centre, is in shotCheck).
     */
    function shotArcError(s, u, v) {
        const arc = firingArc(u), target = rect(v);
        if (!v4Rules(s)) return firingArcError(arc, target);
        return target.every((q, i) => pointSeg(arc.origin, q, target[(i + 1) % 4]) > arc.radius + TOUCH) ? 'Out of range.' : '';
    }
    function firingArcError({ origin, forward, radius }, target) {
        if (target.some(q => dot(sub(q, origin), forward) < -TOUCH)) return 'Target isn’t entirely in front of the shooter.';
        if (target.every((q, i) => pointSeg(origin, q, target[(i + 1) % 4]) > radius + TOUCH)) return 'Out of range.';
        return '';
    }

    function touchesFlank(a, enemy) {
        const p = rect(a), e = rect(enemy), trim = (from, to) => { const d = sub(to, from), l = Math.hypot(d.x, d.y) || 1; return { x: from.x + d.x / l, y: from.y + d.y / l }; };
        // The front corners belong to the front, so the side edges start just behind them.
        const flank = [[trim(p[1], p[2]), p[2]], [p[2], p[3]], [p[3], trim(p[0], p[3])]];
        return flank.some(seg => touchingPolys(seg, e));
    }
    /**
     * True when an enemy touches the front edge (corners included) of unit a. A unit lying flush
     * alongside touches only a front corner from the side; it counts only if part of it is ahead of the front.
     */
    function touchesFront(a, enemy) {
        const p = rect(a), e = rect(enemy), f = forwardOf(a);
        return touchingPolys([p[0], p[1]], e) && e.some(q => dot(sub(q, p[0]), f) > TOUCH);
    }
    const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    /** Do segments pq and ab meet (end points included)? */
    function segmentsMeet(p, q, a, b) {
        const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b), e = 1e-9;
        if (((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))) return true;
        return pointSeg(p, a, b) <= TOUCH || pointSeg(q, a, b) <= TOUCH || pointSeg(a, p, q) <= TOUCH || pointSeg(b, p, q) <= TOUCH;
    }
    /**
     * V4 (rules doc, 2026-11-25): at the very start of the charger's Manoeuvre, draw a line from the centre of its front
     * edge to the centre of the target. If it passes through the target's front edge (corners included), the charger may
     * only make contact with that front edge.
     */
    function lineThroughFront(u, target) {
        const [a, b] = rect(u), t = rect(target);
        return segmentsMeet({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, centre(target), t[0], t[1]);
    }
    const chargeFrontOnly = (s, u, target) => v4Only(s) && lineThroughFront(u, target);
    // V3: a unit can only strike (and so only charge) enemies touching its front. V4: any enemy it touches.
    const canStrikeAt = (s, u, v) => touching(u, v) && (s.rules !== 'v3' || touchesFront(u, v));
    /** V4: enemy y's front edge (corners included) touches the flank of unit x. */
    const flanksWithFront = (y, x) => touchesFront(y, x) && touchesFlank(x, y);
    /**
     * V4: a unit is Shaken while an enemy's front edge touches its flank and that enemy is not touching another unit of
     * the Shaken unit's side (any contact counts: front, flank or rear). Designer, 2026-11-21 (replaces "unless that enemy
     * is Shaken itself").
     */
    const flankShaken = (s, u) => v4Rules(s) && enemiesTouching(s, u).some(y => flanksWithFront(y, u)
        && !live(s).some(o => o.owner === u.owner && o.id !== u.id && !o.camp && touching(o, y)));
    // V5.3+ (designer, 2026-12-03) made a unit in rough (slowing) terrain Shaken; withdrawn 2026-12-05.
    /** Length (px) of the part of segment a0-a1 lying within `tol` of segment b0-b1. */
    function nearLength(a0, a1, b0, b1, tol) {
        const at = t => ({ x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t }), f = t => pointSeg(at(t), b0, b1);
        let lo = 0, hi = 1;
        for (let k = 0; k < 60; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (f(m1) <= f(m2)) hi = m2; else lo = m1; }
        const tm = (lo + hi) / 2;
        if (f(tm) > tol) return 0;
        const edge = (inside, outside) => { for (let k = 0; k < 40; k++) { const m = (inside + outside) / 2; if (f(m) <= tol) inside = m; else outside = m; } return inside; };
        const tl = f(0) <= tol ? 0 : edge(tm, 0), tr = f(1) <= tol ? 1 : edge(tm, 1);
        return (tr - tl) * Math.hypot(a1.x - a0.x, a1.y - a0.y);
    }
    /**
     * V5.3 Multi-Edge: the edges of `u` that enemy y's front meets ([] if y's front doesn't touch u). Where they share a
     * stretch of an edge, that edge (so a front flush along a flank counts on the flank, even though it also covers both
     * of u's corners). Where they meet only at a point: the edge it lies on, or at a corner of u both edges that join there
     * (designer 2026-12-08). With `frontRear` (option 2, tried the same day), a corner point counts as the front for a
     * front corner and the rear for a rear corner.
     */
    function frontContactEdges(y, u, frontRear = false) {
        if (!touchesFront(y, u)) return [];
        const p = rect(u), [f0, f1] = rect(y), tol = 0.1, STRETCH = 0.5;
        let best = -1, longest = STRETCH;
        const touched = [];
        for (let i = 0; i < 4; i++) {
            const a = p[i], b = p[(i + 1) % 4];
            if (!touchingPolys([f0, f1], [a, b])) continue;
            touched.push(i);
            const len = Math.max(nearLength(f0, f1, a, b, tol), nearLength(a, b, f0, f1, tol));
            if (len > longest) { longest = len; best = i; }
        }
        if (best >= 0) return [best];
        if (!frontRear || touched.length < 2) return touched;
        return [touched.includes(0) ? 0 : touched.includes(2) ? 2 : touched[0]];
    }
    /** One edge for a contact (corners: the front or rear, as option 2), or -1. For reports and tools. */
    const frontContactEdge = (y, u) => frontContactEdges(y, u, true)[0] ?? -1;
    /**
     * V5.3 Multi-Edge: the enemy fronts on u that count, each with the edges it touches (an enemy another of u's side touches
     * with its front is ignored). s.cornerRule === 'frontRear' counts a corner as the front or rear edge (option 2).
     */
    function multiEdgeHolders(s, u) {
        const out = [], frontRear = s.cornerRule === 'frontRear';
        for (const y of enemiesTouching(s, u)) {
            const edges = frontContactEdges(y, u, frontRear);
            if (!edges.length) continue;
            if (live(s).some(o => o.owner === u.owner && o.id !== u.id && !o.camp && touchesFront(o, y))) continue;
            out.push({ id: y.id, edges });
        }
        return out;
    }
    /**
     * V5.3 Multi-Edge Shaken (designer 2026-12-08): two or more counted enemy fronts touch the unit, unless one edge (its
     * corners included) is touched by all of them, i.e. two of its edges are attacked at once. A corner contact counts on
     * both edges of that corner (frontContactEdges). Readings tried the same day, kept for comparison (no UI):
     * s.cornerRule === 'anyEdges' (option 1: Shaken if the fronts touch two or more edges between them) and 'frontRear'
     * (option 2: a corner contact counts as the front for a front corner, the rear for a rear corner).
     */
    function multiEdgeShaken(s, u) {
        const held = multiEdgeHolders(s, u);
        if (held.length < 2) return false;
        if (s.cornerRule === 'anyEdges' || s.cornerRule === 'frontRear') return new Set(held.flatMap(h => h.edges)).size >= 2;
        return ![0, 1, 2, 3].some(e => held.every(h => h.edges.includes(e)));
    }
    const shaken = (s, u) => (multiEdge(s) ? multiEdgeShaken(s, u) : flankShaken(s, u));
    // A charge's free strike is against the unit it charged; V5.3 Multi-Edge (designer, 2026-12-09) declares no target,
    // so the free strike may be against any enemy the charger touches (and can strike). V5.3 No-Pivot Charge: every enemy
    // it ends touching was charged, so the same.
    const chargeTargetOnly = (s, act) => Boolean(act.freeStrike && act.chargeTarget) && !multiEdge(s) && !noPivotCharge(s);
    /** V4: an enemy's front edge (corners included) touches this unit. */
    const frontHeld = (s, u) => enemiesTouching(s, u).some(e => touchesFront(e, u));
    const SHAKEN_TEXT = 'This unit is Shaken: an enemy’s front is touching its flank, so it can’t strike.';
    const shakenText = s => (multiEdge(s) ? 'This unit is Shaken: enemy fronts attack two of its edges at once, so it can’t strike.' : SHAKEN_TEXT);
    function outflanked(s, a) {
        return enemiesTouching(s, a).some(e => touchesFlank(a, e) && !live(s).some(o => o.owner === a.owner && o.id !== a.id && !o.camp && touching(o, e)));
    }

    const distCache = new Map();
    /**
     * Exact probabilities of causing 0, 1, 2... strain with `pool` dice needing `tn`+ (with `explode`, each 6 rolls a bonus
     * die; not in V4). With `reroll` (V5 flank strikes, no bonus dice), each miss is rolled once more.
     */
    function strainDist(pool, tn, explode = true, reroll = false) {
        const key = `${pool},${tn},${explode ? 1 : 0},${reroll ? 1 : 0}`;
        if (distCache.has(key)) return distCache.get(key);
        const p = (7 - tn) / 6, hit = reroll ? p + (1 - p) * p : p;
        const one = explode ? [(tn - 1) / 6, (6 - tn) / 6 + (1 - p) / 6, p / 6] : [1 - hit, hit];
        let dist = [1];
        for (let i = 0; i < pool; i++) { const next = Array(dist.length + one.length - 1).fill(0); dist.forEach((p, k) => one.forEach((q, j) => { next[k + j] += p * q; })); dist = next; }
        distCache.set(key, dist);
        return dist;
    }
    /** Dice pool, target number and odds for an attack, without rolling. */
    function attackPreview(s, attackerId, targetId, kind, startHigh = null) {
        const u = unitById(s, attackerId), v = unitById(s, targetId), shooting = kind === 'shoot', mods = [];
        // V3 has no combat modifiers: the pool is the unit's stat.
        if (!v3Rules(s)) {
        if (outflanked(s, v)) mods.push({ label: 'Target outflanked', dice: FLANK_DICE });
        if (outflanked(s, u)) mods.push({ label: 'Attacker outflanked', dice: -FLANK_DICE });
        const high = startHigh === null ? inTrait(s, u, 'elevated') : startHigh, targetHigh = inTrait(s, v, 'elevated');
        if (high && !targetHigh) mods.push({ label: 'Attacker higher', dice: 1 });
        if (!high && targetHigh) mods.push({ label: 'Attacker lower', dice: -1 });
        const unmarked = shooting ? 0 : unmarkedStrikeDice(s, v.activated);
        if (unmarked) mods.push({ label: 'Target has no command marker', dice: unmarked });
        }
        const base = shooting ? u.shoot : u.melee, pool = Math.max(1, base + mods.reduce((n, m) => n + m.dice, 0));
        let tn = v.defence, tnNote = '';
        if (shooting ? u.shootAP : u.meleeAP) { if (tn > 3) { tn = 3; tnNote = 'Armour-piercing'; } }
        // V5 (designer, 2026-11-26, replacing "needs 3s"): striking the target's flank (anything but its front edge and
        // front corners) rerolls each miss once.
        // V5.3+ (designer, 2026-12-03, replacing the flank reroll): any attack, shot or strike, on a Shaken target rerolls
        // each miss once. (From 2026-12-03 to 12-05 a target below a striker on high ground also counted as Shaken.)
        let reroll, rerollNote = '';
        if (v53Rules(s)) {
            reroll = shaken(s, v);
            if (reroll) rerollNote = 'Target Shaken: misses rerolled once';
        } else {
            reroll = !shooting && v5Rules(s) && touchesFlank(v, u);
            if (reroll) rerollNote = 'Flank attack: misses rerolled once';
        }
        if (shooting && v.defenceStar) { tn = 6; tnNote = 'Loose formation'; }
        tn = Math.max(2, Math.min(6, tn));
        // Exact strain distribution: each die scores 0, 1, or (on a 6) 1 plus a bonus die.
        const dist = strainDist(pool, tn, explodingSixes(s), reroll);
        const need = ROUT_STRAIN - v.strain;
        return { kind, base, pool, mods, tn, tnNote, reroll, rerollNote, dist, expected: dist.reduce((n, p, k) => n + p * k, 0),
            routChance: dist.reduce((n, p, k) => n + (k >= need ? p : 0), 0), need };
    }

    /** V5: a Withdraw has turned the unit but it hasn't yet marched out of contact (so the activation can't end). */
    const withdrawUnfinished = s => Boolean(s.activation?.withdraw) && enemiesTouching(s, unitById(s, s.activation.unitId)).length > 0;
    /** V5: the enemies this unit could Withdraw from, and if none, why not (for the panel). */
    function withdrawOptions(s, u, act, contact) {
        if (!v5Rules(s) || !contact.length) return { withdraw: [], withdrawAway: [], withdrawWhy: '' };
        // V5.3: no Withdraw order; the unit just Marches out of contact (freeWithdraw).
        if (v53Rules(s)) return { withdraw: [], withdrawAway: [], withdrawWhy: '', withdrawFree: freeWithdraw(s, u, act) };
        // withdrawAway stays (always empty) for callers written when a Withdraw could also turn away (2026-11-27 to 11-29).
        const plans = contact.map(e => ({ id: e.id, plan: withdrawPlan(s, u, act, e.id) }));
        const ok = plans.filter(p => !p.plan.reason).map(p => p.id);
        return { withdraw: ok, withdrawAway: [], withdrawWhy: ok.length || act.action ? '' : plans[0].plan.reason };
    }
    /** Everything the acting player could do with this unit now (for UI and AI). */
    function unitOptions(s, unitId) {
        const u = unitById(s, unitId), off = why => ({ canAct: false, reason: why });
        if (!u || !u.owner) return off('');
        if (s.phase !== 'command') return off('');
        const p = activePlayer(s);
        if (u.owner !== p) return off(`It is ${label(p)}’s turn.`);
        let act = s.activation;
        if (act && act.unitId !== u.id) return off(`Finish ${unitById(s, act.unitId).name}’s activation first.`);
        if (!act) {
            if (u.activated) return off('Already activated this round.');
            if (s.commands[p] < 1) return off('No commands left.');
            act = newActivation(u.id);
        }
        return optionsWith(s, u, act);
    }
    function optionsWith(s, u, act) {
        const actionFree = !act.action, contact = enemiesTouching(s, u);
        const targetsFor = kind => live(s).filter(v => v.owner !== u.owner).map(v => {
            const check = kind === 'shoot' ? shotCheck(s, u, v) : { reason: canStrikeAt(s, u, v) ? '' : touching(u, v) ? 'Not touching this unit’s front.' : 'Not in contact.' };
            return { id: v.id, ok: !check.reason, ...check, preview: check.reason ? null : attackPreview(s, u.id, v.id, kind, kind === 'strike' && act.freeStrike ? act.startHigh : null) };
        });
        const canShoot = canShootNow(s, u, act) && u.shoot > 0 && !contact.length && !spent(s, u);
        const canStrike = (actionFree || act.freeStrike) && contact.length > 0 && !spent(s, u) && !shaken(s, u);
        const onlyTarget = t => !chargeTargetOnly(s, act) || t.id === act.chargeTarget;
        return {
            canAct: true, reason: '', activated: Boolean(s.activation), activation: act,
            forward: moveLimit(s, u, act, false), backward: moveLimit(s, u, act, true), pivot: pivotLimit(s, u, act),
            reform: reformAction(s) ? pivotLimit(s, u, act, true) : null, rules: s.rules || 'classic',
            shoot: canShoot ? targetsFor('shoot') : [], strike: canStrike ? targetsFor('strike').filter(t => t.ok && onlyTarget(t)) : [],
            ...withdrawOptions(s, u, act, contact), engaged: contact.length > 0,
            freeStrike: act.freeStrike, canRally: actionFree && u.strain > 0 && rallyAllowed(s), actionFree, inContact: contact.length > 0,
            shaken: contact.length > 0 && shaken(s, u), shakenReason: shaken(s, u) ? shakenText(s, u) : ''
        };
    }

    // ---------- command phase ----------
    /** Routs that lose the battle: a side loses when it is down to 3 units or half its starting size, whichever is lower. */
    // V5.3 Camps: routs don't decide the battle; only a side with no units left loses that way.
    // V5.5: a side loses when it is down to 4 units.
    function routsToLose(s, p) { const n = s.starting[p]; return campRules(s) ? n : v55Rules(s) ? Math.max(1, n - 4) : n - Math.min(3, Math.floor(n / 2)); }
    function applyStrain(s, target, amount) {
        target.strain += amount;
        if (target.strain < ROUT_STRAIN) return;
        const p = target.owner;
        if (target.camp) {
            // V5.3 Camps: a destroyed camp loses the battle at once.
            s.units = s.units.filter(u => u.id !== target.id);
            s.winner = other(p); s.winBy = 'camp'; s.phase = 'finished'; s.activation = null;
            log(s, `${label(p)}’s camp is destroyed!`); log(s, `${label(s.winner)} wins the battle!`);
            emit(s, { type: 'rout', unitId: target.id, name: target.name, owner: p, x: target.x + target.w / 2, y: target.y + target.h / 2 });
            emit(s, { type: 'victory', winner: s.winner, by: 'camp' });
            return;
        }
        s.units = s.units.filter(u => u.id !== target.id); s.routed[p] += 1;
        log(s, `${target.name} routs!`); emit(s, { type: 'rout', unitId: target.id, name: target.name, owner: p, x: target.x + target.w / 2, y: target.y + target.h / 2 });
        if (s.routed[p] >= routsToLose(s, p)) {
            s.winner = other(p); s.winBy = 'rout'; s.phase = 'finished'; s.activation = null;
            log(s, `${label(s.winner)} wins the battle!`); emit(s, { type: 'victory', winner: s.winner, by: 'rout' });
        }
    }
    function resolveAttack(s, u, v, kind, act, forced) {
        const pre = attackPreview(s, u.id, v.id, kind, kind === 'strike' && act.freeStrike ? act.startHigh : null);
        const rolls = forced === undefined ? Array.from({ length: pre.pool }, () => rollDie(s)) : [], bonus = explodingSixes(s) ? rolls.filter(n => n === 6).map(() => rollDie(s)) : [];
        const rerolls = pre.reroll ? rolls.filter(n => n < pre.tn).map(() => rollDie(s)) : [];
        const strain = forced === undefined ? [...rolls, ...bonus, ...rerolls].filter(n => n >= pre.tn).length : forced;
        const mods = pre.mods.map(m => `${m.dice > 0 ? '+' : '−'}1 ${m.label.toLowerCase()}`).join(', ');
        log(s, `${u.name} ${kind === 'shoot' ? 'shoots' : 'strikes'} ${v.name}: ${pre.pool} dice${mods ? ` (${mods})` : ''}, needing ${pre.tn}+${pre.tnNote ? ` (${pre.tnNote})` : ''}${pre.reroll ? `, rerolling misses (${v53Rules(s) ? 'target Shaken' : 'flank attack'})` : ''}. Rolled ${rolls.join(' ')}${bonus.length ? ` + bonus ${bonus.join(' ')}` : ''}${rerolls.length ? `, rerolled ${rerolls.join(' ')}` : ''} → ${strain} strain.`);
        emit(s, { type: 'attack', kind, attackerId: u.id, targetId: v.id, attacker: u.name, target: v.name, owner: u.owner, rolls, bonus, rerolls, tn: pre.tn, strain,
            x: v.x + v.w / 2, y: v.y + v.h / 2 });
        applyStrain(s, v, strain);
        if (kind === 'shoot') knockback(s, u, v, strain);
    }
    /**
     * V5.4 knockback: the target of a shot that caused strain moves that many inches straight away from the shooter
     * (centre to centre), without turning, and stops before it would hit a unit (either side's), impassable terrain or
     * the battlefield's edge. "Hit" = come within PIVOT_CLEARANCE of it and closer than it started, so a unit already flush
     * against a friend can still slide along or away from it. Moved in 0.05" steps; a routed unit has already gone.
     */
    function knockback(s, shooter, v, strain) {
        if (!v54Rules(s) || strain <= 0 || s.phase === 'finished' || !s.units.includes(v)) return;
        const a = centre(shooter), b = centre(v), len = Math.hypot(b.x - a.x, b.y - a.y);
        if (!len) return;
        const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len, want = strain * PX, step = 0.05 * PX;
        const reachIn = want + reach(v) + PIVOT_CLEARANCE;
        const obstacles = [...s.units.filter(o => o.id !== v.id && o.owner), ...s.terrain.filter(t => trait(t, 'impassable'))]
            .filter(o => centreGap(v, o) < reachIn);
        const gapOf = o => polyDist(rect(v), shape(o));
        const edgeGap = () => { const bb = bounds(rect(v)); return Math.min(bb.x0, bb.y0, s.width - bb.x1, s.height - bb.y1); };
        const start = new Map(obstacles.map(o => [o, gapOf(o)])), edge0 = edgeGap();
        const blocked = () => (edgeGap() < Math.min(PIVOT_CLEARANCE, edge0) - 1e-6)
            || obstacles.some(o => { const g = gapOf(o); return g < PIVOT_CLEARANCE && g < start.get(o) - 1e-6; });
        const x0 = v.x, y0 = v.y;
        let moved = 0;
        while (moved < want - 1e-9) {
            const d = Math.min(step, want - moved);
            v.x += dx * d; v.y += dy * d;
            if (blocked()) { v.x -= dx * d; v.y -= dy * d; break; }
            moved += d;
        }
        const inches = moved / PX;
        log(s, inches > 0.005 ? `${v.name} is driven back ${inches.toFixed(2)}″ by the shooting${inches < strain - 0.005 ? ` (blocked after ${inches.toFixed(2)}″ of ${strain}″)` : ''}.`
            : `${v.name} can’t be driven back: something is in the way.`);
        emit(s, { type: 'knockback', unitId: v.id, name: v.name, owner: v.owner, inches, wanted: strain, from: { x: x0, y: y0 }, to: { x: v.x, y: v.y },
            x: v.x + v.w / 2, y: v.y + v.h / 2 });
    }
    function endActivation(s, { reviewRoundEnd, reviewTurnEnd }) {
        s.activation = null;
        if ((reviewRoundEnd || reviewTurnEnd) && !canCommand(s, activePlayer(s))) {
            const hasLaterOrders = [s.master, other(s.master), s.master].slice(s.turnStep + 1).some(p => canCommand(s, p));
            if (hasLaterOrders ? reviewTurnEnd : reviewRoundEnd) {
                if (hasLaterOrders) s.awaitingTurnEnd = true;
                else s.awaitingRoundEnd = true;
                return;
            }
        }
        skipEmptyTurns(s);
    }
    /** Close the activation by itself once nothing further is possible. */
    function autoEnd(s, review) {
        const act = s.activation;
        if (!act || s.phase !== 'command') return;
        const u = unitById(s, act.unitId);
        if (!u) return endActivation(s, review);
        if (!anythingLeft(s, u)) endActivation(s, review);
    }
    /**
     * Whether the activating unit can still do anything: the same test as listing all its options (unitOptions), but
     * stopping at the first one found, cheapest first, without attack previews (2026-12-07, speed: the AI applies
     * hundreds of thousands of hypothetical actions a decision, and this ran after every one).
     */
    function anythingLeft(s, u) {
        const act = s.activation;
        if (!u.owner || u.owner !== activePlayer(s) || act.unitId !== u.id) {
            const o = unitOptions(s, u.id);
            const canMove = o.forward.charge || o.forward.max > 0.005 || o.backward.max > 0.005;
            const canPivot = (o.pivot.remaining > 0 && (o.pivot.left > 0 || o.pivot.right > 0))
                || Boolean(o.reform && o.reform.remaining > 0 && (o.reform.left > 0 || o.reform.right > 0));
            return canMove || canPivot || o.strike.length > 0 || o.shoot.some(x => x.ok) || o.canRally || o.withdraw.length > 0 || o.withdrawAway.length > 0;
        }
        const actionFree = !act.action;
        if (actionFree && u.strain > 0 && rallyAllowed(s)) return true;
        const contact = enemiesTouching(s, u);
        if ((actionFree || act.freeStrike) && contact.length > 0 && !spent(s, u) && !shaken(s, u)
            && contact.some(v => canStrikeAt(s, u, v) && (!chargeTargetOnly(s, act) || v.id === act.chargeTarget))) return true;
        const pivot = pivotLimit(s, u, act);
        if (pivot.remaining > 0 && (pivot.left > 0 || pivot.right > 0)) return true;
        if (reformAction(s)) { const r = pivotLimit(s, u, act, true); if (r && r.remaining > 0 && (r.left > 0 || r.right > 0)) return true; }
        const forward = moveLimit(s, u, act, false);
        if (forward.charge || forward.max > 0.005) return true;
        if (moveLimit(s, u, act, true).max > 0.005) return true;
        if (canShootNow(s, u, act) && u.shoot > 0 && !contact.length && !spent(s, u) && live(s).some(v => v.owner !== u.owner && !shotCheck(s, u, v).reason)) return true;
        const w = withdrawOptions(s, u, act, contact);
        return w.withdraw.length > 0 || w.withdrawAway.length > 0;
    }

    function updatePivotActivation(s, u, act, deg, reform, usesAction) {
        if (reform) act.action = 'reform';
        else if (reformRules(s)) {
            // A pivot starts a Move. Once the unit has moved, it can no longer charge.
            if (act.moved > 0 && !act.charged) act.pivotedInMove = true;
            act.action = 'move';
        } else if (usesAction) act.action = 'extraPivot';
        else if (act.action === 'move' && !act.charged) act.pivotedInMove = true;
        if (!reform) act.pivots += 1;
        if (act.action === 'move' && v3Rules(s) && !act.startHills) act.startHills = hillsOf(s, u);
        if (v4Rules(s)) {
            // Where the Manoeuvre began decides which faces may be charged, and whether it must be a move backwards.
            if (!act.startPose) { act.startPose = { x: u.x, y: u.y, angle: u.angle }; if (v4Only(s) && frontHeld(s, u)) act.heldBack = true; }
        }
        // A turn during a Move can sweep through slowing terrain before it reaches its final facing.
        if (act.action === 'move' && !ignoresSlowing(s, u) && !act.slowed && act.moved <= SLOW_IN + 1e-6) {
            const hills = startHills(s, u, act);
            for (let k = 1; k <= 6; k++) if (inSlowing(s, { ...u, angle: u.angle + deg * k / 6 }, hills)) { act.slowed = true; break; }
        }
    }

    function movementAfterPivot(s, u, activation, degrees, { reform, usesAction }) {
        const projected = { ...activation };
        const pose = { ...u, angle: u.angle + degrees };
        if (Math.abs(degrees) >= 0.5) {
            updatePivotActivation(s, u, projected, degrees, reform, usesAction);
            projected.overlap = pivotThrough(s) && Boolean(overlapAt(s, pose, pose.angle));
        }
        return { pose, forward: moveLimit(s, pose, projected, false), backward: moveLimit(s, pose, projected, true) };
    }

    function commandAction(s, a, review) {
        const p = activePlayer(s);
        if (a.player && a.player !== p) fail(`It is ${label(p)}’s turn.`);
        if (a.type === 'pass') {
            if (s.activation) fail('Finish the current activation before passing.');
            log(s, `${label(p)} passes.`); nextTurn(s); skipEmptyTurns(s); return;
        }
        if (a.type === 'activate') {
            if (s.activation) fail('Finish the current activation first.');
            const u = unitById(s, a.unitId);
            if (!u || u.owner !== p) fail(`Choose one of ${label(p)}’s units.`);
            if (u.camp) fail('A camp can’t be activated.');
            if (u.activated) fail('That unit has already been activated this round.');
            if (s.commands[p] < 1) fail('No commands left.');
            s.commands[p] -= 1; u.activated = true; s.activation = newActivation(u.id);
            emit(s, { type: 'activate', unitId: u.id });
            return;
        }
        const act = s.activation;
        if (!act) fail('Activate a unit first.');
        const u = unitById(s, act.unitId);
        if (a.type === 'endActivation') {
            if (s.activation?.overlap) fail(`Keep pivoting: ${unitById(s, s.activation.unitId).name} can’t finish overlapping another unit, impassable terrain or the edge.`);
            if (withdrawUnfinished(s)) fail(v53Rules(s) ? 'Finish the Withdraw: march out of contact (or Undo).' : 'Finish the Withdraw: march backwards out of contact.');
            return endActivation(s, review);
        }
        if (a.type === 'move') {
            const inches = Number(a.inches), backwards = Boolean(a.backwards);
            if (!Number.isFinite(inches) || inches <= 0) fail('Move a positive distance.');
            const limit = moveLimit(s, u, act, backwards);
            if (limit.max <= 0) fail(limit.reason || 'This unit can’t move that way.');
            if (inches > limit.max + 0.011) fail(`This unit can move at most ${limit.max.toFixed(2)}″ that way.`);
            // V5.3 Straight Charge: past the March's limit only the whole charge, into contact, is allowed.
            if (limit.chargeBeyond !== undefined && inches > limit.chargeBeyond + 0.011 && inches < limit.max - 1e-6)
                fail(`A March can go at most ${limit.chargeBeyond.toFixed(2)}″ here; a charge goes all the way into contact (${limit.max.toFixed(2)}″).`);
            const charging = Boolean(limit.charge) && inches >= limit.max - 1e-6;
            // V5.3 Placed Charge: touching two legal edges at a corner, `chargeEdge` picks which one to be placed against.
            let placed = limit.charge;
            if (a.chargeEdge !== undefined && a.chargeEdge !== null) {
                if (!charging) fail('Only a charge can choose the edge it is placed against.');
                const pick = (limit.charge.options || [limit.charge]).find(x => x.edge === Number(a.chargeEdge));
                if (!pick) fail(`This charge can’t be placed against ${unitById(s, limit.charge.targets[0]).name}’s ${EDGE_NAMES[Number(a.chargeEdge)] || 'that edge'}.`);
                placed = { ...limit.charge, pose: pick.pose, edge: pick.edge };
            }
            if (v53Rules(s) && !act.withdraw && enemiesTouching(s, u).length) act.withdraw = true;   // V5.3: a March out of contact
            const dist = charging ? limit.max : Math.min(inches, limit.max), f = forwardOf(u), sign = backwards ? -1 : 1;
            if (crossingAt(limit.crossings, dist)) fail('The unit must finish its move clear of friendly units.');
            if (limit.min !== undefined && dist < limit.min - 1e-4) fail(`A Withdraw must end out of contact: move at least ${limit.min.toFixed(2)}″.`);
            if (act.startHigh === null) act.startHigh = inTrait(s, u, 'elevated');
            if (v3Rules(s) && !act.startHills) act.startHills = hillsOf(s, u);
            if (v4Rules(s) && !act.startPose) act.startPose = { x: u.x, y: u.y, angle: u.angle };
            if (!ignoresSlowing(s, u) && dist * PX > limit.slowAt * PX - 1e-6) act.slowed = true;
            u.x += f.x * sign * dist * PX; u.y += f.y * sign * dist * PX;
            // V5: a charger hinges flush against the edge it charged.
            if (charging && placed.pose) { Object.assign(u, placed.pose); act.chargeTarget = placed.targets[0]; }
            act.action = 'move'; act.dir = backwards ? 'back' : 'fwd'; act.moved += dist;
            if (!ignoresSlowing(s, u) && inSlowing(s, u, startHills(s, u, act))) act.slowed = true;
            emit(s, { type: 'move', unitId: u.id });
            if (!charging) log(s, `${label(u.owner)} · ${u.name} ${act.withdraw && v53Rules(s) ? 'withdraws, marching' : backwards ? 'withdraws' : 'advances'} ${dist.toFixed(2)}″ (${act.moved.toFixed(2)}″ moved).`);
            if (charging) {
                act.charged = true; act.freeStrike = true;
                log(s, `${u.name} charges ${placed.targets.map(id => unitById(s, id).name).join(' and ')}${placed.pose && placed.targets.length === 1 ? `’s ${EDGE_NAMES[placed.edge]}` : ''}.`);
                emit(s, { type: 'charge', unitId: u.id, targets: limit.charge.targets });
            }
        } else if (a.type === 'pivot') {
            const deg = Number(a.degrees), reform = Boolean(a.reform), lim = pivotLimit(s, u, act, reform);
            if (!Number.isFinite(deg) || Math.abs(deg) < 0.01) fail('Choose an angle to pivot.');
            if (lim.remaining <= 0) fail(lim.reason);
            if (Math.abs(deg) > (reform ? 180 : 90) + 1e-6) fail(reform ? 'Reform turns a unit up to 180° either way.' : 'A pivot turns a unit up to 90°.');
            if (Math.abs(deg) > (deg < 0 ? lim.left : lim.right) + 1e-6) fail('There isn’t room to turn that far without touching something.');
            const endError = pivotEndError(s, u, lim, deg);
            if (endError) fail(endError);
            if (v53Rules(s) && !act.withdraw && enemiesTouching(s, u).length) act.withdraw = true;   // V5.3: a March out of contact
            if (v5Rules(s) && pivotOverlap(lim, deg)) fail(`A Reform can’t end touching ${obstacleLabel(pivotOverlap(lim, deg).blocker)}.`);
            updatePivotActivation(s, u, act, deg, reform, lim.usesAction);
            u.angle += deg;
            act.overlap = pivotThrough(s) && Boolean(overlapAt(s, u, u.angle));
            log(s, reform ? `${label(u.owner)} · ${u.name} reforms, turning ${deg > 0 ? 'clockwise' : 'anticlockwise'} ${Math.abs(deg)}°.`
                : `${label(u.owner)} · ${u.name} pivots ${deg > 0 ? 'clockwise' : 'anticlockwise'} ${Math.abs(deg)}° (${Math.max(0, (reformRules(s) ? pivotsAllowed(s, u, act) : u.mobility) - act.pivots)} pivots left).`);
            emit(s, { type: 'pivot', unitId: u.id });
        } else if (a.type === 'withdraw') {
            const plan = withdrawPlan(s, u, act, a.targetId, a.facing === 'away' ? 'away' : 'towards'); if (plan.reason) fail(plan.reason);
            if (!act.startHills) act.startHills = hillsOf(s, u);
            if (!act.startPose) act.startPose = { x: u.x, y: u.y, angle: u.angle };
            const turn = plan.angle - u.angle, enemy = unitById(s, plan.enemyId);
            const away = plan.facing === 'away';
            u.angle = plan.angle; u.x = plan.x; u.y = plan.y; act.action = 'move'; act.withdraw = true; act.dir = away ? 'fwd' : 'back';
            const f = forwardOf(u), sign = away ? 1 : -1;
            u.x += sign * f.x * plan.distance * PX; u.y += sign * f.y * plan.distance * PX; act.moved += plan.distance;
            if (!ignoresSlowing(s, u) && inSlowing(s, u, startHills(s, u, act))) act.slowed = true;
            log(s, `${label(u.owner)} · ${u.name} withdraws from ${enemy.name}, ${away ? 'turning its back on it' : 'facing it'}${Math.abs(turn) > 0.01 ? ` (turning ${Math.round(Math.abs(turn))}°)` : ''}, and marches ${away ? 'away' : 'back'} ${plan.distance.toFixed(2)}″.`);
            emit(s, { type: 'pivot', unitId: u.id });
        } else if (a.type === 'shoot') {
            if (!canShootNow(s, u, act)) fail(act.shot ? 'This unit has already shot.' : v5Rules(s) && extraPivotUsed(s, u, act) ? 'This unit used the extra pivot for not moving, so it can’t shoot.'
                : v5Rules(s) ? 'Only a March can be followed by a Shoot.' : 'This unit has already used its action.');
            const v = unitById(s, a.targetId);
            if (!v || v.owner === u.owner) fail('Choose an enemy target.');
            const why = shotError(s, u, v); if (why) fail(why);
            if (act.action === 'move') act.marchDone = true; else act.action = 'shoot';
            act.shot = true; resolveAttack(s, u, v, 'shoot', act, a.forcedStrain);
        } else if (a.type === 'strike') {
            if (act.action && !act.freeStrike) fail('This unit has already used its action.');
            const v = unitById(s, a.targetId);
            if (!v || v.owner === u.owner || !touching(u, v)) fail('Strike an enemy this unit is touching.');
            if (!canStrikeAt(s, u, v)) fail('A unit can only strike an enemy touching its front.');
            if (spent(s, u)) fail(SPENT_TEXT);
            if (shaken(s, u)) fail(shakenText(s, u));
            if (chargeTargetOnly(s, act) && v.id !== act.chargeTarget) fail('The free strike is against the unit this one charged.');
            if (!act.action) act.action = 'strike';
            resolveAttack(s, u, v, 'strike', act, a.forcedStrain); act.freeStrike = false;
        } else if (a.type === 'rally') {
            if (act.action) fail('This unit has already used its action.');
            if (!rallyAllowed(s)) fail('There is no Rally action in these rules.');
            if (u.strain < 1) fail('This unit has no strain to remove.');
            // V3: no roll; rallying removes one strain, even in contact with an enemy.
            const die = s.rules === 'v3' ? null : a.forcedDie === undefined ? rollDie(s) : a.forcedDie, removed = die === null ? 1 : Math.min(u.strain, Math.ceil(die / 2));
            u.strain -= removed; act.action = 'rally';
            log(s, die === null ? `${u.name} rallies, removing 1 strain.` : `${u.name} rallies: rolled ${die}, removes ${removed} strain.`);
            emit(s, { type: 'rally', unitId: u.id, die, removed, owner: u.owner, x: u.x + u.w / 2, y: u.y + u.h / 2 });
        } else fail('Unknown action.');
        if (s.phase === 'command') autoEnd(s, review);
    }

    /** Returns a new state. Throws an Error with a player-readable message if the action is illegal. */
    function apply(state, action, review = {}) {
        if (state.phase === 'finished') fail('The battle is over.');
        if ((action.forcedStrain !== undefined || action.forcedDie !== undefined) && !state.hypothetical) fail('Dice can only be fixed in a hypothetical state.');
        const s = clone(state);
        if (s.phase === 'draft') draftAction(s, action);
        else if (s.phase === 'bidding') bidAction(s, action);
        else commandAction(s, action, review);
        return s;
    }

    /**
     * What `player` is allowed to know, as a state an AI may search freely. The dice seed is replaced, the
     * opponent's unrevealed bid is removed and the terrain stack below the top tile is hidden. States made
     * from it are marked hypothetical, which is the only kind in which dice results may be fixed.
     */
    function observe(state, player) {
        const s = clone(state);
        s.hypothetical = true; s.rng = 0; s.log = []; s.events = [];
        if (s.phase === 'bidding') s.bids[other(player)] = null;
        s.terrainDeck = s.terrainDeck.map((t, i) => (i === 0 ? t : '?'));
        return s;
    }
    /** Options a unit would have if it were activated now, whoever's turn it is. */
    function optionsAsIf(s, unitId) { const u = unitById(s, unitId); return u && u.owner ? optionsWith(s, u, newActivation(u.id)) : null; }

    // ---------- enumeration (AI, fuzzing) ----------
    function legalActions(s, options = {}) {
        const out = [];
        if (s.phase === 'draft') {
            const d = s.draft, p = d.picker;
            if (d.step === 'pick') s.units.filter(u => !u.owner).forEach(u => out.push({ type: 'pick', player: p, unitId: u.id }));
            else if (d.step === 'terrain') (terrainSpots(s).length ? terrainSpots(s) : terrainSpots(s, Infinity, 1.5)).slice(0, options.terrainSamples || 6).forEach(q => out.push({ type: 'placeTerrain', player: p, x: q.x, y: q.y }));
            else {
                const u = unitById(s, d.picked), [y0, y1] = zoneOf(s, p), y = p === 'p1' ? y0 + 4 : y1 - 4 - u.h, angle = p === 'p1' ? 0 : 180;
                for (let x = 8; x + u.w < s.width - 8; x += 12) if (!deployError(s, u, { x, y, angle })) out.push({ type: 'deploy', player: p, x, y, angle });
            }
        } else if (s.phase === 'bidding') {
            for (const p of ['p1', 'p2']) if (s.bids[p] === null) for (const v of bidOptions(s, p)) out.push({ type: 'bid', player: p, value: v });
        } else if (s.phase === 'command') {
            const p = activePlayer(s);
            if (!s.activation) {
                out.push({ type: 'pass', player: p });
                if (s.commands[p] > 0) army(s, p).filter(u => !u.activated).forEach(u => out.push({ type: 'activate', player: p, unitId: u.id }));
            } else {
                const o = unitOptions(s, s.activation.unitId);
                if (!s.activation.overlap && !withdrawUnfinished(s)) out.push({ type: 'endActivation', player: p });
                const mover = unitById(s, s.activation.unitId), endsOK = (lim, deg) => pivotAllowed(lim, deg) && !pivotEndError(s, mover, lim, deg);
                o.strike.forEach(t => out.push({ type: 'strike', player: p, targetId: t.id }));
                o.shoot.filter(t => t.ok).forEach(t => out.push({ type: 'shoot', player: p, targetId: t.id }));
                if (o.canRally) out.push({ type: 'rally', player: p });
                for (const id of o.withdraw || []) out.push({ type: 'withdraw', player: p, targetId: id });
                for (const id of o.withdrawAway || []) out.push({ type: 'withdraw', player: p, targetId: id, facing: 'away' });
                for (const [lim, backwards] of [[o.forward, false], [o.backward, true]]) {
                    if (lim.max <= 0.05) {
                        if (lim.charge) for (const o of lim.charge.options || [null]) out.push({ type: 'move', player: p, inches: lim.max, backwards, ...(o ? { chargeEdge: o.edge } : {}) });
                        continue;
                    }
                    for (const f of options.moveFractions || [1, 0.5, 0.25]) {
                        const inches = f === 1 ? lim.max : Math.max(lim.min || 0, round2((lim.chargeBeyond ?? lim.max) * f));
                        if (!crossingAt(lim.crossings, inches)) out.push({ type: 'move', player: p, inches, backwards });
                        // V5.3 Placed Charge: the other edges a corner charge may be placed against.
                        if (f === 1 && lim.charge?.options) for (const o of lim.charge.options.slice(1)) out.push({ type: 'move', player: p, inches, backwards, chargeEdge: o.edge });
                    }
                }
                if (o.pivot.remaining > 0) for (const deg of options.pivotAngles || [15, 45, 90]) {
                    if (endsOK(o.pivot, -deg)) out.push({ type: 'pivot', player: p, degrees: -deg });
                    if (endsOK(o.pivot, deg)) out.push({ type: 'pivot', player: p, degrees: deg });
                }
                if (o.reform && o.reform.remaining > 0) for (const deg of options.reformAngles || [45, 90, 135, 180]) {
                    if (endsOK(o.reform, -deg)) out.push({ type: 'pivot', player: p, degrees: -deg, reform: true });
                    if (endsOK(o.reform, deg) && deg < 180) out.push({ type: 'pivot', player: p, degrees: deg, reform: true });
                }
            }
        }
        return out;
    }

    return {
        PX, TERRAIN, TERRAIN_TILES, shuffledTerrainDeck, ROUT_STRAIN, FLANK_DICE, routsToLose, SPENT_STRAIN, bidMax, bidOptions, BID_CARDS, createGame, normalizeRules, rulesName, RULES_NAMES, reformRules, v3Rules, v4Rules, v4Only, v5Rules, v53Rules, v54Rules, v55Rules, campRules, straightCharge, placedCharge, noPivotCharge, multiEdge, multiEdgeHolders, frontContactEdge, frontContactEdges, chargeReach, aimCheck, campOf, CAMP_W, CAMP_H, CAMP_DEFENCE, freeWithdraw, chargeEdges, chargeAt, withdrawPlan, withdrawUnfinished, EDGE_NAMES, reformAction, rallyAllowed, hillsSlow, explodingSixes, ignoresSlowing, spent, shaken, unmarkedStrikeDice, pivotThrough, frontHeld, pivotAllowed, nearestPivot, pivotOverlap, pivotEndError, overlapAt, apply, legalActions, unitOptions, attackPreview, activePlayer, parseStats,
        observe, optionsAsIf, strainDist, clone, inTrait, enemiesTouching: (s, u) => enemiesTouching(s, u),
        terrainSpots, terrainPlacementError, deployError, deploymentLaneRisk, automaticDeployment, tileAt, outflanked, touchesFront, touchesFlank, canStrikeAt, lineThroughFront, chargeFrontOnly, shotError, shotCheck, shotArcError, firingArc, firingArcError, moveLimit, crossingAt, pivotLimit, movementAfterPivot,
        geometry: { rect, disc, satGap, polyDist, closestPoints, aimLine, bounds, overlapping, sweep, forwardOf, centre, touching, inFeature, reach },
        other, label
    };
})();
if (typeof module !== 'undefined') module.exports = SeizeEngine;
