#!/usr/bin/env node
/*
 * Parallel match between two AI specs, one game per child process (long processes grow their caches).
 *   node tools/match.js [games=40] [A=hard] [B=v13] [--rules=v5] [--army=16] [--jobs=18] [--offset=0] [--rounds=30]
 * Specs are as in tools/selfplay.js (hard, normal, v13, hard:weight=value,...). Seeds run in pairs with sides swapped.
 * Prints the tally, the win rate of A over decided games with a 95% interval, and average rounds and ms/decision.
 * --out=file.json also saves every game's result.
 */
const path = require('path'), fs = require('fs');
const { execFile } = require('child_process');

const flag = (name, dflt) => { const f = process.argv.find(a => a.startsWith(`--${name}=`)); return f ? f.slice(name.length + 3) : dflt; };

if (process.argv[2] === '--one') {
    // Child: play one game and print its result as JSON.
    const [seed, p1, p2, rules, army, rounds] = process.argv.slice(3);
    const { playGame, loadRoster } = require('./selfplay');
    const r = playGame(Number(seed), { p1, p2 }, loadRoster(), Number(rounds), rules, Number(army));
    process.stdout.write(JSON.stringify({ winner: r.winner || null, rounds: r.round || r.rounds, routed: r.routed, time: r.time, count: r.count }));
    process.exit(0);
}

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const games = Number(args[0]) || 40, A = args[1] || 'hard', B = args[2] || 'v13';
const rules = flag('rules', 'v5'), army = Number(flag('army', 16)), jobs = Number(flag('jobs', 18)), offset = Number(flag('offset', 0)), rounds = Number(flag('rounds', 30));
const out = flag('out', '');

const queue = [];
for (let g = 0; g < games; g++) {
    const seed = Math.floor(g / 2) + 1 + offset, aIs = g % 2 ? 'p2' : 'p1';
    queue.push({ g, seed, aIs, p1: aIs === 'p1' ? A : B, p2: aIs === 'p1' ? B : A });
}
const results = [];
let running = 0, next = 0;
const started = Date.now();
function launch() {
    while (running < jobs && next < queue.length) {
        const job = queue[next++];
        running += 1;
        execFile(process.execPath, ['--max-old-space-size=3000', __filename, '--one', job.seed, job.p1, job.p2, rules, army, rounds],
            { maxBuffer: 1 << 24, timeout: 60 * 60 * 1000 }, (err, stdout, stderr) => {
                running -= 1;
                let r = null;
                try { r = JSON.parse(stdout); } catch (e) { r = { error: (err && err.message) || stderr.slice(-400) || 'no output' }; }
                results.push({ ...job, ...r });
                const done = results.length;
                if (r.error) console.error(`game ${job.g} (seed ${job.seed}) failed: ${r.error.split('\n')[0]}`);
                if (done % 10 === 0 || done === queue.length) console.error(`  ${done}/${queue.length} games, ${((Date.now() - started) / 60000).toFixed(1)} min`);
                if (done === queue.length) report(); else launch();
            });
    }
}
function report() {
    const t = { A: 0, B: 0, draw: 0, error: 0 }, rs = [], ms = { A: [], B: [] };
    for (const r of results) {
        if (r.error) { t.error += 1; continue; }
        if (!r.winner) t.draw += 1; else t[r.winner === r.aIs ? 'A' : 'B'] += 1;
        rs.push(r.rounds);
        const bIs = r.aIs === 'p1' ? 'p2' : 'p1';
        ms.A.push(r.time[r.aIs] / Math.max(1, r.count[r.aIs])); ms.B.push(r.time[bIs] / Math.max(1, r.count[bIs]));
    }
    const avg = l => l.length ? (l.reduce((a, b) => a + b, 0) / l.length).toFixed(1) : '-';
    const decided = t.A + t.B, p = decided ? t.A / decided : 0.5, se = decided ? Math.sqrt(p * (1 - p) / decided) : 0;
    console.log(`${A} vs ${B} (${rules}, ${army} units, seeds ${offset + 1}-${offset + Math.ceil(games / 2)}): ${t.A}-${t.B} (${t.draw} unfinished${t.error ? `, ${t.error} errors` : ''}) | A wins ${(p * 100).toFixed(0)}% ±${(se * 196).toFixed(0)} | avg rounds ${avg(rs)} | ms/decision A ${avg(ms.A)} B ${avg(ms.B)} | ${((Date.now() - started) / 60000).toFixed(1)} min`);
    if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1));
}
launch();
