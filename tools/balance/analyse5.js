#!/usr/bin/env node
/*
 * node tools/balance/analyse5.js <dir> <tag>[,tag2...] [--pairs] [--json=out.json]
 * Merges <dir>/<tag>-*.json from tools/balance/study5.js and prints, per unit:
 *  lift   logistic-regression effect on the army's win chance of one copy instead of an average unit, in win-rate
 *         points (coef/4 x 100; ridge, centred on the average fielded card). +-se is its standard error.
 *  win%   share of decided games won by armies fielding the unit (diluted by the other 7 units).
 *  rout%  how often the unit routs; 1st% share of games where it routed first.
 *  act    activations per round alive; atk, dealt, taken, routs (credited), chg, flank, wdr (withdraws) per game.
 * --pairs adds counters: mean residual (actual - main-effect prediction) of an army with U facing an army with V,
 *         in points, listing |z| >= 3.
 */
const fs = require('fs'), path = require('path');
const [dir, tagArg] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const tags = tagArg.split(',');
const games = tags.flatMap(t => fs.readdirSync(dir).filter(f => f.startsWith(t + '-') && f.endsWith('.json')).flatMap(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f))); } catch (e) { return []; } }));
const decided = games.filter(g => g.winner);
const fieldedAll = games.flatMap(g => g.units);
const names = [...new Set(fieldedAll.map(u => u.name))].sort();
const rounds = games.map(g => g.rounds), mean = l => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
const p1wins = decided.filter(g => g.winner === 'p1').length;
console.log(`${games.length} games (${tags.join('+')}), ${decided.length} decided, ${games.length - decided.length} unfinished; mean rounds ${mean(rounds).toFixed(1)}; p1 won ${(100 * p1wins / decided.length).toFixed(1)}%; mean ${(mean(games.map(g => g.ms || 0)) / 1000).toFixed(1)} s/game`);
const tiles = games.map(g => Object.values(g.terrain).reduce((a, b) => a + b, 0));
console.log(`terrain tiles placed: mean ${mean(tiles).toFixed(1)} (min ${Math.min(...tiles)}, max ${Math.max(...tiles)})`);

// Logistic regression: y = p1 wins, x_u = copies on p1 - copies on p2.
function fit(rows, K, lambda = 1) {
    let w = Array(K + 1).fill(0), H;
    for (let it = 0; it < 60; it++) {
        const g = Array(K + 1).fill(0); H = Array.from({ length: K + 1 }, () => Array(K + 1).fill(0));
        for (const { x, y } of rows) {
            const xi = [1, ...x], z = xi.reduce((s, v, j) => s + v * w[j], 0), p = 1 / (1 + Math.exp(-z));
            for (let a = 0; a <= K; a++) { if (!xi[a]) continue; g[a] += (y - p) * xi[a]; for (let b = 0; b <= K; b++) if (xi[b]) H[a][b] += p * (1 - p) * xi[a] * xi[b]; }
        }
        for (let a = 1; a <= K; a++) { g[a] -= lambda * w[a]; H[a][a] += lambda; }
        const d = solve(H, g);
        w = w.map((v, i) => v + d[i]);
        if (Math.max(...d.map(Math.abs)) < 1e-9) break;
    }
    return { w, cov: inverse(H) };
}
function solve(H, g) { const n = g.length, M = H.map((r, i) => [...r, g[i]]); gauss(M, n); return M.map(r => r[n]); }
function inverse(H) { const n = H.length, M = H.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => +(i === j))]); gauss(M, n); return M.map(r => r.slice(n)); }
function gauss(M, n) {
    for (let c = 0; c < n; c++) {
        let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
        [M[c], M[piv]] = [M[piv], M[c]];
        const d = M[c][c]; for (let k = 0; k < M[c].length; k++) M[c][k] /= d;
        for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; if (f) for (let k = 0; k < M[c].length; k++) M[r][k] -= f * M[c][k]; }
    }
}
const count = (g, side) => names.map(n => g.units.filter(u => u.name === n && u.owner === side).length);
const rows = decided.map(g => { const a = count(g, 'p1'), b = count(g, 'p2'); return { g, a, b, x: a.map((v, i) => v - b[i]), y: g.winner === 'p1' ? 1 : 0 }; });
const { w, cov } = fit(rows, names.length);
const nField = names.map(n => fieldedAll.filter(u => u.name === n).length);
const centre = names.reduce((s, n, i) => s + w[i + 1] * nField[i], 0) / fieldedAll.length;
const coef = names.map((n, i) => w[i + 1] - centre);
// Standard error of each centred coefficient: contrast a = e_i - f/N (armies are a fixed size, so only contrasts are identified).
const se = [0, ...names.map((n, i) => {
    const a = names.map((_, j) => (i === j ? 1 : 0) - nField[j] / fieldedAll.length);
    let v = 0; for (let x = 0; x < a.length; x++) for (let y = 0; y < a.length; y++) v += a[x] * a[y] * cov[x + 1][y + 1];
    return Math.sqrt(v);
})];
const lift = c => c / 4 * 100;

const pad = (s, n) => String(s).padEnd(n), num = (x, d = 1, n = 6) => x.toFixed(d).padStart(n);
const table = names.map((n, i) => {
    const us = fieldedAll.filter(u => u.name === n), ws = decided.flatMap(g => g.units.filter(u => u.name === n).map(u => g.winner === u.owner ? 1 : 0));
    const m = k => mean(us.map(u => u[k]));
    return { name: n, n: us.length, lift: lift(coef[i]), se: lift(se[i + 1]), win: 100 * mean(ws), rout: 100 * m('routed'), first: 100 * m('firstRout'),
        act: mean(us.map(u => u.activations / Math.max(1, u.roundsAlive))), atk: m('attacks'), shots: m('shots'), dealt: m('dealt'), taken: m('taken'),
        routs: m('routsDealt'), chg: m('charges'), flank: m('flankCharges'), wdr: m('withdraws'), pick: m('pickOrder'), alive: m('roundsAlive') };
}).sort((a, b) => b.lift - a.lift);
console.log('\n' + pad('Unit', 16) + '    n   lift  +-se   win%  rout%  1st%   act   atk  shots dealt taken routs  chg flank  wdr  pick');
for (const r of table) console.log(pad(r.name, 16) + String(r.n).padStart(5) + num(r.lift) + num(r.se, 1, 6) + num(r.win) + num(r.rout) + num(r.first) +
    num(r.act, 2) + num(r.atk) + num(r.shots) + num(r.dealt) + num(r.taken) + num(r.routs, 2) + num(r.chg) + num(r.flank, 2) + num(r.wdr, 2) + num(r.pick));
console.log(`(lift: win-rate points for one copy instead of an average card; seat intercept ${w[0].toFixed(3)})`);

if (process.argv.includes('--pairs')) {
    // Residual of each side's result against the main-effect prediction, grouped by (my unit U, their unit V).
    const acc = {};
    for (const r of rows) {
        const z = r.x.reduce((s, v, i) => s + v * w[i + 1], w[0]), p = 1 / (1 + Math.exp(-z));
        for (const [mine, theirs, res] of [[r.a, r.b, r.y - p], [r.b, r.a, (1 - r.y) - (1 - p)]])
            names.forEach((u, i) => { if (!mine[i]) return; names.forEach((v, j) => { if (!theirs[j]) return; const k = u + '|' + v; (acc[k] ||= []).push(res); }); });
    }
    const out = [];
    for (const [k, l] of Object.entries(acc)) { const m = mean(l), s = Math.sqrt(mean(l.map(x => (x - m) ** 2)) / l.length); out.push({ k, n: l.length, m: 100 * m, z: m / s }); }
    out.sort((a, b) => b.z - a.z);
    console.log('\nCounters (army with U v army with V: result beyond the main effects, points; |z| >= 3):');
    for (const o of out.filter(o => Math.abs(o.z) >= 3)) console.log(`  ${pad(o.k.replace('|', ' v '), 34)} ${num(o.m)} (n ${o.n}, z ${o.z.toFixed(1)})`);
    // Spread of each unit's counter profile.
    console.log('\nMatchup spread per unit (sd of its residual across opponents, points; bigger = more counter-dependent):');
    console.log('  ' + names.map(u => { const l = out.filter(o => o.k.startsWith(u + '|')).map(o => o.m); const m = mean(l); return `${u} ${Math.sqrt(mean(l.map(x => (x - m) ** 2))).toFixed(1)}`; }).join(', '));
}
const jsonOut = (process.argv.find(a => a.startsWith('--json=')) || '').slice(7);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ tags, games: games.length, decided: decided.length, table }, null, 1));
