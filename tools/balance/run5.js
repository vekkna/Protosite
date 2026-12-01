#!/usr/bin/env node
/*
 * Run tools/balance/study5.js in parallel chunks (one process per chunk keeps AI caches small).
 *   node tools/balance/run5.js <tag> <firstSeed> <seeds> [--jobs=18] [--chunk=5] [--dir=runs5] [study5 flags...]
 * Writes <dir>/<tag>-<firstSeed of chunk>.json; analyse with tools/balance/analyse5.js <dir> <tag>.
 */
const path = require('path'), fs = require('fs');
const { execFile } = require('child_process');
const flag = (name, dflt) => { const f = process.argv.find(a => a.startsWith(`--${name}=`)); return f ? f.slice(name.length + 3) : dflt; };
const [tag, firstArg, seedsArg] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const first = Number(firstArg), seeds = Number(seedsArg), jobs = Number(flag('jobs', 18)), chunk = Number(flag('chunk', 5)), dir = flag('dir', 'runs5');
const pass = process.argv.slice(2).filter(a => a.startsWith('--') && !/^--(jobs|chunk|dir)=/.test(a));
fs.mkdirSync(dir, { recursive: true });
const queue = [];
for (let s = first; s < first + seeds; s += chunk) queue.push({ s, n: Math.min(chunk, first + seeds - s) });
let running = 0, done = 0, failed = 0;
const t0 = Date.now();
function launch() {
    while (running < jobs && queue.length) {
        const job = queue.shift(), file = path.join(dir, `${tag}-${job.s}.json`);
        let have = 0;
        try { have = JSON.parse(fs.readFileSync(file)).length; } catch (e) { /* missing, or cut off by a stop: replay the chunk */ }
        if (have === job.n * 2) { done += 1; continue; }
        running += 1;
        execFile(process.execPath, ['--max-old-space-size=3000', path.join(__dirname, 'study5.js'), `--first=${job.s}`, `--seeds=${job.n}`, `--out=${file}`, ...pass],
            { maxBuffer: 1 << 24, timeout: 4 * 60 * 60 * 1000 }, err => {
                running -= 1; done += 1;
                if (err) { failed += 1; console.error(`chunk ${job.s} failed: ${String(err.message).split('\n')[0]}`); }
                console.error(`  ${tag}: ${done} chunks done, ${queue.length} queued, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
                if (!queue.length && !running) console.log(`done ${tag}${failed ? ` (${failed} failed)` : ''}`); else launch();
            });
    }
    if (!queue.length && !running) console.log(`done ${tag}`);
}
launch();
