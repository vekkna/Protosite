#!/usr/bin/env node
/*
 * V5.2 unit balance study: AI v AI, 16-card games (8 a side) from the 32-card pool in unit-cards-source.csv.
 *   node tools/balance/study5.js --first=1 --seeds=5 --out=runs/x.json [--level=normal] [--mode=random|draft]
 *        [--terrain=normal|open|dense] [--army=16] [--rounds=30] [--set="Unit.Stat=value;..."]
 * Each seed is played twice with the two armies swapped between the sides (same pool, deck and assignment).
 * mode=random: each side's units are a random half of the pool, picked in random order (the AI still places the
 *   terrain and deploys); this is the unbiased test of unit strength. mode=draft: the AI drafts as in a real game.
 * terrain: normal = the 16 double-sided tiles (E.TERRAIN_TILES), random side up (always 5-7 features; before 2026-12-09, 8.5 on average); open = 3 tiles; dense = 14 tiles.
 * mode=mirror --test="Unit.Stat=value;...": a same-army test of a stat change. Each seed draws one 8-card army that holds
 *   at least one copy of every tested unit; both sides get that army, and only one side's copies of the tested units carry
 *   the --test stats (--set still changes both sides). The swapped game moves the new stats to the other seat, so the
 *   new side's win rate measures the change itself. Analyse with tools/balance/mirror5.js.
 * --rules=v5|v53|v54 picks the rules (default v5 = V5.2; v53 = V5.3, no camps; v54 = V5.4, V5.3 plus knockback from shooting).
 * --no-loose-passage switches off the V5.2 loose-formation pass-through (2026-11-29), for comparison runs.
 * Captures every engine event of every action (the engine keeps only the last action's events).
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const E = require(ROOT + '/engine');
const AI = require(ROOT + '/ai');

const flag = (name, dflt) => { const f = process.argv.find(a => a.startsWith(`--${name}=`)); return f ? f.slice(name.length + 3) : dflt; };
const first = Number(flag('first', 1)), seeds = Number(flag('seeds', 2)), out = flag('out', ''), level = flag('level', 'normal');
const mode = flag('mode', 'random'), terrainMode = flag('terrain', 'normal'), armySize = Number(flag('army', 16)), maxRounds = Number(flag('rounds', 30));
const overrides = flag('set', ''), testSpec = flag('test', ''), csv = flag('csv', path.join(ROOT, 'unit-cards-source.csv'));
const rules = flag('rules', 'v5'); // v5 = V5.2, v53 = V5.3, v54 = V5.4
if (!['v5', 'v53', 'v54'].includes(rules)) throw new Error('--rules must be v5, v53 or v54');
/** "Unit.Stat=value;..." → { Unit: { Stat: value } } */
function parseSpec(spec) {
    const ov = {};
    for (const o of spec.split(';').filter(Boolean)) { const [k, v] = o.split('='); const [u, st] = k.split('.'); (ov[u.trim()] ||= {})[st.trim()] = v.trim(); }
    return ov;
}
const test = parseSpec(testSpec), loosePassage = !process.argv.includes('--no-loose-passage');
if (mode === 'mirror' && !Object.keys(test).length) throw new Error('mode=mirror needs --test="Unit.Stat=value;..."');

function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const shuffle = (list, rnd) => { const l = list.slice(); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
const SIZE = { L: [88 / 25.4 * 20, 63 / 25.4 * 20], P: [63 / 25.4 * 20, 88 / 25.4 * 20] };
SIZE.SW = SIZE.L; SIZE.SN = SIZE.P;

function loadRoster() {
    const rows = fs.readFileSync(csv, 'utf8').trim().split(/\r?\n/).map(r => r.split(','));
    const head = rows.shift(), col = n => head.indexOf(n), roster = [], ov = parseSpec(overrides);
    for (const r of rows) {
        const name = r[col('Unit')];
        if (!name) continue;
        const stats = { Speed: r[col('Speed')], Drill: r[col('Drill')], Melee: r[col('Melee')], Ranged: r[col('Ranged')], Def: r[col('Def')], ...(ov[name] || {}) };
        delete stats.Quantity;
        const qRaw = ov[name]?.Quantity ?? r[col('Quantity')], q = qRaw === undefined || String(qRaw).trim() === '' ? 1 : parseInt(qRaw, 10);
        const fp = (ov[name]?.Footprint || r[col('Footprint')] || 'L').trim().toUpperCase();
        for (let i = 0; i < q; i++) roster.push({ name, footprint: fp, stats });
    }
    return roster;
}
function deckFor(rnd, n) {
    const types = ['forest', 'hills', 'field', 'swamp', 'mountain'];
    if (terrainMode === 'normal') return E.shuffledTerrainDeck(rnd, n);
    const tiles = terrainMode === 'open' ? 3 : 14;
    const chosen = shuffle(types.flatMap(t => [t, t, t]), rnd).slice(0, tiles);
    return shuffle([...chosen, ...Array(n - tiles).fill('x')], rnd);
}
/** One seed's setup: pool, terrain deck, and (random mode) the two halves of the pool with a pick order each. */
function setup(seed, roster) {
    if (mode === 'mirror') return mirrorSetup(seed, roster);
    const rnd = rng(seed * 7919 + 1), pool = shuffle(roster, rnd).slice(0, armySize), deck = deckFor(rnd, armySize);
    const ids = shuffle(pool.map((_, i) => 'u' + i), rnd);
    return { pool, deck, halves: [ids.slice(0, armySize / 2), ids.slice(armySize / 2)], firstPick: seed % 2 ? 'p1' : 'p2' };
}
/** Mirror: one army of armySize/2 cards, copied; one copy carries the --test stats. Which id block (u0.. or u<half>..) is
 *  the new one is drawn per seed, so any tie-break by unit order can't favour the new side. halves[0] is always the new one. */
function mirrorSetup(seed, roster) {
    const rnd = rng(seed * 7919 + 1), half = armySize / 2, rest = roster.slice(), forced = [];
    for (const name of Object.keys(test)) {
        const i = rest.findIndex(u => u.name === name);
        if (i < 0) throw new Error(`--test unit ${name} is not in the roster`);
        forced.push(rest.splice(i, 1)[0]);
    }
    const army = shuffle([...forced, ...shuffle(rest, rnd).slice(0, half - forced.length)], rnd), deck = deckFor(rnd, armySize);
    const tested = u => {
        const t = test[u.name];
        if (!t) return u;
        const { Footprint, ...stats } = t;
        return { ...u, footprint: (Footprint || u.footprint).toUpperCase(), stats: { ...u.stats, ...stats } };
    };
    const order = shuffle(army.map((_, i) => i), rnd), newHigh = rnd() < 0.5;
    const low = order.map(i => 'u' + i), high = order.map(i => 'u' + (i + half));
    return { pool: newHigh ? [...army, ...army.map(tested)] : [...army.map(tested), ...army], deck, mirror: true,
        newIds: new Set(newHigh ? high : low), halves: newHigh ? [high, low] : [low, high], firstPick: seed % 2 ? 'p1' : 'p2' };
}
function newGame(seed, set) {
    const units = set.pool.map((u, i) => ({ id: 'u' + i, name: u.name, stats: u.stats, w: SIZE[u.footprint][0], h: SIZE[u.footprint][1],
        x: 70 + (i % 4) * 250, y: (armySize > 12 ? 150 : 190) + Math.floor(i / 4) * (armySize > 12 ? 110 : 140) }));
    return E.createGame({ units, terrainDeck: set.deck, seed, firstPick: set.firstPick, tileSize: SIZE.L[0], rules, loosePassage });
}
function toMove(s) {
    if (s.phase === 'draft') return s.draft.picker;
    if (s.phase === 'bidding') return s.bids.p1 === null ? 'p1' : 'p2';
    return E.activePlayer(s);
}
const blank = () => ({ routed: 0, routRound: 0, activations: 0, roundsAlive: 0, attacks: 0, strikes: 0, shots: 0, dealt: 0, taken: 0, routsDealt: 0,
    charges: 0, flankCharges: 0, withdraws: 0, marches: 0, pickOrder: 0, endStrain: 0, firstRout: 0, passes: 0, passedBy: 0, screens: 0 });
/** At the start of a round: credit each unit that blocks an enemy shooter's sight line (as it faces now) to a friend in range. */
function countScreens(s, get) {
    const live = s.units.filter(u => u.owner);
    for (const a of live) {
        if (!(a.shoot > 0)) continue;
        for (const v of live) {
            if (v.owner === a.owner || Math.hypot(v.x - a.x, v.y - a.y) > (a.range + 6) * 20) continue;
            const c = E.shotCheck(s, a, v);
            if (c.blocker && c.blocker.owner === v.owner && c.blocker.id !== v.id) get(c.blocker.id).screens++;
        }
    }
}

function play(seed, set, swap) {
    let s = newGame(seed, set), n = 0;
    const random = { p1: rng(seed + 11 + (swap ? 1000 : 0)), p2: rng(seed + 23 + (swap ? 1000 : 0)) };
    const assigned = { p1: set.halves[swap ? 1 : 0].slice(), p2: set.halves[swap ? 0 : 1].slice() };
    const per = {}, get = id => (per[id] ||= blank()), picks = { p1: 0, p2: 0 }, bids = [], masters = [];
    let routs = 0, rejected = 0;
    const rejectedWhy = {};
    const seen = {};
    while (s.phase !== 'finished' && s.round <= maxRounds && n++ < 6000) {
        const p = toMove(s), before = s;
        let actions;
        if ((mode === 'random' || mode === 'mirror') && s.phase === 'draft' && s.draft.step === 'pick') actions = [{ type: 'pick', player: p, unitId: assigned[p].shift() }];
        else actions = AI.choose(s, p, { level, random: random[p] }).actions;
        for (const a of actions) {
            if (s.phase === 'finished') break;
            if (a.type === 'endActivation' && !s.activation) continue;
            let next;
            try { next = E.apply(s, a); } catch (e) { rejected++; const k = `${a.type}: ${String(e.message).slice(0, 80)}`; rejectedWhy[k] = (rejectedWhy[k] || 0) + 1; break; }
            if (a.type === 'pick') { picks[p] += 1; get(a.unitId).pickOrder = picks[p]; }
            if (a.type === 'withdraw' && s.activation) get(s.activation.unitId).withdraws++;
            if (a.type === 'move' && s.activation && !s.activation.charge) get(s.activation.unitId).marches++;
            if (a.type === 'move' && s.activation) {
                // Loose-formation pass-through: the move went beyond a friendly it had to cross.
                const o = E.unitOptions(s, s.activation.unitId), lim = a.backwards ? o.backward : o.forward;
                for (const c of lim.crossings || []) if (Number(a.inches) >= c.to - 1e-6) { get(s.activation.unitId).passes++; get(c.unit.id).passedBy++; }
            }
            for (const e of next.events) {
                if (e.type === 'activate') get(e.unitId).activations++;
                else if (e.type === 'attack') {
                    const at = get(e.attackerId), t = get(e.targetId);
                    at.attacks++; at[e.kind === 'shoot' ? 'shots' : 'strikes']++; at.dealt += e.strain; t.taken += e.strain;
                } else if (e.type === 'charge') {
                    const c = get(e.unitId); c.charges++;
                    const u = next.units.find(x => x.id === e.unitId);
                    if (u && e.targets.some(id => { const t = next.units.find(x => x.id === id); return t && E.touchesFront && !E.touchesFront(t, u); })) c.flankCharges++;
                } else if (e.type === 'rout') {
                    const r = get(e.unitId); r.routed = 1; r.routRound = next.round; routs += 1; if (routs === 1) r.firstRout = 1;
                    // Credit the rout to the last attacker on that unit in this action.
                    const last = next.events.filter(x => x.type === 'attack' && x.targetId === e.unitId).pop();
                    if (last) get(last.attackerId).routsDealt++;
                } else if (e.type === 'round') { bids.push(e.bids); masters.push(e.master); }
            }
            s = next;
            for (const u of s.units) if (u.owner && !seen[u.id]) seen[u.id] = { name: u.name, owner: u.owner };
        }
        if (s === before) throw new Error(`no progress at seed ${seed} phase ${s.phase}`);
        if (before.phase === 'command' && s.round > before.round) for (const u of before.units) if (u.owner) get(u.id).roundsAlive++;
        if (s.phase === 'command' && (before.phase !== 'command' || s.round > before.round)) countScreens(s, get);
    }
    if (s.phase !== 'finished') for (const u of s.units) if (u.owner) get(u.id).roundsAlive++;
    else for (const id of Object.keys(seen)) if (!per[id]?.routed && s.units.some(u => u.id === id)) get(id).roundsAlive++;
    const terrain = {};
    for (const t of s.terrain) terrain[t.type] = (terrain[t.type] || 0) + 1;
    const isNew = id => set.mirror && set.newIds.has(id);
    const units = Object.entries(seen).map(([id, u]) => ({ id, name: u.name, owner: u.owner, ...(set.mirror ? { variant: isNew(id) ? 'new' : 'old' } : {}),
        ...get(id), endStrain: s.units.find(x => x.id === id)?.strain ?? 7 }));
    const mirror = set.mirror ? { test: testSpec, newSide: swap ? 'p2' : 'p1' } : undefined;
    return { seed, swap, mode, rules, terrainMode, level, winner: s.winner || null, rounds: s.round, terrain, bids, masters, rejected, rejectedWhy, mirror, units };
}

const roster = loadRoster(), results = [];
for (let g = 0; g < seeds; g++) {
    const seed = first + g, set = setup(seed, roster);
    for (const swap of [false, true]) {
        const t0 = Date.now(), r = play(seed, set, swap);
        r.ms = Date.now() - t0;
        results.push(r);
        process.stderr.write(`${seed}${swap ? 'b' : 'a'}:${r.winner || '-'}:${r.rounds}:${(r.ms / 1000).toFixed(0)}s `);
        if (out) fs.writeFileSync(out, JSON.stringify(results));
    }
}
if (!out) console.log(JSON.stringify(results, null, 1));
