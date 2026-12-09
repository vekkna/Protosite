#!/usr/bin/env node
/*
 * Positions from real games against the AI, rebuilt from screenshots, for looking at what the AI does in them.
 *   node tools/scenes.js [scene=round2] [spec=hard] [--mt=p1|p2] [--top=12]
 * Prints the AI's choice, its note, and the activations it carries out over the rest of its turn.
 * Screenshot coordinates are converted at 1.3 screen px per board px, with the top 30 board px cut off the picture.
 */
const E = require('../engine');
const { loadRoster } = require('./selfplay');

const SIZE = { L: [88 / 25.4 * 20, 63 / 25.4 * 20], P: [63 / 25.4 * 20, 88 / 25.4 * 20] };
const SCALE = 1.3, TOP = 30;
const roster = loadRoster();
const statsOf = name => { const r = roster.find(x => x.name === name); if (!r) throw new Error('no unit ' + name); return r; };
let n = 0;
/** A unit at screen centre (sx, sy) facing `angle` (engine degrees: 0 = up the screen, 180 = down). */
function unit(owner, name, sx, sy, angle) {
    const r = statsOf(name), [w, h] = SIZE[r.footprint];
    return { id: `${owner}-${name.replace(/\s+/g, '')}-${n++}`, name, owner, stats: r.stats, w, h, x: sx / SCALE - w / 2, y: sy / SCALE + TOP - h / 2, angle };
}
function tile(type, sx, sy, size = SIZE.L[0] * 1.5) { return { type, x: sx / SCALE - size / 2, y: sy / SCALE + TOP - size / 2, w: size }; }

const SCENES = {
    // 2026-12-07, designer v hard AI, V5.3 home set-up, round 2. The AI (top, p2) had 5 commands and passed them all.
    round2: () => ({
        units: [
            unit('p2', 'Lancers', 71, 104, 165), unit('p2', 'Halberds', 328, 156, 224), unit('p2', 'Light Infantry', 352, 240, 166),
            unit('p2', 'Heavy Infantry', 619, 69, 180), unit('p2', 'Infantry', 729, 69, 180), unit('p2', 'Halberds', 897, 97, 132),
            unit('p2', 'Cavalry', 993, 131, 163), unit('p2', 'War Wagon', 1076, 100, 180),
            unit('p1', 'Mounted Archers', 42, 535, 0), unit('p1', 'Cavalry', 400, 563, 32), unit('p1', 'Fanatics', 322, 627, -32),
            unit('p1', 'Volley Gun', 541, 734, 0), unit('p1', 'Crossbows', 709, 779, 0), unit('p1', 'Archers', 854, 775, 0),
            unit('p1', 'Spears', 963, 779, 0), unit('p1', 'Lancers', 1207, 790, 0)
        ],
        terrain: [tile('mountain', 172, 177), tile('swamp', 532, 188), tile('forest', 716, 189), tile('field', 1169, 259), tile('forest', 443, 426),
            tile('mountain', 204, 657), tile('field', 483, 656), tile('swamp', 877, 656), tile('forest', 1053, 656)],
        round: 2, ai: 'p2'
    })
};

/**
 * Positions read off a screenshot are a few pixels out, so pieces that stood just clear of each other can come out
 * touching (which the rules never allow between moves). Push touching units apart, and off impassable terrain and the
 * board edge, a pixel at a time.
 */
function separate(s) {
    const G = E.geometry, c = G.centre, gap = 1.5;
    for (let it = 0; it < 400; it++) {
        let moved = false;
        for (const u of s.units) {
            const near = (o, r) => G.polyDist(G.rect(u), r) <= gap;
            const push = (from) => { const cu = c(u), d = Math.hypot(cu.x - from.x, cu.y - from.y) || 1; u.x += (cu.x - from.x) / d; u.y += (cu.y - from.y) / d; moved = true; };
            for (const o of s.units) if (o !== u && near(o, G.rect(o))) push(c(o));
            for (const t of s.terrain) if (E.TERRAIN[t.type].impassable && near(t, G.disc(t))) push(c(t));
            const p = G.rect(u);
            if (p.some(q => q.x < gap)) { u.x += 1; moved = true; }
            if (p.some(q => q.x > s.width - gap)) { u.x -= 1; moved = true; }
            if (p.some(q => q.y < gap)) { u.y += 1; moved = true; }
            if (p.some(q => q.y > s.height - gap)) { u.y -= 1; moved = true; }
        }
        if (!moved) return;
    }
}

/** The scene as an engine state in the command phase, with the given bids (master = lower bid). */
function sceneState(name, { bids = { p1: 3, p2: 5 }, master = null, seed = 5 } = {}) {
    const sc = SCENES[name]();
    let s = E.createGame({ units: sc.units, terrain: sc.terrain, seed, rules: 'v53', bidCap: 6, tileSize: SIZE.L[0] * 1.5 });
    separate(s);
    s.round = sc.round;
    s = E.apply(s, { type: 'bid', player: 'p1', value: bids.p1 });
    s = E.apply(s, { type: 'bid', player: 'p2', value: bids.p2 });
    if (master && s.master !== master) s.master = master;
    return { s, ai: sc.ai };
}
module.exports = { SCENES, sceneState };

if (require.main === module) {
    const AI = require('../ai');
    const args = process.argv.slice(2).filter(a => !a.startsWith('--')), flag = (k, d) => { const f = process.argv.find(a => a.startsWith(`--${k}=`)); return f ? f.slice(k.length + 3) : d; };
    const name = args[0] || 'round2', spec = args[1] || 'hard';
    const [level, ...mods] = spec.split(':'), weights = {};
    for (const m of mods.join(':').split(',').filter(Boolean)) { const [k, v] = m.split('='); weights[k] = Number(v); }
    const mt = flag('mt', 'p1');
    let { s, ai } = sceneState(name, { bids: mt === 'p1' ? { p1: 3, p2: 5 } : { p1: 5, p2: 3 } });
    // If the human is Master Tactician, they pass their first turn so the AI is to act.
    if (E.activePlayer(s) !== ai) s = E.apply(s, { type: 'pass' });
    console.log(`round ${s.round}, master ${s.master}, AI ${ai} with ${s.commands[ai]} commands`);
    let rnd = 1; const random = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    while (s.phase === 'command' && E.activePlayer(s) === ai) {
        const t0 = Date.now(), choice = AI.choose(s, ai, { level, random, weights });
        console.log(`${Date.now() - t0} ms  ${choice.note}`);
        for (const a of choice.actions) if (a.type !== 'endActivation') console.log('    ' + JSON.stringify(a));
        const before = s;
        s = AI.carryOut(s, choice.actions);
        if (choice.actions[0].type === 'pass' || s === before) break;
    }
}
