#!/usr/bin/env node
/*
 * Fixed V5.3 home-set-up positions (bids 1-6, 1.5x terrain, 16 units) for timing the hard AI.
 *   node tools/perf/positions53.js [n=24] [--spec=hard:thinkMs=0] [--ref=<file of earlier picks>]
 * Positions come from normal-v-normal games on fixed seeds and are cached in the OS temp folder. Prints ms per
 * decision and writes the chosen actions (JSON) to stdout's last line, so a speed-up can be checked for changing
 * nothing: run before and after with --save=a.json / --ref=a.json.
 */
process.env.SEIZE_BIDCAP = process.env.SEIZE_BIDCAP || '6';
process.env.SEIZE_TILE = process.env.SEIZE_TILE || '1.5';
const fs = require('fs'), os = require('os'), path = require('path');
const { loadRoster, newGame, makePlayer, toMove } = require('../selfplay');
// SEIZE_RULES=v53m (or another V5.3 variant) builds and caches its own set of positions.
const RULES = process.env.SEIZE_RULES || 'v53';
const cacheFile = n => path.join(os.tmpdir(), RULES === 'v53' && n === 24 ? 'seize-perf53-positions.json' : `seize-perf53-positions-${RULES === 'v53' ? '' : RULES + '-'}${n}.json`);
function positions(n) {
    const CACHE = cacheFile(n);
    if (fs.existsSync(CACHE)) { const c = JSON.parse(fs.readFileSync(CACHE, 'utf8')); if (c.n === n) return c.list; }
    const roster = loadRoster(), out = [];
    for (let seed = 201; seed < 212; seed++) {
        let s = newGame(seed, roster, RULES, 16);
        const players = { p1: makePlayer('normal', seed + 11), p2: makePlayer('normal', seed + 23) };
        for (let i = 0; i < 4000 && s.phase !== 'finished' && s.round <= 20; i++) {
            const p = toMove(s);
            if (s.phase === 'command' && !s.activation) out.push({ s, p });
            s = players[p](s, p);
        }
    }
    const step = out.length / n, list = Array.from({ length: n }, (_, i) => out[Math.floor(i * step)]);
    fs.writeFileSync(CACHE, JSON.stringify({ n, list }));
    return JSON.parse(fs.readFileSync(CACHE, 'utf8')).list;
}
if (require.main === module) {
    const args = process.argv.slice(2), opt = k => (args.find(a => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);
    const n = Number(args.find(a => !a.startsWith('--'))) || 24, spec = opt('spec') || 'hard:thinkMs=0';
    const [level, ...mods] = spec.split(':'), weights = {};
    for (const m of mods.join(':').split(',').filter(Boolean)) { const [k, v] = m.split('='); weights[k] = Number(v); }
    const AI = require(opt('ai') || '../../ai'), list = positions(n), picks = [], times = [];
    for (const { s, p } of list) {
        const t0 = performance.now();
        picks.push(JSON.stringify(AI.choose(s, p, { level, random: () => 0.5, weights }).actions));
        times.push(performance.now() - t0);
    }
    const total = times.reduce((a, b) => a + b, 0);
    console.log(`${spec}: ${(total / n).toFixed(0)} ms/decision (max ${Math.max(...times).toFixed(0)}) over ${n} positions`);
    if (opt('save')) fs.writeFileSync(opt('save'), JSON.stringify(picks));
    if (opt('ref')) { const ref = JSON.parse(fs.readFileSync(opt('ref'), 'utf8')); const diff = picks.map((x, i) => x === ref[i] ? null : i).filter(i => i !== null); console.log(diff.length ? `DIFFERENT choices at ${diff.join(', ')}` : 'same choices as the reference'); }
}
module.exports = { positions };
