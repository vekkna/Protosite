#!/usr/bin/env node
/*
 * Compare how flanks and Shaken play out under two rule sets, with the same seeds (same pool, terrain deck, sides).
 *   node tools/flank-study.js [games=20] [spec=normal] --rules=v53 [--offset=N] [--army=16] [--json=out.json]
 * Both sides play `spec` (as tools/selfplay.js: normal, hard, hard:thinkMs=800, v19...). Every action is applied one at a
 * time, so each attack and charge can be inspected in the position it was made from. Edges are 0 front, 1 right,
 * 2 rear, 3 left (E.frontContactEdge: the edge of the target the charger's front meets).
 * Run with SEIZE_BIDCAP=6 SEIZE_TILE=1.5 to match the home page.
 */
const fs = require('fs');
const E = require('../engine');
const AI = require('../ai');
const { newGame, loadRoster, toMove } = require('./selfplay');

function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const unitOf = (s, id) => s.units.find(u => u.id === id);
const fronts = (s, t) => s.units.filter(o => o.owner && o.owner !== t.owner && !o.routed && E.touchesFront(o, t));

function play(seed, spec, rules, roster, army) {
    let s = newGame(seed, roster, rules, army), decisions = 0;
    const [name, ...mods] = spec.split(':'), weights = {};
    for (const m of mods.join(':').split(',').filter(Boolean)) { const [k, v] = m.split('='); weights[k] = Number(v); }
    const r = { p1: rng(seed + 11), p2: rng(seed + 23) };
    const g = { seed, rules, charges: [], attacks: [], shakenTurns: 0, engagedTurns: 0, activations: 0, pivots: 0, ms: 0, decisions: 0 };
    while (s.phase !== 'finished' && s.round <= 30 && decisions < 4000) {
        const p = toMove(s), t0 = Date.now();
        const choice = AI.choose(s, p, { level: name, random: r[p], weights });
        if (s.phase === 'command') { g.ms += Date.now() - t0; g.decisions += 1; }
        const before = s;
        let moved = false;
        for (const x of choice.actions) {
            if (s.phase === 'finished') break;
            if (x.type === 'endActivation' && !s.activation) continue;
            if (x.type === 'activate') {
                g.activations += 1;
                const u = unitOf(s, x.unitId);
                const engaged = s.units.some(o => o.owner && o.owner !== u.owner && !o.routed && E.geometry.polyDist(E.geometry.rect(o), E.geometry.rect(u)) <= 0.05);
                if (engaged) { g.engagedTurns += 1; if (E.shaken(s, u)) g.shakenTurns += 1; }
            }
            if (x.type === 'pivot') g.pivots += 1;
            if (x.type === 'strike' || x.type === 'shoot') {
                const u = unitOf(s, s.activation.unitId), t = unitOf(s, x.targetId), pre = E.attackPreview(s, u.id, t.id, x.type);
                g.attacks.push({ kind: x.type, reroll: pre.reroll, shaken: E.shaken(s, t), attackers: fronts(s, t).length,
                    edge: x.type === 'strike' ? E.frontContactEdge(u, t) : null, charged: Boolean(s.activation.charged), expected: pre.expected });
            }
            let next;
            try { next = E.apply(s, x); } catch (e) { break; }
            for (const ev of next.events) if (ev.type === 'charge') {
                const u = unitOf(next, ev.unitId), t = unitOf(next, ev.targets[0]);
                const others = fronts(next, t).filter(o => o.id !== u.id);
                const tp = E.geometry.rect(t), fr = E.geometry.rect(u).slice(0, 2);
                const corner = [0, 1, 2, 3].filter(i => E.geometry.polyDist(fr, [tp[i], tp[(i + 1) % 4]]) <= 0.05).length > 1;
                g.charges.push({ edge: E.frontContactEdge(u, t), corner, shakes: E.shaken(next, t), wasShaken: E.shaken(s, t), others: others.length,
                    otherEdges: others.map(o => E.frontContactEdge(o, t)), round: s.round, line: E.lineThroughFront(s.activation?.startPose ? { ...u, ...s.activation.startPose } : unitOf(s, u.id), t) });
            }
            s = next; moved = true;
        }
        if (!moved && before === s) break;
        decisions += 1;
    }
    Object.assign(g, { winner: s.winner, rounds: s.round, routed: s.routed, master: s.master });
    return g;
}

function main() {
    const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
    const flag = (n, d) => { const f = process.argv.find(x => x.startsWith(`--${n}=`)); return f ? f.split('=')[1] : d; };
    const games = Number(args[0]) || 20, spec = args[1] || 'normal', rules = flag('rules', 'v53'), offset = Number(flag('offset', 0)), army = Number(flag('army', 16));
    const roster = loadRoster(), out = [];
    for (let i = 0; i < games; i++) {
        out.push(play(i + 1 + offset, spec, rules, roster, army));
        if (process.env.VERBOSE) console.error(`${rules} seed ${i + 1 + offset}: ${out[i].winner} in ${out[i].rounds}`);
    }
    const json = flag('json', null);
    if (json) fs.writeFileSync(json, JSON.stringify(out));
    else console.log(JSON.stringify(out));
}
if (require.main === module) main();
module.exports = { play };
