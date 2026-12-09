#!/usr/bin/env node
/*
 * How long hard takes per decision with the helper workers (as in the browser), over the cached V5.3 positions.
 *   node tools/perf/timing.js [positions=24] [--workers=8] [--spec=hard:thinkMs=0] [--save=picks.json] [--ref=picks.json]
 * Prints each decision's time and the median, 90th percentile and maximum. --save writes the chosen actions; --ref
 * counts how many choices match an earlier --save (e.g. a time limit against no limit).
 */
const fs = require('fs'), AI = require('../../ai');
const { positions } = require('./positions53');
const { makePool } = require('./pool');
(async () => {
    const args = process.argv.slice(2), opt = k => (args.find(a => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);
    const n = Number(args.find(a => !a.startsWith('--'))) || 24, spec = opt('spec') || 'hard:thinkMs=0', nw = Number(opt('workers') || 8);
    const [level, ...mods] = spec.split(':'), weights = {};
    for (const m of mods.join(':').split(',').filter(Boolean)) { const [k, v] = m.split('='); weights[k] = Number(v); }
    const list = (n <= 24 ? positions(24).slice(0, n) : positions(n)), pool = makePool(nw), times = [], picks = [];
    for (const [i, { s, p }] of list.entries()) {
        const t0 = performance.now();
        const r = await AI.chooseParallel(s, p, { level, weights, random: () => 0.5 }, pool.runTasks(s, p, { level, weights }));
        picks.push(JSON.stringify(r.actions));
        times.push(performance.now() - t0);
        console.log(`position ${i}: ${times[i].toFixed(0)} ms`);
    }
    const sorted = times.slice().sort((a, b) => a - b), q = f => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))];
    console.log(`${spec}, ${nw} workers: mean ${(times.reduce((a, b) => a + b, 0) / times.length).toFixed(0)} ms, median ${q(0.5).toFixed(0)}, 90% ${q(0.9).toFixed(0)}, max ${sorted[sorted.length - 1].toFixed(0)}`);
    if (opt('save')) fs.writeFileSync(opt('save'), JSON.stringify(picks));
    if (opt('ref')) { const ref = JSON.parse(fs.readFileSync(opt('ref'), 'utf8')), same = picks.filter((x, i) => x === ref[i]).length; console.log(`same choice as ${opt('ref')}: ${same}/${picks.length}` + (same < picks.length ? ` (differ: ${picks.map((x, i) => x === ref[i] ? null : i).filter(i => i !== null).join(', ')})` : '')); }
    await pool.close();
})();
