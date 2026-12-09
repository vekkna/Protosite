#!/usr/bin/env node
/*
 * Checks that chooseParallel picks exactly what choose() picks (no time limit), and times both.
 *   node tools/perf/parallel-check.js [positions=12] [--workers=8] [--spec=hard:thinkMs=0]
 */
const AI = require('../../ai');
const { positions } = require('./positions53');
const { makePool } = require('./pool');
(async () => {
    const args = process.argv.slice(2), opt = k => (args.find(a => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);
    const n = Number(args.find(a => !a.startsWith('--'))) || 12, spec = opt('spec') || 'hard:thinkMs=0', nw = Number(opt('workers')) || 8;
    const [level, ...mods] = spec.split(':'), weights = {};
    for (const m of mods.join(':').split(',').filter(Boolean)) { const [k, v] = m.split('='); weights[k] = Number(v); }
    const list = positions(24).slice(0, n), pool = makePool(nw);
    let tSeq = 0, tPar = 0, same = 0;
    for (const [i, { s, p }] of list.entries()) {
        const options = { level, weights, random: () => 0.5 };
        let t0 = performance.now();
        const a = AI.choose(s, p, options); tSeq += performance.now() - t0;
        t0 = performance.now();
        const b = await AI.chooseParallel(s, p, options, pool.runTasks(s, p, { level, weights })); tPar += performance.now() - t0;
        const ok = JSON.stringify(a.actions) === JSON.stringify(b.actions) && a.note === b.note;
        if (ok) same++; else console.log(`position ${i}: DIFFERENT\n  choose   ${a.note}\n  parallel ${b.note}`);
    }
    console.log(`${same}/${list.length} identical | choose ${(tSeq / list.length).toFixed(0)} ms, parallel (${nw} workers) ${(tPar / list.length).toFixed(0)} ms per decision`);
    await pool.close();
})();
