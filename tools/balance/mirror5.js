#!/usr/bin/env node
/*
 * Analyse a same-army (mirror) test from study5.js --mode=mirror --test="Unit.Stat=value;...".
 *   node tools/balance/mirror5.js runs5 <tag>
 * Both sides field the same army; only the "new" side's copies of the tested units carry the test stats, and each seed is
 * played twice with the new stats in the other seat. Reports:
 *   - the new side's win rate (unfinished games count half) minus 50, in points, with a seed-clustered SE. On the scale of
 *     analyse5.js this is roughly lift(new) - lift(old) for one copy of the unit.
 *   - the rout margin (routs the old side suffered minus routs the new side suffered), a less noisy early signal.
 *   - the tested units' own numbers, new copies against old copies.
 */
const fs = require('fs'), path = require('path');
const [dir, tag] = process.argv.slice(2);
if (!dir || !tag) { console.error('usage: node tools/balance/mirror5.js <dir> <tag>'); process.exit(1); }
const games = [];
for (const f of fs.readdirSync(dir).filter(f => f.startsWith(tag + '-') && /^\d+\.json$/.test(f.slice(tag.length + 1))))
    games.push(...JSON.parse(fs.readFileSync(path.join(dir, f))));
const mirror = games.filter(g => g.mirror);
if (!mirror.length) { console.error(`no mirror games for ${tag} in ${dir}`); process.exit(1); }

const bySeed = new Map();
for (const g of mirror) {
    const nw = g.mirror.newSide, old = nw === 'p1' ? 'p2' : 'p1';
    const score = g.winner === nw ? 1 : g.winner === old ? 0 : 0.5;
    const routs = side => g.units.filter(u => u.owner === side && u.routed).length;
    const row = bySeed.get(g.seed) || { score: [], margin: [] };
    row.score.push(score); row.margin.push(routs(old) - routs(nw));
    bySeed.set(g.seed, row);
}
/** Mean and seed-clustered SE of a per-game value (each seed's games averaged first). */
function clustered(key) {
    const xs = [...bySeed.values()].map(r => r[key].reduce((a, b) => a + b, 0) / r[key].length), n = xs.length;
    const m = xs.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, n - 1));
    return { m, se: sd / Math.sqrt(n) };
}
const win = clustered('score'), margin = clustered('margin');
const decided = mirror.filter(g => g.winner).length, rejected = mirror.reduce((a, g) => a + (g.rejected || 0), 0);
const pts = x => (x * 100).toFixed(1);
console.log(`${tag}: ${mirror[0].mirror.test}  (${mirror[0].level} AI, ${mirror[0].terrainMode} terrain)`);
console.log(`${mirror.length} games over ${bySeed.size} seeds, ${decided} decided, mean ${(mirror.reduce((a, g) => a + g.rounds, 0) / mirror.length).toFixed(1)} rounds, ${rejected} rejected AI actions`);
console.log(`new side win rate: ${pts(win.m)}%  ->  change ${win.m >= 0.5 ? '+' : ''}${pts(win.m - 0.5)} points +- ${pts(win.se)}  (z ${((win.m - 0.5) / win.se).toFixed(1)})`);
console.log(`rout margin (old side's routs - new side's): ${margin.m >= 0 ? '+' : ''}${margin.m.toFixed(2)} +- ${margin.se.toFixed(2)}  (z ${(margin.m / margin.se).toFixed(1)})`);

const tested = [...new Set(mirror[0].mirror.test.split(';').filter(Boolean).map(o => o.split('.')[0].trim()))];
const cols = ['act', 'shots', 'strikes', 'dealt', 'taken', 'routsDealt', 'charges', 'rout%'];
console.log(`\n${'copies'.padEnd(22)}${'n'.padStart(6)}${cols.map(c => c.padStart(11)).join('')}`);
for (const name of tested) for (const variant of ['new', 'old']) {
    const us = mirror.flatMap(g => g.units.filter(u => u.name === name && u.variant === variant));
    const avg = k => us.reduce((a, u) => a + u[k], 0) / us.length;
    const act = us.reduce((a, u) => a + u.activations / Math.max(1, u.roundsAlive), 0) / us.length;
    const vals = [act, avg('shots'), avg('strikes'), avg('dealt'), avg('taken'), avg('routsDealt'), avg('charges'), 100 * avg('routed')];
    console.log(`${(name + ' ' + variant).padEnd(22)}${String(us.length).padStart(6)}${vals.map(v => v.toFixed(2).padStart(11)).join('')}`);
}
